import { beforeEach, describe, expect, it } from 'vitest';
import { fimDaSemana } from '../src/core/leagues';
import { duelStandings, insertLiveResults, insertPlayer } from '../src/db';
import { applyRankedMatch, closePendingRankedWeeks, closeRankedWeek, ensureEntry, entryOf, groupRows, rankedHistory, rankedOutcomes, rankedPlayer, recentSeen } from '../src/ranked/store';
import { createTestDb } from './d1-sqlite';

/** Rating, md3, pontos da semana, grupos e virada — no SQLite de verdade, com as migrations reais. */

const WEEK = '2026-11-30';
const T = Date.parse('2026-12-02T15:00:00Z'); // quarta da semana WEEK
let t: ReturnType<typeof createTestDb>;
let seq = 0;

beforeEach(() => {
  t = createTestDb();
  seq = 0;
});

async function jogador(id: string) {
  await insertPlayer(t.db, { id, nickname: id, key: id, tokenHash: `h-${id}`, now: T });
  return id;
}
/** Dá uma liga a um jogador sem jogar a md3. */
const colocar = (id: string, league: number, rating = 1000, placedAt = T - 30 * 86_400_000) =>
  t.raw.prepare('INSERT INTO ranked_players (player_id, rating, games, league, placed_at, updated_at) VALUES (?, ?, 10, ?, ?, ?)').run(id, rating, league, placedAt, T);
const partida = (a: string, b: string, winner: number | null, now = T, items: string[] = []) =>
  applyRankedMatch(t.db, { matchId: `m${++seq}`, players: [a, b], winner, items, now });

