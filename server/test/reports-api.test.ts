import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { createTestDb } from './d1-sqlite';

/** Denúncia e revisão do competitivo: denunciar o adversário, a fila do dono, julgar e suspender. */

let clock = Date.parse('2026-12-02T18:00:00Z');
let db: ReturnType<typeof createTestDb>;
let env: any;
let ipSeq = 0;
let saidas: string[] = [];
const app = createApp({ now: () => new Date(clock) });

beforeEach(() => {
  clock = Date.parse('2026-12-02T18:00:00Z');
  db = createTestDb();
  saidas = [];
  const fila = {
    idFromName: () => 'fila',
    get: () => ({
      fetch: async (url: string, init: { body: string }) => {
        if (url.endsWith('/leave')) saidas.push(JSON.parse(init.body).playerId);
        return new Response(JSON.stringify({ status: 'waiting' }), { status: 200 });
      },
    }),
  };
  env = { DB: db.db, EXTRA_ORIGINS: '', SITE_URL: 'https://triviavlr.com.br', QUEUE: fila, ROOMS: {} };
});

async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': `10.4.0.${++ipSeq % 250}` };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await app.request(`https://api.test${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, env);
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
async function novo(nickname: string) {
  const r = await call('POST', '/api/players', { body: { nickname } });
  expect(r.status).toBe(201);
  return r.json as { playerId: string; token: string; nickname: string };
}
function partida(id: string, a: string, b: string) {
  db.raw.prepare("INSERT INTO ranked_matches (match_id, week, player_a, player_b, winner, delta_a, delta_b, points_a, points_b, created_at) VALUES (?, '2026-11-30', ?, ?, ?, 10, -10, 25, -10, ?)").run(id, a, b, a, clock);
  for (const p of [a, b]) db.raw.prepare('INSERT OR IGNORE INTO ranked_players (player_id, updated_at) VALUES (?, 1)').run(p);
}

