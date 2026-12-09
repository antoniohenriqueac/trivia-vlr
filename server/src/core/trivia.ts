import type { PromptWithCategory } from '../../../src/data/catalog';
import { pickDaily } from '../../../src/game/daily';
import { matchAnswer } from '../../../src/game/match';
import { MAX_POINTS_PER_GAME, PROMPTS_PER_GAME, SECONDS_PER_PROMPT, scoreAnswer } from '../../../src/game/scoring';
import { NORMALIZED_MAX } from './modes';

/**
 * Trivia diária no servidor.
 *
 * 1. O cliente manda o TEXTO CRU que digitou em cada round (não o id da resposta,
 *    nem pontos). O servidor sorteia a diária da data (core/dailies.ts) e casa o
 *    texto com o mesmo `matchAnswer` das regras compartilhadas (normalização, aliases, typo).
 * 2. A pontuação NÃO é a do cliente: sai da RARIDADE REAL (abaixo).
 */

/** Abaixo disso a amostra é pequena demais: usa a raridade estimada do JSON. */
export const MIN_SAMPLE = 20;
/** Resposta mais rápida que isso (desde que o round abriu) é tratada como suspeita. */
export const MIN_ANSWER_MS = 400;
/** Folga para latência / relógio além dos 30 s do round. */
export const TIME_SLACK_MS = 3_000;
/** Uma partida (com pausas entre rounds) não pode se espalhar por mais que isso. */
export const MAX_GAME_SPAN_MS = 36 * 3_600_000;
export const MAX_INPUT = 60;

export interface TriviaRoundInput {
  promptId: string;
  /** Texto que o jogador digitou e foi aceito (ou cuja sugestão "Você quis dizer" ele aceitou). null = errou/pulou. */
  input: string | null;
  usedHint: boolean;
  /** Relógio do cliente (ms): quando o round abriu e quando terminou. */
  startedAt: number | null;
  answeredAt: number | null;
}

export interface TriviaSubmission {
  rounds: TriviaRoundInput[];
}

export interface GradedRound {
  promptId: string;
  input: string | null;
  answerId: string | null;
  usedHint: boolean;
  elapsedMs: number | null;
  /** Motivo de o round ter sido zerado pelo servidor (tempo impossível etc.). */
  flag?: string;
}

export type GradeResult = { ok: true; rounds: GradedRound[] } | { ok: false; error: string };

