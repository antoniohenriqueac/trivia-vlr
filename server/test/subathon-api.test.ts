import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { routeWebSocket } from '../src/index';
import { serverCategories, serverPromptById } from '../src/catalog';
import { createTestDb } from './d1-sqlite';
import { fakeSubathons } from './subathon-fakes';
import { recordingDb } from './stream-fakes';

let clock = Date.parse('2026-12-05T18:00:00Z');
const now = () => clock;
const app = createApp({ now: () => new Date(clock) });
let db: ReturnType<typeof createTestDb>;
let rec: ReturnType<typeof recordingDb>;
let subs: ReturnType<typeof fakeSubathons>;
let env: any;
let ipSeq = 0;

beforeEach(() => {
  clock = Date.parse('2026-12-05T18:00:00Z');
  db = createTestDb();
  rec = recordingDb(db.db);
  subs = fakeSubathons(now);
  env = { DB: rec.db, EXTRA_ORIGINS: '', SUBATHONS: subs.ns };
});

async function call(method: string, path: string, opts: { token?: string; body?: unknown; ip?: string } = {}) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': opts.ip ?? `10.3.0.${++ipSeq % 250}` };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await app.request(path, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, env);
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}

async function newPlayer(nickname: string) {
  const r = await call('POST', '/api/players', { body: { nickname } });
  expect(r.status).toBe(201);
  return r.json as { playerId: string; token: string; nickname: string };
}