describe('denúncia e revisão', () => {
  it('só quem jogou a partida denuncia, uma vez, com motivo válido', async () => {
    const a = await novo('Ana Clara');
    const b = await novo('Beto Vlr');
    const c = await novo('Caio Fora');
    partida('m1', a.playerId, b.playerId);
    expect((await call('POST', '/api/ranked/report', { body: { matchId: 'm1', reason: 'trapaca' } })).status).toBe(401);
    expect((await call('POST', '/api/ranked/report', { token: c.token, body: { matchId: 'm1', reason: 'trapaca' } })).status).toBe(404);
    expect((await call('POST', '/api/ranked/report', { token: a.token, body: { matchId: 'nada', reason: 'trapaca' } })).status).toBe(404);
    expect((await call('POST', '/api/ranked/report', { token: a.token, body: { matchId: 'm1', reason: 'xingou' } })).status).toBe(400);
    // "Outro" pede uma explicação.
    expect((await call('POST', '/api/ranked/report', { token: a.token, body: { matchId: 'm1', reason: 'outro', note: '   ' } })).status).toBe(400);
    expect((await call('GET', '/api/ranked/match/m1', { token: a.token })).json.reported).toBe(false);
    expect((await call('POST', '/api/ranked/report', { token: a.token, body: { matchId: 'm1', reason: 'trapaca', note: '  acertou tudo   em 1 s ' + 'x'.repeat(400) } })).json).toEqual({ ok: true });
    expect((await call('POST', '/api/ranked/report', { token: a.token, body: { matchId: 'm1', reason: 'abandono' } })).status).toBe(409);
    expect((await call('GET', '/api/ranked/match/m1', { token: a.token })).json.reported).toBe(true);
    // O outro lado também pode denunciar a mesma partida.
    expect((await call('GET', '/api/ranked/match/m1', { token: b.token })).json.reported).toBe(false);
    expect((await call('POST', '/api/ranked/report', { token: b.token, body: { matchId: 'm1', reason: 'ofensa' } })).status).toBe(200);
    const linhas = db.raw.prepare('SELECT reporter_id, reported_id, reason, note, status FROM ranked_reports ORDER BY id').all() as any[];
    expect(linhas.map((l) => [l.reporter_id, l.reported_id, l.reason, l.status])).toEqual([
      [a.playerId, b.playerId, 'trapaca', 'aberta'],
      [b.playerId, a.playerId, 'ofensa', 'aberta'],
    ]);
    expect(linhas[0].note.startsWith('acertou tudo em 1 s x')).toBe(true);
    expect(linhas[0].note.length).toBe(300);
  });

  it('só o dono vê a fila; julgar tira da fila e suspender barra a fila do competitivo', async () => {
    const dono = await novo('OPALATV');
    const a = await novo('Ana Clara');
    const b = await novo('Beto Vlr');
    partida('m1', a.playerId, b.playerId);
    partida('m2', b.playerId, a.playerId);
    await call('POST', '/api/ranked/report', { token: a.token, body: { matchId: 'm1', reason: 'trapaca', note: 'muito rápido' } });
    clock += 60_000;
    await call('POST', '/api/ranked/report', { token: a.token, body: { matchId: 'm2', reason: 'abandono' } });

    expect((await call('GET', '/api/admin/reports')).status).toBe(401);
    expect((await call('GET', '/api/admin/reports', { token: a.token })).status).toBe(403);
    expect((await call('POST', '/api/admin/reports', { token: a.token, body: { id: 1, status: 'improcedente' } })).status).toBe(403);
    expect((await call('GET', '/api/admin/reports/1', { token: a.token })).status).toBe(403);

    const fila = (await call('GET', '/api/admin/reports', { token: dono.token })).json;
    expect(fila.open).toBe(2);
    expect(fila.reports.map((r: any) => [r.id, r.reporter, r.reported, r.reason, r.note, r.status, r.reportedTotal, r.reportedUpheld, r.suspendedUntil])).toEqual([
      [1, 'Ana Clara', 'Beto Vlr', 'trapaca', 'muito rápido', 'aberta', 2, 0, null],
      [2, 'Ana Clara', 'Beto Vlr', 'abandono', null, 'aberta', 2, 0, null],
    ]);
    const uma = (await call('GET', '/api/admin/reports/1', { token: dono.token })).json;
    expect(uma.report.id).toBe(1);
    // A partida vem do ponto de vista de quem denunciou.
    expect([uma.match.matchId, uma.match.opponent, uma.match.outcome]).toEqual(['m1', 'Beto Vlr', 'win']);
    expect((await call('GET', '/api/admin/reports/99', { token: dono.token })).status).toBe(404);

    expect((await call('POST', '/api/admin/reports', { token: dono.token, body: { id: 1, status: 'talvez' } })).status).toBe(400);
    expect((await call('POST', '/api/admin/reports', { token: dono.token, body: { id: 1, status: 'procedente', suspendDays: 3 } })).status).toBe(400);
    expect((await call('POST', '/api/admin/reports', { token: dono.token, body: { id: 2, status: 'improcedente' } })).json.report.status).toBe('improcedente');
    // Antes da suspensão o denunciado entra na fila normalmente.
    expect((await call('POST', '/api/ranked/queue', { token: b.token, body: {} })).status).toBe(200);
    const j = (await call('POST', '/api/admin/reports', { token: dono.token, body: { id: 1, status: 'procedente', suspendDays: 7 } })).json;
    expect([j.report.status, j.report.suspendedUntil, j.report.reportedUpheld]).toEqual(['procedente', clock + 7 * 86_400_000, 1]);
    expect(saidas).toEqual([b.playerId]);

    const depois = (await call('GET', '/api/admin/reports', { token: dono.token })).json;
    expect([depois.open, depois.reports.length]).toEqual([0, 0]);
    expect((await call('GET', '/api/admin/reports?done=1', { token: dono.token })).json.reports.map((r: any) => r.id).sort()).toEqual([1, 2]);

    const barrado = await call('POST', '/api/ranked/queue', { token: b.token, body: {} });
    expect(barrado.status).toBe(403);
    expect(barrado.json.suspendedUntil).toBe(clock + 7 * 86_400_000);
    expect(barrado.json.error).toMatch(/suspenso do competitivo até 09\/12 às 15:01/);
    expect((await call('GET', '/api/ranked/me', { token: b.token })).json.suspendedUntil).toBe(clock + 7 * 86_400_000);
    expect((await call('GET', '/api/ranked/me', { token: a.token })).json.suspendedUntil).toBeNull();
    // Quem denunciou segue jogando; e a suspensão acaba sozinha.
    expect((await call('POST', '/api/ranked/queue', { token: a.token, body: {} })).status).toBe(200);
    clock += 7 * 86_400_000 + 1;
    expect((await call('POST', '/api/ranked/queue', { token: b.token, body: {} })).status).toBe(200);
  });

  it('o dono pode tirar a suspensão e reabrir a denúncia', async () => {
    const dono = await novo('OPALATV');
    const a = await novo('Ana Clara');
    const b = await novo('Beto Vlr');
    partida('m1', a.playerId, b.playerId);
    await call('POST', '/api/ranked/report', { token: a.token, body: { matchId: 'm1', reason: 'trapaca' } });
    await call('POST', '/api/admin/reports', { token: dono.token, body: { id: 1, status: 'procedente', suspendDays: 30 } });
    expect((await call('POST', '/api/ranked/queue', { token: b.token, body: {} })).status).toBe(403);
    const r = (await call('POST', '/api/admin/reports', { token: dono.token, body: { id: 1, status: 'aberta', suspendDays: 0 } })).json;
    expect([r.report.status, r.report.suspendedUntil, r.report.resolvedAt]).toEqual(['aberta', null, null]);
    expect((await call('POST', '/api/ranked/queue', { token: b.token, body: {} })).status).toBe(200);
    expect((await call('GET', '/api/admin/reports', { token: dono.token })).json.open).toBe(1);
  });
});