describe('fim de partida ranked', () => {
  it('mexe no rating dos dois e conta vitória/derrota; repetir a mesma partida não aplica de novo', async () => {
    const [a, b] = [await jogador('a'), await jogador('b')];
    const r = await applyRankedMatch(t.db, { matchId: 'x1', players: [a, b], winner: 0, items: ['f:um', 'c:dois'], now: T });
    expect(r).toMatchObject({ applied: true, deltas: [20, -20], points: [0, 0] });
    expect(await rankedPlayer(t.db, a)).toMatchObject({ rating: 1020, games: 1, wins: 1, losses: 0, league: null, lastOpponent: b });
    expect(await rankedPlayer(t.db, b)).toMatchObject({ rating: 980, games: 1, wins: 0, losses: 1 });
    expect((await recentSeen(t.db, [a, b])).sort()).toEqual(['c:dois', 'f:um']);
    expect(await applyRankedMatch(t.db, { matchId: 'x1', players: [a, b], winner: 0, items: [], now: T })).toMatchObject({ applied: false });
    expect(await rankedPlayer(t.db, a)).toMatchObject({ rating: 1020, games: 1 });
  });

  it('md3: sem liga nem pontos até a 3ª partida; depois a liga sai do rating (Ferro a Ouro)', async () => {
    const a = await jogador('a');
    for (let i = 0; i < 3; i++) {
      const adv = await jogador(`adv${i}`);
      expect((await rankedPlayer(t.db, a)).league).toBeNull();
      await partida(a, adv, 0);
    }
    const p = await rankedPlayer(t.db, a);
    expect(p.games).toBe(3);
    expect(p.rating).toBeGreaterThanOrEqual(1040);
    expect(p.league).toBe(3); // 3 vitórias: Ouro, o teto da colocação
    expect(await entryOf(t.db, WEEK, a)).toBeNull();
    // 2 vitórias: Prata; 1: Bronze; nenhuma: Ferro (cada um contra adversários novos).
    const ligas: (number | null)[] = [];
    for (const vitorias of [2, 1, 0]) {
      const z = await jogador(`z${vitorias}`);
      for (let i = 0; i < 3; i++) await partida(z, await jogador(`z${vitorias}adv${i}`), i < vitorias ? 0 : 1);
      ligas.push((await rankedPlayer(t.db, z)).league);
    }
    expect(ligas).toEqual([2, 1, 0]);
    // A 4ª partida já vale pontos da semana.
    await partida(a, await jogador('outro'), 0);
    expect(await entryOf(t.db, WEEK, a)).toMatchObject({ league: 3, points: 25 });
  });

  it('com liga: entra num grupo da semana e pontua (+25, bônus por liga acima, −10 com piso 0)', async () => {
    const [a, b] = [await jogador('a'), await jogador('b')];
    colocar(a, 2);
    colocar(b, 4);
    expect((await partida(a, b, 0)).points).toEqual([35, -10]);
    expect(await entryOf(t.db, WEEK, a)).toMatchObject({ league: 2, points: 35, games: 1, wins: 1 });
    expect(await entryOf(t.db, WEEK, b)).toMatchObject({ league: 4, points: 0, games: 1, wins: 0 });
    expect((await partida(a, b, 1)).points).toEqual([-10, 25]);
    expect((await entryOf(t.db, WEEK, a))!.points).toBe(25);
    // Grupos são por liga.
    expect((await entryOf(t.db, WEEK, a))!.groupId).not.toBe((await entryOf(t.db, WEEK, b))!.groupId);
  });

  it('só as 3 primeiras partidas da semana contra o mesmo adversário pontuam (o rating continua valendo)', async () => {
    const [a, b] = [await jogador('a'), await jogador('b')];
    colocar(a, 2);
    colocar(b, 2);
    for (let i = 0; i < 3; i++) expect((await partida(a, b, 0)).points).toEqual([25, -10]);
    const quarta = await partida(a, b, 0);
    expect(quarta.points).toEqual([0, 0]);
    expect(quarta.deltas[0]).toBeGreaterThan(0);
    expect(await entryOf(t.db, WEEK, a)).toMatchObject({ points: 75, games: 4 });
    // Na semana seguinte volta a pontuar.
    expect((await partida(a, b, 0, T + 7 * 86_400_000)).points).toEqual([25, -10]);
  });

  it('grupos têm até 20: o 21º da liga abre outro grupo', async () => {
    const ids: number[] = [];
    for (let i = 0; i < 21; i++) ids.push((await ensureEntry(t.db, WEEK, await jogador(`p${i}`), 3)).groupId);
    expect(new Set(ids.slice(0, 20)).size).toBe(1);
    expect(ids[20]).not.toBe(ids[0]);
    expect(await groupRows(t.db, ids[0])).toHaveLength(20);
    // Idempotente.
    expect((await ensureEntry(t.db, WEEK, 'p0', 3)).groupId).toBe(ids[0]);
  });

  it('partidas ranked ficam fora do ranking do 1x1', async () => {
    const [a, b] = [await jogador('a'), await jogador('b')];
    const linha = (matchId: string, mode: string, playerId: string, opponentId: string, outcome: 'win' | 'loss') => ({
      matchId, playerId, opponentId, mode, date: '2026-12-02', outcome, reason: 'vida', status: 'ok', score: 1, attempts: 1, timeMs: 1, data: {}, now: T,
    });
    await insertLiveResults(t.db, [linha('r1', 'ranked_duelo', a, b, 'win'), linha('r1', 'ranked_duelo', b, a, 'loss'), linha('d1', '1x1_duelo', a, b, 'win'), linha('d1', '1x1_duelo', b, a, 'loss')]);
    const todos = await duelStandings(t.db, [], '2026-12-01', '2026-12-03');
    expect(todos.find((r) => r.playerId === a)).toMatchObject({ wins: 1, played: 1 });
  });
});

