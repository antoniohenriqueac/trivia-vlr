import type { D1Database } from '@cloudflare/workers-types';
import { normalize } from '../../../src/game/match';

/**
 * O que os jogadores digitam na Trivia e o jogo recusa (tabela trivia_recusas). Guarda só o texto e quantas
 * vezes apareceu em cada pergunta, sem a conta de ninguém: é para o dono achar respostas certas que faltam
 * no catálogo e grafias que a galera usa (painel #/admin/trivia).
 */

/** Teto de textos diferentes por pergunta: lixo digitado de propósito não enche o banco. */
export const MAX_RECUSAS_POR_PERGUNTA = 300;
const MAX_TEXTO = 60;

/** Anota um texto recusado. `sugestao`: o nome que o jogo ofereceu no "Você quis dizer…?" (ou ''). Nunca lança. */
export async function registrarRecusa(db: D1Database | null | undefined, promptId: string, texto: string, sugestao: string, agora: number): Promise<void> {
  if (!db) return;
  const exemplo = texto.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXTO);
  const chave = normalize(exemplo);
  if (chave.length < 2) return;
  try {
    await db.batch([
      db.prepare('UPDATE trivia_recusas SET n = n + 1, ultima_at = ?3, sugestao = ?4 WHERE prompt_id = ?1 AND chave = ?2').bind(promptId, chave, agora, sugestao),
      db
        .prepare(
          `INSERT OR IGNORE INTO trivia_recusas (prompt_id, chave, exemplo, sugestao, n, ultima_at)
           SELECT ?1, ?2, ?3, ?4, 1, ?5 WHERE (SELECT COUNT(*) FROM trivia_recusas WHERE prompt_id = ?1) < ${MAX_RECUSAS_POR_PERGUNTA}`,
        )
        .bind(promptId, chave, exemplo, sugestao, agora),
    ]);
  } catch {
    // Anotar é um extra: o palpite do jogador não pode falhar por causa disso.
  }
}

export interface Recusa {
  key: string;
  text: string;
  suggested: string;
  n: number;
}

/** As recusas mais frequentes de cada pergunta pedida (até `porPergunta` em cada). */
export async function recusasDe(db: D1Database, promptIds: readonly string[], porPergunta = 15): Promise<Map<string, { total: number; rows: Recusa[] }>> {
  const out = new Map<string, { total: number; rows: Recusa[] }>();
  if (!promptIds.length) return out;
  const r = await db
    .prepare(`SELECT prompt_id, chave, exemplo, sugestao, n FROM trivia_recusas WHERE prompt_id IN (${promptIds.map(() => '?').join(',')}) ORDER BY n DESC, ultima_at DESC`)
    .bind(...promptIds)
    .all<{ prompt_id: string; chave: string; exemplo: string; sugestao: string; n: number }>();
  for (const x of r.results ?? []) {
    const e = out.get(x.prompt_id) ?? { total: 0, rows: [] };
    e.total += x.n;
    if (e.rows.length < porPergunta) e.rows.push({ key: x.chave, text: x.exemplo, suggested: x.sugestao, n: x.n });
    out.set(x.prompt_id, e);
  }
  return out;
}
