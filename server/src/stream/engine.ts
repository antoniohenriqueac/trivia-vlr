/**
 * Modo streamer (MVP): motor puro de UMA sala de live (sem Worker/Durable Object).
 *
 * Um time só — o host (streamer), assento 0 da Trivia — joga 7 perguntas com o chat:
 *
 *   lobby     → sala criada; o host abre a primeira pergunta quando quiser
 *   countdown → "prepare-se" de COUNTDOWN_MS (a pergunta ainda não aparece)
 *   open      → round aberto: os viewers votam (texto livre) e o host trava a resposta
 *   reveal    → round fechado (acerto, passe ou tempo): resposta, pontos e gabarito
 *               para todos. O PRÓXIMO round só abre quando o host clicar.
 *   finished  → 7 perguntas (ou o host encerrou): placar final e resumo da live
 *
 * Regras de proteção do gabarito (testadas em stream-engine.test.ts):
 *   - a parcial dos viewers é agrupada pelo TEXTO NORMALIZADO, sem olhar o gabarito
 *     (`buildTally` nem recebe a pergunta); os votos só são corrigidos no fechamento;
 *   - viewer e overlay só recebem `answers`/resposta do time/pontos com o round fechado;
 *   - a correção da resposta do time (`miss`/`suggest`) vai só para o host (reply).
 *
 * Nada daqui entra em ranking: o resumo vai para `stream_sessions`/`stream_rounds`.
 * Os relógios e regras de pontuação são os da Trivia do 1x1 (`livePromptIds`,
 * `triviaEntryMove`, ROUND_MS, LATE_GRACE_MS), com as diárias dos próximos
 * STREAM_HORIZON_DAYS dias fora do sorteio (a live mostra o gabarito a muita gente).
 */

import { matchAnswer, normalize } from '../../../src/game/match';
import { buildTally, type Vote } from '../../../src/game/tally';
import { PROMPTS_PER_GAME } from '../../../src/game/scoring';
import { serverPromptById } from '../catalog';
import type { Calendar } from '../core/calendar';
import { hasBannedWords } from '../core/nickname';

// Votos e parcial: módulo puro compartilhado com o site (o overlay do modo subathon agrega o chat no navegador).
export { HOST_TOP, PUBLIC_TOP, buildTally, cleanVote, type Tally, type TallyItem, type Vote } from '../../../src/game/tally';
import { publicAnswers, publicPrompt, type PublicAnswer } from '../core/play';
import { LATE_GRACE_MS, ROUND_MS, emptyEntry, livePromptIds, triviaEntryMove, type TriviaEntry } from '../live/modes/trivia';

/** Diárias de ontem até daqui a 14 dias ficam fora do sorteio da live. */
export const STREAM_HORIZON_DAYS = 14;
export const COUNTDOWN_MS = 3_000;
/** Sala parada (sem round rolando) por mais que isso expira e é apagada. */
export const ROOM_IDLE_MS = 3 * 3_600_000;
/** Gravação no D1 falhou: tenta de novo depois disso (no máximo MAX_SAVE_TRIES vezes). */
export const SAVE_RETRY_MS = 30_000;
export const MAX_SAVE_TRIES = 5;
/** Snapshot da parcial durante o round aberto. */
export const TALLY_MS = 1_000;
/** Teto de viewers conectados por sala (MVP). */
export const MAX_VIEWERS = 2_000;
export const MAX_OVERLAYS = 10;
/** Ingressos anônimos: por hash de IP por sala, e por segundo na sala. */
export const TICKETS_PER_IP = 3;
export const TICKETS_PER_SECOND = 20;
/** Um voto por segundo por socket; reincidência demais fecha com 4429. */
export const VOTE_COOLDOWN_MS = 1_000;
export const MAX_STRIKES = 10;
export const MIN_VOTES_DEFAULT = 2;
export const MIN_VOTES_RANGE = [2, 20] as const;
export const MAX_TITLE = 40;
export const MAX_BANNED = 5_000;
export const MAX_HIDDEN = 500;

