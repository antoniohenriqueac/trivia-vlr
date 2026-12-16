import { addDays, dateKeyInSaoPaulo } from '../game/daily';
import type { Payload, RankedMode } from './payload';

/**
 * Cliente da API do ranking (Cloudflare Worker).
 *
 * Tudo aqui é OPCIONAL: sem VITE_API_URL, ou com a API fora do ar, o site
 * continua 100% jogável com a pontuação local. As partidas diárias entram numa
 * fila no localStorage e são enviadas quando der (inclusive depois de criar o apelido).
 */

export const API_URL = (import.meta.env.VITE_API_URL ?? '').trim().replace(/\/+$/, '');
export const onlineEnabled = () => API_URL !== '';

const ACCOUNT_KEY = 'triviavlr:conta';
const QUEUE_KEY = 'triviavlr:envios';
const SENT_KEY = 'triviavlr:enviados';
const TIMEOUT_MS = 7000;

export interface Account {
  playerId: string;
  token: string;
  nickname: string;
}

export interface QueuedResult {
  date: string;
  payload: Payload;
}

/** Resultado como o servidor devolve (pontuação oficial, posição etc.). */
export interface ServerResult {
  mode: RankedMode;
  modeName: string;
  date: string;
  final: boolean;
  rank: number | null;
  totalPlayers: number;
  score: number;
  won?: boolean;
  attempts?: number;
  rawScore?: number;
  submissions?: number;
  usingEstimate?: boolean;
  rounds?: {
    promptId: string;
    input: string | null;
    answerId: string | null;
    usedHint: boolean;
    points: number;
    rarity: number | null;
    count: number;
    pct: number | null;
    flag?: string;
  }[];
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* modo privado / cota cheia */
  }
}

/** Evento disparado em `window` quando o apelido é criado ou esquecido (o topo do site escuta). */
export const ACCOUNT_EVENT = 'trivia-vlr:account';
/** Um resultado diário acabou de ser aceito pelo servidor. */
export const RESULT_EVENT = 'trivia-vlr:resultado';
const accountChanged = () => {
  try {
    window.dispatchEvent(new Event(ACCOUNT_EVENT));
  } catch {
    /* fora do navegador (testes) */
  }
};

export const getAccount = (): Account | null => {
  const a = read<Account | null>(ACCOUNT_KEY, null);
  return a && typeof a.token === 'string' && typeof a.nickname === 'string' ? a : null;
};

/** Troca a conta deste aparelho (login pelo Discord numa conta que já existia). */
export function setAccount(account: Account) {
  write(ACCOUNT_KEY, account);
  accountChanged();
}

export function forgetAccount() {
  try {
    localStorage.removeItem(ACCOUNT_KEY);
  } catch {
    /* ignore */
  }
  accountChanged();
}

const resultKey = (mode: RankedMode, date: string) => `${mode}|${date}`;
export const sentResult = (mode: RankedMode, date: string): ServerResult | null =>
  read<Record<string, ServerResult>>(SENT_KEY, {})[resultKey(mode, date)] ?? null;

function saveSent(r: ServerResult) {
  const all = read<Record<string, ServerResult>>(SENT_KEY, {});
  all[resultKey(r.mode, r.date)] = r;
  // Guarda só os últimos ~60 resultados.
  const keys = Object.keys(all).sort((a, b) => (all[b].date > all[a].date ? 1 : -1));
  for (const k of keys.slice(60)) delete all[k];
  write(SENT_KEY, all);
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(RESULT_EVENT));
}

export type ApiResponse<T> = { ok: true; status: number; data: T } | { ok: false; status: number; error: string; data?: unknown };

