/**
 * x1 STREAMER vs CHAT (MVP): motor PURO de uma sala. O MESMO "cite um X" vale para os
 * dois lados: o streamer responde pelo site (1 tentativa), o chat da Twitch responde com
 * `!r <resposta>` (lido pelo overlay do OBS, como no modo subathon). Placar Streamer x Chat.
 *
 *   idle     → sala criada; o streamer põe o overlay no OBS e clica "Começar"
 *   open     → pergunta aberta (tempo configurável). O streamer manda UMA resposta; o
 *              overlay junta os votos do chat e manda UM lote quando o tempo acaba
 *   reveal   → corrigida: resposta do streamer, a que valeu do chat, quem levou o round,
 *              as 3 mais raras do gabarito. Depois abre a próxima (alarme)
 *   finished → partida decidida (melhor de N rodadas): vencedor e "Revanche"
 *   paused   → pausada pelo streamer ('host') ou porque o overlay sumiu / o lote do chat
 *              não chegou a tempo ('feeder').
 *              A pergunta aberta é CANCELADA (ninguém pontua) e NÃO volta para a fila:
 *              os dois lados já viram o enunciado.
 *
 * Regra de pontuação (testada em test/vs-engine.test.ts):
 * - pontos por raridade (`pointsForRarity`, 100 a 1000), só resposta que bate (`match`);
 * - STREAMER: 1 tentativa por pergunta; errou/não respondeu = 0;
 * - CHAT: vale UM voto — por padrão o PRIMEIRO voto certo pelo relógio da Twitch
 *   (`chatRule: 'first'`), para que 1000 pessoas não ganhem por volume (mais gente acha a
 *   comum mais rápido, não a mais rara). Opcional: `'best'` = o voto certo que mais vale;
 * - ECO entre os lados (mesma resposta do gabarito): quem mandou DEPOIS leva 50%.
 *   O streamer leva 50% se ALGUÉM do chat mandou a mesma resposta antes dele (ele pode
 *   ler o chat); um voto do chat leva 50% se o streamer mandou a mesma antes. Tempo do
 *   streamer = relógio do servidor; do chat = `tmi-sent-ts` (os dois em UTC);
 * - round: quem fizer mais pontos na pergunta ganha; EMPATE (inclusive 0 x 0) = ninguém
 *   leva o round (os pontos somam no total do mesmo jeito);
 * - partida: melhor de N (3/5/7/10). Acaba quando alguém não pode mais ser alcançado em
 *   rounds ou nas N perguntas. Vence quem levou mais rounds; empate em rounds desempata
 *   pelos pontos somados; empate nos dois = empate.
 *
 * Gabarito: nunca vai ao cliente (overlay ou painel) antes de a pergunta fechar. O
 * painel do streamer NUNCA recebe nada dos votos do chat antes do fechamento (nem
 * contagem); o overlay mostra só "N responderam" (contado no próprio overlay).
 *
 * Isolamento: nada daqui toca no D1 (results, live_results, trivia_answers, stream_*,
 * ranking). O estado vive só no storage (SQLite) do próprio Durable Object.
 */

import { matchAnswer } from '../../../src/game/match';
import { pointsForRarity } from '../../../src/game/scoring';
import { serverPromptById } from '../catalog';
import type { Calendar } from '../core/calendar';
import { MAX_INPUT } from '../core/trivia';
import { publicAnswers, publicPrompt, type PublicAnswer, type PublicPrompt } from '../core/play';
import { rarest } from '../stream/engine';
import {
  BATCH_EARLY_MS,
  BATCH_GRACE_MS,
  ECHO_FACTOR,
  MAX_VOTERS,
  START_DELAY_MS,
  cleanSettings,
  remember,
  takeNext,
  type ChatVote,
  type PauseReason,
  type SubathonSettings,
} from '../subathon/engine';

export { BATCH_EARLY_MS, BATCH_GRACE_MS, ECHO_FACTOR, MAX_VOTERS, START_DELAY_MS };

// ------------------------------------------------------------------ constantes