export type StreamMode = 'trivia';
export type StreamPhase = 'lobby' | 'countdown' | 'open' | 'reveal' | 'finished';
export type StreamRole = 'host' | 'viewer' | 'overlay';

export interface StreamOptions {
  /** A parcial vai para todos os viewers (senão, só para quem já votou). */
  publicTally: boolean;
  /** Mostra apelidos dos viewers (no painel do host e em "acertaram primeiro"). */
  showNames: boolean;
  /** Mínimo de votos para um texto aparecer na parcial pública/overlay. */
  minVotes: number;
}

/** Resumo de um round fechado (o que vai para `stream_rounds`). */
export interface RoundStats {
  topText: string | null;
  topVotes: number;
  /** O mais votado era resposta válida? (calculado só no fechamento) */
  topValid: boolean | null;
  voters: number;
  correctVoters: number;
  /** Quantos votaram na mesma resposta que o time travou. */
  teamVoters: number;
  /** Primeiros viewers (com apelido) que votaram numa resposta válida — só se `showNames`. */
  firstRight: string[];
}

export interface StreamRound {
  promptId: string;
  entry: TriviaEntry;
  stats: RoundStats | null;
}

export interface StreamResult {
  sessionId: string;
  endedAt: number;
  saved: boolean;
  tries: number;
}

export interface StreamState {
  v: 1;
  code: string;
  mode: StreamMode;
  title: string;
  createdAt: number;
  updatedAt: number;
  host: { playerId: string; nickname: string; ticketHash: string };
  /** Segredo da sala: assina os ingressos anônimos (HMAC). Nunca sai do Durable Object. */
  secret: string;
  options: StreamOptions;
  phase: StreamPhase;
  /** 1 = primeira partida; cada "jogar de novo" soma 1. */
  matchNo: number;
  startedAt: number | null;
  promptIds: string[];
  rounds: StreamRound[];
  countdownUntil: number | null;
  roundStart: number;
  roundEnd: number;
  banned: string[];
  /** Textos (normalizados) ocultados pelo host. */
  hidden: string[];
  viewersPeak: number;
  /** Viewers distintos que votaram nesta partida. */
  voters: string[];
  votes: number;
  result: StreamResult | null;
}

export type OpResult = { ok: true; changed: boolean; reply?: Record<string, unknown> } | { ok: false; error: string };

// ------------------------------------------------------------------ criação

export function newStream(
  code: string,
  title: string,
  host: { playerId: string; nickname: string; ticketHash: string },
  secret: string,
  now: number,
): StreamState {
  return {
    v: 1,
    code,
    mode: 'trivia',
    title,
    createdAt: now,
    updatedAt: now,
    host,
    secret,
    options: { publicTally: false, showNames: false, minVotes: MIN_VOTES_DEFAULT },
    phase: 'lobby',
    matchNo: 1,
    startedAt: null,
    promptIds: [],
    rounds: [],
    countdownUntil: null,
    roundStart: 0,
    roundEnd: 0,
    banned: [],
    hidden: [],
    viewersPeak: 0,
    voters: [],
    votes: 0,
    result: null,
  };
}

/** Título da live: opcional, curto e sem palavrão. */
export function cleanTitle(raw: unknown): { ok: true; title: string } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === '') return { ok: true, title: '' };
  if (typeof raw !== 'string') return { ok: false, error: 'título inválido' };
  const title = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (title.length > MAX_TITLE) return { ok: false, error: `o título pode ter até ${MAX_TITLE} caracteres` };
  if (/[<>]/.test(title) || hasBannedWords(title)) return { ok: false, error: 'esse título não é permitido' };
  return { ok: true, title };
}

export const sessionId = (s: StreamState) => `${s.code}-${s.createdAt.toString(36)}-${s.matchNo}`;
/** Identifica o round atual (para os votos guardados nos attachments). */
export const roundKey = (s: StreamState) => `${s.matchNo}:${s.rounds.length - 1}`;
export const currentRound = (s: StreamState): StreamRound | null => s.rounds[s.rounds.length - 1] ?? null;
export const isLastRound = (s: StreamState) => s.rounds.length >= (s.promptIds.length || PROMPTS_PER_GAME);
export const teamScore = (s: StreamState) => s.rounds.reduce((t, r) => t + r.entry.points, 0);

