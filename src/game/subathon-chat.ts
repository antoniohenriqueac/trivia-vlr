import { buildTally, cleanVote, type Tally } from './tally';

/**
 * Votos do chat no overlay do modo subathon (puro, testado em tests/subathon.test.ts).
 *
 * - Só contam mensagens com o comando (`!r loud`); conversa normal não queima o voto.
 *   Prefixo vazio = qualquer mensagem é um palpite.
 * - 1 voto por pessoa por pergunta: o PRIMEIRO válido (texto vazio, longo ou com palavrão
 *   não conta e a pessoa pode mandar de novo).
 * - Só vale o que a Twitch carimbou (`tmi-sent-ts`) entre a abertura e o fim da pergunta.
 * - Bots/ignorados (e o próprio canal) nunca votam; teto de votantes por pergunta.
 * - Ban/timeout ou mensagem apagada por moderador tira o voto.
 *
 * O servidor confere tudo de novo no lote (server/src/subathon/engine.ts, `cleanBatch`).
 */

/** Tira o comando do começo da mensagem. `!rank` não é `!r`. */
export function extractAnswer(text: string, prefix: string): string | null {
  const t = text.trim();
  if (!prefix) return t || null;
  if (!t.toLowerCase().startsWith(prefix.toLowerCase())) return null;
  const rest = t.slice(prefix.length);
  if (rest && !/^\s/.test(rest)) return null;
  return rest.trim() || null;
}

export interface ChatMessageLike {
  id: string;
  userId: string;
  login: string;
  name: string;
  text: string;
  ts: number | null;
}

export interface CollectedVote {
  uid: string;
  name: string;
  text: string;
  key: string;
  ts: number;
  msgId: string;
}

export interface CollectorOptions {
  /** Identificador único da rodada (`round.id`; o lote vai com ele). */
  round: number;
  start: number;
  end: number;
  prefix: string;
  ignored: readonly string[];
  max: number;
}

export type OfferResult = 'ok' | 'not-command' | 'invalid' | 'ignored' | 'outside' | 'already' | 'full';

export class VoteCollector {
  private votes = new Map<string, CollectedVote>();
  private skip: Set<string>;
  /** Último voto aceito (relógio da Twitch). */
  lastAt: number | null = null;

  constructor(readonly o: CollectorOptions) {
    this.skip = new Set(o.ignored.map((x) => x.toLowerCase()));
  }

  get size() {
    return this.votes.size;
  }

  /** Oferece uma mensagem do chat. `now` = relógio do servidor, se a mensagem veio sem `tmi-sent-ts`. */
  offer(m: ChatMessageLike, now: number): OfferResult {
    if (this.skip.has(m.login.toLowerCase()) || this.skip.has(m.name.toLowerCase())) return 'ignored';
    const answer = extractAnswer(m.text, this.o.prefix);
    if (answer === null) return 'not-command';
    const ts = m.ts ?? now;
    if (ts < this.o.start || ts > this.o.end) return 'outside';
    if (this.votes.has(m.userId)) return 'already';
    const v = cleanVote(answer);
    if (!v) return 'invalid';
    if (this.votes.size >= this.o.max) return 'full';
    this.votes.set(m.userId, { uid: m.userId, name: m.name.slice(0, 25), ...v, ts, msgId: m.id });
    if (this.lastAt === null || ts > this.lastAt) this.lastAt = ts;
    return 'ok';
  }

  /** Ban/timeout: some o voto da pessoa. */
  removeUser(userId: string) {
    return this.votes.delete(userId);
  }

  /** Mensagem apagada por moderador: some o voto que veio nela. */
  removeMessage(msgId: string) {
    for (const [uid, v] of this.votes) if (v.msgId === msgId) return this.votes.delete(uid);
    return false;
  }

  /** Lote para o servidor: `[userId, nome, texto, ts]`, na ordem do relógio da Twitch. */
  batch(): [string, string, string, number][] {
    return [...this.votes.values()].sort((a, b) => a.ts - b.ts).map((v) => [v.uid, v.name, v.text, v.ts]);
  }

  /** Parcial ao vivo (sem gabarito): só textos com `minVotes`+ votos. */
  tally(minVotes = 2): Tally {
    return buildTally(
      [...this.votes.values()].map((v) => ({ vid: v.uid, text: v.text, key: v.key })),
      { hidden: [], minVotes, forHost: false },
    );
  }
}

/** O que o overlay precisa da rodada aberta para coletar votos. */
export interface OpenRoundLike {
  id: number;
  start: number;
  end: number;
}

/**
 * Coletor da rodada aberta: reaproveita o atual só se for a MESMA rodada (mesmo `id`,
 * `start` e `end`); qualquer diferença — rodada nova, ou a mesma pergunta reaberta
 * depois de uma pausa — cria um coletor novo com a janela nova.
 */
export function collectorFor(
  prev: VoteCollector | null,
  r: OpenRoundLike,
  o: Omit<CollectorOptions, 'round' | 'start' | 'end'>,
): VoteCollector {
  if (prev && prev.o.round === r.id && prev.o.start === r.start && prev.o.end === r.end) return prev;
  return new VoteCollector({ ...o, round: r.id, start: r.start, end: r.end });
}
