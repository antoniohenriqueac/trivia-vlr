import { CAOS_SO_ADMIN, CRED_INICIAL } from '../../src/game/duelo';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { routeWebSocket } from '../src/index';
import { ABANDON_MS, COUNTDOWN_MS } from '../src/live/engine';
import type { JogadorGame } from '../src/live/modes/jogador';
import { players } from '../data/players';
import { createTestDb } from './d1-sqlite';
import { fakeRooms, type FakeRoom } from './live-fakes';

let clock = Date.parse('2026-12-05T18:00:00Z');
const now = () => clock;
const app = createApp({ now: () => new Date(clock) });
let db: ReturnType<typeof createTestDb>;
let rooms: ReturnType<typeof fakeRooms>;
let env: any;
let ipSeq = 0;

beforeEach(() => {
  clock = Date.parse('2026-12-05T18:00:00Z');
  db = createTestDb();
  rooms = fakeRooms(db.db, now);
  env = { DB: db.db, EXTRA_ORIGINS: '', ROOMS: rooms.ns };
});

async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': `10.1.0.${++ipSeq % 250}` };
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

/** Cria a sala com A, B entra, os dois conectam e confirmam; devolve tudo já na largada. */
async function playingRoom(mode: 'trivia' | 'jogador' | 'top5') {
  const a = await newPlayer('Ana Clara');
  const b = await newPlayer('Beto Vlr');
  const created = await call('POST', '/api/live/rooms', { token: a.token, body: { mode } });
  expect(created.status).toBe(201);
  const code = created.json.code as string;
  const joined = await call('POST', `/api/live/rooms/${code}/join`, { token: b.token });
  expect(joined.status).toBe(201);
  const room = rooms.room(code);
  const wa = (await room.connect(created.json.ticket))!;
  const wb = (await room.connect(joined.json.ticket))!;
  await room.send(wa, { t: 'ready' });
  await room.send(wb, { t: 'ready' });
  clock += COUNTDOWN_MS;
  await room.runAlarm();
  return { a, b, code, room, wa, wb, tickets: [created.json.ticket, joined.json.ticket] };
}