// ------------------------------------------------------------------ votos (sem gabarito)

/** Corrige os votos de um round FECHADO (uma vez por texto distinto). */
export function gradeVotes(s: StreamState, round: StreamRound, votes: Vote[]): { stats: RoundStats; valid: Map<string, boolean> } {
  const p = serverPromptById.get(round.promptId)!;
  const valid = new Map<string, boolean>();
  const answerOf = new Map<string, string | null>();
  for (const v of votes) {
    if (valid.has(v.key)) continue;
    const m = matchAnswer(v.text, p.answers);
    valid.set(v.key, m.kind === 'match');
    answerOf.set(v.key, m.kind === 'match' ? m.answer.id : null);
  }
  const t = buildTally(votes, { hidden: s.hidden, minVotes: 1, forHost: false });
  const top = t.top[0] ?? null;
  const team = round.entry.answerId;
  const firstRight: string[] = [];
  if (s.options.showNames) {
    for (const v of votes) {
      if (firstRight.length >= 3) break;
      if (v.nick && valid.get(v.key)) firstRight.push(v.nick);
    }
  }
  return {
    valid,
    stats: {
      topText: top?.text ?? null,
      topVotes: top?.n ?? 0,
      topValid: top ? valid.get(top.key) ?? false : null,
      voters: votes.length,
      correctVoters: votes.filter((v) => valid.get(v.key)).length,
      teamVoters: team ? votes.filter((v) => answerOf.get(v.key) === team).length : 0,
      firstRight,
    },
  };
}

// ------------------------------------------------------------------ rounds (controlados pelo host)

/** Host abre a próxima pergunta. `cal` = calendário secreto (a live nunca sorteia diárias próximas). */
export function openRound(s: StreamState, now: number, cal?: Calendar | null): OpResult {
  if (s.phase === 'countdown' || s.phase === 'open') return { ok: false, error: 'já tem uma pergunta rolando' };
  if (s.phase === 'finished') return { ok: false, error: 'a partida acabou — use "jogar de novo"' };
  if (s.phase === 'reveal' && isLastRound(s)) return { ok: false, error: 'essa foi a última pergunta' };
  if (!s.promptIds.length) {
    s.promptIds = livePromptIds(`stream|${sessionId(s)}`, now, cal, STREAM_HORIZON_DAYS);
    s.startedAt = now;
  }
  s.rounds.push({ promptId: s.promptIds[s.rounds.length], entry: emptyEntry(), stats: null });
  s.phase = 'countdown';
  s.countdownUntil = now + COUNTDOWN_MS;
  s.roundStart = s.countdownUntil;
  s.roundEnd = s.roundStart + ROUND_MS;
  s.updatedAt = now;
  return { ok: true, changed: true };
}

/** Fecha o round atual: corrige os votos, guarda o resumo e vai para a revelação (ou o fim). */
export function closeRound(s: StreamState, at: number, votes: Vote[]): Map<string, boolean> {
  const r = currentRound(s)!;
  if (!r.entry.done) {
    r.entry.done = true;
    r.entry.elapsedMs = ROUND_MS;
  }
  const { stats, valid } = gradeVotes(s, r, votes);
  r.stats = stats;
  s.votes += votes.length;
  const seen = new Set(s.voters);
  for (const v of votes) if (!seen.has(v.vid)) s.voters.push(v.vid), seen.add(v.vid);
  s.countdownUntil = null;
  s.updatedAt = at;
  if (isLastRound(s)) finishMatch(s, at);
  else s.phase = 'reveal';
  return valid;
}

function finishMatch(s: StreamState, at: number) {
  s.phase = 'finished';
  s.countdownUntil = null;
  // Só grava se algum round chegou a fechar.
  s.result = s.rounds.some((r) => r.stats) ? { sessionId: sessionId(s), endedAt: at, saved: false, tries: 0 } : null;
  s.updatedAt = at;
}

