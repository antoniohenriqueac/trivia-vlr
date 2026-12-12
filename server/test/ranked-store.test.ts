import { beforeEach, describe, expect, it } from 'vitest';
import { fimDaSemana, ordenarGrupo, zonas } from '../src/core/leagues';
import { duelStandings, insertLiveResults, insertPlayer } from '../src/db';
import { applyRankedMatch, avatarOf, divisionCounts, insertLink, setAvatarHidden, setLinkAvatar, closePendingRankedWeeks, closeRankedWeek, ensureEntry, entryOf, groupRows, rankedHistory, rankedOutcomes, rankedPlayer, recentSeen, gravarTemporada, leagueRows, leagueCounts, rankedGeral, rankedTop, primeirosDasLigas, registrarPrimeiros, selosDe, subiramDeLiga, topDaSemana } from '../src/ranked/store';
import { FIM_TEMPORADA, FUNDADOR_ATE } from '../../src/game/temporada';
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
    // Terminou a colocação: já entra num grupo da semana, com 0 ponto e 0 partida.
    expect(await entryOf(t.db, WEEK, a)).toMatchObject({ league: 3, points: 0, games: 0 });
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

  it('o dono do site joga, mas não entra em grupo nem aparece nos rankings; o adversário pontua', async () => {
    const [dono, b, c] = [await jogador('opalatv'), await jogador('b'), await jogador('c')];
    colocar(dono, 2);
    colocar(b, 2);
    colocar(c, 2);
    expect((await partida(dono, b, 0)).points).toEqual([0, -10]);
    expect((await partida(b, dono, 0)).points).toEqual([25, 0]);
    expect(await entryOf(t.db, WEEK, dono)).toBeNull();
    expect(await entryOf(t.db, WEEK, b)).toMatchObject({ points: 25, games: 2 });
    expect((await rankedPlayer(t.db, dono)).games).toBe(12); // as partidas dele contam para o rating
    expect((await leagueRows(t.db, 2, WEEK)).map((r) => r.nickname).sort()).toEqual(['b', 'c']);
    expect((await rankedGeral(t.db, WEEK)).map((r) => r.nickname).sort()).toEqual(['b', 'c']);
    expect((await rankedTop(t.db, 0)).map((r) => r.nickname).sort()).toEqual(['b', 'c']);
    expect((await leagueCounts(t.db, 9))[2]).toBe(2);
    // Dono terminando a colocação também não ganha grupo.
    t.raw.prepare('DELETE FROM ranked_players WHERE player_id = ?').run(dono);
    for (let i = 0; i < 3; i++) await partida(dono, await jogador(`d${i}`), 0);
    expect((await rankedPlayer(t.db, dono)).league).toBe(3);
    expect(await entryOf(t.db, WEEK, dono)).toBeNull();
  });

  it('quem entrou no grupo pela colocação e não jogou mais na semana não cai', () => {
    const e = (playerId: string, points: number, games: number) => ({ playerId, points, games, wins: 0, rating: 1000, division: 2 });
    const grupo = ordenarGrupo([...Array.from({ length: 8 }, (_, i) => e(`j${i}`, 100 - i, 6)), e('novo', 0, 0), e('perdeu', 0, 1)]);
    const z = zonas(grupo, 2);
    expect(z[grupo.findIndex((r) => r.playerId === 'novo')]).toBeNull();
    expect(z[grupo.findIndex((r) => r.playerId === 'perdeu')]).toBe('cai');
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

  it('os 2 primeiros sobem duas divisões, do 3º ao 5º sobem uma, os 2 últimos caem uma; rodar de novo não muda nada', async () => {
    const ids = await semanaCom(20, 3); // todos no Ouro 1
    // O 3º já estava no Ouro 3: subir uma divisão o leva ao Platina 1.
    t.raw.prepare('UPDATE ranked_players SET division = 3 WHERE player_id = ?').run(ids[2]);
    t.raw.prepare('UPDATE ranked_entries SET division = 3 WHERE player_id = ?').run(ids[2]);
    expect(await closePendingRankedWeeks(t.db, new Date(fim))).toEqual([WEEK]);
    const onde = async (id: string) => {
      const p = await rankedPlayer(t.db, id);
      return [p.league, p.division];
    };
    expect(await Promise.all(ids.slice(0, 6).map(onde))).toEqual([[3, 3], [3, 3], [4, 1], [3, 2], [3, 2], [3, 1]]);
    expect(await Promise.all(ids.slice(17).map(onde))).toEqual([[3, 1], [2, 3], [2, 3]]);
    expect(await entryOf(t.db, WEEK, ids[0])).toMatchObject({ result: 'subiu', league: 3, division: 1, newLeague: 3, newDivision: 3 });
    expect(await entryOf(t.db, WEEK, ids[2])).toMatchObject({ result: 'subiu', division: 3, newLeague: 4, newDivision: 1 });
    expect(await entryOf(t.db, WEEK, ids[19])).toMatchObject({ result: 'caiu', newLeague: 2, newDivision: 3 });
    expect(await entryOf(t.db, WEEK, ids[10])).toMatchObject({ result: 'ficou', newLeague: 3, newDivision: 1 });
    expect(await closePendingRankedWeeks(t.db, new Date(fim + 1000))).toEqual([]);
    expect(await closeRankedWeek(t.db, WEEK, fim + 2000)).toMatchObject({ closed: false });
    expect(await onde(ids[0])).toEqual([3, 3]);
  });

  it('a entrada da semana guarda a divisão que o jogador tinha', async () => {
    const id = await jogador('div');
    colocar(id, 4);
    t.raw.prepare('UPDATE ranked_players SET division = 2 WHERE player_id = ?').run(id);
    expect(await ensureEntry(t.db, WEEK, id, 4)).toMatchObject({ league: 4, division: 2 });
  });

  it('quem tinha liga e não jogou na semana cai uma divisão; Ferro 1 e recém-colocados ficam', async () => {
    await semanaCom(8, 3);
    const parado = await jogador('parado');
    const parado3 = await jogador('parado3');
    const ferro2 = await jogador('ferro2');
    colocar(parado3, 5);
    colocar(ferro2, 0);
    t.raw.prepare('UPDATE ranked_players SET division = 3 WHERE player_id = ?').run(parado3);
    t.raw.prepare('UPDATE ranked_players SET division = 2 WHERE player_id = ?').run(ferro2);
    const ferro = await jogador('ferro');
    const novo = await jogador('novo');
    colocar(parado, 5);
    colocar(ferro, 0);
    colocar(novo, 2, 1000, T); // colocado no meio da semana
    await closePendingRankedWeeks(t.db, new Date(fim));
    // Da divisão 1, cai para a 3 da liga de baixo; da 3, para a 2 da mesma liga.
    expect(await rankedPlayer(t.db, parado)).toMatchObject({ league: 4, division: 3 });
    expect(await rankedPlayer(t.db, parado3)).toMatchObject({ league: 5, division: 2 });
    expect(await rankedPlayer(t.db, ferro2)).toMatchObject({ league: 0, division: 1 });
    expect(await rankedPlayer(t.db, ferro)).toMatchObject({ league: 0, division: 1 });
    expect((await rankedPlayer(t.db, novo)).league).toBe(2);
  });
});

