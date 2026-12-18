import { addDays, pickDaily } from '../../../../src/game/daily';
import { matchAnswer } from '../../../../src/game/match';
import { PROMPTS_PER_GAME, SECONDS_PER_PROMPT, scoreAnswer } from '../../../../src/game/scoring';
import { serverPromptById, serverPrompts } from '../../catalog';
import type { PromptWithCategory } from '../../../../src/data/catalog';
import type { Calendar } from '../../core/calendar';
import { triviaDailyIds } from '../../core/dailies';
import { todayBRT } from '../../core/dates';
import { publicAnswers, publicPrompt } from '../../core/play';
import { MAX_INPUT } from '../../core/trivia';
import type { LiveRules, MoveResult } from '../engine';

/**
 * Trivia 1x1: as MESMAS perguntas e o MESMO relógio para os dois.
 *
 * Os rounds são sincronizados pelo servidor: cada round abre para os dois ao
 * mesmo tempo e fecha quando os dois responderam (ou desistiram) ou quando os
 * 30 s acabam. Depois vem uma pausa curta mostrando as respostas dos dois e o
 * próximo round abre junto. O texto digitado é conferido no servidor com o
 * mesmo `matchAnswer` do site e os pontos saem de `scoreAnswer` (raridade
 * estimada — a raridade real é só da diária). Ganha quem fizer mais pontos;
 * empate desempata pelo tempo total gasto nas respostas.
 */

export const ROUND_MS = SECONDS_PER_PROMPT * 1000;
/** Pausa entre rounds, com as respostas dos dois na tela. */
export const REVEAL_MS = 6_000;
/** Folga de latência para uma resposta que chega logo depois do fim do round. */
export const LATE_GRACE_MS = 1_500;

export interface TriviaEntry {
  answerId: string | null;
  input: string | null;
  points: number;
  usedHint: boolean;
  done: boolean;
  /** Tempo até acertar/desistir (ms, relógio do servidor). */
  elapsedMs: number | null;
  misses: number;
}

export interface TriviaGame {
  promptIds: string[];
  /** Round atual (0-based). */
  round: number;
  roundStart: number;
  roundEnd: number;
  /** Round atual já fechou: mostrando as respostas até este instante. */
  revealUntil: number | null;
  /** entries[round][assento] */
  entries: TriviaEntry[][];
}

export const emptyEntry = (): TriviaEntry => ({ answerId: null, input: null, points: 0, usedHint: false, done: false, elapsedMs: null, misses: 0 });

/**
 * Perguntas da partida: sorteadas pela semente da partida, uma por categoria
 * (mesmo `pickDaily` do site), SEM as perguntas das diárias de ontem, hoje e
 * amanhã (ao vivo) ou de todo o prazo do desafio por link — o 1x1 não pode
 * estragar a diária de ninguém.
 */
export function livePromptIds(seed: string, now: number, cal?: Calendar | null, horizonDays = 1): string[] {
  const today = todayBRT(new Date(now));
  const days = Array.from({ length: horizonDays + 2 }, (_, i) => i - 1); // ontem … hoje + horizonte
  const blocked = new Set(days.flatMap((d) => triviaDailyIds(addDays(today, d), cal)));
  const pool = serverPrompts.filter((p) => !blocked.has(p.id));
  return pickDaily(`1x1|${seed}`, pool, PROMPTS_PER_GAME).map((p) => p.id);
}

/**
 * Uma jogada (dica, passar ou resposta) de UM assento no round aberto. Puro e
 * compartilhado: o 1x1 e o modo streamer (o time do host) corrigem do mesmo jeito.
 * `at` = instante da jogada já limitado ao fim do round. Muta `e`.
 * Resposta errada devolve `miss` (ou `suggest`, o "Você quis dizer…?") só para quem jogou.
 */
export function triviaEntryMove(e: TriviaEntry, prompt: PromptWithCategory, msg: Record<string, unknown>, at: number, roundStart: number): MoveResult {
  if (msg.t === 'hint') {
    if (e.usedHint) return { ok: true, changed: false };
    e.usedHint = true;
    return { ok: true, changed: true };
  }
  if (msg.t === 'pass') {
    e.done = true;
    e.elapsedMs = at - roundStart;
  } else if (msg.t === 'answer') {
    const text = typeof msg.text === 'string' ? msg.text.trim() : '';
    if (!text || text.length > MAX_INPUT) return { ok: false, error: 'resposta vazia ou longa demais' };
    const m = matchAnswer(text, prompt.answers);
    // "suggest" só vale se o jogador confirmou o "Você quis dizer…?" (o servidor confere de novo).
    const accepted = m.kind === 'match' || (m.kind === 'suggest' && msg.confirm === true) ? m.answer : null;
    if (!accepted) {
      e.misses++;
      return {
        ok: true,
        changed: true,
        reply: m.kind === 'suggest' ? { kind: 'suggest', text, answerId: m.answer.id, name: m.answer.name, promptId: prompt.id } : { kind: 'miss', text, promptId: prompt.id },
      };
    }
    e.done = true;
    e.answerId = accepted.id;
    e.input = text;
    e.points = scoreAnswer(accepted.rarity, e.usedHint);
    e.elapsedMs = at - roundStart;
  } else {
    return { ok: false, error: 'jogada desconhecida' };
  }
  return { ok: true, changed: true, reply: { kind: 'ok' } };
}

function closeRound(g: TriviaGame, at: number) {
  for (const e of g.entries[g.round]) {
    if (!e.done) {
      e.done = true;
      e.elapsedMs = ROUND_MS;
    }
  }
  g.revealUntil = at + REVEAL_MS;
}

const lastRound = (g: TriviaGame) => g.round === g.promptIds.length - 1;