/**
 * Avança o relógio: contagem → round aberto; tempo esgotado → fecha (o round em
 * andamento termina sozinho mesmo com o host fora — queda do host não é abandono).
 * Devolve o mapa de validade dos votos se fechou um round.
 */
export function tick(s: StreamState, now: number, votes: () => Vote[]): { changed: boolean; closed: Map<string, boolean> | null } {
  let changed = false;
  if (s.phase === 'countdown' && s.countdownUntil !== null && now >= s.countdownUntil) {
    s.phase = 'open';
    s.countdownUntil = null;
    s.updatedAt = now;
    changed = true;
  }
  if (s.phase === 'open' && now >= s.roundEnd + LATE_GRACE_MS) {
    return { changed: true, closed: closeRound(s, s.roundEnd + LATE_GRACE_MS, votes()) };
  }
  return { changed, closed: null };
}

/** Jogada do time (só o host): `answer {text, confirm?}`, `hint`, `pass`. Errou = pode tentar de novo até o tempo acabar. */
export function hostMove(
  s: StreamState,
  msg: Record<string, unknown>,
  now: number,
  votes: () => Vote[],
): OpResult & { closed?: Map<string, boolean> | null } {
  const t = tick(s, now, votes);
  if (t.closed) return { ok: false, error: 'esse round já fechou', closed: t.closed };
  if (s.phase !== 'open') return { ok: false, error: s.phase === 'countdown' ? 'a pergunta ainda vai aparecer' : 'não tem pergunta aberta' };
  const r = currentRound(s)!;
  if (r.entry.done) return { ok: false, error: 'o time já respondeu' };
  const prompt = serverPromptById.get(r.promptId)!;
  const res = triviaEntryMove(r.entry, prompt, msg, Math.min(now, s.roundEnd), s.roundStart);
  if (!res.ok) return res;
  s.updatedAt = now;
  // Acertou ou passou: a votação fecha e o round é revelado.
  const closed = r.entry.done ? closeRound(s, now, votes()) : null;
  return { ...res, closed };
}

/** O host encerra a partida antes da hora (o round aberto fecha como está). */
export function endMatch(s: StreamState, now: number, votes: () => Vote[]): OpResult & { closed?: Map<string, boolean> | null } {
  if (s.phase === 'finished') return { ok: false, error: 'a partida já acabou' };
  let closed: Map<string, boolean> | null = null;
  if (s.phase === 'countdown') s.rounds.pop();
  else if (s.phase === 'open') {
    closed = closeRound(s, now, votes());
    if ((s.phase as StreamPhase) === 'finished') return { ok: true, changed: true, closed };
  }
  finishMatch(s, now);
  return { ok: true, changed: true, closed };
}

/** "Jogar de novo" na mesma sala: perguntas novas, mesmos links. */
export function rematch(s: StreamState, now: number): OpResult {
  if (s.phase !== 'finished') return { ok: false, error: 'termine a partida antes' };
  if (s.result && !s.result.saved && s.result.tries < MAX_SAVE_TRIES) return { ok: false, error: 'salvando a partida, tente em instantes' };
  s.phase = 'lobby';
  s.matchNo += 1;
  s.startedAt = null;
  s.promptIds = [];
  s.rounds = [];
  s.voters = [];
  s.votes = 0;
  s.viewersPeak = 0;
  s.result = null;
  s.updatedAt = now;
  return { ok: true, changed: true };
}

export function setOptions(s: StreamState, o: Record<string, unknown>, now: number): OpResult {
  const next = { ...s.options };
  if (typeof o.publicTally === 'boolean') next.publicTally = o.publicTally;
  if (typeof o.showNames === 'boolean') next.showNames = o.showNames;
  if (o.minVotes !== undefined) {
    const n = Number(o.minVotes);
    if (!Number.isInteger(n) || n < MIN_VOTES_RANGE[0] || n > MIN_VOTES_RANGE[1]) {
      return { ok: false, error: `mínimo de votos entre ${MIN_VOTES_RANGE[0]} e ${MIN_VOTES_RANGE[1]}` };
    }
    next.minVotes = n;
  }
  s.options = next;
  s.updatedAt = now;
  return { ok: true, changed: true };
}

