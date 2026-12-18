import type { D1Database } from '@cloudflare/workers-types';
import { serverPrompts } from '../catalog';

/**
 * Votos do dono do site nas respostas da Trivia (tabela trivia_votos, painel #/admin/trivia).
 *
 * A raridade do catálogo é um chute editorial. No painel, o dono vê cada pergunta com as respostas e vota nas
 * que a galera mais falaria; com MIN_VOTOS ou mais numa pergunta, a divisão dos votos passa a ser a raridade
 * estimada dela. O resto continua igual: a diária usa o que as pessoas responderam no dia, e os outros modos
 * misturam a estimativa com as respostas acumuladas (core/trivia.ts).
 *
 * Os votos são aplicados no próprio catálogo em memória (como as câmeras do Mapas, `prepararCameras`), então
 * tudo o que lê `serverPromptById` já enxerga a raridade votada. Chame `aplicarVotos` antes de usar.
 */

/** Com menos votos que isso numa pergunta, vale a estimativa do catálogo (3 cliques não dizem nada). */
export const MIN_VOTOS = 10;
/** Folga por resposta: quem ficou sem voto não vira 0% (seria a resposta "perfeita" por decreto). */
const FOLGA = 0.25;
const TTL_MS = 5 * 60_000;

/** A estimativa do catálogo, guardada antes de qualquer voto mexer nela. */
const CATALOGO = new Map(serverPrompts.map((p) => [p.id, new Map(p.answers.map((a) => [a.id, a.rarity]))]));
export const estimativaDoCatalogo = (promptId: string, answerId: string) => CATALOGO.get(promptId)?.get(answerId) ?? 0;

/**
 * A raridade (%, uma casa) de cada resposta pelos votos; null se a pergunta ainda não tem MIN_VOTOS.
 * `ids`: todas as respostas da pergunta; `votos[id]`: quantos votos cada uma tem.
 */
export function raridadePorVotos(ids: readonly string[], votos: Readonly<Record<string, number>>): Record<string, number> | null {
  const n = (id: string) => Math.max(0, votos[id] ?? 0);
  const total = ids.reduce((s, id) => s + n(id), 0);
  if (total < MIN_VOTOS) return null;
  const out: Record<string, number> = {};
  for (const id of ids) out[id] = Math.max(0.1, Math.round((1000 * (n(id) + FOLGA)) / (total + FOLGA * ids.length)) / 10);
  return out;
}

export type VotosPorPergunta = Map<string, Record<string, number>>;

export async function lerVotos(db: D1Database, promptIds?: readonly string[]): Promise<VotosPorPergunta> {
  const out: VotosPorPergunta = new Map();
  if (promptIds && !promptIds.length) return out;
  const rows = promptIds
    ? await db.prepare(`SELECT prompt_id, answer_id, n FROM trivia_votos WHERE prompt_id IN (${promptIds.map(() => '?').join(',')})`).bind(...promptIds).all<{ prompt_id: string; answer_id: string; n: number }>()
    : await db.prepare('SELECT prompt_id, answer_id, n FROM trivia_votos').all<{ prompt_id: string; answer_id: string; n: number }>();
  for (const r of rows.results ?? []) {
    const v = out.get(r.prompt_id) ?? {};
    v[r.answer_id] = r.n;
    out.set(r.prompt_id, v);
  }
  return out;
}

/** Põe no catálogo em memória a raridade votada (e devolve a do catálogo às perguntas sem votos suficientes). */
export function aplicarNoCatalogo(votos: VotosPorPergunta) {
  for (const p of serverPrompts) {
    const r = raridadePorVotos(p.answers.map((a) => a.id), votos.get(p.id) ?? {});
    for (const a of p.answers) a.rarity = r ? r[a.id] : estimativaDoCatalogo(p.id, a.id);
  }
}

let lidoEm = 0;
/** Relê os votos do D1 (com cache de 5 min por isolate; `forcar` relê já) e aplica no catálogo. Sem banco, não faz nada. */
export async function aplicarVotos(db: D1Database | null | undefined, agora: number, forcar = false): Promise<void> {
  if (!db || (!forcar && lidoEm && agora - lidoEm < TTL_MS)) return;
  lidoEm = agora;
  try {
    aplicarNoCatalogo(await lerVotos(db));
  } catch {
    // Banco fora do ar ou tabela ainda não migrada: fica a raridade que já estava.
  }
}
