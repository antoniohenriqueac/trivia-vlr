import { beforeEach, describe, expect, it } from 'vitest';
import { ENVIOS_PENDENTES_MAX, ENVIOS_POR_DIA, ENVIO_ALTURA, ENVIO_LARGURA, ENVIO_MAX_BYTES } from '../../src/game/envios';
import { codigoFoto, revelar } from '../../src/game/mapas';
import { createApp } from '../src/app';
import { camerasAte, historicoCameras, zerarCacheCameras } from '../src/core/cameras';
import { dimensoesImagem, fotosDaComunidade, sincronizarComunidade, zerarCacheComunidade } from '../src/core/comunidade';
import { zerarCacheDescartes, zerarCacheDetalhes } from '../src/core/detalhes';
import { candidataById, candidatasMapas, dadosMapas, fotoById, lerVistas } from '../src/core/mapas';
import { createTestDb } from './d1-sqlite';

/** Fotos de mapas enviadas pelos jogadores: envio, regras, fila do dono, aprovação e entrada no jogo. */

let clock = Date.parse('2026-12-10T18:00:00Z');
let seq = 0;

function fakeR2() {
  const objs = new Map<string, { bytes: Uint8Array; contentType?: string }>();
  return {
    objs,
    async put(key: string, value: Uint8Array, o?: { httpMetadata?: { contentType?: string } }) {
      objs.set(key, { bytes: new Uint8Array(value), contentType: o?.httpMetadata?.contentType });
      return {};
    },
    async get(key: string) {
      const o = objs.get(key);
      return o ? { body: new Blob([o.bytes]).stream(), httpEtag: `"${key.length}"` } : null;
    },
    async delete(key: string) {
      objs.delete(key);
    },
  };
}

/** WebP estendido (VP8X) com o tamanho de tela dado. */
const webp = (w = ENVIO_LARGURA, h = ENVIO_ALTURA, tam = 64) => {
  const b = new Uint8Array(tam);
  b.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58, 10, 0, 0, 0, 0, 0, 0, 0]);
  b.set([(w - 1) & 0xff, ((w - 1) >> 8) & 0xff, ((w - 1) >> 16) & 0xff, (h - 1) & 0xff, ((h - 1) >> 8) & 0xff, ((h - 1) >> 16) & 0xff], 24);
  return b;
};
/** JPEG mínimo: APP0 e um SOF0 com a altura e a largura. */
const jpeg = (w = ENVIO_LARGURA, h = ENVIO_ALTURA) =>
  Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, h >> 8, h & 0xff, w >> 8, w & 0xff, 3, 0, 0, 0, 0, 0, 0]);

describe('tamanho da imagem pelo cabeçalho', () => {
  it('lê WebP (VP8X, VP8 e VP8L) e JPEG; lixo dá null', () => {
    expect(dimensoesImagem(webp())).toEqual({ w: 1280, h: 720 });
    expect(dimensoesImagem(webp(1920, 1080))).toEqual({ w: 1920, h: 1080 });
    expect(dimensoesImagem(jpeg())).toEqual({ w: 1280, h: 720 });
    const vp8 = new Uint8Array(40);
    vp8.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20, 0, 0, 0, 0, 0, 0, 0, 0x9d, 0x01, 0x2a, 0x00, 0x05, 0xd0, 0x02]);
    expect(dimensoesImagem(vp8)).toEqual({ w: 1280, h: 720 });
    const vp8l = new Uint8Array(40);
    const bits = (1280 - 1) | ((720 - 1) << 14);
    vp8l.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c, 0, 0, 0, 0, 0x2f, bits & 0xff, (bits >> 8) & 0xff, (bits >> 16) & 0xff, (bits >> 24) & 0xff]);
    expect(dimensoesImagem(vp8l)).toEqual({ w: 1280, h: 720 });
    expect(dimensoesImagem(new Uint8Array(64))).toBeNull();
    expect(dimensoesImagem(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0]))).toBeNull();
  });
});

