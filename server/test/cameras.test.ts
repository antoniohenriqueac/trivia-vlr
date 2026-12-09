import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadCalendar } from '../src/core/calendar';
import { zerarCacheCameras } from '../src/core/cameras';
import { dadosMapas, fotoById, mapasDoDiaServer } from '../src/core/mapas';
import { MIN_FOTOS_CAMERA_DIARIO } from '../../src/game/mapas';
import { createTestDb } from './d1-sqlite';

/**
 * Câmeras do modo Mapas: só o dono marca (#/cameras); a marcação vale a partir do dia seguinte,
 * então a diária de hoje nunca muda no meio do dia. Com o mínimo marcado, o diário só sorteia fotos marcadas.
 */

let clock = new Date('2026-12-05T18:00:00Z'); // 15h de Brasília
let env: { DB: ReturnType<typeof createTestDb>['db']; EXTRA_ORIGINS: string };
let ipSeq = 0;
const app = createApp({ now: () => clock });

beforeEach(() => {
  clock = new Date('2026-12-05T18:00:00Z');
  env = { DB: createTestDb().db, EXTRA_ORIGINS: '' };
  zerarCacheCameras();
});

async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': `10.9.${++ipSeq % 250}.1` };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await app.request(path, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, env);
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
const newPlayer = async (nickname: string) => (await call('POST', '/api/players', { body: { nickname } })).json.token as string;
const marcar = (token: string, id: string, x: number | null, y: number | null = null) => call('POST', '/api/admin/cameras', { token, body: { id, x, y } });

describe('câmeras do modo Mapas', () => {
  it('só o dono vê e marca', async () => {
    const outro = await newPlayer('Fulano');
    expect((await call('GET', '/api/admin/cameras')).status).toBe(401);
    expect((await call('GET', '/api/admin/cameras', { token: outro })).status).toBe(403);
    expect((await marcar(outro, dadosMapas.fotos[0].id, 0.5, 0.5)).status).toBe(403);
    const dono = await newPlayer('OPALATV');
    const r = await call('GET', '/api/admin/cameras', { token: dono });
    expect(r.status).toBe(200);
    expect(r.json.fotos.filter((f: any) => !f.nova)).toHaveLength(dadosMapas.fotos.length);
    expect(r.json.fotos[0]).toMatchObject({ camera: null, valendo: false });
  });

  it('valida a posição e a foto', async () => {
    const dono = await newPlayer('OPALATV');
    const id = dadosMapas.fotos[0].id;
    expect((await marcar(dono, 'nao-existe', 0.5, 0.5)).status).toBe(404);
    expect((await marcar(dono, id, 1.5, 0.5)).status).toBe(400);
    expect((await call('POST', '/api/admin/cameras', { token: dono, body: { id, x: 0.2 } })).status).toBe(400);
  });

  it('marcação vale a partir de amanhã; apagar também', async () => {
    const dono = await newPlayer('OPALATV');
    const f = dadosMapas.fotos[3];
    const callout = { x: f.x, y: f.y };
    expect((await marcar(dono, f.id, 0.11, 0.22)).status).toBe(200);
    const hoje = await call('GET', '/api/admin/cameras', { token: dono });
    expect(hoje.json.fotos[3]).toMatchObject({ camera: { x: 0.11, y: 0.22 }, valendo: false, callout });
    expect(fotoById(f.id)).toMatchObject(callout); // hoje ainda é o callout
    clock = new Date('2026-12-06T12:00:00Z');
    await call('GET', '/api/health');
    expect(fotoById(f.id)).toMatchObject({ x: 0.11, y: 0.22, camera: true });
    await marcar(dono, f.id, null);
    await call('GET', '/api/health');
    expect(fotoById(f.id)).toMatchObject({ x: 0.11, y: 0.22 }); // apagar também só vale amanhã
    clock = new Date('2026-12-07T12:00:00Z');
    await call('GET', '/api/health');
    expect(fotoById(f.id)).toMatchObject(callout);
    expect(fotoById(f.id)!.camera).toBeUndefined();
  });

  it(`diário: com ${MIN_FOTOS_CAMERA_DIARIO}+ marcadas, só sorteia marcadas — a partir de amanhã`, async () => {
    const dono = await newPlayer('OPALATV');
    const cal = await loadCalendar(env.DB, clock);
    const antes = mapasDoDiaServer('2026-12-05', cal).map((f) => f.id);
    const marcadas = dadosMapas.fotos.slice(0, MIN_FOTOS_CAMERA_DIARIO);
    for (const f of marcadas) await marcar(dono, f.id, 0.5, 0.5);
    await call('GET', '/api/health');
    expect(mapasDoDiaServer('2026-12-05', cal).map((f) => f.id)).toEqual(antes); // hoje não muda
    const ids = new Set(marcadas.map((f) => f.id));
    for (const d of ['2026-12-06', '2026-12-07', '2026-12-08']) {
      const dia = mapasDoDiaServer(d, cal);
      expect(dia.every((f) => ids.has(f.id) && f.camera && f.x === 0.5)).toBe(true);
    }
  });
});
