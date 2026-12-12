import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { COUNTDOWN_MS, LINK_HORIZON_DAYS, LINK_TTL_MS, newRoom, setReady, type RoomState } from '../src/live/engine';
import type { JogadorGame } from '../src/live/modes/jogador';
import type { Top5Game } from '../src/live/modes/top5';
import type { TriviaGame } from '../src/live/modes/trivia';
import { RULES } from '../src/live/modes';
import { serverPromptById } from '../src/catalog';
import { jogadorDoDiaServer, top5DoDiaServer, triviaDailyIds } from '../src/core/dailies';
import type { Calendar } from '../src/core/calendar';
import { players } from '../data/players';
import { addDays } from '../../src/game/daily';
import { createTestDb } from './d1-sqlite';
import { fakeRooms, type FakeRoom, type FakeSocket } from './live-fakes';

/**
 * Desafio 1x1 POR LINK: mesma sala/Durable Object do ao vivo, mas cada um joga quando
 * puder, com o próprio relógio. O resultado sai quando o segundo termina.
 */

let clock = Date.parse('2026-12-05T18:00:00Z');
const now = () => clock;
const app = createApp({ now: () => new Date(clock) });
let db: ReturnType<typeof createTestDb>;
let rooms: ReturnType<typeof fakeRooms>;
let env: any;
let ipSeq = 0;
const DAY = 86_400_000;

beforeEach(() => {
  clock = Date.parse('2026-12-05T18:00:00Z');
  db = createTestDb();
  rooms = fakeRooms(db.db, now);
  env = { DB: db.db, EXTRA_ORIGINS: '', ROOMS: rooms.ns };
});

async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': `10.2.0.${++ipSeq % 250}` };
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

/** Roda o alarme até não ter mais nada vencido. */
async function settle(room: FakeRoom) {
  for (let i = 0; i < 50 && (await room.runAlarm()); i++);
}

/** A cria o desafio por link. */
async function linkRoom(mode: 'trivia' | 'jogador' | 'top5') {
  const a = await newPlayer('Ana Link');
  const created = await call('POST', '/api/live/rooms', { token: a.token, body: { mode, kind: 'link' } });
  expect(created.status).toBe(201);
  expect(created.json.kind).toBe('link');
  const code = created.json.code as string;
  return { a, code, room: rooms.room(code), ticketA: created.json.ticket as string };
}

/** Começa o jogo de um assento e passa a contagem regressiva. */
async function startSolo(room: FakeRoom, ws: FakeSocket) {
  await room.send(ws, { t: 'start' });
  expect(ws.state.phase).toBe('ready');
  clock += COUNTDOWN_MS;
  await settle(room);
  expect(ws.state.phase).toBe('playing');
}

const soloGame = <G>(room: FakeRoom, seat: number) => room.stored!.solo![seat].game as G;

