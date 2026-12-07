import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { routeWebSocket } from '../src/index';
import { serverCategories, serverPromptById } from '../src/catalog';
import { START_DELAY_MS } from '../src/vs/engine';
import { createTestDb } from './d1-sqlite';
import { fakeVsRooms } from './vs-fakes';
import { recordingDb } from './stream-fakes';

let clock = Date.parse('2026-12-05T18:00:00Z');
const now = () => clock;
const app = createApp({ now: () => new Date(clock) });
let db: ReturnType<typeof createTestDb>;
let rec: ReturnType<typeof recordingDb>;
let subs: ReturnType<typeof fakeVsRooms>;
let env: any;
let ipSeq = 0;

beforeEach(() => {
  clock = Date.parse('2026-12-05T18:00:00Z');
  db = createTestDb();
  rec = recordingDb(db.db);
  subs = fakeVsRooms(now);
  env = { DB: rec.db, EXTRA_ORIGINS: '', VSROOMS: subs.ns };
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

describe('rotas do x1 streamer vs chat', () => {
  it('criar exige conta; ingresso do host e chave do overlay vêm só no corpo', async () => {
    expect((await call('POST', '/api/vs/rooms', { body: { channel: 'meucanal' } })).status).toBe(401);
    const a = await newPlayer('Streamer Vs');
    expect((await call('POST', '/api/vs/rooms', { token: a.token, body: { channel: 'x' } })).status).toBe(400);
    expect((await call('POST', '/api/vs/rooms', { token: a.token, body: { channel: 'canal', rounds: 99 } })).status).toBe(400);
    const r = await call('POST', '/api/vs/rooms', { token: a.token, body: { channel: '#MeuCanal', roundMs: 60_000, rounds: 7, prefix: '!v', categories: ['agentes'], chatRule: 'best' } });
    expect(r.status).toBe(201);
    expect(r.json).toEqual({
      code: expect.stringMatching(/^[A-HJKMNP-Z2-9]{6}$/),
      settings: expect.objectContaining({ channel: 'meucanal', roundMs: 60_000, rounds: 7, prefix: '!v', categories: ['agentes'], chatRule: 'best' }),
      hostTicket: expect.any(String),
      feederKey: expect.any(String),
      pool: expect.any(Number),
    });
    const info = await call('GET', `/api/vs/rooms/${r.json.code.toLowerCase()}`);
    expect(info.json).toEqual(expect.objectContaining({ code: r.json.code, channel: 'meucanal', phase: 'idle', feederOnline: false, rounds: 7 }));
    expect(JSON.stringify(info.json)).not.toContain(r.json.feederKey);
  });

  it('só o dono pega ingresso de host; overlay precisa da chave; sala inexistente = 404', async () => {
    const a = await newPlayer('Dono Vs');
    const b = await newPlayer('Intruso Vs');
    const { json: created } = await call('POST', '/api/vs/rooms', { token: a.token, body: { channel: 'canal' } });
    const base = `/api/vs/rooms/${created.code}`;
    expect((await call('POST', `${base}/host`)).status).toBe(401);
    expect((await call('POST', `${base}/host`, { token: b.token })).status).toBe(403);
    expect((await call('POST', `${base}/host`, { token: a.token })).status).toBe(200);
    expect((await call('POST', `${base}/feeder`, { body: {} })).status).toBe(403);
    expect((await call('POST', `${base}/feeder`, { body: { key: 'errada' } })).status).toBe(403);
    expect((await call('POST', `${base}/feeder`, { body: { key: created.feederKey } })).status).toBe(201);
    expect((await call('GET', '/api/vs/rooms/ZZZZZZ')).status).toBe(404);
  });

  it('banco por categoria e opções, sem gabarito', async () => {
    const r = await call('GET', '/api/vs/pool');
    expect(r.status).toBe(200);
    expect(r.json.categories.map((c: { id: string }) => c.id)).toEqual(serverCategories.map((c) => c.id));
    expect(r.json.roundsChoices).toEqual([3, 5, 7, 10]);
    expect(JSON.stringify(r.json)).not.toMatch(/question|answers/);
  });

  it('criação tem rate limit por IP', async () => {
    const a = await newPlayer('Muitos Vs');
    for (let i = 0; i < 10; i++) expect((await call('POST', '/api/vs/rooms', { token: a.token, body: { channel: 'canal' }, ip: '9.9.9.8' })).status).toBe(201);
    expect((await call('POST', '/api/vs/rooms', { token: a.token, body: { channel: 'canal' }, ip: '9.9.9.8' })).status).toBe(429);
  });

  it('sem o binding VSROOMS: 503 e o resto no ar', async () => {
    env = { DB: db.db, EXTRA_ORIGINS: '' };
    expect((await call('GET', '/api/vs/pool')).status).toBe(503);
    expect((await call('GET', '/api/leaderboard')).status).toBe(200);
  });

  it('WebSocket: rota /api/vs com checagem de origem, upgrade e binding', async () => {
    const req = (path: string, headers: Record<string, string>) => new Request(`https://api.test${path}`, { headers });
    expect((await routeWebSocket(req('/api/vs/rooms/ABC234/ws', { Upgrade: 'websocket', Origin: 'https://malicioso.com' }), env))!.status).toBe(403);
    expect((await routeWebSocket(req('/api/vs/rooms/ABC234/ws', { Origin: 'https://triviavlr.com.br' }), env))!.status).toBe(426);
    expect((await routeWebSocket(req('/api/vs/rooms/ABC234/ws', { Upgrade: 'websocket' }), { ...env, VSROOMS: undefined }))!.status).toBe(503);
    const seen: string[] = [];
    const spy = { idFromName: (n: string) => (seen.push(n), n), get: () => ({ fetch: async () => new Response('ok') }) };
    await routeWebSocket(req('/api/vs/rooms/abc234/ws', { Upgrade: 'websocket', Origin: 'https://triviavlr.com.br' }), { ...env, VSROOMS: spy });
    expect(seen).toEqual(['ABC234']);
  });

  it('isolamento: uma partida inteira (e a revanche) não escreve em nenhuma tabela de ranking', async () => {
    const a = await newPlayer('Vs Completo');
    const { json: created } = await call('POST', '/api/vs/rooms', { token: a.token, body: { channel: 'canal', rounds: 3 } });
    const room = subs.room(created.code);
    const host = (await room.connect(created.hostTicket))!;
    const f = await call('POST', `/api/vs/rooms/${created.code}/feeder`, { body: { key: created.feederKey } });
    const feeder = (await room.connect(f.json.ticket))!;
    rec.sql.length = 0;
    room.ping(feeder);
    await room.send(host, { t: 'start' });
    for (let match = 0; match < 2; match++) {
      // Limite de voltas: um erro aqui nunca pode travar o CI num loop infinito.
      for (let guard = 0; room.stored!.phase !== 'finished'; guard++) {
        expect(guard).toBeLessThan(20);
        const r = room.stored!.round!;
        const p = serverPromptById.get(r.promptId)!;
        clock = r.start + START_DELAY_MS;
        await room.send(host, { t: 'answer', round: r.id, text: p.answers[0].name });
        clock = r.end + 1_500;
        room.ping(feeder);
        await room.send(feeder, { t: 'batch', round: r.id, votes: [['1', 'Ana', p.answers[p.answers.length - 1].name, r.start + 10]] });
        if (room.stored!.phase === 'reveal') {
          clock = room.stored!.round!.revealUntil!;
          room.ping(feeder);
          await room.runAlarm();
        }
      }
      expect(room.stored!.winner).not.toBeNull();
      if (match === 0) {
        room.ping(feeder);
        await room.send(host, { t: 'rematch' });
        expect(room.stored!.matchNo).toBe(2);
      }
    }
    expect(rec.sql.filter((q) => /^\s*(INSERT|UPDATE|DELETE|REPLACE)/i.test(q))).toEqual([]);
    for (const t of ['results', 'live_results', 'trivia_answers', 'stream_sessions', 'stream_rounds']) {
      expect(db.raw.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get()).toEqual({ n: 0 });
    }
    expect((await call('GET', '/api/leaderboard?mode=all&period=all')).json.entries).toEqual([]);
    expect((await call('GET', '/api/leaderboard/1x1?period=all')).json.entries).toEqual([]);
    expect(JSON.stringify((await call('GET', '/api/stats/public', { token: (await newPlayer('OPALATV')).token })).json)).not.toMatch(/Vs Completo|"vs"/);
  });
});