describe('virada da semana', () => {
  const fim = fimDaSemana(WEEK);

  async function semanaCom(n: number, league: number) {
    const ids: string[] = [];
    for (let i = 0; i < n; i++) {
      const id = await jogador(`p${String(i).padStart(2, '0')}`);
      colocar(id, league, 1000 + (n - i));
      const e = await ensureEntry(t.db, WEEK, id, league);
      t.raw.prepare('UPDATE ranked_entries SET points = ?, games = 6, wins = ? WHERE week = ? AND player_id = ?').run((n - i) * 10, n - i, WEEK, id);
      ids.push(id);
      void e;
    }
    // A virada procura as semanas pelas partidas gravadas.
    t.raw.prepare('INSERT INTO ranked_matches (match_id, week, player_a, player_b, winner, delta_a, delta_b, points_a, points_b, created_at) VALUES (?, ?, ?, ?, NULL, 0, 0, 0, 0, ?)').run('seed', WEEK, ids[0], ids[1], T);
    return ids;
  }

  it('não fecha antes de segunda 00h00', async () => {
    await semanaCom(20, 3);
    expect(await closeRankedWeek(t.db, WEEK, fim - 1)).toMatchObject({ closed: false });
    expect(await closePendingRankedWeeks(t.db, new Date(fim - 1))).toEqual([]);
  });

  it('top 3 sobe (o 1º, duas ligas), últimos 3 caem, o resto fica; rodar de novo não muda nada', async () => {
    const ids = await semanaCom(20, 3);
    expect(await closePendingRankedWeeks(t.db, new Date(fim))).toEqual([WEEK]);
    const liga = async (id: string) => (await rankedPlayer(t.db, id)).league;
    expect(await Promise.all(ids.slice(0, 3).map(liga))).toEqual([5, 4, 4]);
    expect(await Promise.all(ids.slice(17).map(liga))).toEqual([2, 2, 2]);
    expect(await liga(ids[10])).toBe(3);
    expect(await entryOf(t.db, WEEK, ids[0])).toMatchObject({ result: 'subiu', newLeague: 5 });
    expect(await entryOf(t.db, WEEK, ids[19])).toMatchObject({ result: 'caiu', newLeague: 2 });
    expect(await closePendingRankedWeeks(t.db, new Date(fim + 1000))).toEqual([]);
    expect(await closeRankedWeek(t.db, WEEK, fim + 2000)).toMatchObject({ closed: false });
    expect(await liga(ids[0])).toBe(5);
  });

  it('quem tinha liga e não jogou na semana cai uma; Ferro e recém-colocados ficam', async () => {
    await semanaCom(8, 3);
    const parado = await jogador('parado');
    const ferro = await jogador('ferro');
    const novo = await jogador('novo');
    colocar(parado, 5);
    colocar(ferro, 0);
    colocar(novo, 2, 1000, T); // colocado no meio da semana
    await closePendingRankedWeeks(t.db, new Date(fim));
    expect((await rankedPlayer(t.db, parado)).league).toBe(4);
    expect((await rankedPlayer(t.db, ferro)).league).toBe(0);
    expect((await rankedPlayer(t.db, novo)).league).toBe(2);
  });
});

describe('histórico do jogador', () => {
  it('lista as partidas da mais nova para a mais antiga, do lado de quem pede, com os pontos da semana', async () => {
    const [a, b, c] = [await jogador('a'), await jogador('b'), await jogador('c')];
    colocar(a, 2);
    colocar(b, 2);
    await partida(a, b, 0, T);
    await partida(c, a, 0, T + 1000);
    await partida(a, b, null, T + 2000);
    expect(await rankedOutcomes(t.db, a)).toEqual(['win', 'loss', 'draw']);
    expect(await rankedOutcomes(t.db, c)).toEqual(['win']);
    const h = await rankedHistory(t.db, a);
    expect(h.map((r) => [r.opponent, r.outcome, r.points])).toEqual([
      ['b', 'draw', 0],
      ['c', 'loss', -10],
      ['b', 'win', 25],
    ]);
    // Sem o resultado do 1x1 gravado, a linha vem sem o resumo.
    expect(h[0]).toMatchObject({ reason: null, data: null });
    expect((await rankedHistory(t.db, b)).map((r) => r.outcome)).toEqual(['draw', 'loss']);
    expect(await rankedHistory(t.db, a, 1)).toHaveLength(1);
  });
});
