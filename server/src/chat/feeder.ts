import { Signer, randomId, sha256 } from '../core/tickets';
import type { HostSocket } from '../live/host';

/**
 * Peças COMUNS das salas que leem o chat da Twitch por um overlay ("feeder") no OBS:
 * modo subathon (server/src/subathon) e x1 streamer vs chat (server/src/vs).
 *
 * - chave do overlay (só o hash fica na sala) → ingresso HMAC `f.<geração>.<id>.<assinatura>`,
 *   com limite de tentativas erradas por IP;
 * - ingresso do host (só o hash fica na sala);
 * - limites por socket (strikes, cooldown do sync);
 * - heartbeat do overlay: o "ping" respondido pela Cloudflare sem acordar a sala.
 *
 * Tudo aqui é independente da Cloudflare (testado em Node pelos testes dos dois modos).
 */

export const MAX_STRIKES = 10;
export const STRIKE_WINDOW_MS = 10_000;
export const SYNC_COOLDOWN_MS = 1_000;
/** Tentativas com a chave errada do overlay, por IP, por sala. */
export const MAX_KEY_FAILS = 10;
export const KEY_FAIL_WINDOW_MS = 10 * 60_000;
/** Overlay sem sinal (ping/mensagem) por mais que isso: a sala pausa sozinha. */
export const FEEDER_STALE_MS = 60_000;

export const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

export function safeSend(ws: HostSocket, data: string) {
  try {
    ws.send(data);
  } catch {
    /* conexão já fechando */
  }
}

/** O que uma sala com overlay guarda para os ingressos. */
export interface KeyedRoom {
  code: string;
  /** Assina os ingressos do overlay (HMAC). Nunca sai do Durable Object. */
  secret: string;
  feederKeyHash: string;
  feederGen: number;
  host: { ticketHash: string };
}

export type TicketRole = { role: 'host' } | { role: 'feeder'; gen: number; fid: string };

const FEEDER_TICKET_RE = /^f\.(\d{1,9})\.([A-Za-z0-9_-]{8,40})\.([A-Za-z0-9_-]+)$/;

/** Ingressos do host e do overlay de UMA sala (o limite de chave errada fica em memória). */
export class FeederGate {
  private signer = new Signer();
  private keyFails = new Map<string, { n: number; at: number }>();

  /** Ingresso do overlay: exige a chave (comparada pelo hash), com limite de tentativas erradas por IP. */
  async issue(s: KeyedRoom, body: Record<string, unknown> | null, now: number, badKeyMsg: string): Promise<Response> {
    const ip = typeof body?.ip === 'string' ? body.ip.slice(0, 80) : 'sem-ip';
    const f = this.keyFails.get(ip);
    if (f && now - f.at > KEY_FAIL_WINDOW_MS) this.keyFails.delete(ip);
    if ((this.keyFails.get(ip)?.n ?? 0) >= MAX_KEY_FAILS) return json({ error: 'muitas tentativas com a chave errada, tente mais tarde' }, 429);
    const key = typeof body?.key === 'string' ? body.key : '';
    if (!key || key.length > 64 || (await sha256(key)) !== s.feederKeyHash) {
      if (this.keyFails.size > 10_000) this.keyFails.clear();
      const cur = this.keyFails.get(ip) ?? { n: 0, at: now };
      this.keyFails.set(ip, { n: cur.n + 1, at: cur.at });
      return json({ error: badKeyMsg }, 403);
    }
    const fid = randomId(9);
    const payload = `f.${s.feederGen}.${fid}`;
    return json({ code: s.code, role: 'feeder', ticket: `${payload}.${await this.signer.sign(s.secret, payload)}` }, 201);
  }

  /** Papel do dono do ingresso (overlay assinado ou host pelo hash), ou null. */
  async authorize(s: KeyedRoom, ticket: string | null): Promise<TicketRole | null> {
    if (!ticket || ticket.length > 200) return null;
    const m = FEEDER_TICKET_RE.exec(ticket);
    if (m) {
      if (Number(m[1]) !== s.feederGen) return null;
      if ((await this.signer.sign(s.secret, `f.${m[1]}.${m[2]}`)) !== m[3]) return null;
      return { role: 'feeder', gen: s.feederGen, fid: m[2] };
    }
    return (await sha256(ticket)) === s.host.ticketHash ? { role: 'host' } : null;
  }
}

/** Chave nova do overlay: a antiga (e os ingressos dela) deixa de valer. Devolve a chave (só para o host). */
export async function rotateFeederKey(s: KeyedRoom & { updatedAt: number }, now: number): Promise<string> {
  const key = randomId(18);
  s.feederKeyHash = await sha256(key);
  s.feederGen += 1;
  s.updatedAt = now;
  return key;
}

interface Limit {
  sync: number;
  strikes: number;
  strikeAt: number;
}

/** Strikes e cooldown do sync por socket (em memória: some com a hibernação, de propósito). */
export class SocketLimits {
  private limits = new WeakMap<HostSocket, Limit>();

  private get(ws: HostSocket): Limit {
    let l = this.limits.get(ws);
    if (!l) this.limits.set(ws, (l = { sync: -Infinity, strikes: 0, strikeAt: -Infinity }));
    return l;
  }

  /** `sync` liberado agora? (marca o instante) */
  syncOk(ws: HostSocket, now: number): boolean {
    const l = this.get(ws);
    if (now - l.sync < SYNC_COOLDOWN_MS) return false;
    l.sync = now;
    return true;
  }

  strike(ws: HostSocket, now: number): void {
    const l = this.get(ws);
    if (now - l.strikeAt > STRIKE_WINDOW_MS) l.strikes = 0;
    l.strikeAt = now;
    if (++l.strikes > MAX_STRIKES) ws.close(4429, 'mensagens demais');
  }
}

/** Último sinal de qualquer overlay conectado (ms do servidor) ou null. */
export function lastFeederSignal<A>(sockets: { ws: HostSocket; att: A }[], lastSeen: (ws: HostSocket, att: A) => number): number | null {
  let best: number | null = null;
  for (const { ws, att } of sockets) {
    const t = lastSeen(ws, att);
    if (best === null || t > best) best = t;
  }
  return best;
}

export const isFeederAlive = (seen: number | null, now: number) => seen !== null && now - seen <= FEEDER_STALE_MS;