export const VS_ROUND_CHOICES = [20_000, 30_000, 45_000, 60_000] as const;
export const VS_DEFAULT_ROUND_MS = 30_000;
export const VS_ROUNDS_CHOICES = [3, 5, 7, 10] as const;
export const VS_DEFAULT_ROUNDS = 5;
export type ChatRule = 'first' | 'best';
export const CHAT_RULES: readonly ChatRule[] = ['first', 'best'];
/** Revelação depois de cada pergunta. */
export const VS_REVEAL_MS = 10_000;
/** Folga para a resposta do streamer que sai no último instante (latência). */
export const STREAMER_GRACE_MS = 1_000;
/** Sala parada (idle/pausada/terminada) por mais que isso expira e é apagada. */
export const VS_ROOM_IDLE_MS = 6 * 3_600_000;

export type VsPhase = 'idle' | 'open' | 'reveal' | 'finished' | 'paused';
export type VsRole = 'host' | 'feeder';
export type Side = 'streamer' | 'chat';
export type { PauseReason };

export interface VsSettings extends SubathonSettings {
  /** Melhor de N rodadas. */
  rounds: number;
  chatRule: ChatRule;
}

/** Resposta do streamer na pergunta aberta (só no storage e no painel dele até fechar). */
export interface StreamerAnswer {
  text: string;
  /** Instante no servidor. */
  at: number;
}

/** Resultado de uma pergunta fechada. */
export interface VsResult {
  streamer: {
    text: string | null;
    /** Resposta do gabarito que bateu (null = errou ou não respondeu). */
    answer: PublicAnswer | null;
    points: number;
    echo: boolean;
  };
  chat: {
    /** Quem mandou o voto que valeu. */
    name: string | null;
    text: string | null;
    answer: PublicAnswer | null;
    points: number;
    echo: boolean;
  };
  winner: Side | null;
  voters: number;
  correctVoters: number;
  /** Respostas certas diferentes que o chat achou. */
  distinct: number;
  /** A resposta mais rara que o chat achou (só curiosidade; não pontua com `first`). */
  chatRarest: PublicAnswer | null;
}

export interface VsRound {
  /** Único e crescente na sala (o lote do overlay volta com ele). Nunca se repete. */
  id: number;
  /** Nº da pergunta na partida (0-based): repete se a pergunta foi cancelada pela pausa. */
  n: number;
  promptId: string;
  start: number;
  end: number;
  closed: boolean;
  revealUntil: number | null;
  streamer: StreamerAnswer | null;
  result: VsResult | null;
}

export interface Score {
  /** Rounds ganhos. */
  streamer: number;
  chat: number;
  /** Pontos somados (desempate). */
  streamerPts: number;
  chatPts: number;
}

export interface VsHistory {
  n: number;
  question: string;
  streamerPts: number;
  chatPts: number;
  winner: Side | null;
}

export interface VsState {
  v: 1;
  code: string;
  createdAt: number;
  updatedAt: number;
  host: { playerId: string; nickname: string; ticketHash: string };
  secret: string;
  feederKeyHash: string;
  feederGen: number;
  settings: VsSettings;
  phase: VsPhase;
  paused: PauseReason | null;
  queue: string[];
  pool: number;
  recent: string[];
  round: VsRound | null;
  /** Gera o `round.id` (sobe a cada pergunta aberta, inclusive as canceladas). */
  seq: number;
  /** Partida atual (sobe a cada revanche). */
  matchNo: number;
  score: Score;
  history: VsHistory[];
  winner: Side | 'draw' | null;
  votes: number;
  lastVoteAt: number | null;
  lastBatchAt: number | null;
}

export type OpResult = { ok: true; changed: boolean } | { ok: false; error: string };

// ------------------------------------------------------------------ configuração

export function cleanVsSettings(raw: unknown): { ok: true; settings: VsSettings } | { ok: false; error: string } {
  const base = cleanSettings(raw, VS_ROUND_CHOICES, VS_DEFAULT_ROUND_MS);
  if (!base.ok) return base;
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rounds = o.rounds === undefined ? VS_DEFAULT_ROUNDS : Number(o.rounds);
  if (!(VS_ROUNDS_CHOICES as readonly number[]).includes(rounds)) return { ok: false, error: `número de rodadas: ${VS_ROUNDS_CHOICES.join(', ')}` };
  const chatRule = o.chatRule === undefined ? 'first' : o.chatRule;
  if (!CHAT_RULES.includes(chatRule as ChatRule)) return { ok: false, error: 'regra do chat inválida' };
  return { ok: true, settings: { ...base.settings, rounds, chatRule: chatRule as ChatRule } };
}

