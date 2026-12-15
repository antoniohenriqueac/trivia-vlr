import type { Context, Hono } from 'hono';
import type { D1Database, R2Bucket } from '@cloudflare/workers-types';
import { ENVIOS_PENDENTES_MAX, ENVIOS_POR_DIA, ENVIO_ALTURA, ENVIO_LARGURA, ENVIO_MAX_BYTES, MOTIVO_ENVIO_MAX } from '../../../src/game/envios';
import { registrarAcao } from '../core/admin-log';
import { marcarCamera, sincronizarCameras } from '../core/cameras';
import {
  RE_ID_ENVIO,
  contagemDoJogador,
  contarPendentes,
  criarEnvio,
  decidirEnvio,
  dimensoesImagem,
  envioPorId,
  enviosDoJogador,
  idDaFotoEnviada,
  isStatusEnvio,
  listarEnvios,
  sincronizarComunidade,
  tamanhoCerto,
  type Envio,
} from '../core/comunidade';
import { dadosMapas, idsMapas } from '../core/mapas';
import { hitRateLimit, type PlayerRow } from '../db';
import { tipoPelosBytes } from './foto';

/**
 * Fotos de mapas enviadas pelos jogadores (a imagem fica no R2, binding AVATARS, em "mapas/").
 *
 *   POST /api/mapas/envios?mapa=<id>&x=<0..1>&y=<0..1>   corpo = a imagem (WebP ou JPEG, 1280×720, até 700 KB)
 *   GET  /api/mapas/envios                os envios do jogador, com a decisão de cada um e os limites
 *   GET  /api/mapas/fotos/:arquivo        serve a imagem (pública, cache longo; o nome é sorteado e não diz o lugar)
 *   GET  /api/admin/envios?status=        só o dono: a fila (pendente, aprovada ou recusada)
 *   POST /api/admin/envios                só o dono: { id, acao: 'aprovar' | 'recusar', x?, y?, motivo? }
 *
 * Aprovar grava a câmera da foto (a do jogador, ou a que o dono corrigiu) e põe a foto entre as
 * fotos novas do jogo: ela entra no dia seguinte e, no competitivo e nos modos de zoom, quando
 * tiver detalhe publicado (#/admin). Recusar apaga a imagem.
 */

export const ENVIO_PATH = '/api/mapas/envios';
const TIPOS = { 'image/webp': 'webp', 'image/jpeg': 'jpg' } as const;
type TipoEnvio = keyof typeof TIPOS;
const TIPO_DA_EXT: Record<string, TipoEnvio> = { webp: 'image/webp', jpg: 'image/jpeg' };
const RE_ARQUIVO = /^([0-9a-f]{16})\.(webp|jpg)$/;
const CACHE_IMUTAVEL = 'public, max-age=31536000, immutable';

export interface EnviosEnv {
  DB: D1Database;
  /** O bucket R2 das fotos enviadas (o mesmo das fotos de perfil). Sem ele, o envio responde 503. */
  AVATARS?: R2Bucket;
}
type Vars = { player: PlayerRow | null };
type C = Context<{ Bindings: EnviosEnv; Variables: Vars }>;

export interface EnviosDeps {
  now: () => Date;
  isOwner: (nickname: string) => boolean;
  /** Sorteia o id do envio (16 hex). Nos testes, fixo. */
  novoId?: () => string;
}

const novoIdPadrao = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
const nomeMapa = (id: string) => dadosMapas.mapas.find((m) => m.id === id)?.nome ?? id;
const ok01 = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
const chaveR2 = (foto: string) => {
  const m = /\/api\/mapas\/fotos\/([0-9a-f]{16}\.(?:webp|jpg))$/.exec(foto);
  return m ? `mapas/${m[1]}` : null;
};

/** O envio como o próprio jogador vê (sem o id do jogador). */
const doJogador = (e: Envio) => ({ id: e.id, map: e.mapa, mapName: nomeMapa(e.mapa), photo: e.foto, status: e.status, reason: e.motivo, at: e.createdAt, reviewedAt: e.reviewedAt });

