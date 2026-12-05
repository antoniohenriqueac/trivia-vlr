import type { PublicAnswer, PublicPrompt } from './play';
import { API_URL, api, getAccount, onlineEnabled } from './api';
import { RoomSocket, isRoomCode, normalizeCode, type ConnStatus } from './live';

/**
 * Cliente do modo subathon (salas SubathonRoom no Worker da API).
 *
 * - O STREAMER cria a sala com a conta de sempre e recebe o ingresso de host e a CHAVE
 *   do overlay. Os dois ficam só no localStorage (`triviavlr:subathons`), nunca em link.
 * - O OVERLAY do OBS (#/subathon/overlay/<CÓDIGO>?k=<chave>) lê o chat da Twitch no
 *   navegador e manda um lote de votos por pergunta. A chave vai no FRAGMENTO (#), que o
 *   navegador nunca manda para servidor nenhum; o overlay a troca por um ingresso no
 *   corpo de um POST.
 * - Ping a cada 20 s no overlay: é o heartbeat (a Cloudflare responde sem acordar a sala).
 */

export const subathonEnabled = onlineEnabled;
export { isRoomCode, normalizeCode };

export const FEEDER_PING_MS = 20_000;
export const HOST_PING_MS = 30_000;
/** O overlay se recarrega (na próxima revelação) depois disso, para liberar memória do OBS. */
export const RELOAD_AFTER_MS = 2 * 3_600_000;
/** Depois do fim da pergunta, o overlay espera isso pelas mensagens atrasadas do chat antes de mandar o lote. */
export const BATCH_DELAY_MS = 1_000;
export const DEFAULT_PREFIX = '!r';
export const ROUND_CHOICES = [20_000, 30_000, 45_000];
export const CHANNEL_RE = /^[a-z0-9_]{3,25}$/;

// ------------------------------------------------------------------ localStorage

const KEY = 'triviavlr:subathons';
type Saved = Record<string, { ticket: string; playerId: string; at: number; channel?: string; key?: string }>;

function read(): Saved {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}) as Saved;
  } catch {
    return {};
  }
}
function write(all: Saved) {
  for (const k of Object.keys(all).sort((a, b) => all[b].at - all[a].at).slice(10)) delete all[k];
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* modo privado */
  }
}
function save(code: string, patch: Partial<Saved[string]>) {
  const acc = getAccount();
  if (!acc) return;
  const all = read();
  const cur = all[code]?.playerId === acc.playerId ? all[code] : undefined;
  all[code] = { ticket: '', ...cur, ...patch, playerId: acc.playerId, at: Date.now() };
  write(all);
}
function mine(code: string) {
  const t = read()[code];
  const acc = getAccount();
  return t && acc && t.playerId === acc.playerId ? t : null;
}

export const getSubathonTicket = (code: string) => mine(code)?.ticket || null;
/** Chave do overlay guardada neste navegador (só de quem criou). */
export const getFeederKey = (code: string) => mine(code)?.key ?? null;
export const saveFeederKey = (code: string, key: string) => save(code, { key });

export function mySubathons(): { code: string; channel: string; at: number }[] {
  const acc = getAccount();
  if (!acc) return [];
  const all = read();
  return Object.entries(all)
    .filter(([code, t]) => t.playerId === acc.playerId && isRoomCode(code))
    .map(([code, t]) => ({ code, channel: t.channel ?? '', at: t.at }))
    .sort((a, b) => b.at - a.at);
}

// ------------------------------------------------------------------ HTTP

export interface SubathonSettings {
  channel: string;
  roundMs: number;
  prefix: string;
  categories: string[];
  ignored: string[];
}

export interface PoolInfo {
  roundMs: number;
  roundChoices: number[];
  /** Duração média de um ciclo (pergunta + revelação + placar), para o tempo escolhido. */
  cycleMs: number;
  categories: { id: string; name: string; emoji: string; available: number }[];
  total: number;
  minutes: number;
}

export const getSubathonPool = (roundMs?: number) => api<PoolInfo>(`/api/subathon/pool${roundMs ? `?roundMs=${roundMs}` : ''}`, { auth: false });

export async function createSubathon(settings: { channel: string; roundMs: number; prefix: string; categories: string[] }) {
  const r = await api<{ code: string; settings: SubathonSettings; hostTicket: string; feederKey: string; pool: number }>('/api/subathon/rooms', {
    method: 'POST',
    body: settings,
  });
  if (r.ok) save(r.data.code, { ticket: r.data.hostTicket, channel: r.data.settings.channel, key: r.data.feederKey });
  return r;
}

export async function subathonHostTicket(code: string) {
  const r = await api<{ code: string; channel: string; hostTicket: string }>(`/api/subathon/rooms/${code}/host`, { method: 'POST', body: {} });
  if (r.ok) save(code, { ticket: r.data.hostTicket, channel: r.data.channel });
  return r;
}

/** Ingresso do overlay: a chave vai no CORPO (nunca na URL). Sem conta. */
export const feederTicket = (code: string, key: string) =>
  api<{ code: string; role: 'feeder'; ticket: string }>(`/api/subathon/rooms/${code}/feeder`, { method: 'POST', body: { key }, auth: false });

export interface SubathonInfo {
  code: string;
  channel: string;
  host: string;
  phase: SubathonPhase;
  paused: 'host' | 'feeder' | null;
  questions: number;
  roundMs: number;
  feederOnline: boolean;
}
export const subathonInfo = (code: string) => api<SubathonInfo>(`/api/subathon/rooms/${code}`, { auth: false });

