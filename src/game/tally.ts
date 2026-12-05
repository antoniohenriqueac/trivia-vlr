import { normalize } from './match';
import { hasBannedWords } from './banned';

/**
 * Votos do chat e parcial, sem gabarito. Módulo PURO compartilhado:
 * - servidor: modo streamer (server/src/stream) e modo subathon (server/src/subathon);
 * - navegador: o overlay do modo subathon lê o chat da Twitch e monta a parcial localmente.
 * Nada aqui recebe a pergunta ou as respostas — a mesma lista de votos dá a mesma parcial.
 */

/** Mesmo limite do campo de resposta da Trivia (server/src/core/trivia.ts, MAX_INPUT). */
export const MAX_VOTE_INPUT = 60;
/** Linhas da parcial: pública (viewer/overlay) e do host. */
export const PUBLIC_TOP = 5;
export const HOST_TOP = 15;

/** Um voto (só em memória e no attachment do socket do viewer — nunca no storage nem no D1). */
export interface Vote {
  vid: string;
  /** Texto limpo (como o viewer digitou, sem espaços sobrando). */
  text: string;
  /** Texto normalizado: é por ele que a parcial agrupa. */
  key: string;
  nick?: string;
}

/**
 * Limpa um palpite: texto curto (MAX_VOTE_INPUT), com letra ou número, sem palavrão.
 * NÃO consulta o gabarito — o viewer nunca sabe se acertou antes do fechamento.
 */
export function cleanVote(raw: unknown): { text: string; key: string } | null {
  if (typeof raw !== 'string') return null;
  const text = raw.normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  if (!text || text.length > MAX_VOTE_INPUT) return null;
  const key = normalize(text);
  if (!key || hasBannedWords(text)) return null;
  return { text, key };
}

export interface TallyItem {
  text: string;
  key: string;
  n: number;
  hidden?: boolean;
  /** Só na parcial do host: alguns autores, para moderar (banir). */
  who?: { vid: string; nick: string | null }[];
}
export interface Tally {
  total: number;
  top: TallyItem[];
}

/**
 * Agrega os votos pelo texto normalizado. Função PURA e sem acesso à pergunta:
 * a mesma lista de votos dá a mesma parcial, seja qual for o gabarito.
 * - pública (viewer/overlay): sem textos ocultados, só com `minVotes`+ votos, top PUBLIC_TOP;
 * - host: tudo (inclusive 1 voto e ocultados, marcados), top HOST_TOP, com alguns autores.
 */
export function buildTally(
  votes: Iterable<Vote>,
  o: { hidden: readonly string[]; minVotes: number; forHost: boolean; showNames?: boolean },
): Tally {
  const groups = new Map<string, { text: string; n: number; first: number; who: Vote[] }>();
  let total = 0;
  let i = 0;
  for (const v of votes) {
    total++;
    const g = groups.get(v.key);
    if (g) {
      g.n++;
      if (g.who.length < 3) g.who.push(v);
    } else groups.set(v.key, { text: v.text, n: 1, first: i, who: [v] });
    i++;
  }
  const hidden = new Set(o.hidden);
  const items = [...groups.entries()]
    .filter(([key, g]) => o.forHost || (!hidden.has(key) && g.n >= o.minVotes))
    .sort((a, b) => b[1].n - a[1].n || a[1].first - b[1].first)
    .slice(0, o.forHost ? HOST_TOP : PUBLIC_TOP)
    .map(([key, g]): TallyItem => {
      const item: TallyItem = { text: g.text, key, n: g.n };
      if (o.forHost) {
        if (hidden.has(key)) item.hidden = true;
        item.who = g.who.map((v) => ({ vid: v.vid, nick: o.showNames ? v.nick ?? null : null }));
      }
      return item;
    });
  return { total, top: items };
}