export const triviaRules: LiveRules<TriviaGame> = {
  mode: 'trivia',
  maxMs: PROMPTS_PER_GAME * (ROUND_MS + REVEAL_MS) + 10_000,

  create({ seed, startsAt, seats, cal, pickAt, horizonDays }) {
    const promptIds = livePromptIds(seed, pickAt ?? startsAt, cal, horizonDays);
    return {
      promptIds,
      round: 0,
      roundStart: startsAt,
      roundEnd: startsAt + ROUND_MS,
      revealUntil: null,
      entries: [Array.from({ length: seats }, emptyEntry)],
    };
  },

  move(g, seat, msg, now): MoveResult {
    const e = g.entries[g.round]?.[seat];
    if (!e) return { ok: false, error: 'round inválido' };
    if (g.revealUntil !== null || now < g.roundStart || now > g.roundEnd + LATE_GRACE_MS) {
      return { ok: false, error: 'esse round já fechou' };
    }
    if (e.done) return { ok: false, error: 'você já respondeu este round' };
    const prompt = serverPromptById.get(g.promptIds[g.round])!;
    const r = triviaEntryMove(e, prompt, msg, Math.min(now, g.roundEnd), g.roundStart);
    // Os dois terminaram o round: fecha já (sem esperar o relógio).
    if (r.ok && e.done && g.entries[g.round].every((x) => x.done)) closeRound(g, now);
    return r;
  },

  tick(g, now) {
    let changed = false;
    for (let guard = 0; guard < 2 * g.promptIds.length + 2; guard++) {
      if (g.revealUntil === null && now >= g.roundEnd + LATE_GRACE_MS) {
        closeRound(g, g.roundEnd + LATE_GRACE_MS);
        changed = true;
      } else if (g.revealUntil !== null && now >= g.revealUntil && !lastRound(g)) {
        g.roundStart = g.revealUntil;
        g.roundEnd = g.roundStart + ROUND_MS;
        g.revealUntil = null;
        g.round += 1;
        g.entries.push(g.entries[0].map(emptyEntry));
        changed = true;
      } else break;
    }
    return changed;
  },

  wake(g) {
    if (g.revealUntil === null) return g.roundEnd + LATE_GRACE_MS;
    return lastRound(g) ? null : g.revealUntil;
  },

  isOver: (g) => lastRound(g) && g.revealUntil !== null,

  combine(games, base) {
    const b = games[base]!;
    const rounds = Math.max(...games.map((g) => g?.entries.length ?? 0));
    return {
      ...b,
      // Sempre dois assentos (o oponente pode nem ter entrado ainda).
      entries: Array.from({ length: rounds }, (_, i) => [0, 1].map((s) => games[s]?.entries[i]?.[0] ?? emptyEntry())),
    };
  },

  outcome(g, seat) {
    const mine = g.entries.map((r) => r[seat]);
    const score = mine.reduce((s, e) => s + e.points, 0);
    // Round que não chegou a ser jogado conta como tempo cheio.
    const timeMs = g.promptIds.reduce((s, _, i) => s + (mine[i]?.elapsedMs ?? ROUND_MS), 0);
    const hits = mine.filter((e) => e.answerId).length;
    const finished = lastRound(g) && g.revealUntil !== null;
    return { finished, solved: hits > 0, attempts: hits, timeMs, score, key: [score, -timeMs] };
  },

  reason: (index) => (index === 0 ? 'pontos' : 'tempo'),

  view(g, seat, finished) {
    const other = 1 - seat;
    const visible = finished ? g.promptIds.length : g.round + 1;
    const scores = [0, 1].map((s) => g.entries.reduce((t, r) => t + (r[s]?.points ?? 0), 0));
    return {
      total: g.promptIds.length,
      round: g.round,
      roundStart: g.roundStart,
      roundEnd: g.roundEnd,
      revealUntil: g.revealUntil,
      scores,
      rounds: g.promptIds.slice(0, visible).map((promptId, i) => {
        const closed = i < g.round || g.revealUntil !== null || finished;
        const me = g.entries[i]?.[seat] ?? emptyEntry();
        const op = g.entries[i]?.[other] ?? emptyEntry();
        const p = serverPromptById.get(promptId)!;
        // O site não tem o gabarito: a pergunta vem daqui, e as respostas só quando dá para mostrar.
        const named = (answerId: string | null) => {
          const a = answerId ? p.answers.find((x) => x.id === answerId) : undefined;
          return a ? { name: a.name, rarity: a.rarity } : null;
        };
        return {
          promptId,
          closed,
          // A dica só vem depois de pedida (ou com o round fechado).
          prompt: { ...publicPrompt(p), hint: me.usedHint || closed ? p.hint : '' },
          me: { answerId: me.answerId, answer: named(me.answerId), points: me.points, usedHint: me.usedHint, done: me.done, misses: me.misses, elapsedMs: me.elapsedMs },
          // Do oponente, ao vivo: se já respondeu e quantos pontos fez. A resposta só aparece quando o round fecha.
          opp: closed
            ? { answerId: op.answerId, answer: named(op.answerId), points: op.points, usedHint: op.usedHint, done: true, misses: op.misses }
            : { answerId: null, answer: null, points: op.points, usedHint: false, done: op.done, misses: op.misses },
          // Lista completa de respostas: só com o round fechado.
          ...(closed ? { answers: publicAnswers(p) } : {}),
        };
      }),
    };
  },

  summary(g) {
    return {
      promptIds: g.promptIds,
      rounds: g.entries.map((r) => r.map((e) => ({ answerId: e.answerId, input: e.input, points: e.points, usedHint: e.usedHint, elapsedMs: e.elapsedMs }))),
    };
  },
};
