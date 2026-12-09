import { describe, expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { addDays } from '../src/game/daily';
import { PROMPTS_PER_GAME, pointsForRarity, scoreAnswer } from '../src/game/scoring';
import { serverCategories, serverPromptById, serverPrompts } from '../server/src/catalog';
import { acceptsSubmissions, isClosed, isDateKey, periodRange, weekRange } from '../server/src/core/dates';
import { validateNickname, withSuffix } from '../server/src/core/nickname';
import { checkJogador, checkTop5, jogadorScore, orderToLetters, top5Score } from '../server/src/core/puzzles';
import { leaderboardView, rankStandings } from '../server/src/core/ranking';
import {
  MIN_SAMPLE,
  dailyPromptIds,
  gradeTrivia,
  normalizeTrivia,
  parseTriviaSubmission,
  realPoints,
  realRarity,
  triviaRawScore,
  type DayAnswerStats,
} from '../server/src/core/trivia';
import { jogadorDoDia, MAX_PALPITES } from '../src/game/jogador';
import { players } from '../server/data/players';
import { ordemInicial } from '../src/game/top5';

/** Testes do núcleo do servidor (código puro, sem Worker/D1). A API completa é testada em server/test. */

describe('catálogo da Trivia (só no servidor)', () => {
  it('server/src/catalog.ts importa TODOS os JSON de server/data/categories (nenhum esquecido)', () => {
    const dir = fileURLToPath(new URL('../server/data/categories/', import.meta.url));
    const files = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')).sort();
    expect(serverCategories.map((c) => c.id).sort()).toEqual(files);
  });

  it('a diária pública (algoritmo de antes do sal) tem 7 perguntas diferentes', () => {
    for (let d = '2026-12-01'; d <= '2027-02-01'; d = addDays(d, 1)) {
      const ids = dailyPromptIds(d, serverPrompts);
      expect(new Set(ids).size).toBe(PROMPTS_PER_GAME);
    }
  });
});

const DATE = '2026-12-05';
const ids = dailyPromptIds(DATE, serverPrompts);
const prompt = (i: number) => serverPromptById.get(ids[i])!;

function body(inputs: (string | null)[], start = 1_000_000) {
  return {
    rounds: ids.map((promptId, i) => ({
      promptId,
      input: inputs[i] ?? null,
      usedHint: false,
      startedAt: start + i * 40_000,
      answeredAt: start + i * 40_000 + 4_000,
    })),
  };
}

describe('validação das respostas da Trivia no servidor', () => {
  it('usa o mesmo matching do site: nome, alias, sem acento/caixa e typo leve', () => {
    const a = prompt(0).answers[0];
    const typo = a.name.length > 8 ? a.name.slice(0, -1) : a.name;
    const sub = parseTriviaSubmission(body([a.name.toUpperCase(), ...(a.aliases?.length ? [a.aliases[0]] : [a.name]), typo]))!;
    const g = gradeTrivia(sub, ids, serverPromptById);
    expect(g.ok).toBe(true);
    if (!g.ok) return;
    expect(g.rounds[0].answerId).toBe(a.id);
    expect(g.rounds.slice(3).every((r) => r.answerId === null)).toBe(true);
  });

  it('não aceita resposta de outra pergunta nem texto aleatório', () => {
    const other = serverPrompts.find((p) => !ids.includes(p.id) && p.categoryId !== prompt(0).categoryId)!;
    const foreign = other.answers.find((x) => !prompt(0).answers.some((y) => y.name === x.name))!;
    const g = gradeTrivia(parseTriviaSubmission(body([foreign.name, 'qwertyuiop']))!, ids, serverPromptById);
    expect(g.ok && g.rounds[0].answerId).toBe(null);
    expect(g.ok && g.rounds[1].answerId).toBe(null);
  });

  it('recusa formato inválido e perguntas fora da diária', () => {
    expect(parseTriviaSubmission({ rounds: [] })).toBeNull();
    expect(parseTriviaSubmission({ rounds: body([]).rounds.map((r) => ({ ...r, input: 'x'.repeat(61) })) })).toBeNull();
    const wrongDay = parseTriviaSubmission(body([]))!;
    expect(gradeTrivia(wrongDay, dailyPromptIds('2026-12-06', serverPrompts), serverPromptById).ok).toBe(false);
  });

  it('sanity check de tempo: rápido demais, depois do tempo, sem tempo ou rounds sobrepostos', () => {
    const name = prompt(0).answers[0].name;
    const b = body([name, name, name, name]);
    b.rounds[1].input = prompt(1).answers[0].name;
    b.rounds[1].answeredAt = b.rounds[1].startedAt + 200;
    b.rounds[2].input = prompt(2).answers[0].name;
    b.rounds[2].answeredAt = b.rounds[2].startedAt + 34_000;
    b.rounds[3].input = prompt(3).answers[0].name;
    (b.rounds[3] as { startedAt: number | null }).startedAt = null;
    const g = gradeTrivia(parseTriviaSubmission(b)!, ids, serverPromptById);
    expect(g.ok).toBe(true);
    if (!g.ok) return;
    expect(g.rounds.map((r) => r.flag ?? 'ok').slice(0, 4)).toEqual([
      'ok',
      'resposta rápida demais',
      'resposta depois do tempo',
      'sem tempos do round',
    ]);
    const overlap = body([]);
    overlap.rounds[2].startedAt = overlap.rounds[1].startedAt;
    expect(gradeTrivia(parseTriviaSubmission(overlap)!, ids, serverPromptById).ok).toBe(false);
  });
});

describe('fórmula da raridade real', () => {
  const stats = (n: number, c: number): DayAnswerStats => ({ submissions: n, counts: { p: { a: c } } });

  it('com menos de MIN_SAMPLE envios usa a raridade estimada (fallback)', () => {
    expect(MIN_SAMPLE).toBe(20);
    expect(realRarity(stats(19, 19), 'p', 'a', 3)).toBe(3);
  });

  it('a partir de MIN_SAMPLE usa 100 × c / N', () => {
    expect(realRarity(stats(20, 1), 'p', 'a', 50)).toBe(5);
    expect(realRarity(stats(200, 100), 'p', 'a', 1)).toBe(50);
  });

  it('menos gente respondeu → mais pontos, na mesma curva de zonas do site', () => {
    const byId = serverPromptById;
    const p = prompt(0);
    const a = p.answers[0];
    const pts = (c: number) => realPoints({ submissions: 100, counts: { [p.id]: { [a.id]: c } } }, p.id, a.id, false, byId).points;
    expect(pts(1)).toBe(pointsForRarity(1));
    expect(pts(1)).toBeGreaterThan(pts(10));
    expect(pts(10)).toBeGreaterThan(pts(60));
    expect(pts(1)).toBe(950); // 1% → zona lendária
    expect(pts(60)).toBe(100);
    const hint = realPoints({ submissions: 100, counts: { [p.id]: { [a.id]: 1 } } }, p.id, a.id, true, byId).points;
    expect(hint).toBe(scoreAnswer(1, true));
  });

  it('pontuação da partida e normalização 0–1000', () => {
    const answers = ids.map((promptId) => ({ promptId, answerId: serverPromptById.get(promptId)!.answers[0].id, usedHint: false }));
    const s: DayAnswerStats = { submissions: 100, counts: Object.fromEntries(ids.map((id, i) => [id, { [answers[i].answerId]: 1 }])) };
    expect(triviaRawScore(answers, s, serverPromptById)).toBe(7 * 950);
    expect(normalizeTrivia(7000)).toBe(1000);
    expect(normalizeTrivia(3500)).toBe(500);
    expect(triviaRawScore([{ promptId: ids[0], answerId: null, usedHint: false }], s, serverPromptById)).toBe(0);
  });
});

describe('Jogador do dia e Top 5 (validação no servidor)', () => {
  const secret = jogadorDoDia(DATE, players).id;
  const others = players.filter((p) => p.id !== secret).map((p) => p.id);

  it('pontos normalizados', () => {
    expect([1, 2, 8].map((n) => jogadorScore(true, n))).toEqual([1000, 900, 300]);
    expect(jogadorScore(false, MAX_PALPITES)).toBe(0);
    expect([1, 2, 3].map((n) => top5Score(true, n, 5))).toEqual([1000, 800, 600]);
    expect(top5Score(false, 4, 3)).toBe(150);
  });

  it('Jogador do dia: confere contra o secreto, não contra o que o cliente diz', () => {
    expect(checkJogador({ guesses: [secret], won: false }, secret)).toMatchObject({ ok: true, won: true, attempts: 1, score: 1000 });
    expect(checkJogador({ guesses: others.slice(0, 8), won: true }, secret)).toMatchObject({ ok: true, won: false, score: 0 });
    expect(checkJogador({ guesses: others.slice(0, 3) }, secret).ok).toBe(false); // não terminou
    expect(checkJogador({ guesses: [others[0], others[0], secret] }, secret).ok).toBe(false); // repetido
    expect(checkJogador({ guesses: others.slice(0, 9) }, secret).ok).toBe(false); // passou do limite
  });

  it('Top 5: só permutações válidas (em letras), termina no acerto ou na 4ª', () => {
    const initial = ordemInicial('qualquer', DATE);
    const L = (o: number[]) => orderToLetters(o, initial);
    const c = (guesses: unknown[]) => checkTop5({ guesses }, initial);
    expect(c([L([0, 1, 2, 3, 4])])).toMatchObject({ ok: true, won: true, score: 1000 });
    expect(c([L([0, 1, 2, 4, 3]), L([0, 1, 2, 3, 4])])).toMatchObject({ won: true, attempts: 2, score: 800 });
    expect(c([L([0, 1, 2, 3, 4]), L([1, 0, 2, 3, 4])]).ok).toBe(false);
    expect(c(['aaaaa']).ok).toBe(false);
    expect(c([L([1, 0, 2, 3, 4])]).ok).toBe(false);
    // O formato antigo (colocações em dígitos) deixava "01234" ganhar sempre: agora é recusado.
    expect(c(['01234']).ok).toBe(false);
  });
});

describe('apelidos', () => {
  it('valida tamanho, caracteres e palavrão básico (inclusive leetspeak)', () => {
    expect(validateNickname('Sacy')).toMatchObject({ ok: true, key: 'sacy' });
    expect(validateNickname('João_Br.')).toMatchObject({ ok: true, nickname: 'João_Br.' });
    for (const bad of ['ab', 'x'.repeat(21), '<b>oi</b>', 'c4r4lh0', 'PORRA', 'filho da puta', 'admin', null]) {
      expect(validateNickname(bad).ok, String(bad)).toBe(false);
    }
    // Sem falso positivo em palavras comuns.
    for (const fine of ['Computador', 'Paulo Cunha', 'Rolando', 'Cúpula', 'Pauleta']) expect(validateNickname(fine).ok, fine).toBe(true);
  });

  it('sufixo respeita o tamanho máximo', () => {
    expect(withSuffix('Abcdefghijklmnopqrst', 4821)).toBe('Abcdefghijklmno 4821');
  });
});

describe('datas (America/Sao_Paulo) e janela de envio', () => {
  const at = (iso: string) => new Date(iso);
  it('aceita hoje e ontem até 2h de Brasília', () => {
    expect(acceptsSubmissions('2026-12-05', at('2026-12-05T18:00:00Z')).ok).toBe(true);
    expect(acceptsSubmissions('2026-12-04', at('2026-12-05T04:59:00Z')).ok).toBe(true);
    expect(acceptsSubmissions('2026-12-04', at('2026-12-05T05:01:00Z')).ok).toBe(false);
    expect(acceptsSubmissions('2026-12-06', at('2026-12-05T18:00:00Z')).ok).toBe(false);
    expect(isClosed('2026-12-04', at('2026-12-05T05:01:00Z'))).toBe(true);
    expect(isClosed('2026-12-05', at('2026-12-05T05:01:00Z'))).toBe(false);
  });
  it('datas e períodos', () => {
    expect(isDateKey('2026-02-30')).toBe(false);
    expect(weekRange('2026-12-05')).toEqual({ from: '2026-11-30', to: '2026-12-06' });
    expect(weekRange('2026-11-30')).toEqual({ from: '2026-11-30', to: '2026-12-06' });
    expect(periodRange('all', '2026-12-05')).toEqual({ from: '2026-12-01', to: '2026-12-05' });
  });
});

describe('ranking', () => {
  it('posição de competição (empate divide), top N e posição de quem está fora do top', () => {
    const rows = [
      { playerId: 'a', nickname: 'A', score: 10, days: 1 },
      { playerId: 'b', nickname: 'B', score: 30, days: 1 },
      { playerId: 'c', nickname: 'C', score: 10, days: 1 },
      { playerId: 'd', nickname: 'D', score: 5, days: 1 },
    ];
    expect(rankStandings(rows).map((r) => [r.playerId, r.rank])).toEqual([['b', 1], ['a', 2], ['c', 2], ['d', 4]]);
    const v = leaderboardView(rows, 'd', 2);
    expect(v.entries).toHaveLength(2);
    expect(v.me).toMatchObject({ playerId: 'd', rank: 4 });
    expect(v.totalPlayers).toBe(4);
  });
});

describe('raridade aprendida', async () => {
  const { learnedRarity, learnedPrompt } = await import('../server/src/core/trivia');
  it('sem dados é a estimativa; com muitos dados vira a fração real', () => {
    expect(learnedRarity(12, 0, 0)).toBe(12);
    expect(learnedRarity(12, 500, 1000)).toBeCloseTo(48.9, 1);
    expect(learnedRarity(12, 0, 1000)).toBeLessThan(1);
    expect(learnedRarity(0.5, 0, 10_000)).toBe(0.1);
  });
  it('troca só a raridade e não mexe no catálogo', () => {
    const p = { id: 'x', answers: [{ id: 'a', rarity: 50 }, { id: 'b', rarity: 50 }] };
    const l = learnedPrompt(p, { plays: 100, counts: { a: 90, b: 10 } });
    expect(l.answers.map((x) => x.rarity)).toEqual([learnedRarity(50, 90, 100), learnedRarity(50, 10, 100)]);
    expect(p.answers[0].rarity).toBe(50);
    expect(learnedPrompt(p, undefined)).toBe(p);
  });
});