describe('salas 1x1: criação, convite e ingresso', () => {
  it('Duelo caótico (loja): qualquer conta cria a sala (só o dono, se CAOS_SO_ADMIN voltar a ligar); quem recebe o código entra e joga', async () => {
    const [dono, outro] = [await newPlayer('opalatv'), await newPlayer('Convidado')];
    expect((await call('POST', '/api/live/rooms', { token: outro.token, body: { mode: 'duelo', opts: { tipo: 'caos' } } })).status).toBe(400);
    expect((await call('POST', '/api/live/rooms', { token: outro.token, body: { mode: 'duelo', opts: { tipo: 'compra' } } })).status).toBe(CAOS_SO_ADMIN ? 403 : 201);
    const r = await call('POST', '/api/live/rooms', { token: dono.token, body: { mode: 'duelo', opts: { tipo: 'compra' } } });
    expect(r.status).toBe(201);
    const j = await call('POST', `/api/live/rooms/${r.json.code}/join`, { token: outro.token });
    expect(j.status).toBe(201);
    const room = rooms.room(r.json.code);
    const [wa, wb] = [(await room.connect(r.json.ticket))!, (await room.connect(j.json.ticket))!];
    await room.send(wa, { t: 'ready' });
    await room.send(wb, { t: 'ready' });
    clock += COUNTDOWN_MS;
    await room.runAlarm();
    expect(wb.state.phase).toBe('playing');
    expect(wb.state.game.loja.creditos).toEqual({ me: CRED_INICIAL, opp: CRED_INICIAL });
    expect(wb.state.game.caos.me).toEqual({ buff: null, debuff: null });
  });

  it('sala de Duelo guarda a opção de só fotos ou só callouts', async () => {
    const a = await newPlayer('Duelista');
    for (const opts of [{ tipo: 'video' }, { variante: 'nome', dificuldade: 'dificil' }, 'foto'])
      expect((await call('POST', '/api/live/rooms', { token: a.token, body: { mode: 'duelo', opts } })).status).toBe(400);
    const r = await call('POST', '/api/live/rooms', { token: a.token, body: { mode: 'duelo', opts: { tipo: 'nome' } } });
    expect(r.status).toBe(201);
    expect((await call('GET', `/api/live/rooms/${r.json.code}`)).json).toMatchObject({ mode: 'duelo', opts: { tipo: 'nome' } });
    const s = await call('POST', '/api/live/rooms', { token: a.token, body: { mode: 'duelo' } });
    expect((await call('GET', `/api/live/rooms/${s.json.code}`)).json).not.toHaveProperty('opts');
  });

  it('sala de Mapas guarda as opções de quem criou (fotos ou callouts, e o nível)', async () => {
    const a = await newPlayer('Desafiante');
    for (const opts of [{ variante: 'nome', dificuldade: 'extrema' }, { variante: 'video', dificuldade: 'facil' }, 'dificil'])
      expect((await call('POST', '/api/live/rooms', { token: a.token, body: { mode: 'mapas', opts } })).status).toBe(400);
    const opts = { variante: 'nome', dificuldade: 'dificil' };
    const r = await call('POST', '/api/live/rooms', { token: a.token, body: { mode: 'mapas', opts } });
    expect(r.status).toBe(201);
    expect((await call('GET', `/api/live/rooms/${r.json.code}`)).json).toMatchObject({ mode: 'mapas', opts });
    // Sem opções, a sala é a de sempre; nos outros modos elas são ignoradas.
    const s = await call('POST', '/api/live/rooms', { token: a.token, body: { mode: 'mapas' } });
    expect((await call('GET', `/api/live/rooms/${s.json.code}`)).json).not.toHaveProperty('opts');
    const t = await call('POST', '/api/live/rooms', { token: a.token, body: { mode: 'top5', opts } });
    expect((await call('GET', `/api/live/rooms/${t.json.code}`)).json).not.toHaveProperty('opts');
  });

  it('cria sala com código compartilhável; o oponente vê quem desafiou e entra', async () => {
    const a = await newPlayer('Desafiante');
    expect((await call('POST', '/api/live/rooms', { body: { mode: 'trivia' } })).status).toBe(401);
    expect((await call('POST', '/api/live/rooms', { token: a.token, body: { mode: 'maior-menor' } })).status).toBe(400);
    const r = await call('POST', '/api/live/rooms', { token: a.token, body: { mode: 'top5' } });
    expect(r.status).toBe(201);
    expect(r.json.code).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
    expect(r.json.ticket.length).toBeGreaterThan(20);

    const info = await call('GET', `/api/live/rooms/${r.json.code.toLowerCase()}`);
    expect(info.json).toEqual({ code: r.json.code, mode: 'top5', kind: 'live', phase: 'created', players: ['Desafiante'], avatars: [null] });
    expect((await call('GET', '/api/live/rooms/ZZZZZZ')).status).toBe(404);
    expect((await call('GET', '/api/live/rooms/abc')).status).toBe(404);

    const b = await newPlayer('Oponente');
    const c = await newPlayer('Curioso');
    expect((await call('POST', `/api/live/rooms/${r.json.code}/join`, { token: b.token })).status).toBe(201);
    expect((await call('POST', `/api/live/rooms/${r.json.code}/join`, { token: c.token })).status).toBe(409);
    // Quem já está na sala ganha um ingresso novo (outro aparelho).
    const again = await call('POST', `/api/live/rooms/${r.json.code}/join`, { token: a.token });
    expect(again.status).toBe(200);
    expect(again.json.seat).toBe(0);
  });

  it('o WebSocket só abre com ingresso válido', async () => {
    const a = await newPlayer('Ana Clara');
    const r = await call('POST', '/api/live/rooms', { token: a.token, body: { mode: 'jogador' } });
    const room = rooms.room(r.json.code);
    expect(await room.connect('ingresso-falso-123456789012345')).toBeNull();
    const ws = (await room.connect(r.json.ticket))!;
    expect(ws.state.phase).toBe('created');
    expect(ws.state.players).toEqual([{ nickname: 'Ana Clara', ready: false, connected: true }]);
  });

  it('rota do WebSocket: confere origem, upgrade e código antes de chegar na sala', async () => {
    const req = (path: string, headers: Record<string, string>) => new Request(`https://api.test${path}`, { headers });
    expect(await routeWebSocket(req('/api/leaderboard', {}), env)).toBeNull();
    expect((await routeWebSocket(req('/api/live/rooms/ABC234/ws', { Upgrade: 'websocket', Origin: 'https://malicioso.com' }), env))!.status).toBe(403);
    expect((await routeWebSocket(req('/api/live/rooms/ABC234/ws', { Origin: 'https://triviavlr.com.br' }), env))!.status).toBe(426);
    expect((await routeWebSocket(req('/api/live/rooms/ABC234/ws', { Upgrade: 'websocket' }), { ...env, ROOMS: undefined }))!.status).toBe(503);
  });

  it('sem o binding do Durable Object a API responde 503 e o resto continua no ar', async () => {
    env = { DB: db.db, EXTRA_ORIGINS: '' };
    const a = await newPlayer('Sem Salas');
    expect((await call('POST', '/api/live/rooms', { token: a.token, body: { mode: 'trivia' } })).status).toBe(503);
    expect((await call('GET', '/api/leaderboard')).status).toBe(200);
  });
});