/** GET da imagem. Registrado ANTES dos middlewares do app: servir uma foto não lê nada do D1, só o R2. */
export function envioFotoRoute(app: Hono<{ Bindings: EnviosEnv; Variables: Vars }>) {
  app.get('/api/mapas/fotos/:arquivo', async (c) => {
    const m = RE_ARQUIVO.exec(c.req.param('arquivo'));
    const naoAchou = () => c.body('foto não encontrada', 404, { 'Cache-Control': 'public, max-age=300', 'Content-Type': 'text/plain; charset=utf-8' });
    if (!m || !c.env.AVATARS) return naoAchou();
    const obj = await c.env.AVATARS.get(`mapas/${m[0]}`);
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

export function enviosRoutes(app: Hono<{ Bindings: EnviosEnv; Variables: Vars }>, deps: EnviosDeps) {
  const err = (c: C, status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 429 | 503, error: string) => c.json({ error }, status);
  const limites = { perDay: ENVIOS_POR_DIA, pendingMax: ENVIOS_PENDENTES_MAX, width: ENVIO_LARGURA, height: ENVIO_ALTURA, maxBytes: ENVIO_MAX_BYTES };

  // ---------------------------------------------------------------- o jogador

  app.post(ENVIO_PATH, async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'crie um apelido antes de enviar uma foto');
    const bucket = c.env.AVATARS;
    if (!bucket) return err(c, 503, 'o envio de fotos ainda não está disponível');
    const mapa = c.req.query('mapa') ?? '';
    if (!idsMapas.includes(mapa)) return err(c, 400, 'escolha o mapa da foto');
    const [x, y] = [Number(c.req.query('x')), Number(c.req.query('y'))];
    if (c.req.query('x') === undefined || c.req.query('y') === undefined || !ok01(x) || !ok01(y)) return err(c, 400, 'marque no minimapa onde a foto foi tirada');
    const tipo = (c.req.header('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
    if (!(tipo in TIPOS)) return err(c, 415, 'envie a foto em WebP ou JPEG');
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (bytes.length > ENVIO_MAX_BYTES) return err(c, 413, `foto grande demais (máximo ${Math.round(ENVIO_MAX_BYTES / 1024)} KB)`);
    if (tipoPelosBytes(bytes) !== tipo) return err(c, 400, 'o arquivo não é uma imagem válida');
    if (!tamanhoCerto(dimensoesImagem(bytes))) return err(c, 400, `a foto precisa ter ${ENVIO_LARGURA}×${ENVIO_ALTURA} pixels`);

    const t = deps.now().getTime();
    const n = await contagemDoJogador(c.env.DB, player.id);
    if (n.pendente >= ENVIOS_PENDENTES_MAX) return err(c, 429, `você já tem ${ENVIOS_PENDENTES_MAX} fotos esperando análise; aguarde a decisão delas`);
    if (!(await hitRateLimit(c.env.DB, `mapa-envio:${player.id}`, ENVIOS_POR_DIA, 86_400, t))) return err(c, 429, `você já enviou ${ENVIOS_POR_DIA} fotos hoje, tente amanhã`);

    const id = (deps.novoId ?? novoIdPadrao)();
    const arquivo = `${id}.${TIPOS[tipo as TipoEnvio]}`;
    await bucket.put(`mapas/${arquivo}`, bytes, { httpMetadata: { contentType: tipo, cacheControl: CACHE_IMUTAVEL } });
    const foto = `${new URL(c.req.url).origin}/api/mapas/fotos/${arquivo}`;
    try {
      await criarEnvio(c.env.DB, { id, playerId: player.id, mapa, p: { x: r4(x), y: r4(y) }, foto, now: t });
    } catch (e) {
      // Sem a linha, a imagem ficaria solta no bucket.
      await bucket.delete(`mapas/${arquivo}`).catch(() => undefined);
      throw e;
    }
    const criado = await envioPorId(c.env.DB, id);
    return c.json({ ok: true, submission: criado ? doJogador(criado) : null }, 201);
  });

  app.get(ENVIO_PATH, async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    const [lista, n] = await Promise.all([enviosDoJogador(c.env.DB, player.id), contagemDoJogador(c.env.DB, player.id)]);
    c.header('Cache-Control', 'no-store');
    return c.json({
      open: !!c.env.AVATARS,
      limits: limites,
      counts: { pending: n.pendente, approved: n.aprovada, rejected: n.recusada },
      maps: dadosMapas.mapas,
      submissions: lista.map(doJogador),
    });
  });

  // ---------------------------------------------------------------- o dono

  const dono = (c: C) => {
    const player = c.get('player');
    if (!player) return { erro: err(c, 401, 'entre com o seu apelido') };
    if (!deps.isOwner(player.nickname)) return { erro: err(c, 403, 'só o dono do site analisa as fotos enviadas') };
    return { player };
  };

  app.get('/api/admin/envios', async (c) => {
    const d = dono(c);
    if (d.erro) return d.erro;
    const status = c.req.query('status') ?? 'pendente';
    if (!isStatusEnvio(status)) return err(c, 400, 'status inválido');
    const [lista, pendentes] = await Promise.all([listarEnvios(c.env.DB, status), contarPendentes(c.env.DB)]);
    c.header('Cache-Control', 'private, no-store');
    return c.json({
      status,
      pending: pendentes,
      maps: dadosMapas.mapas,
      submissions: lista.map((e) => ({ ...doJogador(e), nickname: e.nickname, x: e.x, y: e.y, photoId: idDaFotoEnviada(e.id) })),
    });
  });

  app.post('/api/admin/envios', async (c) => {
    const d = dono(c);
    if (d.erro) return d.erro;
    const b = ((await c.req.json().catch(() => null)) ?? {}) as { id?: unknown; acao?: unknown; x?: unknown; y?: unknown; motivo?: unknown };
    if (typeof b.id !== 'string' || !RE_ID_ENVIO.test(b.id)) return err(c, 400, 'envio inválido');
    if (b.acao !== 'aprovar' && b.acao !== 'recusar') return err(c, 400, 'ação inválida');
    const envio = await envioPorId(c.env.DB, b.id);
    if (!envio) return err(c, 404, 'envio não encontrado');
    if (envio.status !== 'pendente') return err(c, 409, 'esse envio já foi analisado');
    const t = deps.now().getTime();
    if (b.acao === 'aprovar') {
      // A câmera: a que o dono corrigiu, ou a que o jogador marcou.
      if ((b.x !== undefined || b.y !== undefined) && !(ok01(b.x) && ok01(b.y))) return err(c, 400, 'posição inválida (x e y entre 0 e 1)');
      const p = ok01(b.x) && ok01(b.y) ? { x: r4(b.x), y: r4(b.y) } : { x: envio.x, y: envio.y };
      if (!(await decidirEnvio(c.env.DB, envio.id, { status: 'aprovada', p, now: t }))) return err(c, 409, 'esse envio já foi analisado');
      await marcarCamera(c.env.DB, idDaFotoEnviada(envio.id), p, t);
      await sincronizarCameras(c.env.DB, t, true);
    } else {
      const motivo = typeof b.motivo === 'string' ? b.motivo.trim().slice(0, MOTIVO_ENVIO_MAX) : '';
      if (!(await decidirEnvio(c.env.DB, envio.id, { status: 'recusada', motivo: motivo || null, now: t }))) return err(c, 409, 'esse envio já foi analisado');
      const chave = chaveR2(envio.foto);
      if (c.env.AVATARS && chave) await c.env.AVATARS.delete(chave).catch(() => undefined);
    }
    // Este isolate já passa a usar a lista nova; os outros releem quando o cache deles vencer.
    await sincronizarComunidade(c.env.DB, t, true);
    await registrarAcao(c.env.DB, { adminId: d.player.id, action: b.acao === 'aprovar' ? 'envio-aprovar' : 'envio-recusar', targetId: envio.playerId, targetNick: envio.nickname, detail: `foto de ${nomeMapa(envio.mapa)} (${envio.id})`, now: t }).catch(() => undefined);
    const depois = await envioPorId(c.env.DB, envio.id);
    return c.json({ ok: true, submission: depois ? { ...doJogador(depois), nickname: depois.nickname, x: depois.x, y: depois.y, photoId: idDaFotoEnviada(depois.id) } : null });
  });
}
