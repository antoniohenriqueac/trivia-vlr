import { Signer, randomId } from '../core/tickets';
import { cleanKickSlug, matchesPrefix, type KickMsg } from './core';

/**
 * Ponte do chat de UM canal da Kick (uma por canal). Quem quer ler o chat (o overlay do
 * OBS do subathon/x1, ou a página do Mapas no chat) abre um WebSocket aqui; o webhook
 * (POST /api/kick/webhook) entrega cada mensagem e a ponte repassa para quem está ouvindo.
 *
 * - No primeiro ouvinte, inscreve o nosso Kick App no `chat.message.sent` do canal.
 * - Sem ouvintes por IDLE_MS, cancela a inscrição (a Kick para de mandar o chat).
 * - Cada ouvinte diz o comando que interessa (`!r`): o resto nem é repassado.
 *
 * Independente da Cloudflare (testado em Node); o Durable Object fica em ./room.ts.
 */

export const KICK_API = 'https://api.kick.com';
export const KICK_ID = 'https://id.kick.com';
export const IDLE_MS = 10 * 60_000;
/** Refaz a inscrição de tempos em tempos (a Kick cancela sozinha se o webhook falhar por um dia). */
export const RESUB_MS = 6 * 3_600_000;
export const TICKET_MS = 60_000;
export const MAX_LISTENERS = 30;
export const MAX_PREFIX = 10;

export interface RelayState {
  slug: string;
  /** Assina os ingressos do WebSocket. Nunca sai do Durable Object. */
  secret: string;
  broadcasterId: number | null;
  subIds: string[];
  subAt: number;
  token: string | null;
  tokenExp: number;
}

export interface RelayListener {
  send(data: string): void;
  /** Comando que este ouvinte quer ("" = tudo). */
  prefix: string;
}

export interface RelayDeps {
  load(): Promise<RelayState | null>;
  save(s: RelayState): Promise<void>;
  listeners(): RelayListener[];
  setAlarm(at: number): Promise<void>;
  now(): number;
  fetch: typeof fetch;
  clientId?: string;
  clientSecret?: string;
}

type Fail = { ok: false; status: number; error: string };
const fail = (status: number, error: string): Fail => ({ ok: false, status, error });

export const cleanRelayPrefix = (raw: unknown): string =>
  typeof raw === 'string' ? raw.trim().toLowerCase().replace(/\s.*$/, '').slice(0, MAX_PREFIX) : '';

export class KickRelay {
  private signer = new Signer();
  constructor(private d: RelayDeps) {}

  private async state(slug: string): Promise<RelayState> {
    return (await this.d.load()) ?? { slug, secret: randomId(24), broadcasterId: null, subIds: [], subAt: 0, token: null, tokenExp: 0 };
  }