/** Ocultar (ou voltar a mostrar) um texto da parcial pública. */
export function setHidden(s: StreamState, text: unknown, hide: boolean, now: number): OpResult {
  const key = typeof text === 'string' ? normalize(text) : '';
  if (!key || key.length > 80) return { ok: false, error: 'texto inválido' };
  const has = s.hidden.includes(key);
  if (hide && !has) {
    if (s.hidden.length >= MAX_HIDDEN) s.hidden.shift();
    s.hidden.push(key);
  } else if (!hide && has) s.hidden = s.hidden.filter((k) => k !== key);
  else return { ok: true, changed: false };
  s.updatedAt = now;
  return { ok: true, changed: true };
}

export function ban(s: StreamState, vid: unknown, now: number): OpResult {
  if (typeof vid !== 'string' || !/^[A-Za-z0-9_-]{8,40}$/.test(vid)) return { ok: false, error: 'viewer inválido' };
  if (s.banned.includes(vid)) return { ok: true, changed: false };
  if (s.banned.length >= MAX_BANNED) s.banned.shift();
  s.banned.push(vid);
  s.updatedAt = now;
  return { ok: true, changed: true };
}

// ------------------------------------------------------------------ relógio da sala

export function isExpired(s: StreamState, now: number): boolean {
  return s.phase !== 'open' && s.phase !== 'countdown' && now - s.updatedAt >= ROOM_IDLE_MS;
}

/** Próximo instante em que a sala precisa acordar (sem contar o tick da parcial). */
export function nextWake(s: StreamState): number {
  const times = [s.updatedAt + ROOM_IDLE_MS];
  if (s.phase === 'countdown' && s.countdownUntil !== null) times.push(s.countdownUntil);
  if (s.phase === 'open') times.push(s.roundEnd + LATE_GRACE_MS);
  if (s.result && !s.result.saved && s.result.tries < MAX_SAVE_TRIES) times.push(s.result.endedAt + SAVE_RETRY_MS * (s.result.tries + 1));
  return Math.min(...times);
}

// ------------------------------------------------------------------ o que cada papel vê

export interface StreamExtras {
  viewers: number;
  hostOnline: boolean;
}

const named = (p: { answers: { id: string; name: string; rarity: number }[] }, id: string | null) => {
  const a = id ? p.answers.find((x) => x.id === id) : undefined;
  return a ? { name: a.name, rarity: a.rarity } : null;
};

/** As 3 respostas mais raras (o overlay mostra só isso, não o gabarito inteiro). */
export function rarest(answers: PublicAnswer[], n = 3): PublicAnswer[] {
  return [...answers].sort((a, b) => a.rarity - b.rarity).slice(0, n);
}

/**
 * Visão pública (viewer e overlay). Antes de o round fechar NÃO há `answers`,
 * nem resposta do time, nem pontos do round: só o enunciado, o relógio e quantas
 * tentativas o time errou (sem o texto).
 */
