/**
 * Modo subathon (MVP): motor PURO de uma sala que roda a Trivia em loop com o chat da
 * Twitch, horas a fio, sem ninguém apertando botão.
 *
 *   idle   → sala criada; o streamer põe o overlay no OBS e clica "Começar"
 *   open   → pergunta aberta (tempo configurável). O overlay lê o chat no navegador,
 *            agrupa os votos e manda UM lote quando o tempo acaba
 *   reveal → corrigida: as 3 respostas mais raras, quem acertou primeiro e, a cada
 *            BOARD_EVERY perguntas, o placar (top 10) da sessão. Depois volta a `open`
 *   paused → pausada pelo streamer ('host') ou porque o overlay sumiu ('feeder'):
 *            sem heartbeat do overlay por FEEDER_STALE_MS, nada de queimar pergunta nem
 *            alarme; quando o overlay volta, o loop retoma sozinho (se a pausa foi dele)
 *
 * Custo: ~3 acordadas do Durable Object por pergunta (alarme do fim, lote do overlay,
 * alarme do fim da revelação) — NUNCA o tick de 1 s do modo streamer. A parcial ao vivo
 * é montada no navegador do overlay (src/game/tally.ts), que não tem o gabarito.
 *
 * Regras (testadas em test/subathon-engine.test.ts):
 * - 1 voto por pessoa por pergunta (o primeiro válido); bots e o próprio canal são ignorados;
 *   teto de MAX_VOTERS votantes por pergunta;
 * - eco: a primeira pessoa a mandar uma resposta certa leva 100%; quem manda a MESMA
 *   resposta depois (pelo relógio da Twitch) leva ECHO_FACTOR (50%);
 * - fila embaralhada sem reposição, sem as diárias de ontem até HORIZON_DAYS dias à frente;
 *   esgotou, reembaralha deixando as últimas RECENT_AVOID para o fim;
 * - o gabarito nunca vai para o overlay antes do fechamento, e a revelação mostra só as 3 mais raras.
 *
 * Isolamento: nada daqui toca no D1 (results, live_results, trivia_answers, stream_*, ranking).
 * O placar da sessão vive só no storage (SQLite) do próprio Durable Object.
 */

import { matchAnswer } from '../../../src/game/match';
import { scoreAnswer } from '../../../src/game/scoring';
import { addDays } from '../../../src/game/daily';
import { buildTally, cleanVote, type Vote } from '../../../src/game/tally';
import { serverCategories, serverPromptById, serverPrompts } from '../catalog';
import type { Calendar } from '../core/calendar';
import { triviaDailyIds } from '../core/dailies';
import { todayBRT } from '../core/dates';
import { publicAnswers, publicPrompt, type PublicAnswer, type PublicPrompt } from '../core/play';
import { rarest, STREAM_HORIZON_DAYS } from '../stream/engine';
import { cleanKickSlug } from '../kick/core';

// ------------------------------------------------------------------ constantes

/** Tempo por pergunta (escolha do streamer). */
export const ROUND_CHOICES = [20_000, 30_000, 45_000] as const;
export const DEFAULT_ROUND_MS = 30_000;
/** Revelação depois de cada pergunta; nas de placar, soma BOARD_EXTRA_MS. */
export const REVEAL_MS = 10_000;
export const BOARD_EVERY = 5;
export const BOARD_EXTRA_MS = 10_000;
export const BOARD_TOP = 10;
/** O lote do overlay pode chegar até isso depois do fim (o overlay espera ~1 s pelas mensagens atrasadas). */
export const BATCH_GRACE_MS = 6_000;
/** Lote que chega antes disso do fim é recusado (relógio do overlay muito adiantado ou trapaça). */
export const BATCH_EARLY_MS = 2_000;
/**
 * Folga do `ts` (relógio da Twitch) de um voto depois do fim da pergunta: o servidor
 * descarta votos com `ts` fora de [start, end + VOTE_TS_SLACK_MS] (o overlay já filtra
 * por [start, end]; a folga cobre só a diferença entre o relógio da Twitch e o do servidor).
 */