export const emptyScore = (): Score => ({ streamer: 0, chat: 0, streamerPts: 0, chatPts: 0 });

export function newVs(
  code: string,
  settings: VsSettings,
  host: { playerId: string; nickname: string; ticketHash: string },
  secret: string,
  feederKeyHash: string,
  now: number,
): VsState {
  return {
    v: 1,
    code,
    createdAt: now,
    updatedAt: now,
    host,
    secret,
    feederKeyHash,
    feederGen: 1,
    settings,
    phase: 'idle',
    paused: null,
    queue: [],
    pool: 0,
    recent: [],
    round: null,
    seq: 0,
    matchNo: 1,
    score: emptyScore(),
    history: [],
    winner: null,
    votes: 0,
    lastVoteAt: null,
    lastBatchAt: null,
  };
}

// ------------------------------------------------------------------ partida

/** Partida decidida? (alguém não pode mais ser alcançado em rounds, ou acabaram as N perguntas) */
export function isDecided(score: Score, played: number, total: number): boolean {
  const left = Math.max(0, total - played);
  return played >= total || Math.abs(score.streamer - score.chat) > left;
}

/** Vencedor: mais rounds; empate em rounds → mais pontos; empate nos dois → 'draw'. */
export function matchWinner(score: Score): Side | 'draw' {
  if (score.streamer !== score.chat) return score.streamer > score.chat ? 'streamer' : 'chat';
  if (score.streamerPts !== score.chatPts) return score.streamerPts > score.chatPts ? 'streamer' : 'chat';
  return 'draw';
}

/** Abre a próxima pergunta (começa depois de `delay`). Sem pergunta disponível = pausa. */
export function openNext(s: VsState, now: number, cal: Calendar | null | undefined, rand: () => number, delay = 0): OpResult {
  if (s.phase === 'finished') return { ok: false, error: 'a partida acabou: peça revanche' };
  const id = takeNext(s, now, cal, rand);
  if (!id) {
    s.phase = 'paused';
    s.paused = 'host';
    s.round = null;
    s.updatedAt = now;
    return { ok: false, error: 'nenhuma pergunta disponível nessas categorias' };
  }
  remember(s, id);
  const start = now + delay;
  s.seq += 1;
  s.round = {
    id: s.seq,
    n: s.history.length,
    promptId: id,
    start,
    end: start + s.settings.roundMs,
    closed: false,
    revealUntil: null,
    streamer: null,
    result: null,
  };
  s.phase = 'open';
  s.paused = null;
  s.updatedAt = now;
  return { ok: true, changed: true };
}

/**
 * Pausa. Pergunta aberta é CANCELADA: ninguém pontua, a resposta do streamer some e a
 * pergunta NÃO volta para a fila (fica nas recentes). Ao retomar, abre outra pergunta
 * com o mesmo nº (n) e um `round.id` novo — lote/resposta da cancelada são ignorados.
 */
export function pause(s: VsState, reason: PauseReason, now: number): OpResult {
  if (s.phase === 'paused') {
    if (reason === 'host' && s.paused !== 'host') {
      s.paused = 'host';
      s.updatedAt = now;
      return { ok: true, changed: true };
    }
    return { ok: true, changed: false };
  }
  if (s.phase === 'idle' || s.phase === 'finished') {
    if (reason === 'feeder') return { ok: true, changed: false };
    return { ok: false, error: s.phase === 'idle' ? 'a partida ainda não começou' : 'a partida já acabou' };
  }
  if (s.phase === 'open' && s.round && !s.round.closed) s.round = null;
  s.phase = 'paused';
  s.paused = reason;
  s.updatedAt = now;
  return { ok: true, changed: true };
}

