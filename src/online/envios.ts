import type { MapaInfo, Ponto } from '../game/mapas';
import { API_URL, api, getAccount, type ApiResponse } from './api';

/** Fotos de mapas enviadas pelos jogadores (#/mapas/enviar) e a fila de análise do dono (#/admin/envios). */

export type StatusEnvio = 'pendente' | 'aprovada' | 'recusada';

export interface MeuEnvio {
  id: string;
  map: string;
  mapName: string;
  /** Endereço da imagem (some depois de uma recusa). */
  photo: string;
  status: StatusEnvio;
  /** O motivo da recusa, quando o dono escreveu um. */
  reason: string | null;
  at: number;
  reviewedAt: number | null;
}

export interface MeusEnvios {
  /** O envio está ligado neste servidor? */
  open: boolean;
  limits: { perDay: number; pendingMax: number; width: number; height: number; maxBytes: number };
  counts: { pending: number; approved: number; rejected: number };
  maps: MapaInfo[];
  submissions: MeuEnvio[];
}

export const getMeusEnvios = () => api<MeusEnvios>('/api/mapas/envios');

/** Manda a foto (já em 1280×720) com o mapa e o lugar da câmera. */
export async function enviarFotoDeMapa(foto: Blob, mapa: string, p: Ponto): Promise<ApiResponse<{ ok: true; submission: MeuEnvio | null }>> {
  const acc = getAccount();
  if (!acc) return { ok: false, status: 401, error: 'crie um apelido antes de enviar uma foto' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60_000);
  try {
    const q = new URLSearchParams({ mapa, x: String(p.x), y: String(p.y) });
    const res = await fetch(`${API_URL}/api/mapas/envios?${q}`, { method: 'POST', headers: { Authorization: `Bearer ${acc.token}`, 'Content-Type': foto.type }, body: foto, signal: ctrl.signal });
    const data = (await res.json().catch(() => null)) as ({ ok: true; submission: MeuEnvio | null } & { error?: string }) | null;
    if (res.ok && data) return { ok: true, status: res.status, data };
    return { ok: false, status: res.status, error: data?.error ?? `erro ${res.status}` };
  } catch {
    return { ok: false, status: 0, error: 'sem conexão com o servidor' };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------- o dono

export interface EnvioAdmin extends MeuEnvio {
  nickname: string;
  /** Onde o jogador disse que a câmera estava (ou, depois de aprovada, a que valeu). */
  x: number;
  y: number;
  /** O id da foto no jogo (para achar em Câmeras e Detalhes). */
  photoId: string;
}
export interface EnviosAdmin {
  status: StatusEnvio;
  pending: number;
  maps: MapaInfo[];
  submissions: EnvioAdmin[];
}
export const getEnviosAdmin = (status: StatusEnvio = 'pendente') => api<EnviosAdmin>(`/api/admin/envios?status=${status}`);
export const aprovarEnvio = (id: string, p: Ponto) => api<{ ok: true; submission: EnvioAdmin | null }>('/api/admin/envios', { method: 'POST', body: { id, acao: 'aprovar', x: p.x, y: p.y } });
export const recusarEnvio = (id: string, motivo: string) => api<{ ok: true; submission: EnvioAdmin | null }>('/api/admin/envios', { method: 'POST', body: { id, acao: 'recusar', motivo } });
