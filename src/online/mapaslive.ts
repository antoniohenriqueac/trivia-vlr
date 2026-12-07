import { API_URL, api } from './api';
import { RoomSocket, type ConnStatus } from './live';
import { lerEstadoLive, type EstadoLive } from '../game/mapas-chat';

/**
 * Sala de repasse do Mapas no chat (sobreposição do OBS). A página do streamer publica o
 * `EstadoLive`; a sobreposição só recebe. As chaves vão no CORPO dos pedidos; no WebSocket
 * vai só um ingresso de 60 s.
 */

export const MAPASLIVE_ROUTE = 'mapas/chat/overlay';
const PING_MS = 25_000;

export const criarSalaMapas = () =>
  api<{ code: string; hostKey: string; viewKey: string }>('/api/mapaslive/rooms', { method: 'POST', body: {}, auth: false });

const ticket = async (code: string, key: string) => {
  const r = await api<{ ticket: string }>(`/api/mapaslive/rooms/${encodeURIComponent(code)}/ticket`, { method: 'POST', body: { key }, auth: false });
  return r.ok ? r.data.ticket : null;
};

type Msg = { t: 'state'; s: unknown } | { t: 'ok'; code: string } | { t: 'overlays'; n: number } | { t: 'erro'; error: string };

async function conectar(code: string, key: string, o: { onMessage(m: Msg): void; onStatus(s: ConnStatus, detail?: string): void }) {
  const t = await ticket(code, key);
  if (!t) {
    o.onStatus('encerrada', 'Sala não encontrada ou expirada. Copie o link de novo na página do Mapas no chat.');
    return null;
  }
  return new RoomSocket<Msg>(t, {
    url: (tk) => `${API_URL.replace(/^http/, 'ws')}/api/mapaslive/rooms/${encodeURIComponent(code)}/ws?ticket=${encodeURIComponent(tk)}`,
    pingMs: PING_MS,
    onMessage: o.onMessage,
    onStatus: o.onStatus,
    refresh: () => ticket(code, key),
    endCodes: { 4409: 'Conexões demais nesta sala.', 4410: 'A sala expirou.' },
  });
}

/** Lado do streamer: publica o estado (no máximo 1 por segundo; o último sempre chega). */
export class PublicadorMapas {
  private sock: RoomSocket<Msg> | null = null;
  private pendente: EstadoLive | null = null;
  private ultimoEnvio = 0;
  private timer: number | undefined;
  private fechado = false;
  overlays = 0;
  constructor(
    code: string,
    key: string,
    private onInfo: (s: { status: ConnStatus; overlays: number; detail?: string }) => void = () => {},
  ) {
    let status: ConnStatus = 'conectando';
    void conectar(code, key, {
      onMessage: (m) => {
        if (m.t === 'overlays') this.overlays = m.n;
        if (m.t === 'ok') this.flush(true);
        this.onInfo({ status, overlays: this.overlays });
      },
      onStatus: (s, detail) => {
        status = s;
        this.onInfo({ status: s, overlays: this.overlays, detail });
      },
    }).then((s) => {
      if (this.fechado) s?.close();
      else this.sock = s;
    });
  }

  publicar(e: EstadoLive, urgente = false) {
    this.pendente = e;
    this.flush(urgente);
  }

  private flush(agora: boolean) {
    if (!this.pendente || !this.sock) return;
    const espera = agora ? 0 : Math.max(0, this.ultimoEnvio + 1000 - Date.now());
    window.clearTimeout(this.timer);
    if (espera > 0) {
      this.timer = window.setTimeout(() => this.flush(true), espera);
      return;
    }
    if (this.sock.send({ t: 'state', s: this.pendente }) !== null) this.ultimoEnvio = Date.now();
    // Se o socket estava fechado, o "ok" da reconexão manda de novo (pendente fica guardado).
  }

  close() {
    this.fechado = true;
    window.clearTimeout(this.timer);
    this.sock?.close();
  }
}

/** Lado da sobreposição: só recebe. */
export function assistirMapas(code: string, key: string, onEstado: (e: EstadoLive | null) => void, onStatus: (s: ConnStatus, detail?: string) => void) {
  let sock: RoomSocket<Msg> | null = null;
  let fechado = false;
  void conectar(code, key, { onMessage: (m) => m.t === 'state' && onEstado(lerEstadoLive(m.s)), onStatus }).then((s) => {
    if (fechado) s?.close();
    else sock = s;
  });
  return () => {
    fechado = true;
    sock?.close();
  };
}

const base = (href: string) => href.split('#')[0];

export const CANTOS = ['sup-dir', 'sup-esq', 'inf-dir', 'inf-esq'] as const;
export type Canto = (typeof CANTOS)[number];
export const NOME_CANTO: Record<Canto, string> = { 'sup-dir': 'Em cima, à direita', 'sup-esq': 'Em cima, à esquerda', 'inf-dir': 'Embaixo, à direita', 'inf-esq': 'Embaixo, à esquerda' };

export interface ParamsOverlay {
  key: string;
  tema: 'escuro' | 'claro';
  /** 'completa' (foto + revelação) ou 'placar' (cartão pequeno de canto, sem foto). */
  v: 'completa' | 'placar';
  canto: Canto;
}

/** Link da sobreposição: a chave fica no fragmento (#), que nunca vai para servidor nenhum. */
export function mapasOverlayUrl(code: string, key: string, o: Partial<Omit<ParamsOverlay, 'key'>> = {}, href = location.href) {
  const q = new URLSearchParams({ k: key });
  if (o.tema === 'claro') q.set('tema', 'claro');
  if (o.v === 'placar') {
    q.set('v', 'placar');
    q.set('canto', o.canto ?? 'inf-dir');
  }
  return `${base(href)}#/${MAPASLIVE_ROUTE}/${code}?${q.toString()}`;
}

export function lerParamsOverlay(query: string): ParamsOverlay {
  const q = new URLSearchParams(query.replace(/^\?/, ''));
  const canto = q.get('canto');
  return {
    key: (q.get('k') ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64),
    tema: q.get('tema') === 'claro' ? 'claro' : 'escuro',
    v: q.get('v') === 'placar' ? 'placar' : 'completa',
    canto: (CANTOS as readonly string[]).includes(canto ?? '') ? (canto as Canto) : 'inf-dir',
  };
}
