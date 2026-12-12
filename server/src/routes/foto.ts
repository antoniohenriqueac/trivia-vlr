import type { Context, Hono } from 'hono';
import type { D1Database, R2Bucket } from '@cloudflare/workers-types';
import { hitRateLimit, type PlayerRow } from '../db';
import { avatarJson, avatarOf } from '../ranked/store';

/**
 * Foto de perfil enviada pelo próprio jogador (guardada no R2, binding AVATARS).
 *
 *   POST   /api/me/avatar/upload            corpo = a imagem em binário (Content-Type image/webp|png|jpeg, até 300 KB)
 *   DELETE /api/me/avatar/upload            tira a foto enviada (volta a valer a do login vinculado)
 *   GET    /api/avatars/:playerId/:arquivo  serve a imagem (pública, cache longo: o nome muda a cada envio)
 *
 * O site já recorta e reduz a foto para 256x256 em WebP antes de mandar; aqui só se confere o tipo
 * (cabeçalho e os primeiros bytes do arquivo), o tamanho e o limite de trocas (5 por dia por conta,
 * contadas na tabela de rate limit pela chave primária, sem varrer nada).
 *
 * A chave no R2 é "avatars/<id do jogador>/<instante>.<ext>": cada envio gera um nome novo (então a
 * imagem pode ficar em cache para sempre) e o anterior é apagado. O endereço completo fica em
 * `players.avatar_upload` e entra na frente da foto do login vinculado e do avatar "av:" (ver avatarSql).
 */

