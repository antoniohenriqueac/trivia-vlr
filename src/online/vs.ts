import type { PublicAnswer, PublicPrompt } from './play';
import { API_URL, api, onlineEnabled } from './api';
import { RoomSocket, isRoomCode, normalizeCode, type ConnStatus } from './live';
import { savedRooms } from './saved-rooms';
import { FEEDER_PING_MS, HOST_PING_MS } from './subathon';

/**
 * Cliente do x1 STREAMER vs CHAT (salas VsRoom no Worker da API, rotas /api/vs).
 *
 * - O STREAMER cria a sala com a conta de sempre e recebe o ingresso de host e a CHAVE
 *   do overlay. Os dois ficam só no localStorage (`triviavlr:vs`), nunca em link.
 * - O OVERLAY do OBS (#/streamer-vs-chat/overlay/<CÓDIGO>?k=<chave>) lê o chat da Twitch
 *   (IRC anônimo, como o subathon) e manda um lote de votos por pergunta. A chave vai no
 *   FRAGMENTO (#), que o navegador nunca manda para servidor nenhum.
 */

export const vsEnabled = onlineEnabled;
export { isRoomCode, normalizeCode };

export const VS_ROUTE = 'streamer-vs-chat';
/**
 * Depois do fim da pergunta, o overlay espera isso (mensagens atrasadas do chat e a folga
 * de 1 s da resposta do streamer, antes da qual a sala não aceita o lote).
 */
export const VS_BATCH_DELAY_MS = 1_500;
export const VS_ROUND_CHOICES = [20_000, 30_000, 45_000, 60_000];
export const VS_ROUNDS_CHOICES = [3, 5, 7, 10];

// ------------------------------------------------------------------ localStorage

const saved = savedRooms('triviavlr:vs', isRoomCode);
export const getVsTicket = (code: string) => saved.mine(code)?.ticket || null;
export const getVsFeederKey = (code: string) => saved.mine(code)?.key ?? null;
export const saveVsFeederKey = (code: string, key: string) => saved.save(code, { key });
export const myVsRooms = saved.list;

// ------------------------------------------------------------------ HTTP

export type ChatRule = 'first' | 'best';

export interface VsSettings {
  channel: string;
  roundMs: number;
  prefix: string;
  categories: string[];
  ignored: string[];
  rounds: number;
  chatRule: ChatRule;
}

export interface VsPoolInfo {
  categories: { id: string; name: string; emoji: string; available: number }[];
  total: number;
  roundChoices: number[];
  roundMs: number;
  roundsChoices: number[];
  rounds: number;
}

export const getVsPool = () => api<VsPoolInfo>('/api/vs/pool', { auth: false });

export async function createVsRoom(settings: Partial<Omit<VsSettings, 'ignored'>> & { channel: string }) {
  const r = await api<{ code: string; settings: VsSettings; hostTicket: string; feederKey: string; pool: number }>('/api/vs/rooms', {
    method: 'POST',
    body: settings,
  });
  if (r.ok) saved.save(r.data.code, { ticket: r.data.hostTicket, channel: r.data.settings.channel, key: r.data.feederKey });
  return r;
}

export async function vsHostTicket(code: string) {
  const r = await api<{ code: string; channel: string; hostTicket: string }>(`/api/vs/rooms/${code}/host`, { method: 'POST', body: {} });
  if (r.ok) saved.save(code, { ticket: r.data.hostTicket, channel: r.data.channel });
  return r;
}

/** Ingresso do overlay: a chave vai no CORPO (nunca na URL). Sem conta. */
export const vsFeederTicket = (code: string, key: string) =>
  api<{ code: string; role: 'feeder'; ticket: string }>(`/api/vs/rooms/${code}/feeder`, { method: 'POST', body: { key }, auth: false });

export type VsPhase = 'idle' | 'open' | 'reveal' | 'finished' | 'paused';
export type Side = 'streamer' | 'chat';

export interface VsInfo {
  code: string;
  channel: string;
  host: string;
  phase: VsPhase;
  paused: 'host' | 'feeder' | null;
  rounds: number;
  played: number;
  score: { streamer: number; chat: number };
  winner: Side | 'draw' | null;
  matchNo: number;
  feederOnline: boolean;
}
export const vsInfo = (code: string) => api<VsInfo>(`/api/vs/rooms/${code}`, { auth: false });

// ------------------------------------------------------------------ o que chega do servidor