// ------------------------------------------------------------------ o que chega do servidor

export type SubathonPhase = 'idle' | 'open' | 'reveal' | 'paused';

export interface SubathonStats {
  voters: number;
  correctVoters: number;
  topText: string | null;
  topVotes: number;
  topValid: boolean | null;
  /** Primeiros a acertar com 100% (cópias de 50% não entram). */
  firstRight: string[];
  leaders: { name: string; points: number }[];
  distinct: number;
}

export interface SubathonRoundView {
  /** Identificador único e crescente da rodada (o lote volta com ele; nunca se repete). */
  id: number;
  /** Nº da pergunta (só exibição): repete se a pergunta foi cancelada pela pausa. */
  n: number;
  closed: boolean;
  board: boolean;
  start: number;
  end: number;
  revealUntil: number | null;
  prompt: PublicPrompt;
  /** Só com a pergunta fechada: as 3 mais raras (nunca o gabarito inteiro). */
  rarest?: PublicAnswer[];
  answerCount: number;
  stats?: SubathonStats;
}

export interface BoardRow {
  name: string;
  points: number;
  hits: number;
}

export interface FeederView {
  t: 'state';
  role: 'feeder';
  serverNow: number;
  code: string;
  channel: string;
  prefix: string;
  ignored: string[];
  maxVoters: number;
  phase: SubathonPhase;
  paused: 'host' | 'feeder' | null;
  questions: number;
  round: SubathonRoundView | null;
  board: BoardRow[] | null;
}

export interface HostView extends Omit<FeederView, 'role'> {
  role: 'host';
  host: string;
  settings: SubathonSettings;
  feederOnline: boolean;
  feederSeen: number | null;
  lastVoteAt: number | null;
  lastBatchAt: number | null;
  votes: number;
  participants: number | null;
  pool: number;
  poolMinutes: number;
  boardTop: BoardRow[] | null;
}

export type SubathonMessage =
  | FeederView
  | HostView
  | { t: 'ack'; id?: number; round: number; ok: boolean }
  | { t: 'feederKey'; id?: number; key: string }
  | { t: 'ok'; id?: number }
  | { t: 'error'; id?: number; error: string };

// ------------------------------------------------------------------ WebSocket

export function subathonWsUrl(apiUrl: string, code: string, ticket: string): string {
  return `${apiUrl.replace(/^http/, 'ws')}/api/subathon/rooms/${encodeURIComponent(code)}/ws?ticket=${encodeURIComponent(ticket)}`;
}

export function connectSubathon(
  code: string,
  ticket: string,
  role: 'host' | 'feeder',
  onMessage: (m: SubathonMessage) => void,
  onStatus: (s: ConnStatus, detail?: string) => void,
  refresh: () => Promise<string | null>,
) {
  return new RoomSocket<SubathonMessage>(ticket, {
    url: (t) => subathonWsUrl(API_URL, code, t),
    pingMs: role === 'feeder' ? FEEDER_PING_MS : HOST_PING_MS,
    onMessage,
    onStatus,
    refresh,
    endCodes: {
      4001: 'Outro overlay assumiu este subathon (só um pode ler o chat por vez).',
      4401: 'A chave do overlay foi trocada. Copie o link novo no painel do subathon.',
      4409: 'Abas demais com o painel aberto.',
      4429: 'Muitas mensagens em pouco tempo. Recarregue a página para voltar.',
    },
  });
}

// ------------------------------------------------------------------ links

const base = (href: string) => href.split('#')[0];
export const subathonPanelUrl = (code: string, href = location.href) => `${base(href)}#/subathon/${code}`;

export interface SubathonOverlayParams {
  key: string;
  pos: 'bottom' | 'top';
  tema: 'escuro' | 'claro';
}

/**
 * Link do overlay para o OBS. Tudo depois do `#` é fragmento: a chave nunca vai para
 * servidor nenhum (nem para os logs do GitHub Pages).
 */
export function subathonOverlayUrl(code: string, key: string, p: Partial<Omit<SubathonOverlayParams, 'key'>> = {}, href = location.href) {
  const q = new URLSearchParams({ k: key });
  if (p.pos === 'top') q.set('pos', 'top');
  if (p.tema === 'claro') q.set('tema', 'claro');
  return `${base(href)}#/subathon/overlay/${code}?${q.toString()}`;
}

export function parseSubathonOverlayParams(query: string): SubathonOverlayParams {
  const q = new URLSearchParams(query.replace(/^\?/, ''));
  return {
    key: (q.get('k') ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64),
    pos: q.get('pos') === 'top' ? 'top' : 'bottom',
    tema: q.get('tema') === 'claro' ? 'claro' : 'escuro',
  };
}

/** "#Canal", "twitch.tv/canal" → "canal" (mesma regra do servidor). */
export function cleanChannel(raw: string): string | null {
  const c = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^(www\.|m\.)?twitch\.tv\//, '')
    .replace(/^[#@]/, '')
    .replace(/[/?].*$/, '');
  return CHANNEL_RE.test(c) ? c : null;
}

/** "2 h 15 min" */
export function fmtMinutes(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** "há 12 s", "há 3 min" */
export function fmtAgo(ms: number): string {
  if (ms < 60_000) return `há ${Math.max(0, Math.round(ms / 1000))} s`;
  if (ms < 3_600_000) return `há ${Math.round(ms / 60_000)} min`;
  return `há ${Math.round(ms / 3_600_000)} h`;
}