export const VOTE_TS_SLACK_MS = 1_500;
/** Overlay sem sinal (ping/mensagem) por mais que isso: a sala pausa sozinha (comum com o x1 vs chat). */
export { FEEDER_STALE_MS } from '../chat/feeder';
/** Ao começar/retomar, a pergunta aparece depois disso ("prepare-se"). */
export const START_DELAY_MS = 3_000;
/** Diárias de ontem até daqui a 14 dias ficam fora (mesmo horizonte do modo streamer). */
export const HORIZON_DAYS = STREAM_HORIZON_DAYS;
/** Ao reembaralhar, as últimas N perguntas vão para o fim da fila. */
export const RECENT_AVOID = 30;
export const MAX_VOTERS = 5_000;
/** Placar da sessão: no máximo isso de pessoas (corta a cauda com menos pontos). */
export const MAX_BOARD = 5_000;
export const ECHO_FACTOR = 0.5;
/** Sala parada (idle/pausada) por mais que isso expira e é apagada. */
export const ROOM_IDLE_MS = 24 * 3_600_000;
export const DEFAULT_PREFIX = '!r';
export const MAX_PREFIX = 10;
/** Bots comuns: nunca votam (o próprio canal também é ignorado). */
export const DEFAULT_IGNORED = ['nightbot', 'streamelements', 'moobot', 'fossabot', 'streamlabs', 'wizebot', 'soundalerts', 'sery_bot'];
export const MAX_IGNORED = 30;
export const CHANNEL_RE = /^[a-z0-9_]{3,25}$/;

export type SubathonPhase = 'idle' | 'open' | 'reveal' | 'paused';
export type PauseReason = 'host' | 'feeder';
export type SubathonRole = 'host' | 'feeder';

export interface SubathonSettings {
  /** Login do canal da Twitch (minúsculo, sem #). */
  channel: string;
  roundMs: number;
  /** Comando do voto ('' = qualquer mensagem vale). */
  prefix: string;
  /** Categorias da Trivia no sorteio (ids). */
  categories: string[];
  /** Logins que nunca votam (bots). */
  ignored: string[];
}

/** Resumo de uma pergunta fechada (vai para o overlay na revelação). */
export interface SubathonStats {
  voters: number;
  correctVoters: number;
  topText: string | null;
  topVotes: number;
  topValid: boolean | null;
  /** Primeiros a acertar com 100% (quem achou cada resposta primeiro; cópias de 50% NÃO entram), pelo relógio da Twitch. */
  firstRight: string[];
  /** Quem mais pontuou na pergunta. */
  leaders: { name: string; points: number }[];
  /** Respostas certas diferentes que o chat achou. */
  distinct: number;
}

export interface SubathonRound {
  /**
   * Identificador ÚNICO e crescente da rodada (nunca se repete na sala, nem quando uma
   * pergunta é cancelada pela pausa e volta para a fila). É ele que o lote do overlay carrega.
   */
  id: number;
  /** Nº da pergunta na sessão (0-based), só para exibir: repete se a pergunta foi cancelada pela pausa. */
  n: number;
  promptId: string;
  start: number;
  end: number;
  closed: boolean;
  revealUntil: number | null;
  /** Revelação com o placar da sessão. */
  board: boolean;
  stats: SubathonStats | null;
}

export interface SubathonState {
  v: 1;
  code: string;
  createdAt: number;
  updatedAt: number;
  host: { playerId: string; nickname: string; ticketHash: string };
  /** Assina os ingressos do overlay (HMAC). Nunca sai do Durable Object. */
  secret: string;
  /** SHA-256 da chave do overlay (a chave mesmo só o streamer tem). */
  feederKeyHash: string;
  /** Sobe a cada chave nova: ingressos do overlay de chaves antigas deixam de valer. */
  feederGen: number;
  settings: SubathonSettings;
  phase: SubathonPhase;
  paused: PauseReason | null;
  queue: string[];
  /** Tamanho do pool liberado na última vez que a fila andou (para o painel). */
  pool: number;
  /** Últimas perguntas (mais antiga primeiro), até RECENT_AVOID. */
  recent: string[];
  round: SubathonRound | null;
  /** Perguntas já fechadas na sessão. */
  questions: number;
  /** Rodadas já abertas (inclusive as canceladas pela pausa): gera o `round.id`. */
  seq: number;
  votes: number;
  /** Último voto que o overlay viu (relógio da Twitch), para o painel. */
  lastVoteAt: number | null;
  /** Último lote recebido (instante do servidor). */
  lastBatchAt: number | null;
}