describe('rotas do modo subathon', () => {
  it('criar exige conta; ingresso do host e chave do overlay vêm só no corpo', async () => {
    expect((await call('POST', '/api/subathon/rooms', { body: { channel: 'meucanal' } })).status).toBe(401);
    const a = await newPlayer('Streamer Sub');
    expect((await call('POST', '/api/subathon/rooms', { token: a.token, body: { channel: 'x' } })).status).toBe(400);
    const r = await call('POST', '/api/subathon/rooms', { token: a.token, body: { channel: '#MeuCanal', roundMs: 20_000, prefix: '!v', categories: ['agentes'] } });
    expect(r.status).toBe(201);
    expect(r.json).toEqual({
      code: expect.stringMatching(/^[A-HJKMNP-Z2-9]{6}$/),
      settings: expect.objectContaining({ channel: 'meucanal', roundMs: 20_000, prefix: '!v', categories: ['agentes'] }),
      hostTicket: expect.any(String),
      feederKey: expect.any(String),
      pool: expect.any(Number),
    });
    const info = await call('GET', `/api/subathon/rooms/${r.json.code.toLowerCase()}`);
    expect(info.json).toEqual(expect.objectContaining({ code: r.json.code, channel: 'meucanal', phase: 'idle', feederOnline: false }));
    expect(JSON.stringify(info.json)).not.toContain(r.json.feederKey);
  });

  it('criação tem rate limit por IP (5 por hora)', async () => {
    const a = await newPlayer('Muitos Subs');
    for (let i = 0; i < 5; i++) expect((await call('POST', '/api/subathon/rooms', { token: a.token, body: { channel: 'canal' }, ip: '9.9.9.9' })).status).toBe(201);
    expect((await call('POST', '/api/subathon/rooms', { token: a.token, body: { channel: 'canal' }, ip: '9.9.9.9' })).status).toBe(429);
  });

  it('só o dono pega ingresso de host; overlay precisa da chave; sala inexistente = 404', async () => {
    const a = await newPlayer('Dono Sub');
    const b = await newPlayer('Intruso Sub');
    const { json: created } = await call('POST', '/api/subathon/rooms', { token: a.token, body: { channel: 'canal' } });
    const base = `/api/subathon/rooms/${created.code}`;
    expect((await call('POST', `${base}/host`)).status).toBe(401);
    expect((await call('POST', `${base}/host`, { token: b.token })).status).toBe(403);
    expect((await call('POST', `${base}/host`, { token: a.token })).status).toBe(200);
    expect((await call('POST', `${base}/feeder`, { body: {} })).status).toBe(403);
    expect((await call('POST', `${base}/feeder`, { body: { key: 'errada' } })).status).toBe(403);
    const f = await call('POST', `${base}/feeder`, { body: { key: created.feederKey } });
    expect(f.status).toBe(201);
    expect(f.json.ticket.startsWith('f.')).toBe(true);
    expect((await call('GET', '/api/subathon/rooms/ZZZZZZ')).status).toBe(404);
    expect((await call('GET', '/api/subathon/rooms/abc')).status).toBe(404);
  });

  it('banco por categoria (sem as diárias do horizonte) e minutos que dura', async () => {
    const r = await call('GET', '/api/subathon/pool?roundMs=45000');
    expect(r.status).toBe(200);
    expect(r.json.roundMs).toBe(45_000);
    expect(r.json.categories.map((c: { id: string }) => c.id)).toEqual(serverCategories.map((c) => c.id));
    for (const c of r.json.categories) expect(c.available).toBeLessThanOrEqual(serverCategories.find((x) => x.id === c.id)!.prompts.length);
    expect(r.json.total).toBeGreaterThan(0);
    expect(r.json.minutes).toBeGreaterThan(0);
    // Nada de gabarito nem enunciado.
    expect(JSON.stringify(r.json)).not.toMatch(/question|answers/);
  });

  it('sem o binding SUBATHONS: 503 e o resto no ar', async () => {
    env = { DB: db.db, EXTRA_ORIGINS: '' };
    expect((await call('GET', '/api/subathon/pool')).status).toBe(503);
    expect((await call('GET', '/api/leaderboard')).status).toBe(200);
  });

  it('WebSocket: rota /api/subathon com checagem de origem, upgrade e binding', async () => {
    const req = (path: string, headers: Record<string, string>) => new Request(`https://api.test${path}`, { headers });
    expect((await routeWebSocket(req('/api/subathon/rooms/ABC234/ws', { Upgrade: 'websocket', Origin: 'https://malicioso.com' }), env))!.status).toBe(403);
    expect((await routeWebSocket(req('/api/subathon/rooms/ABC234/ws', { Origin: 'https://triviavlr.com.br' }), env))!.status).toBe(426);
    expect((await routeWebSocket(req('/api/subathon/rooms/ABC234/ws', { Upgrade: 'websocket' }), { ...env, SUBATHONS: undefined }))!.status).toBe(503);
    const seen: string[] = [];
    const spy = { idFromName: (n: string) => (seen.push(n), n), get: () => ({ fetch: async () => new Response('ok') }) };
    await routeWebSocket(req('/api/subathon/rooms/abc234/ws', { Upgrade: 'websocket', Origin: 'https://triviavlr.com.br' }), { ...env, SUBATHONS: spy });
    expect(seen).toEqual(['ABC234']);
  });

  it('isolamento: um subathon inteiro não escreve em nenhuma tabela de ranking (results, live_results, trivia_answers, stream_*)', async () => {
    const a = await newPlayer('Sub Completo');
    const { json: created } = await call('POST', '/api/subathon/rooms', { token: a.token, body: { channel: 'canal' } });
    const room = subs.room(created.code);
    const host = (await room.connect(created.hostTicket))!;
    const f = await call('POST', `/api/subathon/rooms/${created.code}/feeder`, { body: { key: created.feederKey } });
    const feeder = (await room.connect(f.json.ticket))!;
    rec.sql.length = 0;
    await room.send(host, { t: 'start' });
    for (let q = 0; q < 6; q++) {
      const r = room.stored!.round!;
      const p = serverPromptById.get(r.promptId)!;
      clock = r.end + 500;
      await room.send(feeder, { t: 'batch', round: r.id, votes: [['1', 'Ana', p.answers[0].name, r.start + 10], ['2', 'Beto', 'chute', r.start + 20]] });
      room.ping(feeder);
      clock = room.stored!.round!.revealUntil!;
      await room.runAlarm();
    }
    expect(room.stored!.questions).toBe(6);
    expect(room.board!['1'].h).toBe(6);
    // O D1 só é lido (calendário das diárias); nenhuma escrita.
    expect(rec.sql.filter((q) => /^\s*(INSERT|UPDATE|DELETE|REPLACE)/i.test(q))).toEqual([]);
    for (const t of ['results', 'live_results', 'trivia_answers', 'stream_sessions', 'stream_rounds']) {
      expect(db.raw.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get()).toEqual({ n: 0 });
    }
    expect((await call('GET', '/api/leaderboard?mode=all&period=all')).json.entries).toEqual([]);
    expect((await call('GET', '/api/leaderboard/1x1?period=all')).json.entries).toEqual([]);
    expect(JSON.stringify((await call('GET', '/api/stats/public', { token: (await newPlayer('OPALATV')).token })).json)).not.toMatch(/subathon/);
  });
});