describe('1x1 por link: fluxo completo', () => {
  it('A joga hoje, B joga dias depois: mesmo desafio, resultado para os dois e gravado no D1', async () => {
    const { a, code, room, ticketA } = await linkRoom('jogador');
    const wa = (await room.connect(ticketA))!;
    expect(wa.state).toMatchObject({ kind: 'link', phase: 'created', link: { me: { status: 'pending' }, opp: null } });

    // A joga sozinho (o oponente nem entrou ainda) e acerta em 3.
    await startSolo(room, wa);
    const secret = soloGame<JogadorGame>(room, 0).secretId;
    const others = players.filter((p) => p.id !== secret);
    for (const id of [others[0].id, others[1].id, secret]) await room.send(wa, { t: 'move', m: { t: 'guess', id } });
    expect(wa.state.phase).toBe('created');
    expect(wa.state.link.me).toMatchObject({ status: 'done', solved: true, attempts: 3 });
    expect(wa.state.result).toBeNull();
    await room.drop(wa);

    // Três dias depois, B abre o link: vê que A já jogou (sem spoiler) e joga.
    clock += 3 * DAY;
    await settle(room);
    const info = await call('GET', `/api/live/rooms/${code}`);
    expect(info.json).toMatchObject({ kind: 'link', players: ['Ana Link'], played: [true] });
    const b = await newPlayer('Beto Link');
    const joined = await call('POST', `/api/live/rooms/${code}/join`, { token: b.token });
    expect(joined.status).toBe(201);
    const wb = (await room.connect(joined.json.ticket))!;
    expect(wb.state.phase).toBe('waiting');
    expect(wb.state.link.opp).toMatchObject({ status: 'done', solved: true, attempts: 3 });
    // Entre aspas: um id curto ("erv") também aparece dentro de nomes de campo como "serverNow".
    expect(JSON.stringify(wb.state)).not.toContain(JSON.stringify(secret));

    await startSolo(room, wb);
    // Mesmo desafio para os dois, mesmo jogando em outro dia.
    expect(soloGame<JogadorGame>(room, 1).secretId).toBe(secret);
    for (const id of [others[0].id, secret]) await room.send(wb, { t: 'move', m: { t: 'guess', id } });

    // B acertou em 2: vence. O resultado aparece para os dois, com o jogo dos dois.
    expect(wb.state.phase).toBe('finished');
    expect(wb.state.result).toMatchObject({ winner: 1, reason: 'tentativas' });
    expect(wb.state.game.secretId).toBe(secret);
    expect(wb.state.game.me.guesses).toHaveLength(2);
    expect(wb.state.game.opp.guesses).toHaveLength(3);
    const wa2 = (await room.connect(ticketA))!;
    expect(wa2.state.result.winner).toBe(1);
    expect(wa2.state.game.me.guesses).toHaveLength(3);

    const rows = db.raw.prepare('SELECT player_id, opponent_id, mode, outcome, reason, data FROM live_results ORDER BY player_id = ? DESC').all(a.playerId) as any[];
    expect(rows.map((r) => [r.player_id, r.outcome])).toEqual([
      [a.playerId, 'loss'],
      [b.playerId, 'win'],
    ]);
    expect(rows[0].mode).toBe('1x1_jogador_do_dia');
    expect(JSON.parse(rows[0].data).kind).toBe('link');

    // Entra no ranking do 1x1 (e conta no contador público como um duelo).
    const board = await call('GET', '/api/leaderboard/1x1');
    expect(board.json.entries.map((e: any) => [e.nickname, e.wins])).toEqual([
      ['Beto Link', 1],
      ['Ana Link', 0],
    ]);
    const finalInfo = await call('GET', `/api/live/rooms/${code}`);
    expect(finalInfo.json).toMatchObject({ phase: 'finished', played: [true, true], winner: 1, expiresAt: null });
  });

  it('o desafio nunca é a diária de nenhum dia do prazo (Jogador, Top 5 e Trivia)', async () => {
    const created = clock;
    const today = '2026-12-05';
    const window = Array.from({ length: LINK_HORIZON_DAYS + 2 }, (_, i) => addDays(today, i - 1));
    // Calendário secreto a partir de amanhã: o prazo mistura dias do sorteio público e dias com sal.
    const cal: Calendar = { salt: 'ab'.repeat(32), since: addDays(today, 1) };
    const dailyPlayers = new Set(window.map((d) => jogadorDoDiaServer(d, cal).id));
    const dailyTop5 = new Set(window.map((d) => top5DoDiaServer(d, cal).id));
    const dailyPrompts = new Set(window.flatMap((d) => triviaDailyIds(d, cal)));
    const ctx = (seed: string, startsAt: number) => ({ seed, startsAt, seats: 1, cal, pickAt: created, horizonDays: LINK_HORIZON_DAYS });
    for (let i = 0; i < 25; i++) {
      const j = RULES.jogador.create(ctx(`s${i}`, created + 5 * DAY)) as JogadorGame;
      expect(dailyPlayers.has(j.secretId)).toBe(false);
      const r = RULES.top5.create(ctx(`s${i}`, created + 5 * DAY)) as Top5Game;
      expect(dailyTop5.has(r.roundId)).toBe(false);
      const t = RULES.trivia.create(ctx(`s${i}`, created + 5 * DAY)) as TriviaGame;
      expect(t.promptIds.some((p) => dailyPrompts.has(p))).toBe(false);
      expect(t.promptIds).toHaveLength(7);
      // Mesma semente + mesma data de sorteio = mesmo desafio, em qualquer dia.
      const again = RULES.trivia.create(ctx(`s${i}`, created + DAY)) as TriviaGame;
      expect(again.promptIds).toEqual(t.promptIds);
    }
  });

  it('Trivia por link: rounds no relógio de cada um; perguntas iguais; mais pontos vence', async () => {
    const { code, room, ticketA } = await linkRoom('trivia');
    const wa = (await room.connect(ticketA))!;
    const b = await newPlayer('Beto Trivia');
    const joined = await call('POST', `/api/live/rooms/${code}/join`, { token: b.token });
    const wb = (await room.connect(joined.json.ticket))!;

    const play = async (ws: FakeSocket, seat: number, pick: (i: number) => number | null) => {
      await startSolo(room, ws);
      const g = () => soloGame<TriviaGame>(room, seat);
      for (let i = 0; i < 7; i++) {
        const p = serverPromptById.get(g().promptIds[i])!;
        const idx = pick(i);
        await room.send(ws, { t: 'move', m: idx === null ? { t: 'pass' } : { t: 'answer', text: p.answers[idx].name } });
        // Sozinho, o round fecha na hora; a pausa entre rounds continua.
        clock += 6_000;
        await settle(room);
      }
    };
    // A acerta só a resposta mais comum em 3 rounds; B acerta todas.
    await play(wa, 0, (i) => (i < 3 ? 0 : null));
    expect(wa.state.link.me.status).toBe('done');
    expect(wb.state.link.opp.status).toBe('done');
    expect(wb.state.phase).toBe('waiting');
    clock += DAY;
    await play(wb, 1, () => 0);
    expect(soloGame<TriviaGame>(room, 1).promptIds).toEqual(soloGame<TriviaGame>(room, 0).promptIds);
    expect(wb.state.phase).toBe('finished');
    expect(wb.state.result).toMatchObject({ winner: 1, reason: 'pontos' });
    // No fim, round a round com a resposta dos dois.
    expect(wb.state.game.rounds).toHaveLength(7);
    expect(wb.state.game.rounds[0].opp.answerId).not.toBeNull();
    expect(wb.state.game.rounds[5].opp.answerId).toBeNull();
  });

  it('durante o seu jogo o oponente aparece só como situação, sem o jogo dele', async () => {
    const { code, room, ticketA } = await linkRoom('top5');
    const wa = (await room.connect(ticketA))!;
    const b = await newPlayer('Beto Top');
    const joined = await call('POST', `/api/live/rooms/${code}/join`, { token: b.token });
    const wb = (await room.connect(joined.json.ticket))!;
    await startSolo(room, wa);
    // B ainda não começou: não recebe jogo nenhum, só a situação de A.
    expect(wb.state.game).toBeNull();
    expect(wb.state.link.opp).toEqual({ status: 'playing' });
    // A não vê a resposta enquanto joga.
    expect(wa.state.game.answer).toBeUndefined();
    expect(wa.state.endsAt).toBe(wa.state.startsAt + RULES.top5.maxMs);
  });
});