/** Revanche: placar zerado, partida nova na mesma sala (a fila continua: sem repetir pergunta). */
export function rematch(s: VsState, now: number): OpResult {
  if (s.phase !== 'finished') return { ok: false, error: 'a revanche só vale com a partida terminada' };
  s.matchNo += 1;
  s.score = emptyScore();
  s.history = [];
  s.winner = null;
  s.round = null;
  s.phase = 'idle';
  s.paused = null;
  s.updatedAt = now;
  return { ok: true, changed: true };
}

/** O streamer encerra a partida antes da hora: a pergunta aberta é cancelada e vale o placar atual. */
export function endMatch(s: VsState, now: number): OpResult {
  if (s.phase === 'finished') return { ok: false, error: 'a partida já acabou' };
  if (s.phase === 'idle') return { ok: false, error: 'a partida ainda não começou' };
  if (s.phase === 'open' && s.round && !s.round.closed) s.round = null;
  s.phase = 'finished';
  s.paused = null;
  s.winner = matchWinner(s.score);
  s.updatedAt = now;
  return { ok: true, changed: true };
}

// ------------------------------------------------------------------ resposta do streamer

/**
 * A resposta do streamer (1 tentativa). Só com a pergunta aberta, depois do "prepare-se"
 * e até o fim + STREAMER_GRACE_MS; depois que a pergunta fechou, é ignorada.
 * NÃO corrige agora (o resultado aparece para todos no fechamento).
 */
export function streamerAnswer(s: VsState, roundId: unknown, rawText: unknown, now: number): OpResult {
  const r = s.round;
  if (s.phase !== 'open' || !r || r.closed || r.id !== roundId) return { ok: false, error: 'essa pergunta já fechou' };
  if (now < r.start) return { ok: false, error: 'a pergunta ainda vai aparecer' };
  if (now > r.end + STREAMER_GRACE_MS) return { ok: false, error: 'o tempo acabou' };
  if (r.streamer) return { ok: false, error: 'você já respondeu esta pergunta' };
  const text = typeof rawText === 'string' ? rawText.normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim() : '';
  if (!text || text.length > MAX_INPUT) return { ok: false, error: 'resposta vazia ou longa demais' };
  r.streamer = { text, at: Math.min(now, r.end) };
  s.updatedAt = now;
  return { ok: true, changed: true };
}

// ------------------------------------------------------------------ correção

const half = (pts: number) => Math.round((pts * ECHO_FACTOR) / 10) * 10;
const pub = (a: { id: string; name: string; rarity: number }): PublicAnswer => ({ id: a.id, name: a.name, rarity: a.rarity });

/**
 * Corrige uma pergunta: a resposta do streamer e os votos do chat (já limpos por
 * `cleanBatch`, ordenados pelo `ts`). Puro.
 */
