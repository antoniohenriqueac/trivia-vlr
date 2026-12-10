import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { zerarCacheCameras } from '../src/core/cameras';
import { ultimosDetalhes, zerarCacheDescartes } from '../src/core/detalhes';
import { candidatasMapas, dadosMapas, fotoById, fotosNoDia, mapasLivre } from '../src/core/mapas';
import { loadCalendar } from '../src/core/calendar';
import { createTestDb } from './d1-sqlite';

/**
 * Detalhes das fotos (#/detalhes): só o dono marca; fica só no histórico do D1 e o jogo ainda não usa.
 * As fotos novas (candidatas) aparecem na ferramenta, mas não entram em nenhum sorteio.
 */

let clock = new Date('2026-12-05T18:00:00Z');
let env: { DB: ReturnType<typeof createTestDb>['db']; EXTRA_ORIGINS: string };
let ipSeq = 0;
const app = createApp({ now: () => clock });

beforeEach(() => {
  clock = new Date('2026-12-05T18:00:00Z');
  env = { DB: createTestDb().db, EXTRA_ORIGINS: '' };
  zerarCacheCameras();
  zerarCacheDescartes();
});

async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': `10.8.${++ipSeq % 250}.1` };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await app.request(path, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, env);
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
const newPlayer = async (nickname: string) => (await call('POST', '/api/players', { body: { nickname } })).json.token as string;
const marcar = (token: string, body: Record<string, unknown>) => call('POST', '/api/admin/detalhes', { token, body });
const tick = () => (clock = new Date(clock.getTime() + 1000));