describe('1x1 por link: tempo, desistência, prazo e revanche', () => {
  it('quem começa e some perde por tempo (o relógio continua correndo)', async () => {
    const { code, room, ticketA } = await linkRoom('top5');
    const wa = (await room.connect(ticketA))!;
    await startSolo(room, wa);
    await room.drop(wa);
    clock += RULES.top5.maxMs;
    await settle(room);
    expect(room.stored!.solo![0]).toMatchObject({ status: 'done', forfeited: false });

    const b = await newPlayer('Beto Tempo');
    const joined = await call('POST', `/api/live/rooms/${code}/join`, { token: b.token });
    const wb = (await room.connect(joined.json.ticket))!;
    await startSolo(room, wb);
    const g = soloGame<Top5Game>(room, 1);
    const letters = 'abcde';
    const right = [0, 1, 2, 3, 4].map((real) => letters[g.initial.indexOf(real)]).join('');
    await room.send(wb, { t: 'move', m: { t: 'order', order: right } });
    expect(wb.state.result).toMatchObject({ winner: 1, reason: 'acerto' });
    expect(wb.state.result.outcomes[0].status).toBe('tempo');
  });

  it('desistir conta como derrota; não dá para jogar duas vezes nem marcar "pronto"', async () => {
    const { code, room, ticketA } = await linkRoom('jogador');
    const wa = (await room.connect(ticketA))!;
    await startSolo(room, wa);
    await room.send(wa, { t: 'forfeit' });
    expect(wa.state.link.me).toMatchObject({ status: 'done', forfeited: true });
    await room.send(wa, { t: 'start' });
    expect(wa.last('error').error).toBe('você já jogou este desafio');
    await room.send(wa, { t: 'ready' });
    expect(wa.last('error').error).toMatch(/cada um joga quando quiser/);

    const b = await newPlayer('Beto Fica');
    const joined = await call('POST', `/api/live/rooms/${code}/join`, { token: b.token });
    const wb = (await room.connect(joined.json.ticket))!;
    await startSolo(room, wb);
    await room.send(wb, { t: 'move', m: { t: 'guess', id: players[0].id } });
    clock += RULES.jogador.maxMs;
    await settle(room);
    expect(wb.state.result).toMatchObject({ winner: 1, reason: 'desistencia' });
  });

  it('prazo de 7 dias: sem o segundo jogar, o desafio expira sem resultado', async () => {
    const t0 = clock;
    const { code, room, ticketA } = await linkRoom('jogador');
    const wa = (await room.connect(ticketA))!;
    await startSolo(room, wa);
    await room.send(wa, { t: 'forfeit' });
    await room.drop(wa);
    clock = t0 + LINK_TTL_MS - 1000;
    await settle(room);
    expect((await call('GET', `/api/live/rooms/${code}`)).status).toBe(200);
    clock += 2000;
    await settle(room);
    expect(room.stored).toBeUndefined();
    expect((await call('GET', `/api/live/rooms/${code}`)).status).toBe(404);
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM live_results').get()).toEqual({ n: 0 });
  });

  it('não expira com alguém no meio do jogo; sala ao vivo continua expirando em 2 h', () => {
    const t0 = clock;
    const s = newRoom('ABCDEF', 'top5', { playerId: 'a', nickname: 'A', ticketHash: 'h' }, t0, 'link');
    s.solo![0] = { status: 'playing', startsAt: t0 + LINK_TTL_MS - 10, doneAt: null, game: RULES.top5.create({ seed: 'x', startsAt: t0, seats: 1 }), forfeited: false };
    // `isExpired` importado indiretamente pela sala: checa direto pelo engine.
    return import('../src/live/engine').then(({ isExpired }) => {
      expect(isExpired(s, t0 + LINK_TTL_MS + 1)).toBe(false);
      const live = newRoom('ABCDEG', 'top5', { playerId: 'a', nickname: 'A', ticketHash: 'h' }, t0);
      expect(isExpired(live, t0 + 2 * 3_600_000)).toBe(true);
      expect(setReady(s as RoomState, 0, true, t0, RULES)).toMatchObject({ ok: false });
    });
  });

  it('revanche por link: um clique vira desafio novo para os dois', async () => {
    const { code, room, ticketA } = await linkRoom('jogador');
    const wa = (await room.connect(ticketA))!;
    const b = await newPlayer('Beto Revanche');
    const joined = await call('POST', `/api/live/rooms/${code}/join`, { token: b.token });
    const wb = (await room.connect(joined.json.ticket))!;
    for (const ws of [wa, wb]) {
      await startSolo(room, ws);
      await room.send(ws, { t: 'forfeit' });
    }
    expect(wa.state.result.reason).toBe('desistencia_dupla');
    const first = room.stored!.result!.matchId;
    await room.send(wb, { t: 'rematch' });
    expect(wa.state).toMatchObject({ phase: 'waiting', matchNo: 2, result: null, link: { me: { status: 'pending' }, opp: { status: 'pending' } } });
    await startSolo(room, wa);
    await room.send(wa, { t: 'forfeit' });
    await startSolo(room, wb);
    await room.send(wb, { t: 'move', m: { t: 'guess', id: soloGame<JogadorGame>(room, 1).secretId } });
    expect(wb.state.result.winner).toBe(1);
    expect(room.stored!.result!.matchId).not.toBe(first);
    expect(db.raw.prepare('SELECT COUNT(DISTINCT match_id) AS n FROM live_results').get()).toEqual({ n: 2 });
  });

  it('criar com tipo inválido é recusado; sem tipo continua sendo ao vivo', async () => {
    const a = await newPlayer('Ana Tipo');
    expect((await call('POST', '/api/live/rooms', { token: a.token, body: { mode: 'top5', kind: 'xyz' } })).status).toBe(400);
    const live = await call('POST', '/api/live/rooms', { token: a.token, body: { mode: 'top5' } });
    expect(live.json.kind).toBe('live');
  });
});
