import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { RANKED_JOIN_MS } from '../src/live/engine';
import { createDuplasRankedRoom } from '../src/ranked/queue-do';
import { DuoQueueHost, beatDuo, formar, type DuoPlayer, type DuoQueue } from '../src/ranked/queue-duplas';
import { QueueHost } from '../src/ranked/queue';
import { applyDuplasMatch, deltasDuplas, duplasPlayer } from '../src/ranked/duplas-store';
import { createTestDb } from './d1-sqlite';
import { fakeRooms } from './live-fakes';

/** Fila de duplas (2v2): pareamento, sala com os quatro já sentados, rating e ranking próprios. */

const j = (playerId: string, rating = 1000, partner: string | null = null): DuoPlayer => ({ playerId, nickname: playerId.toUpperCase(), rating, partner });
const ids = (t: { playerId: string }[]) => t.map((x) => x.playerId).sort();

describe('fila de duplas: pareamento', () => {
  it('quatro avulsos viram uma partida equilibrada: o mais forte com o mais fraco', () => {
    const q: DuoQueue = new Map();
    [j('a', 1080), j('b', 1040), j('c', 1000), j('d', 990)].forEach((p) => beatDuo(q, p, 0));
    const [times] = formar(q, 0);
    expect(ids(times[0])).toEqual(['a', 'd']);
    expect(ids(times[1])).toEqual(['b', 'c']);
  });

  it('três avulsos não bastam; a dupla só vale quando os dois apontam um para o outro', () => {
    const q: DuoQueue = new Map();
    [j('a'), j('b'), j('c')].forEach((p) => beatDuo(q, p, 0));
    expect(formar(q, 0)).toEqual([]);
    // "d" quer jogar com "e", que ainda não entrou: fica esperando e não completa os quatro.
    beatDuo(q, j('d', 1000, 'e'), 0);
    expect(formar(q, 0)).toEqual([]);
    // "e" entra, mas sozinho (não apontou para "d"): agora há quatro avulsos e "d" continua de fora.
    beatDuo(q, j('e'), 0);
    const [times] = formar(q, 0);
    expect(ids([...times[0], ...times[1]])).toEqual(['a', 'b', 'c', 'e']);
  });

  it('a dupla formada joga junta: contra outra dupla, ou contra dois avulsos', () => {
    const q: DuoQueue = new Map();
    [j('a', 1000, 'b'), j('b', 1000, 'a'), j('c', 1000, 'd'), j('d', 1000, 'c')].forEach((p) => beatDuo(q, p, 0));
    let [times] = formar(q, 0);
    expect(ids(times[0])).toEqual(['a', 'b']);
    expect(ids(times[1])).toEqual(['c', 'd']);

    const q2: DuoQueue = new Map();
    [j('x'), j('a', 1000, 'b'), j('b', 1000, 'a'), j('y')].forEach((p) => beatDuo(q2, p, 0));
    [times] = formar(q2, 0);
    expect([ids(times[0]), ids(times[1])].sort()).toEqual([['a', 'b'], ['x', 'y']]);
  });

  it('a janela de rating abre com a espera', () => {
    const q: DuoQueue = new Map();
    [j('a', 1000), j('b', 1000), j('c', 1000), j('d', 1400)].forEach((p) => beatDuo(q, p, 0));
    expect(formar(q, 0)).toEqual([]);
    expect(formar(q, 60_000)).toHaveLength(1);
  });
});

describe('duplas: rating', () => {
  it('os dois da dupla ganham ou perdem juntos, pela média contra a média', () => {
    const novato = { rating: 1000, games: 5 };
    expect(deltasDuplas([novato, novato, novato, novato], 0)).toEqual([12, 12, -12, -12]);
    expect(deltasDuplas([novato, novato, novato, novato], null)).toEqual([0, 0, 0, 0]);
    // A dupla mais fraca ganha mais ao vencer.
    const d = deltasDuplas([{ rating: 900, games: 5 }, { rating: 900, games: 5 }, { rating: 1100, games: 5 }, { rating: 1100, games: 5 }], 0);
    expect(d[0]).toBeGreaterThan(12);
    expect(d[0]).toBe(d[1]);
    expect(d[2]).toBe(-d[0]);
  });
});

let clock = Date.parse('2026-12-07T18:00:00Z');
const app = createApp({ now: () => new Date(clock) });
let db: ReturnType<typeof createTestDb>;
let rooms: ReturnType<typeof fakeRooms>;
let env: any;
let ipSeq = 0;

beforeEach(() => {
  clock = Date.parse('2026-12-07T18:00:00Z');
  db = createTestDb();
  rooms = fakeRooms(db.db, () => clock);
  // O Durable Object da fila, de mentira: as duas filas no mesmo objeto, como em produção.
  const x1 = new QueueHost({ now: () => clock, createRoom: async () => null });
  const duplas = new DuoQueueHost({ now: () => clock, createRoom: (quatro) => createDuplasRankedRoom({ DB: db.db, ROOMS: rooms.ns }, quatro) });
  const stub = {
    fetch: async (url: string, init: { body: string }) => {
      const body = JSON.parse(init.body);
      const path = new URL(url).pathname;
      const data = path === '/beat-duplas' ? (x1.leave(body.duo.playerId), await duplas.beat(body.duo)) : path === '/leave-duplas' ? duplas.leave(body.playerId) : { error: 'rota' };
      return new Response(JSON.stringify(data), { status: 200 });
    },
  };
  env = { DB: db.db, EXTRA_ORIGINS: '', ROOMS: rooms.ns, QUEUE: { idFromName: () => 'fila', get: () => stub }, SITE_URL: 'https://triviavlr.com.br' };
});