export function gradeVs(promptId: string, streamer: StreamerAnswer | null, votes: ChatVote[], rule: ChatRule): VsResult {
  const p = serverPromptById.get(promptId)!;
  const answerOf = new Map<string, ReturnType<typeof pub> | null>();
  const match = (text: string, key: string) => {
    if (!answerOf.has(key)) {
      const m = matchAnswer(text, p.answers);
      answerOf.set(key, m.kind === 'match' ? pub(m.answer) : null);
    }
    return answerOf.get(key)!;
  };

  // Streamer.
  const sm = streamer ? matchAnswer(streamer.text, p.answers) : null;
  const sAns = sm?.kind === 'match' ? pub(sm.answer) : null;

  // Chat: cada voto certo vale os pontos da raridade, 50% se o streamer mandou a mesma antes.
  const sorted = [...votes].sort((a, b) => a.ts - b.ts);
  let firstSameTs: number | null = null;
  let chosen: { v: ChatVote; a: PublicAnswer; pts: number; echo: boolean } | null = null;
  let rarestFound: PublicAnswer | null = null;
  const found = new Set<string>();
  let correctVoters = 0;
  for (const v of sorted) {
    const a = match(v.text, v.key);
    if (!a) continue;
    correctVoters++;
    found.add(a.id);
    if (!rarestFound || a.rarity < rarestFound.rarity) rarestFound = a;
    if (sAns && a.id === sAns.id && firstSameTs === null) firstSameTs = v.ts;
    const echo = !!(sAns && streamer && a.id === sAns.id && streamer.at <= v.ts);
    const base = pointsForRarity(a.rarity);
    const pts = echo ? half(base) : base;
    if (rule === 'first') {
      chosen ??= { v, a, pts, echo };
    } else if (!chosen || pts > chosen.pts) {
      chosen = { v, a, pts, echo };
    }
  }

  // Streamer leva 50% se alguém do chat mandou a mesma resposta ANTES dele.
  const sEcho = !!(sAns && streamer && firstSameTs !== null && firstSameTs < streamer.at);
  const sPts = sAns ? (sEcho ? half(pointsForRarity(sAns.rarity)) : pointsForRarity(sAns.rarity)) : 0;
  const cPts = chosen?.pts ?? 0;
  return {
    streamer: { text: streamer?.text ?? null, answer: sAns, points: sPts, echo: sEcho },
    chat: {
      name: chosen?.v.name ?? null,
      text: chosen?.v.text ?? null,
      answer: chosen?.a ?? null,
      points: cPts,
      echo: chosen?.echo ?? false,
    },
    winner: sPts > cPts ? 'streamer' : cPts > sPts ? 'chat' : null,
    voters: votes.length,
    correctVoters,
    distinct: found.size,
    chatRarest: rarestFound,
  };
}

/**
 * Fecha a pergunta aberta com os votos do lote do overlay: corrige, soma no placar
 * e vai para a revelação — ou para `finished` se a partida ficou decidida.
 * Idempotente por construção: só fecha uma pergunta aberta e não fechada.
 */
export function closeRound(s: VsState, now: number, votes: ChatVote[]): VsResult | null {
  const r = s.round;
  if (s.phase !== 'open' || !r || r.closed) return null;
  const res = gradeVs(r.promptId, r.streamer, votes, s.settings.chatRule);
  r.closed = true;
  r.result = res;
  s.score.streamerPts += res.streamer.points;
  s.score.chatPts += res.chat.points;
  if (res.winner) s.score[res.winner] += 1;
  s.history.push({ n: r.n, question: serverPromptById.get(r.promptId)!.question, streamerPts: res.streamer.points, chatPts: res.chat.points, winner: res.winner });
  s.votes += votes.length;
  const last = votes.length ? Math.max(...votes.map((v) => v.ts)) : null;
  if (last !== null && (s.lastVoteAt === null || last > s.lastVoteAt)) s.lastVoteAt = last;
  if (isDecided(s.score, s.history.length, s.settings.rounds)) {
    s.phase = 'finished';
    s.winner = matchWinner(s.score);
    r.revealUntil = null;
  } else {
    s.phase = 'reveal';
    r.revealUntil = now + VS_REVEAL_MS;
  }
  s.updatedAt = now;
  return res;
}

/**
 * O lote do overlay pode ser aceito agora? Só da pergunta aberta (mesmo `round.id`),
 * DEPOIS do fim + STREAMER_GRACE_MS: o chat tem a janela inteira e a resposta do
 * streamer de último instante nunca disputa corrida com o lote. Um pouco antes = 'early'
 * (o overlay tenta de novo); muito antes = 'too-early' (strike). Outra rodada/fechada = 'stale'.
 */
export function batchWindow(s: VsState, roundId: unknown, now: number): 'ok' | 'early' | 'too-early' | 'stale' {
  const r = s.round;
  if (s.phase !== 'open' || !r || r.closed || r.id !== roundId) return 'stale';
  if (now >= r.end + STREAMER_GRACE_MS) return 'ok';
  return now >= r.end - BATCH_EARLY_MS ? 'early' : 'too-early';
}

// ------------------------------------------------------------------ relógio

export type TickAction = 'none' | 'pause-feeder' | 'open-next';