describe('fotos de mapas enviadas pelos jogadores', () => {
  let db: ReturnType<typeof createTestDb>;
  let r2: ReturnType<typeof fakeR2>;
  let env: any;
  let ipSeq = 0;
  const app = createApp({ now: () => new Date(clock), novoIdEnvio: () => (++seq).toString(16).padStart(16, '0') });
  const mapa = dadosMapas.mapas[0];

  beforeEach(() => {
    clock = Date.parse('2026-12-10T18:00:00Z');
    seq = 0;
    db = createTestDb();
    r2 = fakeR2();
    env = { DB: db.db, EXTRA_ORIGINS: '', AVATARS: r2 };
    zerarCacheCameras();
    zerarCacheDescartes();
    zerarCacheDetalhes();
    zerarCacheComunidade();
  });

  const ip = () => `10.8.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}`;
  async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
    const headers: Record<string, string> = { 'CF-Connecting-IP': ip() };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await app.request(`https://api.test${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, env);
    return { status: res.status, json: (await res.json().catch(() => null)) as any };
  }
  async function enviar(token: string | null, o: { bytes?: Uint8Array; tipo?: string; query?: string } = {}) {
    const headers: Record<string, string> = { 'CF-Connecting-IP': ip(), 'Content-Type': o.tipo ?? 'image/webp' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await app.request(`https://api.test/api/mapas/envios${o.query ?? `?mapa=${mapa.id}&x=0.25&y=0.75`}`, { method: 'POST', headers, body: o.bytes ?? webp() }, env);
    return { status: res.status, json: (await res.json().catch(() => null)) as any };
  }
  async function novo(nickname: string) {
    const r = await call('POST', '/api/players', { body: { nickname } });
    expect(r.status).toBe(201);
    return r.json as { playerId: string; token: string; nickname: string };
  }
  /** Passa um dia (e o cache de 2 min) e faz um pedido qualquer: o servidor relê câmeras e fotos. */
  const amanha = async () => {
    clock += 86_400_000;
    await call('GET', '/api/health');
  };

  it('recusa o que não serve: sem conta, mapa, lugar, tipo, tamanho ou bucket', async () => {
    const a = await novo('Ana Clara');
    expect((await enviar(null)).status).toBe(401);
    expect((await enviar(a.token, { query: '?mapa=nao-existe&x=0.2&y=0.2' })).status).toBe(400);
    expect((await enviar(a.token, { query: `?mapa=${mapa.id}` })).status).toBe(400);
    expect((await enviar(a.token, { query: `?mapa=${mapa.id}&x=1.2&y=0.5` })).status).toBe(400);
    expect((await enviar(a.token, { tipo: 'image/png' })).status).toBe(415);
    // Diz que é WebP mas manda JPEG.
    expect((await enviar(a.token, { bytes: jpeg() })).status).toBe(400);
    expect((await enviar(a.token, { bytes: webp(1920, 1080) })).json.error).toContain('1280×720');
    expect((await enviar(a.token, { bytes: webp(1280, 720, ENVIO_MAX_BYTES + 1) })).status).toBe(413);
    expect(r2.objs.size).toBe(0);
    env.AVATARS = undefined;
    expect((await enviar(a.token)).status).toBe(503);
    expect((await call('GET', '/api/mapas/envios', { token: a.token })).json).toMatchObject({ open: false, submissions: [] });
    expect((await call('GET', '/api/mapas/envios')).status).toBe(401);
  });

  it('envia: fica pendente, a imagem vai para o R2 com nome neutro e é servida com cache longo', async () => {
    const a = await novo('Ana Clara');
    const r = await enviar(a.token);
    expect(r.status).toBe(201);
    expect(r.json.submission).toMatchObject({ id: '0000000000000001', map: mapa.id, mapName: mapa.nome, status: 'pendente', reason: null });
    expect(r.json.submission.photo).toBe('https://api.test/api/mapas/fotos/0000000000000001.webp');
    expect([...r2.objs.keys()]).toEqual(['mapas/0000000000000001.webp']);
    expect(codigoFoto(r.json.submission.photo)).toBe('0000000000000001');
    const j = await enviar(a.token, { bytes: jpeg(), tipo: 'image/jpeg' });
    expect(j.json.submission.photo).toBe('https://api.test/api/mapas/fotos/0000000000000002.jpg');

    const img = await app.request('https://api.test/api/mapas/fotos/0000000000000001.webp', {}, env);
    expect(img.status).toBe(200);
    expect(img.headers.get('Content-Type')).toBe('image/webp');
    expect(img.headers.get('Cache-Control')).toContain('immutable');
    expect((await app.request('https://api.test/api/mapas/fotos/00000000000000ff.webp', {}, env)).status).toBe(404);
    expect((await app.request('https://api.test/api/mapas/fotos/..%2Favatars.webp', {}, env)).status).toBe(404);

    const meus = (await call('GET', '/api/mapas/envios', { token: a.token })).json;
    expect(meus).toMatchObject({ open: true, counts: { pending: 2, approved: 0, rejected: 0 }, limits: { perDay: ENVIOS_POR_DIA, pendingMax: ENVIOS_PENDENTES_MAX, width: 1280, height: 720 } });
    expect(meus.submissions.map((s: { id: string }) => s.id)).toEqual(['0000000000000002', '0000000000000001']);
    // Pendente não entra no jogo.
    expect(candidataById('com-0000000000000001')).toBeUndefined();
    // Os envios de um não aparecem para o outro.
    const b = await novo('Beto Vlr');
    expect((await call('GET', '/api/mapas/envios', { token: b.token })).json.submissions).toEqual([]);
  });

  it('limites: 5 por dia e no máximo 10 esperando análise', async () => {
    const a = await novo('Ana Clara');
    for (let i = 0; i < ENVIOS_POR_DIA; i++) expect((await enviar(a.token)).status).toBe(201);
    const r = await enviar(a.token);
    expect(r.status).toBe(429);
    expect(r.json.error).toContain('hoje');
    clock += 86_400_000;
    for (let i = 0; i < ENVIOS_PENDENTES_MAX - ENVIOS_POR_DIA; i++) expect((await enviar(a.token)).status).toBe(201);
    clock += 86_400_000;
    const cheio = await enviar(a.token);
    expect(cheio.status).toBe(429);
    expect(cheio.json.error).toContain('esperando análise');
    expect(r2.objs.size).toBe(ENVIOS_PENDENTES_MAX);
  });

  it('só o dono vê a fila; aprovar grava a câmera (corrigida) e a foto entra no jogo no dia seguinte, com o crédito', async () => {
    const a = await novo('Ana Clara');
    const dono = await novo('OPALATV');
    await enviar(a.token);
    expect((await call('GET', '/api/admin/envios')).status).toBe(401);
    expect((await call('GET', '/api/admin/envios', { token: a.token })).status).toBe(403);
    expect((await call('POST', '/api/admin/envios', { token: a.token, body: { id: '0000000000000001', acao: 'aprovar' } })).status).toBe(403);
    const fila = (await call('GET', '/api/admin/envios', { token: dono.token })).json;
    expect(fila).toMatchObject({ status: 'pendente', pending: 1 });
    expect(fila.submissions[0]).toMatchObject({ id: '0000000000000001', nickname: 'Ana Clara', x: 0.25, y: 0.75, photoId: 'com-0000000000000001' });

    expect((await call('POST', '/api/admin/envios', { token: dono.token, body: { id: 'x', acao: 'aprovar' } })).status).toBe(400);
    expect((await call('POST', '/api/admin/envios', { token: dono.token, body: { id: '00000000000000aa', acao: 'aprovar' } })).status).toBe(404);
    expect((await call('POST', '/api/admin/envios', { token: dono.token, body: { id: '0000000000000001', acao: 'apagar' } })).status).toBe(400);
    expect((await call('POST', '/api/admin/envios', { token: dono.token, body: { id: '0000000000000001', acao: 'aprovar', x: 2, y: 0 } })).status).toBe(400);
    const ok = await call('POST', '/api/admin/envios', { token: dono.token, body: { id: '0000000000000001', acao: 'aprovar', x: 0.4, y: 0.6 } });
    expect(ok.json.submission).toMatchObject({ status: 'aprovada', x: 0.4, y: 0.6 });
    expect((await call('POST', '/api/admin/envios', { token: dono.token, body: { id: '0000000000000001', acao: 'recusar' } })).status).toBe(409);
    expect((await call('GET', '/api/admin/envios?status=aprovada', { token: dono.token })).json.submissions).toHaveLength(1);
    expect((await call('GET', '/api/admin/envios?status=qualquer', { token: dono.token })).status).toBe(400);
    expect((await call('GET', '/api/mapas/envios', { token: a.token })).json.counts).toEqual({ pending: 0, approved: 1, rejected: 0 });

    // Já é uma foto nova, com a câmera marcada; hoje ainda não está no sorteio.
    const id = 'com-0000000000000001';
    expect(candidataById(id)).toMatchObject({ mapa: mapa.id, autor: 'Ana Clara' });
    expect(camerasAte(historicoCameras(), Infinity).get(id)).toEqual({ x: 0.4, y: 0.6 });
    expect(dadosMapas.fotos.some((f) => f.id === id)).toBe(false);
    // Aparece nas ferramentas do dono (câmeras e detalhes), como as outras fotos novas.
    const cams = (await call('GET', '/api/admin/cameras', { token: dono.token })).json.fotos.find((f: { id: string }) => f.id === id);
    expect(cams).toMatchObject({ nova: true, camera: { x: 0.4, y: 0.6 }, valendo: false });
    expect((await call('GET', '/api/admin/detalhes', { token: dono.token })).json.fotos.some((f: { id: string }) => f.id === id)).toBe(true);

    await amanha();
    const noJogo = dadosMapas.fotos.find((f) => f.id === id)!;
    expect(noJogo).toMatchObject({ mapa: mapa.id, x: 0.4, y: 0.6, camera: true, autor: 'Ana Clara', foto: 'https://api.test/api/mapas/fotos/0000000000000001.webp' });
    expect(fotoById(id)).toBe(noJogo);
    expect(revelar(noJogo, [0.4, 0.6])).toMatchObject({ pontos: 1000, autor: 'Ana Clara' });
    expect(revelar(dadosMapas.fotos[0], [0.5, 0.5]).autor).toBeUndefined();
    // O solo consegue evitar a foto pelas "vistas" do navegador.
    expect(lerVistas(['0000000000000001'])).toEqual([id]);
    // A imagem aprovada continua no bucket.
    expect(r2.objs.has('mapas/0000000000000001.webp')).toBe(true);
  });

  it('recusar apaga a imagem e mostra o motivo ao jogador; a foto não entra no jogo', async () => {
    const a = await novo('Ana Clara');
    const dono = await novo('OPALATV');
    await enviar(a.token);
    const r = await call('POST', '/api/admin/envios', { token: dono.token, body: { id: '0000000000000001', acao: 'recusar', motivo: '  Tem o HUD na frente.  ' } });
    expect(r.json.submission).toMatchObject({ status: 'recusada', reason: 'Tem o HUD na frente.' });
    expect(r2.objs.size).toBe(0);
    expect((await call('GET', '/api/mapas/envios', { token: a.token })).json.submissions[0]).toMatchObject({ status: 'recusada', reason: 'Tem o HUD na frente.' });
    await amanha();
    expect(candidataById('com-0000000000000001')).toBeUndefined();
    expect(candidatasMapas.some((c) => c.id.startsWith('com-'))).toBe(false);
    expect((await call('GET', '/api/admin/envios', { token: dono.token })).json.pending).toBe(0);
  });

  it('outra instância do servidor carrega as aprovadas pelo retrato (1 linha), e uma nova aprovação o atualiza', async () => {
    const a = await novo('Ana Clara');
    const dono = await novo('OPALATV');
    await enviar(a.token);
    await enviar(a.token);
    await call('POST', '/api/admin/envios', { token: dono.token, body: { id: '0000000000000001', acao: 'aprovar' } });
    const snap = () => db.raw.prepare("SELECT versao, dados FROM map_snapshot WHERE k = 'comunidade'").get() as { versao: number; dados: string } | undefined;
    expect(JSON.parse(snap()!.dados)).toEqual([['0000000000000001', mapa.id, 'https://api.test/api/mapas/fotos/0000000000000001.webp', 'Ana Clara']]);
    const v1 = snap()!.versao;
    // "Outro isolate": sem nada na memória, lê o retrato.
    zerarCacheComunidade();
    await sincronizarComunidade(db.db, clock);
    expect(fotosDaComunidade().map((c) => c.id)).toEqual(['com-0000000000000001']);
    // Sem mudança, a lista é a mesma (nada é refeito).
    const antes = fotosDaComunidade();
    await sincronizarComunidade(db.db, clock + 10 * 60_000);
    expect(fotosDaComunidade()).toBe(antes);
    clock += 1000;
    await call('POST', '/api/admin/envios', { token: dono.token, body: { id: '0000000000000002', acao: 'aprovar' } });
    expect(snap()!.versao).toBeGreaterThan(v1);
    expect(fotosDaComunidade().map((c) => c.id)).toEqual(['com-0000000000000001', 'com-0000000000000002']);
    // Sem a câmera que o dono mandou, vale a do jogador.
    expect(camerasAte(historicoCameras(), Infinity).get('com-0000000000000002')).toEqual({ x: 0.25, y: 0.75 });
  });
});
