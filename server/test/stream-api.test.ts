import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { routeWebSocket } from '../src/index';
import { COUNTDOWN_MS } from '../src/stream/engine';
import { createTestDb } from './d1-sqlite';
import { fakeRooms } from './live-fakes';
import { fakeStreams } from './stream-fakes';

let clock = Date.parse('2026-12-05T18:00:00Z');
const now = () => clock;
const app = createApp({ now: () => new Date(clock) });
let db: ReturnType<typeof createTestDb>;
let streams: ReturnType<typeof fakeStreams>;
let env: any;
let ipSeq = 0;

beforeEach(() => {
  clock = Date.parse('2026-12-05T18:00:00Z');
  db = createTestDb();
  streams = fakeStreams(db.db, now);
  env = { DB: db.db, EXTRA_ORIGINS: '', ROOMS: fakeRooms(db.db, now).ns, STREAMS: streams.ns };
});

async function call(method: string, path: string, opts: { token?: string; body?: unknown; ip?: string } = {}) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': opts.ip ?? `10.2.0.${++ipSeq % 250}` };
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

describe('rotas do modo streamer', () => {
  it('criar a sala exige conta; o ingresso do host vem só no corpo da resposta', async () => {
    expect((await call('POST', '/api/stream/rooms', { body: {} })).status).toBe(401);
    const a = await newPlayer('Streamer Top');
    expect((await call('POST', '/api/stream/rooms', { token: a.token, body: { mode: 'top5' } })).status).toBe(400);
    expect((await call('POST', '/api/stream/rooms', { token: a.token, body: { title: 'x'.repeat(50) } })).status).toBe(400);
    const r = await call('POST', '/api/stream/rooms', { token: a.token, body: { title: 'Live de sexta' } });
    expect(r.status).toBe(201);
    expect(r.json).toEqual({ code: expect.stringMatching(/^[A-HJKMNP-Z2-9]{6}$/), mode: 'trivia', title: 'Live de sexta', hostTicket: expect.any(String) });
    const info = await call('GET', `/api/stream/rooms/${r.json.code.toLowerCase()}`);
    expect(info.status).toBe(200);
    expect(info.json).toEqual(expect.objectContaining({ code: r.json.code, host: 'Streamer Top', phase: 'lobby', viewers: 0 }));
    expect(JSON.stringify(info.json)).not.toContain(r.json.hostTicket);
  });

  it('sala inexistente ou código inválido: 404 limpo (nunca 500)', async () => {
    expect((await call('GET', '/api/stream/rooms/ZZZZZZ')).status).toBe(404);
    expect((await call('GET', '/api/stream/rooms/abc')).status).toBe(404);
    expect((await call('POST', '/api/stream/rooms/ZZZZZZ/viewer', { body: {} })).status).toBe(404);
    const a = await newPlayer('Alguém Aqui');
    expect((await call('POST', '/api/stream/rooms/ZZZZZZ/host', { token: a.token })).status).toBe(404);
    // Durable Object com problema: 503, não 500.
    env.STREAMS = { idFromName: (n: string) => n, get: () => ({ fetch: () => Promise.reject(new Error('caiu')) }) };
    const origError = console.error;
    console.error = () => {};
    expect((await call('GET', '/api/stream/rooms/ABC234')).status).toBe(503);
    console.error = origError;
  });

  it('criação de sala tem rate limit por IP (10 por hora)', async () => {
    const a = await newPlayer('Muitas Lives');
    for (let i = 0; i < 10; i++) expect((await call('POST', '/api/stream/rooms', { token: a.token, body: {}, ip: '9.9.9.9' })).status).toBe(201);
    expect((await call('POST', '/api/stream/rooms', { token: a.token, body: {}, ip: '9.9.9.9' })).status).toBe(429);
    expect((await call('POST', '/api/stream/rooms', { token: a.token, body: {}, ip: '9.9.9.8' })).status).toBe(201);
  });

  it('só o dono reemite o ingresso de host', async () => {
    const a = await newPlayer('Dono Da Live');
    const b = await newPlayer('Intruso');
    const r = await call('POST', '/api/stream/rooms', { token: a.token, body: {} });
    expect((await call('POST', `/api/stream/rooms/${r.json.code}/host`)).status).toBe(401);
    expect((await call('POST', `/api/stream/rooms/${r.json.code}/host`, { token: b.token })).status).toBe(403);
    const again = await call('POST', `/api/stream/rooms/${r.json.code}/host`, { token: a.token });
    expect(again.status).toBe(200);
    expect(again.json.hostTicket).not.toBe(r.json.hostTicket);
  });

  it('ingresso de viewer: público, sem conta, apelido opcional e até 3 por IP na sala', async () => {
    const a = await newPlayer('Streamer Dois');
    const { json: room } = await call('POST', '/api/stream/rooms', { token: a.token, body: {} });
    const path = `/api/stream/rooms/${room.code}/viewer`;
    expect((await call('POST', path, { body: { nick: 'fdp' } })).status).toBe(400);
    for (let i = 0; i < 3; i++) {
      const r = await call('POST', path, { body: i ? {} : { nick: 'Fã Clube' }, ip: '7.7.7.7' });
      expect(r.status).toBe(201);
      expect(r.json.role).toBe('viewer');
    }
    expect((await call('POST', path, { body: {}, ip: '7.7.7.7' })).status).toBe(429);
    // Outro IP continua entrando; o overlay pede o próprio ingresso (só leitura).
    expect((await call('POST', path, { body: {}, ip: '7.7.7.6' })).status).toBe(201);
    const ov = await call('POST', path, { body: { as: 'overlay' }, ip: '7.7.7.7' });
    expect(ov.json.role).toBe('overlay');
    expect(ov.json.ticket.startsWith('o.')).toBe(true);
  });

  it('sem o binding STREAMS: 503 e o resto da API no ar', async () => {
    env = { DB: db.db, EXTRA_ORIGINS: '' };
    const a = await newPlayer('Sem Streams');
    expect((await call('POST', '/api/stream/rooms', { token: a.token, body: {} })).status).toBe(503);
    expect((await call('GET', '/api/leaderboard')).status).toBe(200);
  });

  it('rota do WebSocket generalizada: confere origem, upgrade e escolhe o binding pelo prefixo', async () => {
    const req = (path: string, headers: Record<string, string>) => new Request(`https://api.test${path}`, { headers });
    expect((await routeWebSocket(req('/api/stream/rooms/ABC234/ws', { Upgrade: 'websocket', Origin: 'https://malicioso.com' }), env))!.status).toBe(403);
    expect((await routeWebSocket(req('/api/stream/rooms/ABC234/ws', { Origin: 'https://triviavlr.com.br' }), env))!.status).toBe(426);
    expect((await routeWebSocket(req('/api/stream/rooms/ABC234/ws', { Upgrade: 'websocket' }), { ...env, STREAMS: undefined }))!.status).toBe(503);
    // O 1x1 continua indo para ROOMS (sem STREAMS não muda nada para ele).
    expect((await routeWebSocket(req('/api/live/rooms/ABC234/ws', { Upgrade: 'websocket' }), { ...env, ROOMS: undefined }))!.status).toBe(503);
    expect(await routeWebSocket(req('/api/stream/rooms/ABC234/xx', {}), env)).toBeNull();
    // Com upgrade e origem certos, chega ao objeto do código (em minúsculas também).
    const seen: string[] = [];
    const spy = { idFromName: (n: string) => (seen.push(n), n), get: () => ({ fetch: async () => new Response('ok') }) };
    await routeWebSocket(req('/api/stream/rooms/abc234/ws', { Upgrade: 'websocket', Origin: 'https://triviavlr.com.br' }), { ...env, STREAMS: spy });
    expect(seen).toEqual(['ABC234']);
  });

  it('uma live inteira pelas rotas não escreve em results, live_results nem trivia_answers', async () => {
    const a = await newPlayer('Live Completa');
    const { json: created } = await call('POST', '/api/stream/rooms', { token: a.token, body: {} });
    const room = streams.room(created.code);
    const host = (await room.connect(created.hostTicket))!;
    const vt = await call('POST', `/api/stream/rooms/${created.code}/viewer`, { body: {} });
    const v = (await room.connect(vt.json.ticket))!;
    for (let r = 0; r < 7; r++) {
      await room.send(host, { t: 'open' });
      clock += COUNTDOWN_MS;
      await room.runAlarm();
      clock += 1100;
      await room.send(v, { t: 'vote', text: 'qualquer coisa' });
      await room.send(host, { t: 'pass' });
    }
    expect(host.state.phase).toBe('finished');
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM stream_sessions').get()).toEqual({ n: 1 });
    for (const t of ['results', 'live_results', 'trivia_answers']) expect(db.raw.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get()).toEqual({ n: 0 });
    // O contador público e os rankings não enxergam a live.
    const stats = await call('GET', '/api/stats/public', { token: (await newPlayer('OPALATV')).token });
    expect(JSON.stringify(stats.json)).not.toMatch(/stream/);
    expect((await call('GET', '/api/leaderboard/1x1?period=all')).json.entries).toEqual([]);
    expect((await call('GET', '/api/leaderboard?mode=all&period=all')).json.entries).toEqual([]);
  });
});
