/**
 * Fila do ranked (código puro, sem Worker): quem está procurando partida e como parear.
 *
 * O cliente "bate" na fila a cada poucos segundos (POST /api/ranked/queue). Quem para de
 * bater sai sozinho. O pareamento junta ratings parecidos; a janela aceita abre com o tempo
 * de espera, para ninguém ficar preso com a fila vazia.
 */

/** Sem bater por mais que isso = saiu da fila. */
export const QUEUE_STALE_MS = 8_000;
/** Intervalo sugerido ao cliente entre batidas. */
export const QUEUE_POLL_MS = 2_000;
/** Diferença de rating aceita de início, e quanto abre a cada passo de espera. */
export const JANELA_INICIAL = 100;
export const JANELA_PASSO = 50;
export const JANELA_PASSO_MS = 5_000;
/** Depois disso, vale até repetir o adversário da última partida. */
export const REPETE_APOS_MS = 10_000;
/** Por quanto tempo a partida encontrada continua sendo devolvida a quem bater de novo. */
export const MATCH_TTL_MS = 30_000;

/** Como aparece, antes de a partida começar, quem entrou na fila no modo live. */
export const NOME_OCULTO = 'Adversário';

export interface QueuePlayer {
  playerId: string;
  nickname: string;
  rating: number;
  lastOpponent: string | null;
  /** Modo live: o adversário só vê o nome, a foto e a liga deste jogador quando a partida começa. */
  oculto?: boolean;
}

export interface QueueMatch {
  code: string;
  ticket: string;
  opponent: string;
  at: number;
}

export interface QueueEntry extends QueuePlayer {
  since: number;
  seen: number;
  match: QueueMatch | null;
}

export type Queue = Map<string, QueueEntry>;

export const janela = (esperaMs: number) => JANELA_INICIAL + JANELA_PASSO * Math.floor(Math.max(0, esperaMs) / JANELA_PASSO_MS);

/** Entra na fila ou renova a presença (o rating pode ter mudado desde a última batida). */
export function beat(q: Queue, p: QueuePlayer, now: number): QueueEntry {
  const e = q.get(p.playerId);
  if (e) {
    Object.assign(e, p, { seen: now });
    return e;
  }
  const novo: QueueEntry = { ...p, since: now, seen: now, match: null };
  q.set(p.playerId, novo);
  return novo;
}

/** Tira quem parou de bater e as partidas já entregues há tempo. */
export function prune(q: Queue, now: number) {
  for (const [id, e] of q) {
    if (e.match ? now - e.match.at >= MATCH_TTL_MS : now - e.seen >= QUEUE_STALE_MS) q.delete(id);
  }
}

const podem = (a: QueueEntry, b: QueueEntry, now: number): boolean => {
  const espera = Math.max(now - a.since, now - b.since);
  if (Math.abs(a.rating - b.rating) > janela(espera)) return false;
  const repete = a.lastOpponent === b.playerId || b.lastOpponent === a.playerId;
  return !repete || Math.min(now - a.since, now - b.since) >= REPETE_APOS_MS;
};

/** Pares a formar agora: quem espera há mais tempo escolhe primeiro, o rating mais próximo. */
export function pair(q: Queue, now: number): [QueueEntry, QueueEntry][] {
  const livres = [...q.values()].filter((e) => !e.match).sort((a, b) => a.since - b.since || a.playerId.localeCompare(b.playerId));
  const usados = new Set<string>();
  const pares: [QueueEntry, QueueEntry][] = [];
  for (const a of livres) {
    if (usados.has(a.playerId)) continue;
    let melhor: QueueEntry | null = null;
    for (const b of livres) {
      if (b === a || usados.has(b.playerId) || !podem(a, b, now)) continue;
      if (!melhor || Math.abs(b.rating - a.rating) < Math.abs(melhor.rating - a.rating)) melhor = b;
    }
    if (melhor) {
      usados.add(a.playerId).add(melhor.playerId);
      pares.push([a, melhor]);
    }
  }
  return pares;
}

export type QueueStatus =
  | { status: 'waiting'; waitedMs: number; inQueue: number; pollMs: number }
  | { status: 'matched'; code: string; ticket: string; opponent: string };

export const statusOf = (q: Queue, e: QueueEntry, now: number): QueueStatus =>
  e.match
    ? { status: 'matched', code: e.match.code, ticket: e.match.ticket, opponent: e.match.opponent }
    : { status: 'waiting', waitedMs: now - e.since, inQueue: [...q.values()].filter((x) => !x.match).length, pollMs: QUEUE_POLL_MS };

export interface QueuePlatform {
  now(): number;
  /** Cria a sala ranked dos dois (na ordem dada) e devolve o código e os ingressos; null = falhou. */
  createRoom(a: QueuePlayer, b: QueuePlayer): Promise<{ code: string; tickets: string[] } | null>;
}

/** A fila em si: o Durable Object (./queue-do.ts) só faz a ponte com a plataforma. */
export class QueueHost {
  readonly q: Queue = new Map();
  constructor(private p: QueuePlatform) {}

  /**
   * Uma batida por vez. Criar a sala espera a rede, e nesse meio-tempo o Durable Object atende
   * outra batida: sem a fila, a batida do outro jogador formava o MESMO par de novo, em outra
   * sala, e cada um ia para uma sala diferente (os dois "ganhavam" por abandono).
   */
  private vez: Promise<unknown> = Promise.resolve();
  beat(player: QueuePlayer): Promise<QueueStatus> {
    const r = this.vez.then(() => this.bater(player));
    this.vez = r.catch(() => undefined);
    return r;
  }

  private async bater(player: QueuePlayer): Promise<QueueStatus> {
    const now = this.p.now();
    prune(this.q, now);
    const me = beat(this.q, player, now);
    if (!me.match) {
      for (const [a, b] of pair(this.q, now)) {
        const sala = await this.p.createRoom(a, b);
        if (!sala) continue; // fica na fila: tenta de novo na próxima batida
        a.match = { code: sala.code, ticket: sala.tickets[0], opponent: b.oculto ? NOME_OCULTO : b.nickname, at: now };
        b.match = { code: sala.code, ticket: sala.tickets[1], opponent: a.oculto ? NOME_OCULTO : a.nickname, at: now };
      }
    }
    return statusOf(this.q, me, now);
  }

  leave(playerId: string) {
    // Com a partida já formada não dá mais para sair: a sala existe e o oponente está indo para lá.
    const e = this.q.get(playerId);
    if (e && !e.match) this.q.delete(playerId);
    return { ok: true };
  }
}