export interface VsResult {
  streamer: { text: string | null; answer: PublicAnswer | null; points: number; echo: boolean };
  chat: { name: string | null; text: string | null; answer: PublicAnswer | null; points: number; echo: boolean };
  winner: Side | null;
  voters: number;
  correctVoters: number;
  distinct: number;
  chatRarest: PublicAnswer | null;
}

export interface VsRoundView {
  id: number;
  n: number;
  closed: boolean;
  start: number;
  end: number;
  revealUntil: number | null;
  prompt: PublicPrompt;
  answerCount: number;
  streamerAnswered: boolean;
  result?: VsResult;
  rarest?: PublicAnswer[];
}

export interface VsScore {
  streamer: number;
  chat: number;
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

export interface VsFeederView {
  t: 'state';
  role: 'feeder';
  serverNow: number;
  code: string;
  channel: string;
  prefix: string;
  ignored: string[];
  maxVoters: number;
  streamer: string;
  rounds: number;
  chatRule: ChatRule;
  phase: VsPhase;
  paused: 'host' | 'feeder' | null;
  matchNo: number;
  score: VsScore;
  history: VsHistory[];
  winner: Side | 'draw' | null;
  round: VsRoundView | null;
}

export interface VsHostView extends Omit<VsFeederView, 'role'> {
  role: 'host';
  host: string;
  settings: VsSettings;
  myAnswer: string | null;
  feederOnline: boolean;
  feederSeen: number | null;
  lastBatchAt: number | null;
  lastVoteAt: number | null;
  votes: number;
  pool: number;
}

export type VsMessage =
  | VsFeederView
  | VsHostView
  | { t: 'ack'; id?: number; round: number; ok: boolean; retry?: boolean }
  | { t: 'answered'; id?: number; round: number }
  | { t: 'feederKey'; id?: number; key: string }
  | { t: 'ok'; id?: number }
  | { t: 'error'; id?: number; error: string };

// ------------------------------------------------------------------ WebSocket

export function vsWsUrl(apiUrl: string, code: string, ticket: string): string {
  return `${apiUrl.replace(/^http/, 'ws')}/api/vs/rooms/${encodeURIComponent(code)}/ws?ticket=${encodeURIComponent(ticket)}`;
}

export function connectVs(
  code: string,
  ticket: string,
  role: 'host' | 'feeder',
  onMessage: (m: VsMessage) => void,
  onStatus: (s: ConnStatus, detail?: string) => void,
  refresh: () => Promise<string | null>,
) {
  return new RoomSocket<VsMessage>(ticket, {
    url: (t) => vsWsUrl(API_URL, code, t),
    pingMs: role === 'feeder' ? FEEDER_PING_MS : HOST_PING_MS,
    onMessage,
    onStatus,
    refresh,
    endCodes: {
      4001: 'Outro overlay assumiu esta sala (só um pode ler o chat por vez).',
      4401: 'A chave do overlay foi trocada. Copie o link novo no painel do x1.',
      4409: 'Abas demais com o painel aberto.',
      4429: 'Muitas mensagens em pouco tempo. Recarregue a página para voltar.',
    },
  });
}

// ------------------------------------------------------------------ links

const base = (href: string) => href.split('#')[0];
export const vsPanelUrl = (code: string, href = location.href) => `${base(href)}#/${VS_ROUTE}/${code}`;

export interface VsOverlayParams {
  key: string;
  pos: 'bottom' | 'top';
  tema: 'escuro' | 'claro';
}

/** Link do overlay para o OBS: a chave fica no fragmento (#), nunca vai para servidor nenhum. */
export function vsOverlayUrl(code: string, key: string, p: Partial<Omit<VsOverlayParams, 'key'>> = {}, href = location.href) {
  const q = new URLSearchParams({ k: key });
  if (p.pos === 'top') q.set('pos', 'top');
  if (p.tema === 'claro') q.set('tema', 'claro');
  return `${base(href)}#/${VS_ROUTE}/overlay/${code}?${q.toString()}`;
}

export function parseVsOverlayParams(query: string): VsOverlayParams {
  const q = new URLSearchParams(query.replace(/^\?/, ''));
  return {
    key: (q.get('k') ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64),
    pos: q.get('pos') === 'top' ? 'top' : 'bottom',
    tema: q.get('tema') === 'claro' ? 'claro' : 'escuro',
  };
}

/** "Streamer 2 x 1 Chat" → quem está na frente, para os textos. */
export function winnerLabel(w: Side | 'draw' | null, streamer: string): string {
  if (w === 'streamer') return `${streamer} venceu o chat!`;
  if (w === 'chat') return 'O chat venceu!';
  if (w === 'draw') return 'Empate!';
  return '';
}