describe('partida ao vivo pela sala', () => {
  it('largada sincronizada, jogadas validadas no servidor e resultado gravado no D1', async () => {
    const { room, wa, wb, a, b } = await playingRoom('jogador');
    expect(wa.state.phase).toBe('playing');
    expect(wb.state.startsAt).toBe(wa.state.startsAt);
    const g = room.stored!.game as JogadorGame;
    const wrong = players.filter((p) => p.id !== g.secretId).map((p) => p.id);

    await room.send(wa, { t: 'move', id: 7, m: { t: 'guess', id: 'inventado' } });
    expect(wa.last('error')).toEqual({ t: 'error', id: 7, error: 'jogador desconhecido' });

    await room.send(wa, { t: 'move', m: { t: 'guess', id: wrong[0] } });
    expect(wb.state.game.opp.count).toBe(1); // o oponente vê ao vivo
    await room.send(wa, { t: 'move', m: { t: 'guess', id: g.secretId } });
    clock += 10_000;
    await room.send(wb, { t: 'move', m: { t: 'guess', id: g.secretId } });

    expect(wa.state.phase).toBe('finished');
    expect(wa.state.result.winner).toBe(1);
    expect(wa.state.result.reason).toBe('tentativas');
    const rows = db.raw.prepare('SELECT player_id, opponent_id, mode, outcome, attempts FROM live_results ORDER BY outcome DESC').all() as any[];
    expect(rows).toEqual([
      { player_id: b.playerId, opponent_id: a.playerId, mode: '1x1_jogador_do_dia', outcome: 'win', attempts: 1 },
      { player_id: a.playerId, opponent_id: b.playerId, mode: '1x1_jogador_do_dia', outcome: 'loss', attempts: 2 },
    ]);
    // O 1x1 não mexe na tabela das diárias (ranking Geral).
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM results').get()).toEqual({ n: 0 });
  });

  it('reconexão: a aba cai, volta com o mesmo ingresso e recebe a partida como estava (mesmo após hibernar)', async () => {
    const { room, wa, wb, tickets } = await playingRoom('jogador');
    const g = room.stored!.game as JogadorGame;
    const wrong = players.find((p) => p.id !== g.secretId)!.id;
    await room.send(wa, { t: 'move', m: { t: 'guess', id: wrong } });
    await room.drop(wa);
    expect(wb.state.players[0].connected).toBe(false);
    room.hibernate();
    clock += 20_000;
    const back = (await room.connect(tickets[0]))!;
    expect(back.state.phase).toBe('playing');
    expect(back.state.game.me.guesses.map((x: any) => x.id)).toEqual([wrong]);
    expect(wb.state.players[0].connected).toBe(true);
    clock += ABANDON_MS;
    await room.runAlarm();
    expect(back.state.phase).toBe('playing');
  });

  it('abandono: sem voltar em ABANDON_MS, o alarme encerra e quem ficou vence', async () => {
    const { room, wa, wb } = await playingRoom('top5');
    await room.drop(wb);
    clock += ABANDON_MS;
    await room.runAlarm();
    expect(wa.state.phase).toBe('finished');
    expect(wa.state.result).toEqual(expect.objectContaining({ winner: 0, reason: 'abandono' }));
    expect((db.raw.prepare("SELECT status FROM live_results WHERE outcome = 'loss'").get() as any).status).toBe('abandono');
  });

  it('conexão morta sem "close" (celular trocou de rede) é detectada pelo ping', async () => {
    const { room, wa, wb } = await playingRoom('top5');
    // wb para de pingar; wa continua mandando jogadas/pings.
    for (let i = 0; i < 8; i++) {
      clock += 15_000;
      wa.lastPing = clock;
      await room.runAlarm();
    }
    expect(wb.open).toBe(true);
    expect(wa.state.phase).toBe('finished');
    expect(wa.state.result.reason).toBe('abandono');
  });

  it('revanche na mesma sala: os dois pedem e confirmam "pronto" de novo', async () => {
    const { room, wa, wb } = await playingRoom('trivia');
    await room.send(wb, { t: 'forfeit' });
    expect(wa.state.result.reason).toBe('desistencia');
    await room.send(wa, { t: 'rematch' });
    expect(wb.state.rematch).toEqual([0]);
    await room.send(wb, { t: 'rematch' });
    expect(wa.state.phase).toBe('waiting');
    expect(wa.state.matchNo).toBe(2);
    await room.send(wa, { t: 'ready' });
    await room.send(wb, { t: 'ready' });
    expect(wb.state.phase).toBe('ready');
    clock += COUNTDOWN_MS;
    await room.runAlarm();
    await room.send(wa, { t: 'forfeit' });
    expect(db.raw.prepare('SELECT COUNT(DISTINCT match_id) AS n FROM live_results').get()).toEqual({ n: 2 });
  });

  it('mensagens inválidas não derrubam a sala', async () => {
    const { room, wa } = await playingRoom('trivia');
    await room.host.message(wa, 0, 'não é json');
    await room.host.message(wa, 0, 'x'.repeat(5000));
    await room.send(wa, { t: 'hackear' });
    expect(wa.last('error').error).toBe('mensagem desconhecida');
    expect(wa.state.phase).toBe('playing');
  });
});