describe('detalhes das fotos do modo Mapas', () => {
  it('só o dono vê e marca', async () => {
    const outro = await newPlayer('Fulano');
    const id = dadosMapas.fotos[0].id;
    expect((await call('GET', '/api/admin/detalhes')).status).toBe(401);
    expect((await call('GET', '/api/admin/detalhes', { token: outro })).status).toBe(403);
    expect((await marcar(outro, { id, estado: 'ok', fx: 0.5, fy: 0.5, x: 0.5, y: 0.5 })).status).toBe(403);
    const dono = await newPlayer('OPALATV');
    const r = await call('GET', '/api/admin/detalhes', { token: dono });
    expect(r.status).toBe(200);
    expect(r.json.fotos).toHaveLength(dadosMapas.fotos.length + candidatasMapas.length);
    expect(r.json.fotos[0]).toMatchObject({ id, nova: false, camera: null, detalhes: [] });
    expect(r.json.fotos[0].callout).toEqual({ x: dadosMapas.fotos[0].x, y: dadosMapas.fotos[0].y });
  });

  it('valida foto, slot, estado e posições', async () => {
    const dono = await newPlayer('OPALATV');
    const id = dadosMapas.fotos[0].id;
    const ok = { estado: 'ok', fx: 0.5, fy: 0.5, x: 0.5, y: 0.5 };
    expect((await marcar(dono, { id: 'nao-existe', ...ok })).status).toBe(404);
    expect((await marcar(dono, { id, slot: 500, ...ok })).status).toBe(400);
    expect((await marcar(dono, { id, slot: 37, ...ok })).status).toBe(200); // quantos detalhes quiser por foto
    expect((await marcar(dono, { id, slot: 0.5, ...ok })).status).toBe(400);
    expect((await marcar(dono, { id, estado: 'talvez' })).status).toBe(400);
    expect((await marcar(dono, { id, ...ok, fx: 1.2 })).status).toBe(400);
    expect((await marcar(dono, { id, estado: 'ok', fx: 0.5, fy: 0.5 })).status).toBe(400);
    expect((await marcar(dono, { id, estado: 'descartada' })).status).toBe(400); // só foto nova
  });

  it('guarda a última marcação de cada slot; apagar volta a pendente', async () => {
    const dono = await newPlayer('OPALATV');
    const f = dadosMapas.fotos[2];
    const ler = async () => (await call('GET', '/api/admin/detalhes', { token: dono })).json.fotos.find((x: any) => x.id === f.id);
    expect((await marcar(dono, { id: f.id, estado: 'ok', fx: 0.31234, fy: 0.4, x: 0.1, y: 0.2 })).status).toBe(200);
    tick();
    await marcar(dono, { id: f.id, slot: 1, estado: 'ok', fx: 0.8, fy: 0.7, x: 0.6, y: 0.5 });
    tick();
    await marcar(dono, { id: f.id, estado: 'ok', fx: 0.3, fy: 0.4, x: 0.15, y: 0.25 });
    expect((await ler()).detalhes).toEqual([
      { slot: 0, estado: 'ok', fx: 0.3, fy: 0.4, x: 0.15, y: 0.25 },
      { slot: 1, estado: 'ok', fx: 0.8, fy: 0.7, x: 0.6, y: 0.5 },
    ]);
    tick();
    await marcar(dono, { id: f.id, slot: 1, estado: 'apagada' });
    tick();
    await marcar(dono, { id: f.id, estado: 'sem' });
    expect((await ler()).detalhes).toEqual([{ slot: 0, estado: 'sem', fx: null, fy: null, x: null, y: null }]);
  });

  it('o jogo não muda: marcar detalhe não mexe na posição da foto', async () => {
    const dono = await newPlayer('OPALATV');
    const f = dadosMapas.fotos[5];
    const antes = { x: f.x, y: f.y };
    await marcar(dono, { id: f.id, estado: 'ok', fx: 0.5, fy: 0.5, x: 0.9, y: 0.9 });
    clock = new Date('2026-12-08T12:00:00Z');
    await call('GET', '/api/health');
    expect(fotoById(f.id)).toMatchObject(antes);
  });

  it('fotos novas: aparecem na ferramenta, aceitam câmera e descarte', async () => {
    expect(candidatasMapas.length).toBeGreaterThan(0);
    const ids = new Set(dadosMapas.fotos.map((x) => x.id));
    for (const c of candidatasMapas) expect(ids.has(c.id), c.id).toBe(false);
    const dono = await newPlayer('OPALATV');
    const nova = candidatasMapas[0];
    expect((await call('POST', '/api/admin/cameras', { token: dono, body: { id: nova.id, x: 0.4, y: 0.6 } })).status).toBe(200);
    expect((await marcar(dono, { id: nova.id, estado: 'descartada' })).status).toBe(200);
    const r = await call('GET', '/api/admin/detalhes', { token: dono });
    expect(r.json.fotos.find((x: any) => x.id === nova.id)).toMatchObject({ nova: true, callout: null, camera: { x: 0.4, y: 0.6 }, detalhes: [{ slot: 0, estado: 'descartada' }] });
    // Marcar câmeras também lista as fotos novas (sem callout), menos as descartadas.
    const cams = (await call('GET', '/api/admin/cameras', { token: dono })).json.fotos;
    expect(cams.filter((x: any) => x.nova)).toHaveLength(candidatasMapas.length - 1);
    expect(cams.find((x: any) => x.id === candidatasMapas[1].id)).toMatchObject({ nova: true, callout: null, camera: null, valendo: false });
    expect(cams.some((x: any) => x.id === nova.id)).toBe(false);
    // A câmera de uma foto nova não conta como foto do jogo marcada.
    clock = new Date('2026-12-06T12:00:00Z');
    expect((await call('GET', '/api/admin/cameras', { token: dono })).json.valendoHoje).toBe(0);
  });

  it('foto nova com câmera entra no jogo no dia seguinte; descartada sai no dia seguinte', async () => {
    const dono = await newPlayer('OPALATV');
    const nova = candidatasMapas[0];
    const noJogo = () => dadosMapas.fotos.some((f) => f.id === nova.id);
    const sorteada = async () => {
      const cal = await loadCalendar(env.DB, clock);
      for (let s = 0; s < 400; s++) if (mapasLivre(`semente-${s}`, cal, '2020-01-01', 'foto').some((l) => l.id === nova.id)) return true;
      return false;
    };
    await call('GET', '/api/health');
    expect(noJogo()).toBe(false);
    expect(fotosNoDia('2026-12-05').some((f) => f.id === nova.id)).toBe(false);

    await call('POST', '/api/admin/cameras', { token: dono, body: { id: nova.id, x: 0.4, y: 0.6 } });
    await call('GET', '/api/health');
    expect(noJogo()).toBe(false); // hoje ainda não
    expect(await sorteada()).toBe(false);

    clock = new Date('2026-12-06T12:00:00Z');
    await call('GET', '/api/health');
    expect(noJogo()).toBe(true);
    const f = fotoById(nova.id)!;
    expect(f).toMatchObject({ x: 0.4, y: 0.6, camera: true, mapa: nova.mapa, foto: nova.foto });
    // O nome mostrado é o do callout mais perto da câmera, não o título do arquivo da wiki.
    expect(dadosMapas.callouts.some((c) => c.mapa === nova.mapa && c.nome === f.nome)).toBe(true);
    expect(await sorteada()).toBe(true);
    expect(fotosNoDia('2026-12-05').some((x) => x.id === nova.id)).toBe(false); // o passado não muda
    expect(dadosMapas.fotos).toHaveLength(294 + 1);

    await marcar(dono, { id: nova.id, estado: 'descartada' });
    await call('GET', '/api/health');
    expect(noJogo()).toBe(true); // descartar também só vale amanhã
    clock = new Date('2026-12-07T12:00:00Z');
    await call('GET', '/api/health');
    expect(noJogo()).toBe(false);
    expect(dadosMapas.fotos).toHaveLength(294);
    // Uma partida antiga que guardou essa foto ainda consegue resolvê-la.
    expect(fotoById(nova.id)).toMatchObject({ x: 0.4, y: 0.6 });
  });

  it('ultimosDetalhes: a linha mais nova de cada foto + slot vence', () => {
    const l = (foto_id: string, slot: number, estado: string, at: number) => ({ foto_id, slot, estado, fx: 0.1, fy: 0.2, x: 0.3, y: 0.4, at });
    const m = ultimosDetalhes([l('a', 0, 'ok', 1), l('a', 0, 'apagada', 2), l('b', 1, 'ok', 1), l('b', 0, 'sem', 5)]);
    expect(m.has('a')).toBe(false);
    expect(m.get('b')!.map((d) => [d.slot, d.estado])).toEqual([[0, 'sem'], [1, 'ok']]);
  });
});