export function publicView(s: StreamState, role: 'viewer' | 'overlay', now: number, x: StreamExtras) {
  const cur = currentRound(s);
  const closed = (r: StreamRound) => r.stats !== null;
  const showGame = cur && s.phase !== 'countdown';
  let round = null;
  if (cur && showGame) {
    const p = serverPromptById.get(cur.promptId)!;
    const isClosed = closed(cur);
    const base = {
      n: s.rounds.length - 1,
      closed: isClosed,
      prompt: { ...publicPrompt(p), hint: cur.entry.usedHint || isClosed ? p.hint : '' },
      team: { misses: cur.entry.misses, usedHint: cur.entry.usedHint },
    };
    round = isClosed
      ? {
          ...base,
          team: { ...base.team, answer: named(p, cur.entry.answerId), points: cur.entry.points },
          stats: cur.stats,
          answers: role === 'viewer' ? publicAnswers(p) : rarest(publicAnswers(p)),
          answerCount: p.answers.length,
        }
      : base;
  }
  return {
    t: 'state' as const,
    role,
    serverNow: now,
    code: s.code,
    mode: s.mode,
    title: s.title,
    host: s.host.nickname,
    hostOnline: x.hostOnline,
    viewers: x.viewers,
    phase: s.phase,
    matchNo: s.matchNo,
    total: s.promptIds.length || PROMPTS_PER_GAME,
    score: teamScore(s),
    countdownUntil: s.countdownUntil,
    roundStart: s.phase === 'open' ? s.roundStart : null,
    roundEnd: s.phase === 'open' ? s.roundEnd : null,
    options: { publicTally: s.options.publicTally, minVotes: s.options.minVotes },
    round,
    // Rounds já fechados (resumo, sem o gabarito inteiro).
    history: s.rounds
      .filter(closed)
      .map((r) => ({ points: r.entry.points, hit: r.entry.answerId !== null, voters: r.stats!.voters, correctVoters: r.stats!.correctVoters })),
    summary: s.phase === 'finished' ? matchSummary(s) : null,
  };
}

/** Visão do host: o jogo do time completo (as próprias tentativas, a resposta e os pontos ao vivo). */
export function hostView(s: StreamState, now: number, x: StreamExtras) {
  return {
    t: 'state' as const,
    role: 'host' as const,
    serverNow: now,
    code: s.code,
    mode: s.mode,
    title: s.title,
    host: s.host.nickname,
    hostOnline: x.hostOnline,
    viewers: x.viewers,
    viewersPeak: s.viewersPeak,
    phase: s.phase,
    matchNo: s.matchNo,
    total: s.promptIds.length || PROMPTS_PER_GAME,
    score: teamScore(s),
    countdownUntil: s.countdownUntil,
    roundStart: s.phase === 'open' ? s.roundStart : null,
    roundEnd: s.phase === 'open' ? s.roundEnd : null,
    options: s.options,
    hidden: s.hidden,
    banned: s.banned.length,
    rounds: s.rounds.map((r, i) => {
      const p = serverPromptById.get(r.promptId)!;
      const last = i === s.rounds.length - 1;
      const isClosed = r.stats !== null;
      if (last && s.phase === 'countdown') return { n: i, closed: false, prompt: null, team: null, stats: null };
      return {
        n: i,
        closed: isClosed,
        prompt: { ...publicPrompt(p), hint: r.entry.usedHint || isClosed ? p.hint : '' },
        team: {
          answerId: r.entry.answerId,
          answer: named(p, r.entry.answerId),
          points: r.entry.points,
          misses: r.entry.misses,
          usedHint: r.entry.usedHint,
          done: r.entry.done,
        },
        stats: r.stats,
        ...(isClosed && last ? { answers: publicAnswers(p) } : {}),
      };
    }),
    summary: s.phase === 'finished' ? matchSummary(s) : null,
  };
}

/** Resumo da live: "o chat acertou X de 7", palpite mais popular… */
export function matchSummary(s: StreamState) {
  const played = s.rounds.filter((r) => r.stats);
  let popular: { text: string; votes: number } | null = null;
  for (const r of played) if (r.stats!.topText && (!popular || r.stats!.topVotes > popular.votes)) popular = { text: r.stats!.topText, votes: r.stats!.topVotes };
  return {
    rounds: played.length,
    hits: played.filter((r) => r.entry.answerId).length,
    chatHits: played.filter((r) => r.stats!.topValid).length,
    score: teamScore(s),
    voters: s.voters.length,
    votes: s.votes,
    viewersPeak: s.viewersPeak,
    popular,
  };
}

/** Resumo para o D1 (`stream_sessions.data`). */
export function sessionData(s: StreamState) {
  return {
    promptIds: s.rounds.map((r) => r.promptId),
    rounds: s.rounds.map((r) => ({ answerId: r.entry.answerId, input: r.entry.input, points: r.entry.points, usedHint: r.entry.usedHint, misses: r.entry.misses })),
    title: s.title,
    matchNo: s.matchNo,
  };
}
