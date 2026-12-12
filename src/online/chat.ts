import { API_URL, api } from './api';
import { RoomSocket, type ConnStatus } from './live';

/**
 * Chat global do site. As mensagens chegam por um WebSocket só (uma sala para o site todo); o
 * ingresso de 60 s vem de POST /api/chat/ticket (sem conta: só leitura). Regras, filtro e limites
 * ficam no servidor.
 */

export const CHAT_MAX = 200;

export interface ChatMsg {
  id: number;
  nick: string;
  avatar: string | null;
  liga: number | null;
  dono?: boolean;
  text: string;
  at: number;
}

export type ChatEvento =
  | { t: 'oi'; msgs: ChatMsg[]; pode: boolean; motivo: string | null; dono: boolean; cheio: boolean }
  | { t: 'msg'; m: ChatMsg }
  | { t: 'apaga'; ids: number[] }
  /** Alguém trocou a foto ou a borda, ou mudou de liga: vale para as mensagens dele que já estão na tela. */
  | { t: 'perfil'; nick: string; avatar?: string | null; liga?: number | null }
  | { t: 'cheio' }
  | { t: 'erro'; text: string };

const ticket = async () => {
  const r = await api<{ ticket: string }>('/api/chat/ticket', { method: 'POST', body: {} });
  return r.ok ? r.data.ticket : null;
};

/** Abre a conexão do chat (null se o chat está fora do ar). */
export async function conectarChat(o: { onEvento(e: ChatEvento): void; onStatus(s: ConnStatus, detail?: string): void }): Promise<RoomSocket<ChatEvento> | null> {
  const t = await ticket();
  if (!t) return null;
  return new RoomSocket<ChatEvento>(t, {
    url: (tk) => `${API_URL.replace(/^http/, 'ws')}/api/chat/ws?ticket=${encodeURIComponent(tk)}`,
    pingMs: 25_000,
    onMessage: o.onEvento,
    onStatus: o.onStatus,
    refresh: ticket,
    endCodes: { 4403: 'silenciado', 4409: 'Você abriu o chat em abas demais.' },
  });
}

export const denunciarMsg = (id: number) => api<{ ok: true }>('/api/chat/report', { method: 'POST', body: { id } });
/** Só o dono. `days` 0 = para sempre. */
export const silenciar = (nickname: string, days: number) => api<{ ok: true }>('/api/chat/mute', { method: 'POST', body: { nickname, days } });
export const dessilenciar = (nickname: string) => api<{ ok: true }>('/api/chat/unmute', { method: 'POST', body: { nickname } });

export interface ChatAdmin {
  reports: { id: number; text: string; msgAt: number; at: number; author: string; reporter: string; total: number }[];
  mutes: { nickname: string; at: number; until: number | null }[];
}
export const getChatAdmin = () => api<ChatAdmin>('/api/admin/chat');
export const resolverDenunciaChat = (id: number) => api<{ ok: true }>('/api/admin/chat/resolve', { method: 'POST', body: { id } });
