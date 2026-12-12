/**
 * Fila de duplas (2v2), código puro. Cada um entra sozinho ou com um amigo (`partner`): a dupla
 * só vale quando os dois estão na fila apontando um para o outro. A partida junta duas duplas
 * prontas, uma dupla pronta com dois avulsos, ou quatro avulsos (divididos para equilibrar).
 */
import { MATCH_TTL_MS, QUEUE_POLL_MS, QUEUE_STALE_MS, janela } from './queue';

export interface DuoPlayer {
  playerId: string;
  nickname: string;
  rating: number;
  /** Id do amigo com quem quer jogar junto, ou null (entra sozinho). */
  partner: string | null;
}

export interface DuoMatch {
  code: string;
  ticket: string;
  partner: string;
  opponents: string[];
  at: number;
}

export interface DuoEntry extends DuoPlayer {
  since: number;
  seen: number;
  match: DuoMatch | null;
}

export type DuoQueue = Map<string, DuoEntry>;

export function beatDuo(q: DuoQueue, p: DuoPlayer, now: number): DuoEntry {
  const e = q.get(p.playerId);
  if (e) {
    Object.assign(e, p, { seen: now });
    return e;
  }
  const novo: DuoEntry = { ...p, since: now, seen: now, match: null };
  q.set(p.playerId, novo);
  return novo;
}

export function pruneDuo(q: DuoQueue, now: number) {
  for (const [id, e] of q) {
    if (e.match ? now - e.match.at >= MATCH_TTL_MS : now - e.seen >= QUEUE_STALE_MS) q.delete(id);
  }
}

/** O parceiro pedido já está na fila, livre, pedindo este jogador de volta? */
export const parceiroPronto = (q: DuoQueue, e: DuoEntry): DuoEntry | null => {
  const p = e.partner ? q.get(e.partner) : undefined;
  return p && !p.match && p.partner === e.playerId ? p : null;
};

interface Unidade {
  membros: DuoEntry[];
  rating: number;
  since: number;
}

/** Quem pode ser pareado agora: duplas prontas e avulsos. Quem espera o parceiro fica de fora. */
function unidades(q: DuoQueue): Unidade[] {
  const us: Unidade[] = [];
  const vistos = new Set<string>();
  for (const e of q.values()) {
    if (e.match || vistos.has(e.playerId)) continue;
    if (!e.partner) {
      us.push({ membros: [e], rating: e.rating, since: e.since });
      continue;
    }
    const p = parceiroPronto(q, e);
    if (!p) continue;
    vistos.add(e.playerId).add(p.playerId);
    // A dupla espera desde que o segundo chegou.
    us.push({ membros: [e, p], rating: Math.round((e.rating + p.rating) / 2), since: Math.max(e.since, p.since) });
  }
  return us.sort((a, b) => a.since - b.since || a.membros[0].playerId.localeCompare(b.membros[0].playerId));
}

export type Times = [DuoEntry[], DuoEntry[]];

/** Partidas a formar agora: quem espera há mais tempo escolhe primeiro, os ratings mais próximos. */
export function formar(q: DuoQueue, now: number): Times[] {
  const us = unidades(q);
  const usados = new Set<Unidade>();
  const partidas: Times[] = [];
  for (const a of us) {
    if (usados.has(a)) continue;
    const perto = us
      .filter((u) => u !== a && !usados.has(u) && Math.abs(u.rating - a.rating) <= janela(Math.max(now - a.since, now - u.since)))
      .sort((x, y) => Math.abs(x.rating - a.rating) - Math.abs(y.rating - a.rating));
    const duo = perto.find((u) => u.membros.length === 2);
    const solos = perto.filter((u) => u.membros.length === 1);
    let usa: Unidade[] | null = null;
    let times: Times | null = null;
    if (a.membros.length === 2) {
      if (duo) [usa, times] = [[duo], [a.membros, duo.membros]];
      else if (solos.length >= 2) [usa, times] = [solos.slice(0, 2), [a.membros, [solos[0].membros[0], solos[1].membros[0]]]];
    } else if (solos.length >= 3) {
      // Quatro avulsos: o mais forte joga com o mais fraco.
      const quatro = [a, ...solos.slice(0, 3)].map((u) => u.membros[0]).sort((x, y) => y.rating - x.rating || x.playerId.localeCompare(y.playerId));
      [usa, times] = [solos.slice(0, 3), [[quatro[0], quatro[3]], [quatro[1], quatro[2]]]];
    } else if (solos.length >= 1 && duo) {
      [usa, times] = [[solos[0], duo], [[a.membros[0], solos[0].membros[0]], duo.membros]];
    }
    if (!usa || !times) continue;
    usados.add(a);
    usa.forEach((u) => usados.add(u));
    partidas.push(times);
  }
  return partidas;
}

export type DuoStatus =
  | { status: 'waiting'; waitedMs: number; inQueue: number; pollMs: number; /** 'ok' = a dupla está formada; 'waiting' = falta o amigo entrar na fila; null = entrou sozinho. */ partner: 'ok' | 'waiting' | null }
  | { status: 'matched'; code: string; ticket: string; partner: string; opponents: string[] };

export const statusDuo = (q: DuoQueue, e: DuoEntry, now: number): DuoStatus =>
  e.match
    ? { status: 'matched', code: e.match.code, ticket: e.match.ticket, partner: e.match.partner, opponents: e.match.opponents }
    : {
        status: 'waiting',
        waitedMs: now - e.since,
        inQueue: [...q.values()].filter((x) => !x.match).length,
        pollMs: QUEUE_POLL_MS,
        partner: e.partner ? (parceiroPronto(q, e) ? 'ok' : 'waiting') : null,
      };

export interface DuoPlatform {
  now(): number;
  /** Cria a sala dos quatro (assentos 0 e 1 contra 2 e 3) e devolve o código e os ingressos; null = falhou. */
  createRoom(players: DuoPlayer[]): Promise<{ code: string; tickets: string[] } | null>;
}

export class DuoQueueHost {
  readonly q: DuoQueue = new Map();
  constructor(private p: DuoPlatform) {}

  /** Uma batida por vez (ver `QueueHost.beat`): criar a sala espera a rede e outra batida formaria o mesmo jogo de novo. */
  private vez: Promise<unknown> = Promise.resolve();
  beat(player: DuoPlayer): Promise<DuoStatus> {
    const r = this.vez.then(() => this.bater(player));
    this.vez = r.catch(() => undefined);
    return r;
  }

  private async bater(player: DuoPlayer): Promise<DuoStatus> {
    const now = this.p.now();
    pruneDuo(this.q, now);
    const me = beatDuo(this.q, player, now);
    if (!me.match) {
      for (const times of formar(this.q, now)) {
        const quatro = [...times[0], ...times[1]];
        const sala = await this.p.createRoom(quatro);
        if (!sala) continue; // ficam na fila: tenta de novo na próxima batida
        quatro.forEach((e, seat) => {
          const t = seat < 2 ? 0 : 1;
          e.match = { code: sala.code, ticket: sala.tickets[seat], partner: quatro[seat ^ 1].nickname, opponents: times[1 - t].map((x) => x.nickname), at: now };
        });
      }
    }
    return statusDuo(this.q, me, now);
  }

  leave(playerId: string) {
    const e = this.q.get(playerId);
    if (e && !e.match) this.q.delete(playerId);
    return { ok: true };
  }
}