export async function api<T>(path: string, init: { method?: string; body?: unknown; auth?: boolean; token?: string; keepalive?: boolean } = {}): Promise<ApiResponse<T>> {
  if (!onlineEnabled()) return { ok: false, status: 0, error: 'ranking desativado' };
  const headers: Record<string, string> = {};
  const acc = getAccount();
  const token = init.token ?? (init.auth !== false ? acc?.token : undefined);
  if (token) headers.Authorization = `Bearer ${token}`;
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${API_URL}${path}`, {
      method: init.method ?? 'GET',
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: ctrl.signal,
      // keepalive: o pedido termina mesmo com a página fechando (a presença avisa que saiu).
      ...(init.keepalive ? { keepalive: true } : {}),
    });
    const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
    if (res.ok) return { ok: true, status: res.status, data: data as T };
    return { ok: false, status: res.status, error: data?.error ?? `erro ${res.status}`, data };
  } catch {
    return { ok: false, status: 0, error: 'sem conexão com o ranking' };
  } finally {
    clearTimeout(timer);
  }
}

export async function createAccount(nickname: string): Promise<{ ok: true; account: Account; changed: boolean } | { ok: false; error: string }> {
  const r = await api<{ playerId: string; token: string; nickname: string; changed: boolean }>('/api/players', {
    method: 'POST',
    body: { nickname },
    auth: false,
  });
  if (!r.ok) return { ok: false, error: r.status === 0 ? 'Ranking fora do ar agora. Tente mais tarde.' : r.error };
  const account = { playerId: r.data.playerId, token: r.data.token, nickname: r.data.nickname };
  write(ACCOUNT_KEY, account);
  accountChanged();
  return { ok: true, account, changed: r.data.changed };
}

/** Formato da chave de acesso (o token Bearer: 43 caracteres base64url; aceita 20–100). */
export const CHAVE_RE = /^[A-Za-z0-9_-]{20,100}$/;

/**
 * Entra numa conta que já existe usando a chave de acesso (o token) copiada de outro aparelho.
 * O servidor confere a chave (GET /api/me) e devolve o apelido; a conta passa a ficar salva neste navegador.
 */
export async function loginWithKey(chave: string): Promise<{ ok: true; account: Account } | { ok: false; error: string }> {
  const token = chave.trim().replace(/\s+/g, '');
  if (!CHAVE_RE.test(token)) return { ok: false, error: 'essa chave não parece válida — copie a chave inteira' };
  const r = await api<{ playerId: string; nickname: string }>('/api/me', { token });
  if (!r.ok) return { ok: false, error: r.status === 401 ? 'chave não encontrada — confira se copiou certo' : r.error };
  const account = { playerId: r.data.playerId, token, nickname: r.data.nickname };
  write(ACCOUNT_KEY, account);
  accountChanged();
  return { ok: true, account };
}

export type RenameResult = { ok: true; account: Account; nextChangeAt: string } | { ok: false; error: string; nextChangeAt?: string };

/** Troca o apelido (mesmo jogador: pontos e histórico ficam). Limite de 1 troca a cada 24h. */
export async function renameAccount(nickname: string): Promise<RenameResult> {
  const acc = getAccount();
  if (!acc) return { ok: false, error: 'crie um apelido primeiro' };
  const r = await api<{ playerId: string; nickname: string; nextChangeAt: string }>('/api/me', { method: 'PATCH', body: { nickname } });
  if (!r.ok) {
    const next = (r.data as { nextChangeAt?: unknown } | undefined)?.nextChangeAt;
    return {
      ok: false,
      error: r.status === 0 ? 'Ranking fora do ar agora. Tente mais tarde.' : r.error,
      ...(typeof next === 'string' ? { nextChangeAt: next } : {}),
    };
  }
  const account = { ...acc, nickname: r.data.nickname };
  write(ACCOUNT_KEY, account);
  accountChanged(); // o apelido no topo do site troca na hora
  return { ok: true, account, nextChangeAt: r.data.nextChangeAt };
}

// ------------------------------------------------------------------ fila de envios

const queue = () => read<QueuedResult[]>(QUEUE_KEY, []);

/** Coloca uma partida diária na fila (no máximo uma por modo e dia) e tenta enviar. */
export function queueResult(date: string, payload: Payload) {
  if (!onlineEnabled()) return;
  if (sentResult(payload.mode, date)) return;
  const q = queue().filter((x) => !(x.date === date && x.payload.mode === payload.mode));
  q.push({ date, payload });
  write(QUEUE_KEY, q);
  void flushQueue();
}

export const isQueued = (mode: RankedMode, date: string) => queue().some((x) => x.date === date && x.payload.mode === mode);

let flushing: Promise<void> | null = null;

/** Envia o que estiver na fila. Envio aceito (201) ou repetido (409) sai da fila; erro de rede fica para depois. */
export function flushQueue(): Promise<void> {
  if (!onlineEnabled() || !getAccount()) return Promise.resolve();
  if (flushing) return flushing;
  // O .finally fica FORA da função: com a fila vazia ela termina na hora, e limpar
  // `flushing` lá dentro deixaria a variável presa numa promise já resolvida.
  flushing = sendQueued().finally(() => {
    flushing = null;
  });
  return flushing;
}

async function sendQueued(): Promise<void> {
  const oldest = addDays(dateKeyInSaoPaulo(), -1);
  const key = (x: QueuedResult) => `${x.payload.mode}|${x.date}`;
  const tried = new Set<string>();
  // Relê a fila a cada passo: itens que entram durante o envio também vão.
  for (let item: QueuedResult | undefined = queue()[0]; item; item = queue().find((x) => !tried.has(key(x)))) {
    tried.add(key(item));
    const k = key(item);
    const drop = () => write(QUEUE_KEY, queue().filter((x) => key(x) !== k));
    if (item.date < oldest) {
      drop(); // fora da janela de envio: o servidor recusaria
      continue;
    }
    const r = await api<ServerResult>(`/api/daily/${item.date}/submit`, { method: 'POST', body: item.payload });
    if (r.ok) {
      saveSent(r.data);
      drop();
    } else if (r.status === 409) {
      const prev = (r.data as { result?: ServerResult } | undefined)?.result;
      if (prev) saveSent(prev);
      drop();
    } else if (r.status === 400 || r.status === 422) {
      drop(); // recusado de vez (prazo, dados inválidos)
    } else if (r.status === 401) {
      forgetAccount(); // token inválido: pede o apelido de novo
      return;
    } else {
      return; // rede/servidor fora: tenta depois
    }
  }
}

/** Atualiza do servidor os meus resultados do dia (a raridade real muda ao longo do dia). */
export async function refreshMyDay(date: string): Promise<{ results: ServerResult[]; overall: { rank: number | null; score: number; totalPlayers: number } } | null> {
  if (!getAccount()) return null;
  const r = await api<{ results: ServerResult[]; overall: { rank: number | null; score: number; totalPlayers: number } }>(`/api/daily/${date}/me`);
  if (!r.ok) {
    if (r.status === 401) forgetAccount();
    return null;
  }
  for (const x of r.data.results) saveSent(x);
  return r.data;
}

export type LeaderboardMode = RankedMode | 'all';
export type Period = 'day' | 'week' | 'all';

export interface LeaderboardEntry {
  rank: number;
  nickname: string;
  score: number;
  days: number;
  me: boolean;
  /** Foto (ou avatar do site); null/ausente = o boneco sorteado pelo apelido. */
  avatar?: string | null;
}
export interface Leaderboard {
  mode: LeaderboardMode;
  modeName: string;
  period: Period;
  from: string;
  to: string;
  provisional: boolean;
  totalPlayers: number;
  entries: LeaderboardEntry[];
  me: LeaderboardEntry | null;
}

export const getLeaderboard = (mode: LeaderboardMode, period: Period) =>
  api<Leaderboard>(`/api/leaderboard?mode=${mode}&period=${period}`);

export interface DayStats {
  date: string;
  closed: boolean;
  submissions: number;
  minSample: number;
  usingEstimate: boolean;
  rounds: {
    promptId: string;
    question: string;
    misses: number;
    answers: { answerId: string; name: string; count: number; pct: number; estimated: number; rarity: number; points: number }[];
  }[];
}

export const getDayStats = (date: string) => api<DayStats>(`/api/daily/${date}/stats`);

// ------------------------------------------------------------------ números públicos

export interface PublicDay {
  date: string;
  daily: number;
  duels: number;
  total: number;
}

/** GET /api/stats/public: só agregados, sem dados pessoais (cache de 60 s no servidor). */
export interface PublicStats {
  today: string;
  generatedAt: string;
  totals: { matches: number; dailyMatches: number; duels: number; players: number };
  activePlayers: { today: number; last7Days: number };
  record: { date: string; players: number } | null;
  todayByMode: Partial<Record<RankedMode, number>>;
  matchesPerDay: PublicDay[];
}

/** Só o dono do site recebe os números (o servidor confere o apelido da conta). */
export const getPublicStats = () => api<PublicStats>('/api/stats/public');

/** Quantos jogadores (com conta) estão com o site aberto agora, pelo que fazem. Só o dono recebe. */
export interface OnlineAgora {
  total: number;
  online: number;
  /** Na fila do competitivo (solo ou duo). */
  fila: number;
  /** Em partida do 1x1 que não vale rating. */
  partida: number;
  /** Em partida do competitivo (solo ou duo). Servidor antigo não manda. */
  competitivo?: number;
}
export const getOnlineAgora = () => api<OnlineAgora>('/api/stats/online');

// ---------------------------------------------------------------- câmeras do modo Mapas (só o dono; marcadas na tela dos detalhes)

/** Marca a câmera de uma foto (null = apagar). Vale a partir de amanhã. */
export const setCamera = (id: string, p: { x: number; y: number } | null) =>
  api<{ ok: true }>('/api/admin/cameras', { method: 'POST', body: { id, x: p ? p.x : null, y: p ? p.y : null } });

// ---------------------------------------------------------------- detalhes das fotos (só o dono)

export interface DetalheFoto {
  slot: number;
  estado: 'ok' | 'sem' | 'descartada';
  fx: number | null;
  fy: number | null;
  x: number | null;
  y: number | null;
}

export interface FotoDetalhes {
  id: string;
  mapa: string;
  nome: string;
  foto: string;
  /** true = foto nova, ainda fora do jogo. */
  nova: boolean;
  /** Marcador do callout na wiki (sugestão do lugar); as fotos novas não têm. */
  callout: { x: number; y: number } | null;
  camera: { x: number; y: number } | null;
  detalhes: DetalheFoto[];
  /** Os detalhes desta foto que já valem para os jogadores (a última publicação). */
  publicados?: { fx: number; fy: number; x: number; y: number }[];
  /** Reportes de lugar errado ainda abertos: onde os jogadores acham que fica cada detalhe. */
  reportes?: ReporteLugar[];
}

export interface ReporteLugar {
  id: number;
  /** O ponto na foto do detalhe reportado e o lugar que valia quando a pessoa jogou. */
  fx: number;
  fy: number;
  certo: { x: number; y: number };
  /** Onde a pessoa acha que fica. */
  p: { x: number; y: number };
  nick: string;
  note: string | null;
  at: number;
}

/** Reporta que o lugar de um detalhe está errado (na revelação da rodada). */
export const reportarLugar = (b: { foto: string; fx: number; fy: number; certoX: number; certoY: number; x: number; y: number; note?: string }) =>
  api<{ ok: true }>('/api/mapas/reporte', { method: 'POST', body: b });
/** O dono resolveu os reportes abertos de uma foto. */
export const resolverReportesLugar = (id: string) => api<{ ok: true; resolvidos: number }>('/api/admin/detalhes/reportes/resolver', { method: 'POST', body: { id } });

export interface DetalhesView {
  mapas: { id: string; nome: string; minimapa: string }[];
  slots: number;
  /** Quando foi a última publicação (ms); null = nunca. */
  publicadoEm?: number | null;
  fotos: FotoDetalhes[];
}

export type MarcacaoDetalhe = { estado: 'ok'; fx: number; fy: number; x: number; y: number } | { estado: 'sem' | 'descartada' | 'apagada' };

/** Fotos, câmeras e detalhes (o servidor confere se a conta é a do dono). */
export const getDetalhes = () => api<DetalhesView>('/api/admin/detalhes');
/** Publica: tudo o que está marcado agora passa a valer no Duelo de Mapas. */
export const publicarDetalhes = () => api<{ ok: true; publicadoEm: number }>('/api/admin/detalhes/publicar', { method: 'POST', body: {} });
/** Marca (ou apaga) o detalhe de uma foto. O jogo ainda não usa. */
export const setDetalhe = (id: string, slot: number, m: MarcacaoDetalhe) => api<{ ok: true }>('/api/admin/detalhes', { method: 'POST', body: { id, slot, ...m } });
