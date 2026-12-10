import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { COUNTDOWN_MS } from '../src/live/engine';
import { createTestDb } from './d1-sqlite';
import { fakeRooms } from './live-fakes';

/** Assistir a uma partida do Duelo de Mapas: só amigos, sem ver palpite de rodada aberta. */

let clock = Date.parse('2026-12-05T18:00:00Z');
const app = createApp({ now: () => new Date(clock) });
let db: ReturnType<typeof createTestDb>;
let rooms: ReturnType<typeof fakeRooms>;
let env: any;
let ipSeq = 0;

beforeEach(() => {
  clock = Date.parse('2026-12-05T18:00:00Z');
  db = createTestDb();
  rooms = fakeRooms(db.db, () => clock);
  env = { DB: db.db, EXTRA_ORIGINS: '', ROOMS: rooms.ns };
});

async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': `10.5.0.${++ipSeq % 250}` };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await app.request(path, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, env);
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
async function novo(nickname: string) {
  const r = await call('POST', '/api/players', { body: { nickname } });
  expect(r.status).toBe(201);
  return r.json as { playerId: string; token: string; nickname: string };
}
async function amigos(x: { token: string; nickname: string }, y: { token: string; nickname: string }) {
  await call('POST', '/api/friends', { token: x.token, body: { nickname: y.nickname } });
  await call('POST', '/api/friends/accept', { token: y.token, body: { nickname: x.nickname } });
}
async function sala(mode: string) {
  const a = await novo('Ana Clara');
  const b = await novo('Beto Vlr');
  const criada = await call('POST', '/api/live/rooms', { token: a.token, body: { mode } });
  const code = criada.json.code as string;
  const entrou = await call('POST', `/api/live/rooms/${code}/join`, { token: b.token });
  const room = rooms.room(code);
  const wa = (await room.connect(criada.json.ticket))!;
  const wb = (await room.connect(entrou.json.ticket))!;
  await room.send(wa, { t: 'ready' });
  await room.send(wb, { t: 'ready' });
  clock += COUNTDOWN_MS;
  await room.runAlarm();
  return { a, b, code, room, wa, wb };
}

describe('assistir partida', () => {
  it('só amigo de um dos jogadores (ou o dono) assiste; a rodada aberta não mostra palpite', async () => {
    const { a, code, room, wa } = await sala('duelo');
    const amigo = await novo('Amigo Da Ana');
    const estranho = await novo('Estranho');
    const dono = await novo('OPALATV');
    await amigos(amigo, a);
    expect((await call('GET', `/api/live/rooms/${code}/watch`)).status).toBe(401);
    expect((await call('GET', `/api/live/rooms/${code}/watch`, { token: estranho.token })).status).toBe(403);
    expect((await call('GET', '/api/live/rooms/ZZZZZZ/watch', { token: amigo.token })).status).toBe(404);
    expect((await call('GET', `/api/live/rooms/${code}/watch`, { token: dono.token })).status).toBe(200);

    const v = (await call('GET', `/api/live/rooms/${code}/watch`, { token: amigo.token })).json;
    expect([v.spectator, v.mode, v.phase, v.players.map((p: any) => p.nickname)]).toEqual([true, 'duelo', 'playing', ['Ana Clara', 'Beto Vlr']]);
    expect(v.playerIds).toBeUndefined();
    expect(v.game.atual.euPalpitei).toBe(false);
    expect(v.game.rodadas).toEqual([]);

    // A Ana palpita: o espectador só fica sabendo QUE ela palpitou, não onde.
    await room.send(wa, { t: 'move', m: { t: 'pin', round: 0, p: [0.123456, 0.654321] } });
    const depois = (await call('GET', `/api/live/rooms/${code}/watch`, { token: amigo.token })).json;
    expect(depois.game.atual.euPalpitei).toBe(true);
    expect(JSON.stringify(depois)).not.toContain('0.123456');
    // Nem a resposta da rodada aberta (x, y do lugar) vai junto.
    expect(Object.keys(depois.game.atual)).not.toContain('x');
  });

  it('outros modos não dá para assistir', async () => {
    const { a, code } = await sala('trivia');
    expect((await call('GET', `/api/live/rooms/${code}/watch`, { token: a.token })).status).toBe(409);
  });

  it('a presença leva a sala só em partida, e só os amigos veem', async () => {
    const a = await novo('Ana Clara');
    const b = await novo('Beto Vlr');
    await amigos(a, b);
    await call('POST', '/api/presence', { token: a.token, body: { state: 'partida', room: 'ABC234' } });
    expect((await call('GET', '/api/friends', { token: b.token })).json.friends[0]).toMatchObject({ nickname: 'Ana Clara', online: true, state: 'partida', room: 'ABC234' });
    // Sala inválida ou fora de partida não é guardada.
    await call('POST', '/api/presence', { token: a.token, body: { state: 'partida', room: 'abc' } });
    expect((await call('GET', '/api/friends', { token: b.token })).json.friends[0].room).toBeUndefined();
    await call('POST', '/api/presence', { token: a.token, body: { state: 'online', room: 'ABC234' } });
    expect((await call('GET', '/api/friends', { token: b.token })).json.friends[0].room).toBeUndefined();
  });
});