/** Placar da sessão: id do usuário na Twitch → nome, pontos e acertos. Só no storage do DO. */
export type Board = Record<string, { n: string; p: number; h: number }>;

/** Um voto do chat, depois de limpo (o overlay manda `[userId, nome, texto, ts]`). */
export interface ChatVote {
  uid: string;
  name: string;
  text: string;
  key: string;
  /** Instante (ms) do `tmi-sent-ts` da Twitch. */
  ts: number;
}

export type OpResult = { ok: true; changed: boolean } | { ok: false; error: string };

// ------------------------------------------------------------------ configuração

const CATEGORY_IDS = serverCategories.map((c) => c.id);

/** Aceita "Canal", "#canal", "@canal" ou "twitch.tv/canal"; e "kick.com/canal" ou "kick:canal" (vira "kick:canal"). */
export function cleanChannel(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  // Canal da Kick: guardado como "kick:<slug>" (a Twitch fica só com o login, como sempre foi).
  if (/^\s*(https?:\/\/)?((www\.|m\.)?kick\.com\/|kick:)/i.test(raw)) {
    const k = cleanKickSlug(raw);
    return k ? `kick:${k}` : null;
  }
  const c = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^(www\.|m\.)?twitch\.tv\//, '')
    .replace(/^[#@]/, '')
    .replace(/[/?].*$/, '');
  return CHANNEL_RE.test(c) ? c : null;
}

export function cleanPrefix(raw: unknown): string | null {
  if (raw === undefined || raw === null) return DEFAULT_PREFIX;
  if (typeof raw !== 'string') return null;
  const p = raw.trim().toLowerCase();
  if (p.length > MAX_PREFIX || /\s/.test(p) || /[<>]/.test(p)) return null;
  return p;
}

/** "20, 30 ou 45 segundos" */
const secondsList = (choices: readonly number[]) => {
  const s = choices.map((ms) => String(ms / 1000));
  return `${s.length > 1 ? `${s.slice(0, -1).join(', ')} ou ${s[s.length - 1]}` : s[0]} segundos`;
};

/**
 * Configuração de uma sala que lê o chat (canal, tempo, comando, categorias, bots).
 * Comum com o x1 streamer vs chat, que tem outras opções de tempo (`roundChoices`).
 */
export function cleanSettings(
  raw: unknown,
  roundChoices: readonly number[] = ROUND_CHOICES,
  defaultRoundMs = DEFAULT_ROUND_MS,
): { ok: true; settings: SubathonSettings } | { ok: false; error: string } {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const channel = cleanChannel(o.channel);
  if (!channel) return { ok: false, error: 'canal inválido (3 a 25 letras, números ou _; na Kick também vale -)' };
  const roundMs = o.roundMs === undefined ? defaultRoundMs : Number(o.roundMs);
  if (!roundChoices.includes(roundMs)) return { ok: false, error: `tempo por pergunta: ${secondsList(roundChoices)}` };
  const prefix = cleanPrefix(o.prefix);
  if (prefix === null) return { ok: false, error: `comando inválido (até ${MAX_PREFIX} caracteres, sem espaço)` };
  let categories = CATEGORY_IDS;
  if (o.categories !== undefined) {
    if (!Array.isArray(o.categories) || o.categories.some((c) => typeof c !== 'string' || !CATEGORY_IDS.includes(c))) {
      return { ok: false, error: 'categoria inválida' };
    }
    categories = CATEGORY_IDS.filter((c) => (o.categories as string[]).includes(c));
    if (!categories.length) return { ok: false, error: 'escolha pelo menos uma categoria' };
  }
  const extra = Array.isArray(o.ignored) ? o.ignored.map((x) => cleanChannel(x)?.replace(/^kick:/, '') ?? null).filter((x): x is string => !!x) : [];
  const ignored = [...new Set([...DEFAULT_IGNORED, ...extra, channel])].slice(0, MAX_IGNORED);
  return { ok: true, settings: { channel, roundMs, prefix, categories, ignored } };
}

// ------------------------------------------------------------------ banco de perguntas

/** Ids das diárias de ontem até hoje + HORIZON_DAYS (o subathon nunca mostra essas). */
export function blockedIds(now: number, cal: Calendar | null | undefined): Set<string> {
  const today = todayBRT(new Date(now));
  const ids = new Set<string>();
  for (let d = -1; d <= HORIZON_DAYS; d++) for (const id of triviaDailyIds(addDays(today, d), cal)) ids.add(id);
  return ids;
}

/** Perguntas liberadas para o subathon (categorias escolhidas, sem as diárias do horizonte). */
export function subathonPool(now: number, cal: Calendar | null | undefined, categories: readonly string[]): string[] {
  const blocked = blockedIds(now, cal);
  const cats = new Set(categories);
  return serverPrompts.filter((p) => cats.has(p.categoryId) && !blocked.has(p.id)).map((p) => p.id);
}

/** Duração média de um ciclo de pergunta (pergunta + revelação + placar a cada BOARD_EVERY). */
export const cycleMs = (roundMs: number) => roundMs + REVEAL_MS + BOARD_EXTRA_MS / BOARD_EVERY;

/** Quantos minutos o banco escolhido dura sem repetir pergunta. */
export const poolMinutes = (prompts: number, roundMs: number) => Math.floor((prompts * cycleMs(roundMs)) / 60_000);

/** Embaralha (Fisher–Yates) com o gerador dado. */
export function shuffle<T>(xs: readonly T[], rand: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Fila nova: o pool inteiro embaralhado, SEM reposição. As perguntas recentes
 * (`recent`, mais antiga primeiro) ficam no fim, na ordem em que saíram — assim a
 * mesma pergunta não volta logo depois de virar a fila.
 */
export function refillQueue(pool: readonly string[], recent: readonly string[], rand: () => number): string[] {
  const rec = new Set(recent);
  const fresh = shuffle(pool.filter((id) => !rec.has(id)), rand);
  const inPool = new Set(pool);
  return [...fresh, ...recent.filter((id) => inPool.has(id))];
}

/** O que a fila de perguntas precisa (subathon e x1 streamer vs chat usam a mesma fila). */
export interface QueueState {
  settings: { categories: string[] };
  queue: string[];
  pool: number;
  recent: string[];
}

/**
 * Próxima pergunta da fila. Pula o que deixou de valer (o horizonte das diárias anda
 * a cada dia, e uma pergunta liberada ontem pode virar diária próxima hoje).
 * Fila vazia: recalcula o pool e reembaralha. Devolve null se não sobrou nada.
 */
export function takeNext(s: QueueState, now: number, cal: Calendar | null | undefined, rand: () => number): string | null {
  const pool = subathonPool(now, cal, s.settings.categories);
  s.pool = pool.length;
  const allowed = new Set(pool);
  for (let pass = 0; pass < 2; pass++) {
    while (s.queue.length) {
      const id = s.queue.shift()!;
      if (allowed.has(id)) return id;
    }
    if (!pool.length) return null;
    s.queue = refillQueue(pool, s.recent, rand);
  }
  return null;
}

/** Guarda a pergunta nas recentes (vão para o fim da fila quando ela virar). */
export function remember(s: QueueState, id: string) {
  s.recent = [...s.recent.filter((x) => x !== id), id].slice(-RECENT_AVOID);
}

// ------------------------------------------------------------------ criação e controle

export function newSubathon(
  code: string,
  settings: SubathonSettings,
  host: { playerId: string; nickname: string; ticketHash: string },
  secret: string,
  feederKeyHash: string,
  now: number,
): SubathonState {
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
    questions: 0,
    seq: 0,
    votes: 0,
    lastVoteAt: null,
    lastBatchAt: null,
  };
}

/** Abre a próxima pergunta (começa depois de `delay`). Sem pergunta disponível = pausa. */
export function openNext(s: SubathonState, now: number, cal: Calendar | null | undefined, rand: () => number, delay = 0): OpResult {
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
  // Salas salvas antes do `seq` existir continuam do nº de perguntas (sempre crescente).
  s.seq = Math.max(s.seq ?? 0, s.questions) + 1;
  s.round = {
    id: s.seq,
    n: s.questions,
    promptId: id,
    start,
    end: start + s.settings.roundMs,
    closed: false,
    revealUntil: null,
    board: (s.questions + 1) % BOARD_EVERY === 0,
    stats: null,
  };
  s.phase = 'open';
  s.paused = null;
  s.updatedAt = now;
  return { ok: true, changed: true };
}

/** Pausa. Pergunta aberta é cancelada (sem corrigir) e volta para o começo da fila. */
export function pause(s: SubathonState, reason: PauseReason, now: number): OpResult {
  if (s.phase === 'paused') {
    // Pausa do streamer "vence" a do overlay (não retoma sozinho quando o overlay voltar).
    if (reason === 'host' && s.paused !== 'host') {
      s.paused = 'host';
      s.updatedAt = now;
      return { ok: true, changed: true };
    }
    return { ok: true, changed: false };
  }
  if (s.phase === 'idle') {
    if (reason === 'feeder') return { ok: true, changed: false };
    return { ok: false, error: 'o subathon ainda não começou' };
  }
  if (s.phase === 'open' && s.round && !s.round.closed) {
    s.queue.unshift(s.round.promptId);
    s.recent = s.recent.filter((x) => x !== s.round!.promptId);
    s.round = null;
  }
  s.phase = 'paused';
  s.paused = reason;
  s.updatedAt = now;
  return { ok: true, changed: true };
}

// ------------------------------------------------------------------ votos do chat

/**
 * Limpa o lote do overlay: `[userId, nome, texto, ts][]`. Um voto por pessoa (o de
 * menor `ts`), sem bots/ignorados, só textos válidos (`cleanVote`: tamanho, palavrão)
 * e no máximo MAX_VOTERS. Ordenado pelo relógio da Twitch.
 * Com `win` (a janela da rodada), descarta `ts` fora de [start, end + VOTE_TS_SLACK_MS].
 */
export function cleanBatch(raw: unknown, ignored: readonly string[], win?: { start: number; end: number }): ChatVote[] {
  if (!Array.isArray(raw)) return [];
  const skip = new Set(ignored.map((x) => x.toLowerCase()));
  const byUser = new Map<string, ChatVote & { i: number }>();
  let i = 0;
  for (const row of raw) {
    if (byUser.size >= MAX_VOTERS) break;
    if (!Array.isArray(row) || row.length < 4) continue;
    const [uid, name, text, ts] = row as unknown[];
    if (typeof uid !== 'string' || !/^[A-Za-z0-9_]{1,32}$/.test(uid)) continue;
    if (typeof name !== 'string' || typeof ts !== 'number' || !Number.isFinite(ts)) continue;
    if (win && (ts < win.start || ts > win.end + VOTE_TS_SLACK_MS)) continue;
    const nm = name.normalize('NFC').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 25);
    if (!nm || skip.has(nm.toLowerCase())) continue;
    const v = cleanVote(text);
    if (!v) continue;
    const prev = byUser.get(uid);
    if (prev && prev.ts <= ts) continue;
    byUser.set(uid, { uid, name: nm, ...v, ts, i: prev?.i ?? i++ });
  }
  return [...byUser.values()].sort((a, b) => a.ts - b.ts || a.i - b.i).map(({ i: _i, ...v }) => v);
}

export interface Graded {
  stats: SubathonStats;
  /** Pontos de cada votante que acertou (uid → pontos e nome). */
  points: Map<string, { name: string; points: number }>;
}

/**
 * Corrige os votos de uma pergunta FECHADA (uma vez por texto distinto), com a regra
 * do eco: por resposta do gabarito, o primeiro (pelo `ts`) leva 100% e quem repetir, 50%.
 */
export function gradeChat(promptId: string, votes: ChatVote[]): Graded {
  const p = serverPromptById.get(promptId)!;
  const answerOf = new Map<string, { id: string; rarity: number } | null>();
  for (const v of votes) {
    if (answerOf.has(v.key)) continue;
    const m = matchAnswer(v.text, p.answers);
    answerOf.set(v.key, m.kind === 'match' ? { id: m.answer.id, rarity: m.answer.rarity } : null);
  }
  const seen = new Set<string>();
  const points = new Map<string, { name: string; points: number }>();
  const firstRight: string[] = [];
  for (const v of votes) {
    const a = answerOf.get(v.key);
    if (!a) continue;
    const base = scoreAnswer(a.rarity, false);
    const first = !seen.has(a.id);
    seen.add(a.id);
    const pts = first ? base : Math.round((base * ECHO_FACTOR) / 10) * 10;
    points.set(v.uid, { name: v.name, points: pts });
    if (first && firstRight.length < 3) firstRight.push(v.name);
  }
  const t = buildTally(
    votes.map((v): Vote => ({ vid: v.uid, text: v.text, key: v.key })),
    { hidden: [], minVotes: 1, forHost: false },
  );
  const top = t.top[0] ?? null;
  const leaders = [...points.values()].sort((a, b) => b.points - a.points).slice(0, 3);
  return {
    points,
    stats: {
      voters: votes.length,
      correctVoters: points.size,
      topText: top?.text ?? null,
      topVotes: top?.n ?? 0,
      topValid: top ? !!answerOf.get(top.key) : null,
      firstRight,
      leaders: leaders.map((l) => ({ name: l.name, points: l.points })),
      distinct: seen.size,
    },
  };
}

/** Soma os pontos no placar da sessão e corta a cauda acima de MAX_BOARD. */
export function addToBoard(board: Board, points: Graded['points']): Board {
  for (const [uid, x] of points) {
    const row = board[uid] ?? { n: x.name, p: 0, h: 0 };
    row.n = x.name;
    row.p += x.points;
    row.h += 1;
    board[uid] = row;
  }
  const ids = Object.keys(board);
  if (ids.length > MAX_BOARD) {
    const keep = new Set(ids.sort((a, b) => board[b].p - board[a].p).slice(0, MAX_BOARD));
    for (const id of ids) if (!keep.has(id)) delete board[id];
  }
  return board;
}

export function topOfBoard(board: Board, n = BOARD_TOP): { name: string; points: number; hits: number }[] {
  return Object.values(board)
    .sort((a, b) => b.p - a.p || b.h - a.h || a.n.localeCompare(b.n))
    .slice(0, n)
    .map((r) => ({ name: r.n, points: r.p, hits: r.h }));
}

/** Fecha a pergunta aberta com os votos do lote: corrige, soma no placar e vai para a revelação. */
export function closeQuestion(s: SubathonState, now: number, votes: ChatVote[], board: Board): Graded {
  const r = s.round!;
  const g = gradeChat(r.promptId, votes);
  addToBoard(board, g.points);
  r.closed = true;
  r.stats = g.stats;
  r.revealUntil = now + REVEAL_MS + (r.board ? BOARD_EXTRA_MS : 0);
  s.phase = 'reveal';
  s.questions += 1;
  s.votes += votes.length;
  const last = votes.length ? votes[votes.length - 1].ts : null;
  if (last !== null && (s.lastVoteAt === null || last > s.lastVoteAt)) s.lastVoteAt = last;
  s.updatedAt = now;
  return g;
}

/**
 * O lote do overlay pode ser aceito agora? (pergunta aberta, perto do fim, ainda não corrigida)
 * `roundId` é o `round.id` (único): lote de uma rodada antiga/cancelada é 'stale', nunca 'early'.
 */
export function batchWindow(s: SubathonState, roundId: unknown, now: number): 'ok' | 'early' | 'stale' {
  const r = s.round;
  if (s.phase !== 'open' || !r || r.closed || r.id !== roundId) return 'stale';
  if (now < r.end - BATCH_EARLY_MS) return 'early';
  return 'ok';
}

// ------------------------------------------------------------------ relógio

export type TickAction = 'none' | 'close-empty' | 'pause-feeder' | 'open-next';

/**
 * O que o alarme precisa fazer agora (puro; quem executa é o host):
 * - pergunta aberta, passou do fim + folga e o lote não veio: overlay vivo = fecha sem
 *   votos; overlay sumido = pausa (a pergunta volta para a fila);
 * - revelação acabou: overlay vivo = próxima pergunta; sumido = pausa.
 */
export function tickAction(s: SubathonState, now: number, feederAlive: boolean): TickAction {
  const r = s.round;
  if (s.phase === 'open' && r && !r.closed && now >= r.end + BATCH_GRACE_MS) return feederAlive ? 'close-empty' : 'pause-feeder';
  if (s.phase === 'reveal' && r?.revealUntil !== null && r && now >= r.revealUntil) return feederAlive ? 'open-next' : 'pause-feeder';
  return 'none';
}

export function isExpired(s: SubathonState, now: number): boolean {
  return (s.phase === 'idle' || s.phase === 'paused') && now - s.updatedAt >= ROOM_IDLE_MS;
}

/** Próximo instante em que a sala precisa acordar. */
export function nextWake(s: SubathonState): number {
  const r = s.round;
  if (s.phase === 'open' && r) return r.end + BATCH_GRACE_MS;
  if (s.phase === 'reveal' && r?.revealUntil) return r.revealUntil;
  return s.updatedAt + ROOM_IDLE_MS;
}

// ------------------------------------------------------------------ o que cada papel vê

export interface RoundView {
  /** Identificador único da rodada (o lote volta com ele). */
  id: number;
  n: number;
  closed: boolean;
  board: boolean;
  start: number;
  end: number;
  revealUntil: number | null;
  prompt: PublicPrompt;
  /** Só com a pergunta fechada: as 3 respostas mais raras (nunca o gabarito inteiro). */
  rarest?: PublicAnswer[];
  answerCount: number;
  stats?: SubathonStats;
}

function roundView(r: SubathonRound): RoundView {
  const p = serverPromptById.get(r.promptId)!;
  const base: RoundView = {
    id: r.id,
    n: r.n,
    closed: r.closed,
    board: r.board,
    start: r.start,
    end: r.end,
    revealUntil: r.revealUntil,
    // A dica não aparece no subathon (fase 2): vai vazia.
    prompt: { ...publicPrompt(p), hint: '' },
    answerCount: p.answers.length,
  };
  if (!r.closed) return base;
  return { ...base, rarest: rarest(publicAnswers(p)), stats: r.stats ?? undefined };
}

export interface FeederExtras {
  feederOnline: boolean;
  /** Último sinal do overlay (ms do servidor) ou null. */
  feederSeen: number | null;
}

/** O que o overlay recebe: configuração do chat, fase, relógio e a pergunta (sem gabarito antes de fechar). */
export function feederView(s: SubathonState, now: number, board: Board | null) {
  const r = s.round;
  return {
    t: 'state' as const,
    role: 'feeder' as const,
    serverNow: now,
    code: s.code,
    channel: s.settings.channel,
    prefix: s.settings.prefix,
    ignored: s.settings.ignored,
    maxVoters: MAX_VOTERS,
    phase: s.phase,
    paused: s.paused,
    questions: s.questions,
    round: r ? roundView(r) : null,
    board: r?.closed && r.board && board ? topOfBoard(board) : null,
  };
}

/** Painel do streamer: tudo do overlay + status do overlay, placar e números da sessão. */
export function hostView(s: SubathonState, now: number, board: Board | null, x: FeederExtras) {
  return {
    ...feederView(s, now, board),
    role: 'host' as const,
    host: s.host.nickname,
    settings: s.settings,
    feederOnline: x.feederOnline,
    feederSeen: x.feederSeen,
    lastVoteAt: s.lastVoteAt,
    lastBatchAt: s.lastBatchAt,
    votes: s.votes,
    participants: board ? Object.keys(board).length : null,
    pool: s.pool,
    poolMinutes: poolMinutes(s.pool, s.settings.roundMs),
    boardTop: board ? topOfBoard(board) : null,
  };
}