describe('foto de perfil', () => {
  it('com Discord e Google vinculados, vale a foto atualizada por último; escondida, não aparece', async () => {
    const id = await jogador('foto');
    await insertLink(t.db, { playerId: id, provider: 'discord', externalId: '111111', name: 'd', now: T });
    await insertLink(t.db, { playerId: id, provider: 'google', externalId: 'g-1', name: 'g', now: T });
    expect(await avatarOf(t.db, id)).toEqual({ url: null, hidden: false, has: false, custom: null, source: null, linkPhotos: [] });
    await setLinkAvatar(t.db, 'discord', '111111', 'https://cdn.discordapp.com/avatars/111111/a.png', T);
    await setLinkAvatar(t.db, 'google', 'g-1', 'https://lh3.googleusercontent.com/a/x', T + 1000);
    expect((await avatarOf(t.db, id)).url).toBe('https://lh3.googleusercontent.com/a/x');
    await setLinkAvatar(t.db, 'discord', '111111', 'https://cdn.discordapp.com/avatars/111111/b.png', T + 2000);
    expect((await avatarOf(t.db, id)).url).toBe('https://cdn.discordapp.com/avatars/111111/b.png');
    await setAvatarHidden(t.db, id, true);
    expect(await avatarOf(t.db, id)).toEqual({ url: null, hidden: true, has: true, custom: null, source: null, linkPhotos: ['discord', 'google'] });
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

describe('ranking das ligas', () => {
  it('conta os jogadores de cada divisão da liga', async () => {
    for (const [id, league, div] of [['a', 3, 1], ['b', 3, 2], ['c', 3, 2], ['d', 3, 3], ['e', 3, 1], ['f', 4, 1]] as const) {
      await jogador(id);
      t.raw.prepare('INSERT INTO ranked_players (player_id, rating, games, league, division, placed_at, updated_at) VALUES (?, 1000, 10, ?, ?, ?, ?)').run(id, league, div, T, T);
    }
    expect(await divisionCounts(t.db, 3, 3)).toEqual([2, 2, 1]);
    expect(await divisionCounts(t.db, 4, 3)).toEqual([1, 0, 0]);
    expect(await divisionCounts(t.db, 8, 1)).toEqual([0]);
  });
});

describe('lista por divisão', () => {
  it('leagueRows só com a divisão pedida', async () => {
    for (const [id, div] of [['a', 1], ['b', 2], ['c', 2], ['d', 3]] as const) {
      await jogador(id);
      t.raw.prepare('INSERT INTO ranked_players (player_id, rating, games, league, division, placed_at, updated_at) VALUES (?, 1000, 10, 3, ?, ?, ?)').run(id, div, T, T);
    }
    expect((await leagueRows(t.db, 3, WEEK, 100, 2)).map((r) => r.playerId).sort()).toEqual(['b', 'c']);
    expect((await leagueRows(t.db, 3, WEEK, 100, 3)).map((r) => r.playerId)).toEqual(['d']);
    expect(await leagueRows(t.db, 3, WEEK)).toHaveLength(4);
  });
});

describe('selos e temporada', () => {
  const fim = fimDaSemana(WEEK);
  const pôr = async (id: string, league: number, division = 1, rating = 1000, placedAt: number | null = T) => {
    await jogador(id);
    t.raw.prepare('INSERT INTO ranked_players (player_id, rating, games, league, division, placed_at, updated_at) VALUES (?, ?, 10, ?, ?, ?, ?)').run(id, rating, league, division, placedAt, T);
  };

  it('1º a chegar: fica com quem está na liga (ou acima) na virada; não troca depois', async () => {
    await pôr('ouro', 3, 3);
    expect(await registrarPrimeiros(t.db, WEEK, fim)).toEqual([]);
    await pôr('plat', 4, 1, 1100);
    await pôr('plat2', 4, 2, 1050);
    expect(await registrarPrimeiros(t.db, WEEK, fim)).toEqual([4]);
    expect((await primeirosDasLigas(t.db)).map((f) => [f.league, f.nickname])).toEqual([[4, 'plat2']]);
    await pôr('dima', 5, 1);
    expect(await registrarPrimeiros(t.db, '2026-12-07', fim + 1)).toEqual([5]);
    expect((await primeirosDasLigas(t.db)).map((f) => [f.league, f.nickname])).toEqual([[5, 'dima'], [4, 'plat2']]);
    expect((await selosDe(t.db, 'plat2')).primeiros).toEqual([4]);
  });

  it('fundador: terminou a MD3 antes do corte', async () => {
    await pôr('cedo', 2, 1, 1000, FUNDADOR_ATE - 1);
    await pôr('tarde', 2, 1, 1000, FUNDADOR_ATE);
    await jogador('nunca');
    expect((await selosDe(t.db, 'cedo')).fundador).toBe(true);
    expect((await selosDe(t.db, 'tarde')).fundador).toBe(false);
    expect(await selosDe(t.db, 'nunca')).toEqual({ fundador: false, primeiros: [], temporadas: [] });
  });

  it('o fim da temporada grava o elo de quem tem liga, uma vez só', async () => {
    await pôr('a', 4, 2, 1200);
    await jogador('sem');
    expect(await gravarTemporada(t.db, FIM_TEMPORADA - 1)).toBe(false);
    expect(await gravarTemporada(t.db, FIM_TEMPORADA)).toBe(true);
    t.raw.prepare('UPDATE ranked_players SET league = 6 WHERE player_id = ?').run('a');
    expect(await gravarTemporada(t.db, FIM_TEMPORADA + 1)).toBe(false);
    expect((await selosDe(t.db, 'a')).temporadas).toEqual([{ season: 1, league: 4, division: 2 }]);
    expect((await selosDe(t.db, 'sem')).temporadas).toEqual([]);
  });

  it('top da semana e quem subiu de liga na última virada', async () => {
    for (const [id, pts] of [['x', 30], ['y', 50], ['z', 0]] as const) {
      await pôr(id, 3, 3);
      await ensureEntry(t.db, WEEK, id, 3);
      t.raw.prepare('UPDATE ranked_entries SET points = ?, games = 3, wins = 1 WHERE week = ? AND player_id = ?').run(pts, WEEK, id);
    }
    expect((await topDaSemana(t.db, WEEK)).map((r) => r.nickname)).toEqual(['y', 'x']);
    expect(await subiramDeLiga(t.db)).toEqual({ week: null, rows: [] });
    t.raw.prepare('INSERT INTO ranked_weeks (week, closed_at) VALUES (?, ?)').run(WEEK, fim);
    t.raw.prepare("UPDATE ranked_entries SET result = 'subiu', new_league = 4, new_division = 1 WHERE player_id = 'y'").run();
    t.raw.prepare("UPDATE ranked_entries SET result = 'subiu', new_league = 3, new_division = 3 WHERE player_id = 'x'").run();
    const s = await subiramDeLiga(t.db);
    expect(s.week).toBe(WEEK);
    expect(s.rows.map((r) => [r.nickname, r.de, r.para, r.division])).toEqual([['y', 3, 4, 1]]);
  });

  it('a virada já registra o 1º a chegar', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) {
      const id = `g${i}`;
      await pôr(id, 3, 3, 1000 + i);
      await ensureEntry(t.db, WEEK, id, 3);
      t.raw.prepare('UPDATE ranked_entries SET points = ?, games = 6, wins = 3 WHERE week = ? AND player_id = ?').run(100 - i, WEEK, id);
      ids.push(id);
    }
    t.raw.prepare('INSERT INTO ranked_matches (match_id, week, player_a, player_b, winner, delta_a, delta_b, points_a, points_b, created_at) VALUES (?, ?, ?, ?, NULL, 0, 0, 0, 0, ?)').run('seed', WEEK, ids[0], ids[1], T);
    expect(await closePendingRankedWeeks(t.db, new Date(fim))).toEqual([WEEK]);
    const f = await primeirosDasLigas(t.db);
    expect(f.map((x) => x.league)).toEqual([4]);
    expect(ids).toContain(f[0].nickname);
  });
});