export const FOTO_MAX_BYTES = 300 * 1024;
export const FOTO_ENVIOS_POR_DIA = 5;
export const FOTO_UPLOAD_PATH = '/api/me/avatar/upload';
export const FOTO_TIPOS = { 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg' } as const;
type TipoFoto = keyof typeof FOTO_TIPOS;
const TIPO_DA_EXT: Record<string, TipoFoto> = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg' };
const CACHE_IMUTAVEL = 'public, max-age=31536000, immutable';
const RE_PID = /^[A-Za-z0-9_-]{8,64}$/;
const RE_ARQUIVO = /^(\d{10,16})\.(webp|png|jpg)$/;
const RE_CHAVE_NO_ENDERECO = /\/api\/(avatars\/[A-Za-z0-9_-]{8,64}\/\d{10,16}\.(?:webp|png|jpg))$/;

/** O tipo da imagem pelos primeiros bytes (os "magic bytes"); null se não for WebP, PNG nem JPEG. */
export function tipoPelosBytes(b: Uint8Array): TipoFoto | null {
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  // WebP: "RIFF" <tamanho, 4 bytes> "WEBP"
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}

/** A chave no R2 a partir do endereço guardado em `players.avatar_upload` (null se não for uma foto enviada). */
export function chaveDaFoto(url: string | null | undefined): string | null {
  if (!url) return null;
  return RE_CHAVE_NO_ENDERECO.exec(url.split('#')[0])?.[1] ?? null;
}

/**
 * Tira a foto enviada de uma conta: limpa o campo e apaga o arquivo do R2 (se o R2 falhar, o arquivo
 * fica órfão, mas a conta já não aponta para ele). Devolve se havia foto.
 */
export async function apagarFotoEnviada(db: D1Database, bucket: R2Bucket | undefined, playerId: string): Promise<boolean> {
  const atual = await db.prepare('SELECT avatar_upload AS url FROM players WHERE id = ?').bind(playerId).first<{ url: string | null }>();
  if (!atual?.url) return false;
  await db.prepare(`UPDATE players SET avatar_upload = NULL, avatar_source = CASE WHEN avatar_source = 'upload' THEN NULL ELSE avatar_source END WHERE id = ? AND avatar_upload = ?`).bind(playerId, atual.url).run();
  const chave = chaveDaFoto(atual.url);
  if (bucket && chave) await bucket.delete(chave).catch(() => undefined);
  return true;
}

export interface FotoEnv {
  DB: D1Database;
  /** Bucket R2 das fotos enviadas (trivia-vlr-avatars). Sem ele, o envio responde 503. */
  AVATARS?: R2Bucket;
}
type Vars = { player: PlayerRow | null };
type C = Context<{ Bindings: FotoEnv; Variables: Vars }>;

export interface FotoDeps {
  now: () => Date;
  /** A foto do jogador (como os outros veem) mudou: avisa quem guarda cópia dela (o chat). */
  onAvatarChanged?: (c: C, playerId: string, url: string | null) => Promise<void>;
}

/**
 * GET da imagem. Registrado ANTES dos middlewares do app (limite de leituras, câmeras, token):
 * servir uma foto não lê nada do D1, só o R2.
 */
export function fotoGetRoute(app: Hono<{ Bindings: FotoEnv; Variables: Vars }>) {
  app.get('/api/avatars/:pid/:arquivo', async (c) => {
    const pid = c.req.param('pid');
    const m = RE_ARQUIVO.exec(c.req.param('arquivo'));
    const naoAchou = () => c.body('foto não encontrada', 404, { 'Cache-Control': 'public, max-age=300', 'Content-Type': 'text/plain; charset=utf-8' });
    if (!RE_PID.test(pid) || !m || !c.env.AVATARS) return naoAchou();
    const obj = await c.env.AVATARS.get(`avatars/${pid}/${m[0]}`);
    if (!obj) return naoAchou();
    return new Response(obj.body as unknown as ReadableStream, {
      headers: {
        'Content-Type': TIPO_DA_EXT[m[2]],
        'Cache-Control': CACHE_IMUTAVEL,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Cross-Origin-Resource-Policy': 'cross-origin',
        ETag: obj.httpEtag,
      },
    });
  });
}

export function fotoRoutes(app: Hono<{ Bindings: FotoEnv; Variables: Vars }>, deps: FotoDeps) {
  const err = (c: C, status: 400 | 401 | 403 | 413 | 415 | 429 | 503, error: string) => c.json({ error }, status);
  const responder = async (c: C, playerId: string) => {
    const foto = await avatarOf(c.env.DB, playerId);
    await deps.onAvatarChanged?.(c, playerId, foto.url).catch(() => undefined);
    return c.json({ avatar: avatarJson(foto) });
  };

  app.post(FOTO_UPLOAD_PATH, async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    const bucket = c.env.AVATARS;
    if (!bucket) return err(c, 503, 'o envio de foto ainda não está disponível');
    const tipo = (c.req.header('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
    if (!(tipo in FOTO_TIPOS)) return err(c, 415, 'envie a foto em WebP, PNG ou JPEG');
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (bytes.length > FOTO_MAX_BYTES) return err(c, 413, 'foto grande demais (máximo 300 KB)');
    if (tipoPelosBytes(bytes) !== tipo) return err(c, 400, 'o arquivo não é uma imagem válida');

    const conta = await c.env.DB.prepare('SELECT avatar_upload AS url, avatar_upload_blocked AS bloqueado FROM players WHERE id = ?')
      .bind(player.id)
      .first<{ url: string | null; bloqueado: number }>();
    if (!conta) return err(c, 401, 'token ausente ou inválido');
    if (conta.bloqueado) return err(c, 403, 'o envio de foto foi bloqueado nesta conta');
    const t = deps.now().getTime();
    if (!(await hitRateLimit(c.env.DB, `foto-envio:${player.id}`, FOTO_ENVIOS_POR_DIA, 86_400, t)))
      return err(c, 429, `você já trocou a foto ${FOTO_ENVIOS_POR_DIA} vezes hoje, tente amanhã`);

    const ext = FOTO_TIPOS[tipo as TipoFoto];
    const chave = `avatars/${player.id}/${t}.${ext}`;
    await bucket.put(chave, bytes, { httpMetadata: { contentType: tipo, cacheControl: CACHE_IMUTAVEL } });
    const url = `${new URL(c.req.url).origin}/api/${chave}`;
    // A foto enviada substitui o avatar montado no site e volta a aparecer (se estava escondida).
    await c.env.DB.prepare(`UPDATE players SET avatar_upload = ?, avatar_custom = NULL, avatar_hidden = 0, avatar_source = 'upload' WHERE id = ?`).bind(url, player.id).run();
    const antiga = chaveDaFoto(conta.url);
    if (antiga && antiga !== chave) await bucket.delete(antiga).catch(() => undefined);
    return responder(c, player.id);
  });

  app.delete(FOTO_UPLOAD_PATH, async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    await apagarFotoEnviada(c.env.DB, c.env.AVATARS, player.id);
    return responder(c, player.id);
  });
}