async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': `10.7.0.${++ipSeq % 250}` };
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
const fila = (p: { token: string }, partner?: string) => call('POST', '/api/ranked/duplas/queue', { token: p.token, body: partner ? { partner } : {} });

describe('fila de duplas: API', () => {
  it('só entra em dupla com amigo; a dupla espera o parceiro e depois joga junta', async () => {
    const [ana, beto, caio, duda] = [await novo('Ana Fila'), await novo('Beto Fila'), await novo('Caio Fila'), await novo('Duda Fila')];
    expect((await fila(ana, beto.nickname)).status).toBe(404);
    await amigos(ana, beto);
    // O convite para a fila vai para a barra de amigos, sem sala.
    expect((await call('POST', '/api/friends/invite', { token: ana.token, body: { nickname: beto.nickname, code: '', mode: 'fila2v2' } })).status).toBe(200);
    const lista = await call('GET', '/api/friends', { token: beto.token });
    expect(lista.json.invites).toMatchObject([{ nickname: ana.nickname, mode: 'fila2v2' }]);

    expect((await fila(ana, beto.nickname)).json).toMatchObject({ status: 'waiting', partner: 'waiting' });
    expect((await fila(caio)).json).toMatchObject({ status: 'waiting', partner: null, inQueue: 2 });
    expect((await fila(duda)).json).toMatchObject({ status: 'waiting' });
    // Beto entra apontando para a Ana: a dupla fecha e, com os dois avulsos, a partida sai.
    const b = await fila(beto, ana.nickname);
    expect(b.json).toMatchObject({ status: 'matched', partner: ana.nickname });
    expect(b.json.opponents.sort()).toEqual([caio.nickname, duda.nickname]);
    const a = await fila(ana, beto.nickname);
    expect(a.json).toMatchObject({ status: 'matched', code: b.json.code, partner: beto.nickname });

    // A sala já tem os quatro sentados, Ana e Beto na mesma dupla.
    const room = rooms.room(b.json.code);
    const ws = await room.connect(a.json.ticket);
    const v = ws!.state as any;
    expect(v.ranked).toBe(true);
    expect(v.players).toHaveLength(4);
    const lugar = (nick: string) => v.players.findIndex((p: { nickname: string }) => p.nickname === nick);
    expect(Math.floor(lugar(ana.nickname) / 2)).toBe(Math.floor(lugar(beto.nickname) / 2));
    // "Pronto" não existe na fila: larga sozinha.
    await room.send(ws!, { t: 'ready' });
    expect(ws!.last('error')).toBeTruthy();
  });

  it('quem não conecta fica fora e a partida larga com os outros; dupla ausente perde e o rating muda', async () => {
    const ps = [await novo('Um Fila'), await novo('Dois Fila'), await novo('Tres Fila'), await novo('Quatro Fila')];
    let r: any;
    for (const p of ps) r = await fila(p);
    expect(r.json.status).toBe('matched');
    const code = r.json.code as string;
    const room = rooms.room(code);
    const tickets: Record<string, string> = {};
    for (const p of ps) tickets[p.nickname] = (await fila(p)).json.ticket;
    const assentos = (room.stored as any).seats.map((s: { nickname: string }) => s.nickname) as string[];
    // Só a dupla A conecta.
    const wsA = [await room.connect(tickets[assentos[0]]), await room.connect(tickets[assentos[1]])];
    clock += RANKED_JOIN_MS;
    await room.runAlarm();
    const v = wsA[0]!.state as any;
    expect(v.phase).toBe('finished');
    expect(v.result.winner).toBe(0);
    await room.runAlarm();
    const id = (nick: string) => ps.find((p) => p.nickname === nick)!.playerId;
    expect((await duplasPlayer(db.db, id(assentos[0]))).rating).toBe(1020);
    expect((await duplasPlayer(db.db, id(assentos[2]))).rating).toBe(980);
    const me = await call('GET', '/api/ranked/duplas/me', { token: ps.find((p) => p.nickname === assentos[0])!.token });
    expect(me.json).toMatchObject({ rating: 1020, record: { games: 1, wins: 1 }, rank: null });
    expect(me.json.matches[0]).toMatchObject({ outcome: 'win', delta: 20, partner: assentos[1] });
  });

  it('a mesma partida não conta duas vezes e o ranking só lista quem jogou o mínimo', async () => {
    const ps = [await novo('R Um'), await novo('R Dois'), await novo('R Tres'), await novo('R Quatro')];
    const players = ps.map((p) => p.playerId);
    expect((await applyDuplasMatch(db.db, { matchId: 'm1', players, winner: 1, items: [], now: clock })).applied).toBe(true);
    expect((await applyDuplasMatch(db.db, { matchId: 'm1', players, winner: 1, items: [], now: clock })).applied).toBe(false);
    expect((await call('GET', '/api/ranked/duplas/top')).json.rows).toEqual([]);
    await applyDuplasMatch(db.db, { matchId: 'm2', players, winner: 1, items: [], now: clock + 1 });
    await applyDuplasMatch(db.db, { matchId: 'm3', players, winner: null, items: [], now: clock + 2 });
    const top = (await call('GET', '/api/ranked/duplas/top')).json.rows;
    expect(top).toHaveLength(4);
    expect(top[0].rating).toBeGreaterThan(1000);
    expect([ps[2].nickname, ps[3].nickname]).toContain(top[0].nickname);
    const me = await call('GET', '/api/ranked/duplas/me', { token: ps[2].token });
    expect(me.json.rank).toBe(1);
  });
});