describe('GET /api/leaderboard/1x1', () => {
  async function finishedMatch(room: FakeRoom, loserWs: any) {
    await room.send(loserWs, { t: 'forfeit' });
  }

  it('ranking por vitórias e taxa de vitória, com recorte por modo e período', async () => {
    const m1 = await playingRoom('trivia'); // Ana × Beto: Beto desiste → Ana vence
    await finishedMatch(m1.room, m1.wb);
    const ana = m1.a;
    const r = await call('GET', '/api/leaderboard/1x1?mode=all&period=day', { token: ana.token });
    expect(r.status).toBe(200);
    expect(r.json.entries).toEqual([
      { rank: 1, nickname: 'Ana Clara', wins: 1, losses: 0, draws: 0, played: 1, winRate: 100, me: true, avatar: null },
      { rank: 2, nickname: 'Beto Vlr', wins: 0, losses: 1, draws: 0, played: 1, winRate: 0, me: false, avatar: null },
    ]);
    expect(r.json.me.rank).toBe(1);
    expect(JSON.stringify(r.json)).not.toContain(ana.playerId);

    expect((await call('GET', '/api/leaderboard/1x1?mode=top5&period=all')).json.entries).toEqual([]);
    expect((await call('GET', '/api/leaderboard/1x1?mode=trivia&period=week')).json.totalPlayers).toBe(2);
    expect((await call('GET', '/api/leaderboard/1x1?mode=xadrez')).status).toBe(400);
    // O ranking Geral (diárias) não inclui o 1x1.
    expect((await call('GET', '/api/leaderboard?mode=all&period=all')).json.entries).toEqual([]);
  });
});
