import type { RoyaleMsg } from '../game/royale';
import { API_URL, api, type ApiResponse } from './api';
import { RoomSocket, type ConnStatus } from './live';

/** Battle royale de Mapas: criar a sala, ler o básico dela e conectar (jogador ou tela do dono). */

export const criarRoyale = (): Promise<ApiResponse<{ code: string }>> => api('/api/royale/rooms', { method: 'POST', body: {} });

export const infoRoyale = (code: string): Promise<ApiResponse<{ code: string; fase: string; dono: string; jogadores: number; vivos: number }>> =>
  api(`/api/royale/rooms/${encodeURIComponent(code)}`, { auth: false });

/** Pede o ingresso (entra na sala, se for o lobby) e abre o WebSocket. Erro = o texto para mostrar. */
export async function conectarRoyale(
  code: string,
  tela: boolean,
  h: { onMessage(m: RoyaleMsg): void; onStatus(s: ConnStatus, detail?: string): void },
): Promise<RoomSocket<RoyaleMsg> | string> {
  let erro = '';
  const ticket = async () => {
    const r = await api<{ ticket: string }>(`/api/royale/rooms/${encodeURIComponent(code)}/ticket`, { method: 'POST', body: { tela } });
    if (!r.ok) {
      erro = r.error;
      return null;
    }
    return r.data.ticket;
  };
  const t = await ticket();
  if (!t) return erro || 'não deu para entrar na sala';
  return new RoomSocket<RoyaleMsg>(t, {
    url: (tk) => `${API_URL.replace(/^http/, 'ws')}/api/royale/rooms/${encodeURIComponent(code)}/ws?ticket=${encodeURIComponent(tk)}`,
    pingMs: 25_000,
    onMessage: h.onMessage,
    onStatus: h.onStatus,
    refresh: ticket,
    endCodes: { 4403: 'O dono da sala tirou você desta sala.', 4409: 'A sala está cheia.' },
  });
}