/** Sorteio PÚBLICO (sem o sal do calendário) — vale para as datas antes de `Calendar.since`. */
export function dailyPromptIds(date: string, prompts: PromptWithCategory[]): string[] {
  return pickDaily(date, prompts, PROMPTS_PER_GAME).map((p) => p.id);
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Valida a forma do JSON recebido (sem confiar em nada do cliente). */
export function parseTriviaSubmission(body: unknown): TriviaSubmission | null {
  if (!body || typeof body !== 'object') return null;
  const rounds = (body as { rounds?: unknown }).rounds;
  if (!Array.isArray(rounds) || rounds.length !== PROMPTS_PER_GAME) return null;
  const out: TriviaRoundInput[] = [];
  for (const r of rounds) {
    if (!r || typeof r !== 'object') return null;
    const { promptId, input, usedHint, startedAt, answeredAt } = r as Record<string, unknown>;
    if (typeof promptId !== 'string' || promptId.length > 80) return null;
    if (input !== null && input !== undefined && (typeof input !== 'string' || input.length > MAX_INPUT)) return null;
    out.push({
      promptId,
      input: typeof input === 'string' && input.trim() ? input : null,
      usedHint: usedHint === true,
      startedAt: isNum(startedAt) ? startedAt : null,
      answeredAt: isNum(answeredAt) ? answeredAt : null,
    });
  }
  return { rounds: out };
}

/**
 * Confere a partida contra a diária da data. Erros de forma (perguntas erradas,
 * rounds fora de ordem no tempo) recusam o envio inteiro; tempos impossíveis num
 * round só zeram aquele round (com `flag`).
 */
export function gradeTrivia(
  sub: TriviaSubmission,
  /** Perguntas da diária da data, na ordem (ver core/dailies.ts: triviaDailyIds). */
  expected: string[],
  byId: Map<string, PromptWithCategory>,
): GradeResult {
  const got = sub.rounds.map((r) => r.promptId);
  if (got.length !== expected.length || got.some((id, i) => id !== expected[i])) {
    return { ok: false, error: 'as perguntas não são as da diária dessa data' };
  }
  const starts = sub.rounds.map((r) => r.startedAt).filter(isNum);
  const ends = sub.rounds.map((r) => r.answeredAt).filter(isNum);
  if (starts.length && ends.length && Math.max(...ends) - Math.min(...starts) > MAX_GAME_SPAN_MS) {
    return { ok: false, error: 'tempos da partida inválidos' };
  }
  let prevEnd: number | null = null;
  const rounds: GradedRound[] = [];
  for (const r of sub.rounds) {
    const p = byId.get(r.promptId)!;
    const elapsed = r.startedAt !== null && r.answeredAt !== null ? r.answeredAt - r.startedAt : null;
    if (elapsed !== null && elapsed < 0) return { ok: false, error: 'tempos da partida inválidos' };
    if (r.startedAt !== null && prevEnd !== null && r.startedAt < prevEnd - 1_000) {
      return { ok: false, error: 'rounds sobrepostos no tempo' };
    }
    if (r.answeredAt !== null) prevEnd = r.answeredAt;

    let answerId: string | null = null;
    let flag: string | undefined;
    if (r.input !== null) {
      const m = matchAnswer(r.input, p.answers);
      // "suggest" = o site mostrou "Você quis dizer X?" e o jogador clicou em X.
      const found = m.kind === 'none' ? null : m.answer;
      if (!found) flag = 'resposta não reconhecida';
      else if (elapsed === null) flag = 'sem tempos do round';
      else if (elapsed < MIN_ANSWER_MS) flag = 'resposta rápida demais';
      else if (elapsed > SECONDS_PER_PROMPT * 1000 + TIME_SLACK_MS) flag = 'resposta depois do tempo';
      else answerId = found.id;
    }
    rounds.push({ promptId: r.promptId, input: r.input, answerId, usedHint: r.usedHint, elapsedMs: elapsed, ...(flag ? { flag } : {}) });
  }
  return { ok: true, rounds };
}

// ------------------------------------------------------------------ raridade real

/** Quantas pessoas deram cada resposta, por pergunta, num dia. */
export interface DayAnswerStats {
  /** Envios da Trivia no dia (denominador). */
  submissions: number;
  /** counts[promptId][answerId] = nº de jogadores que deram essa resposta. */
  counts: Record<string, Record<string, number>>;
}

/**
 * RARIDADE REAL de uma resposta (em %):
 *
 *   N < MIN_SAMPLE  →  raridade estimada do JSON (fallback)
 *   N ≥ MIN_SAMPLE  →  100 × c / N
 *
 * c = jogadores que deram essa resposta no dia; N = jogadores que enviaram a diária
 * (inclusive quem errou o round — é "% dos jogadores", não "% dos acertos").
 */
export function realRarity(stats: DayAnswerStats, promptId: string, answerId: string, estimated: number): number {
  if (stats.submissions < MIN_SAMPLE) return estimated;
  const c = stats.counts[promptId]?.[answerId] ?? 0;
  return (100 * c) / stats.submissions;
}

/** Pontos de um round: mesma curva de zonas do site (`scoreAnswer`), com a raridade real. */
export function realPoints(
  stats: DayAnswerStats,
  promptId: string,
  answerId: string | null,
  usedHint: boolean,
  byId: Map<string, PromptWithCategory>,
): { points: number; rarity: number | null } {
  if (!answerId) return { points: 0, rarity: null };
  const a = byId.get(promptId)?.answers.find((x) => x.id === answerId);
  if (!a) return { points: 0, rarity: null };
  const rarity = realRarity(stats, promptId, answerId, a.rarity);
  return { points: scoreAnswer(rarity, usedHint), rarity };
}

export interface StoredAnswer {
  promptId: string;
  answerId: string | null;
  usedHint: boolean;
}

/** Pontuação bruta (0–7000) de uma partida dadas as estatísticas do dia. */
export function triviaRawScore(answers: StoredAnswer[], stats: DayAnswerStats, byId: Map<string, PromptWithCategory>): number {
  return answers.reduce((s, r) => s + realPoints(stats, r.promptId, r.answerId, r.usedHint, byId).points, 0);
}

/** 0–7000 → 0–1000 (para o ranking geral). */
export const normalizeTrivia = (raw: number) => Math.round((raw / MAX_POINTS_PER_GAME) * NORMALIZED_MAX);

// ------------------------------------------------------------------ raridade aprendida

/**
 * Peso da estimativa editorial (JSON), em "jogadores": com poucas respostas vale o chute;
 * conforme a galera joga, o % converge para o que as pessoas realmente responderam.
 */
export const PRIOR_WEIGHT = 30;

/** Respostas acumuladas de uma pergunta em todos os modos (cada jogador/IP conta uma vez). */
export interface PromptTally {
  /** Quantos jogaram a pergunta (acertando ou não). */
  plays: number;
  /** counts[answerId] = quantos deram essa resposta. */
  counts: Record<string, number>;
}

/**
 * RARIDADE APRENDIDA (em %, uma casa):
 *
 *   100 × (c + K × est/100) / (n + K)
 *
 * c = quantos deram a resposta; n = quantos jogaram a pergunta; est = % do JSON; K = PRIOR_WEIGHT.
 * Sem dados é o próprio `est`; com muitos dados é a fração real.
 */
export function learnedRarity(estimated: number, c: number, n: number, k = PRIOR_WEIGHT): number {
  const r = (100 * (c + (k * estimated) / 100)) / (n + k);
  return Math.max(0.1, Math.round(r * 10) / 10);
}

/** A pergunta com a raridade aprendida no lugar da estimada (cópia; o catálogo não muda). */
export function learnedPrompt<P extends { answers: { id: string; rarity: number }[] }>(p: P, t: PromptTally | undefined): P {
  if (!t || t.plays <= 0) return p;
  return { ...p, answers: p.answers.map((a) => ({ ...a, rarity: learnedRarity(a.rarity, t.counts[a.id] ?? 0, t.plays) })) };
}