/**
 * O que o alarme precisa fazer agora (puro; quem executa é o host):
 * - pergunta aberta, passou do fim + folga e o lote desta `round.id` não veio: SEMPRE
 *   pausa por 'feeder' (a pergunta é cancelada, ninguém pontua), MESMO com o overlay
 *   parecendo vivo (heartbeat de até FEEDER_STALE_MS atrás). Sem o lote não dá para
 *   saber o que o chat respondeu: fechar com o chat zerado daria o round de graça ao
 *   streamer. Quando o overlay der sinal (hb/sync/reconexão), abre outra pergunta;
 * - revelação acabou: overlay vivo = próxima pergunta; sumido = pausa.
 */
export function tickAction(s: VsState, now: number, feederAlive: boolean): TickAction {
  const r = s.round;
  if (s.phase === 'open' && r && !r.closed && now >= r.end + BATCH_GRACE_MS) return 'pause-feeder';
  if (s.phase === 'reveal' && r && r.revealUntil !== null && now >= r.revealUntil) return feederAlive ? 'open-next' : 'pause-feeder';
  return 'none';
}

export function isExpired(s: VsState, now: number): boolean {
  return (s.phase === 'idle' || s.phase === 'paused' || s.phase === 'finished') && now - s.updatedAt >= VS_ROOM_IDLE_MS;
}

export function nextWake(s: VsState): number {
  const r = s.round;
  if (s.phase === 'open' && r) return r.end + BATCH_GRACE_MS;
  if (s.phase === 'reveal' && r?.revealUntil) return r.revealUntil;
  return s.updatedAt + VS_ROOM_IDLE_MS;
}

// ------------------------------------------------------------------ o que cada papel vê

export interface VsRoundView {
  id: number;
  n: number;
  closed: boolean;
  start: number;
  end: number;
  revealUntil: number | null;
  prompt: PublicPrompt;
  answerCount: number;
  /** O streamer já mandou a resposta? (sem o texto) */
  streamerAnswered: boolean;
  /** Só com a pergunta fechada. */
  result?: VsResult;
  rarest?: PublicAnswer[];
}

function roundView(r: VsRound): VsRoundView {
  const p = serverPromptById.get(r.promptId)!;
  const base: VsRoundView = {
    id: r.id,
    n: r.n,
    closed: r.closed,
    start: r.start,
    end: r.end,
    revealUntil: r.revealUntil,
    prompt: { ...publicPrompt(p), hint: '' },
    answerCount: p.answers.length,
    streamerAnswered: !!r.streamer,
  };
  if (!r.closed) return base;
  return { ...base, result: r.result ?? undefined, rarest: rarest(publicAnswers(p)) };
}

/** Overlay: configuração do chat, fase, relógio, placar e a pergunta (sem gabarito nem resposta do streamer antes de fechar). */
export function feederView(s: VsState, now: number) {
  return {
    t: 'state' as const,
    role: 'feeder' as const,
    serverNow: now,
    code: s.code,
    channel: s.settings.channel,
    prefix: s.settings.prefix,
    ignored: s.settings.ignored,
    maxVoters: MAX_VOTERS,
    streamer: s.host.nickname,
    rounds: s.settings.rounds,
    chatRule: s.settings.chatRule,
    phase: s.phase,
    paused: s.paused,
    matchNo: s.matchNo,
    score: s.score,
    history: s.history,
    winner: s.winner,
    round: s.round ? roundView(s.round) : null,
  };
}

export interface VsExtras {
  feederOnline: boolean;
  feederSeen: number | null;
}

/**
 * Painel do streamer: o mesmo do overlay + a PRÓPRIA resposta (para reconectar) e o
 * status do overlay. Nada dos votos do chat antes de fechar (nem contagem).
 */
export function hostView(s: VsState, now: number, x: VsExtras) {
  const r = s.round;
  return {
    ...feederView(s, now),
    role: 'host' as const,
    host: s.host.nickname,
    settings: s.settings,
    myAnswer: r && !r.closed ? r.streamer?.text ?? null : null,
    feederOnline: x.feederOnline,
    feederSeen: x.feederSeen,
    lastBatchAt: s.lastBatchAt,
    // Só muda no fechamento: não diz nada da pergunta aberta.
    lastVoteAt: s.lastVoteAt,
    votes: s.votes,
    pool: s.pool,
  };
}