  private async token(s: RelayState, force = false): Promise<string | null> {
    if (!force && s.token && s.tokenExp - 60_000 > this.d.now()) return s.token;
    const res = await this.d.fetch(`${KICK_ID}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: this.d.clientId!, client_secret: this.d.clientSecret! }).toString(),
    });
    const j = (await res.json().catch(() => null)) as { access_token?: unknown; expires_in?: unknown } | null;
    if (!res.ok || typeof j?.access_token !== 'string') return null;
    s.token = j.access_token;
    s.tokenExp = this.d.now() + (Number(j.expires_in) > 0 ? Number(j.expires_in) : 3600) * 1000;
    return s.token;
  }

  /** Chamada à API pública com o token do app; um 401 renova o token e tenta mais uma vez. */
  private async api(s: RelayState, path: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; data: unknown } | null> {
    for (const force of [false, true]) {
      const token = await this.token(s, force);
      if (!token) return null;
      const res = await this.d.fetch(`${KICK_API}${path}`, {
        method: init.method ?? 'GET',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
        body: init.body ? JSON.stringify(init.body) : undefined,
      });
      if (res.status === 401 && !force) continue;
      const j = (await res.json().catch(() => null)) as { data?: unknown } | null;
      return { status: res.status, data: j?.data ?? null };
    }
    return null;
  }

  /** Garante a inscrição no chat do canal. */
  private async ensure(s: RelayState): Promise<{ ok: true } | Fail> {
    if (!this.d.clientId || !this.d.clientSecret) return fail(503, 'a Kick ainda não está ligada neste servidor');
    const now = this.d.now();
    if (s.subIds.length && now - s.subAt < RESUB_MS) return { ok: true };
    try {
      if (!s.broadcasterId) {
        const r = await this.api(s, `/public/v1/channels?slug=${encodeURIComponent(s.slug)}`);
        if (!r) return fail(502, 'a Kick não respondeu agora, tente de novo em instantes');
        const ch = Array.isArray(r.data) ? (r.data[0] as { broadcaster_user_id?: unknown } | undefined) : undefined;
        if (r.status !== 200 || typeof ch?.broadcaster_user_id !== 'number') {
          await this.d.save(s);
          return fail(404, 'canal da Kick não encontrado: confira o nome que aparece depois de kick.com/');
        }
        s.broadcasterId = ch.broadcaster_user_id;
      }
      const r = await this.api(s, '/public/v1/events/subscriptions', {
        method: 'POST',
        body: { broadcaster_user_id: s.broadcasterId, events: [{ name: 'chat.message.sent', version: 1 }], method: 'webhook' },
      });
      let ids = (Array.isArray(r?.data) ? r!.data : []).flatMap((x) => {
        const id = (x as { subscription_id?: unknown } | null)?.subscription_id;
        return typeof id === 'string' && id ? [id] : [];
      });
      if (!ids.length) {
        // Já estava inscrito (ou a resposta veio diferente): procura a inscrição existente.
        const g = await this.api(s, `/public/v1/events/subscriptions?broadcaster_user_id=${s.broadcasterId}`);
        ids = (Array.isArray(g?.data) ? g!.data : []).flatMap((x) => {
          const o = x as { id?: unknown; event?: unknown } | null;
          return o?.event === 'chat.message.sent' && typeof o.id === 'string' ? [o.id] : [];
        });
      }
      if (!ids.length) {
        await this.d.save(s);
        return fail(502, 'a Kick não aceitou a leitura do chat desse canal agora');
      }
      s.subIds = ids;
      s.subAt = now;
      await this.d.save(s);
      return { ok: true };
    } catch {
      return fail(502, 'a Kick não respondeu agora, tente de novo em instantes');
    }
  }

  /** Ingresso do WebSocket (confere o canal e garante a inscrição). */
  async ticket(rawSlug: unknown): Promise<{ ok: true; ticket: string } | Fail> {
    const slug = cleanKickSlug(rawSlug);
    if (!slug) return fail(400, 'canal da Kick inválido (3 a 25 letras, números, _ ou -)');
    const s = await this.state(slug);
    const e = await this.ensure(s);
    if (!e.ok) return e;
    // Pediu o ingresso e nunca conectou: o alarme confere depois e cancela a inscrição se não houver ninguém.
    await this.d.setAlarm(this.d.now() + IDLE_MS);
    const payload = `k.${this.d.now() + TICKET_MS}`;
    return { ok: true, ticket: `${payload}.${await this.signer.sign(s.secret, payload)}` };
  }

  async authorize(ticket: string | null): Promise<boolean> {
    const m = /^(k\.(\d{10,16}))\.([A-Za-z0-9_-]+)$/.exec(ticket ?? '');
    const s = m ? await this.d.load() : null;
    if (!m || !s || Number(m[2]) < this.d.now()) return false;
    if (this.d.listeners().length >= MAX_LISTENERS) return false;
    return (await this.signer.sign(s.secret, m[1])) === m[3];
  }

  /** Mensagem vinda do webhook: repassa a quem quer esse comando. Devolve os comandos em uso (para o webhook filtrar antes). */
  message(msg: KickMsg): { listeners: number; prefixes: string[] } {
    const ls = this.d.listeners();
    const data = JSON.stringify({ t: 'chat', m: msg });
    for (const l of ls) {
      if (!matchesPrefix(msg.text, l.prefix)) continue;
      try {
        l.send(data);
      } catch {
        /* conexão já fechando */
      }
    }
    return { listeners: ls.length, prefixes: [...new Set(ls.map((l) => l.prefix))] };
  }

  /** Alguém saiu: marca a hora de conferir se sobrou alguém (o alarme só cancela a inscrição se não houver ninguém). */
  async left(): Promise<void> {
    await this.d.setAlarm(this.d.now() + IDLE_MS);
  }

  /** Sem ouvintes: cancela a inscrição na Kick (o chat desse canal para de chegar). */
  async alarm(): Promise<void> {
    if (this.d.listeners().length) return;
    const s = await this.d.load();
    if (!s?.subIds.length) return;
    try {
      const q = s.subIds.map((id) => `id=${encodeURIComponent(id)}`).join('&');
      await this.api(s, `/public/v1/events/subscriptions?${q}`, { method: 'DELETE' });
    } catch {
      /* fica para a próxima; a Kick também cancela sozinha se o webhook parar de responder */
    }
    s.subIds = [];
    s.subAt = 0;
    await this.d.save(s);
  }
}
