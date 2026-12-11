import { API_URL, api } from './api';
import { CHANNEL_RE } from './subathon';
import { TwitchChat, chatBackoff, type ChatHandlers, type ChatSource } from './twitch-irc';

/**
 * De onde vem o chat da live: Twitch ou Kick. O canal viaja como UM texto só —
 * "canal" (Twitch, como sempre foi) ou "kick:canal" — e daqui para fora ninguém precisa
 * saber a diferença: `abrirChat` devolve a mesma interface (`ChatSource`) para as duas.
 *
 * - Twitch: o navegador lê o chat direto (IRC anônimo, ./twitch-irc.ts).
 * - Kick: ela não deixa ler o chat de fora sem ser pela API oficial; o nosso servidor
 *   recebe as mensagens num webhook e repassa por um WebSocket (/api/kick/chat/ws).
 */

export type Plataforma = 'twitch' | 'kick';

export const KICK_SLUG_RE = /^[a-z0-9_-]{3,25}$/;

export interface CanalInfo {
  plataforma: Plataforma;
  /** Só o nome, sem "kick:". */
  nome: string;
  /** "twitch.tv/canal" ou "kick.com/canal". */
  rotulo: string;
  url: string;
}

export function canalInfo(channel: string): CanalInfo {
  const kick = channel.startsWith('kick:');
  const nome = kick ? channel.slice(5) : channel;
  const site = kick ? 'kick.com' : 'twitch.tv';
  return { plataforma: kick ? 'kick' : 'twitch', nome, rotulo: `${site}/${nome}`, url: `https://${site}/${nome}` };
}

/** O que a pessoa digitou → canal ("canal" ou "kick:canal"), ou null. Um link colado decide a plataforma sozinho. */
export function limparCanal(raw: string, plataforma: Plataforma): string | null {
  let c = raw.trim().toLowerCase().replace(/^https?:\/\//, '');
  let p = plataforma;
  if (/^(www\.|m\.)?kick\.com\//.test(c) || c.startsWith('kick:')) p = 'kick';
  else if (/^(www\.|m\.)?twitch\.tv\//.test(c)) p = 'twitch';
  c = c
    .replace(/^(www\.|m\.)?(kick\.com|twitch\.tv)\//, '')
    .replace(/^kick:/, '')
    .replace(/^[#@]/, '')
    .replace(/[/?].*$/, '');
  if (p === 'kick') return KICK_SLUG_RE.test(c) ? `kick:${c}` : null;
  return CHANNEL_RE.test(c) ? c : null;
}

export const canalInvalidoMsg = (p: Plataforma) =>
  p === 'kick'
    ? 'Canal inválido: use o nome que aparece depois de kick.com/ (3 a 25 letras, números, _ ou -).'
    : 'Canal inválido: use o nome do canal na Twitch (3 a 25 letras, números ou _).';

let ligada: Promise<boolean> | null = null;
/** O servidor já tem a Kick ligada? (pergunta uma vez por visita) */
export function kickLigada(): Promise<boolean> {
  ligada ??= api<{ enabled: boolean }>('/api/kick/status', { auth: false }).then((r) => r.ok && r.data.enabled === true);
  return ligada;
}

const pedirIngresso = (slug: string) => api<{ canal: string; ticket: string }>('/api/kick/chat/ticket', { method: 'POST', body: { canal: slug }, auth: false });

/** Confere se o canal da Kick existe e se dá para ler o chat dele. null = tudo certo; senão, o motivo. */
export async function conferirKick(channel: string): Promise<string | null> {
  const r = await pedirIngresso(canalInfo(channel).nome);
  if (r.ok) return null;
  return r.status === 0 ? 'Sem conexão com o servidor agora.' : `${r.error.charAt(0).toUpperCase()}${r.error.slice(1)}.`;
}

export const kickWsUrl = (apiUrl: string, slug: string, ticket: string, prefixo: string) =>
  `${apiUrl.replace(/^http/, 'ws')}/api/kick/chat/ws?canal=${encodeURIComponent(slug)}&ticket=${encodeURIComponent(ticket)}&p=${encodeURIComponent(prefixo)}`;

const KICK_PING_MS = 25_000;

/** Chat de UM canal da Kick, pela ponte do nosso servidor. */
export class KickChat implements ChatSource {
  private ws: WebSocket | null = null;
  private closed = false;
  private attempt = 0;
  private retryTimer: number | undefined;
  private ping: number | undefined;

  constructor(
    private slug: string,
    private h: ChatHandlers,
    private prefixo = '',
  ) {
    void this.open();
  }

  private async open() {
    if (this.closed) return;
    this.h.onStatus?.(this.attempt ? 'reconectando' : 'conectando');
    const t = await pedirIngresso(this.slug);
    if (this.closed) return;
    if (!t.ok) return this.retry();
    let ws: WebSocket;
    try {
      ws = new WebSocket(kickWsUrl(API_URL, this.slug, t.data.ticket, this.prefixo));
    } catch {
      return this.retry();
    }
    this.ws = ws;
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string' || e.data === 'pong') return;
      let m: { t?: string; m?: { id: string; userId: string; login: string; name: string; text: string; ts: number; mod: boolean } };
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      if (m.t === 'oi') {
        this.attempt = 0;
        this.h.onStatus?.('online');
        this.h.onEvent({ kind: 'joined', channel: this.slug });
      } else if (m.t === 'chat' && m.m) {
        this.h.onEvent({ kind: 'message', ...m.m, channel: this.slug });
      }
    };
    ws.onopen = () => {
      window.clearInterval(this.ping);
      this.ping = window.setInterval(() => ws.readyState === WebSocket.OPEN && ws.send('ping'), KICK_PING_MS);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.retry();
    };
  }

  private retry() {
    if (this.closed) return;
    window.clearInterval(this.ping);
    this.h.onStatus?.('reconectando');
    window.clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => void this.open(), chatBackoff(this.attempt++));
  }

  close() {
    this.closed = true;
    window.clearTimeout(this.retryTimer);
    window.clearInterval(this.ping);
    this.h.onStatus?.('parado');
    const ws = this.ws;
    this.ws = null;
    try {
      ws?.close();
    } catch {
      /* ignore */
    }
  }
}

/** Abre o chat do canal, seja de onde for. `prefixo` = o comando que interessa ("" = tudo); na Kick o resto nem chega. */
export function abrirChat(channel: string, h: ChatHandlers, prefixo = ''): ChatSource {
  const c = canalInfo(channel);
  return c.plataforma === 'kick' ? new KickChat(c.nome, h, prefixo) : new TwitchChat(c.nome, h);
}
