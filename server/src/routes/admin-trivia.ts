import type { Context, Hono } from 'hono';
import type { D1Database } from '@cloudflare/workers-types';
import { serverCategories, serverPromptById } from '../catalog';
import { MIN_VOTOS, aplicarVotos, estimativaDoCatalogo, lerVotos, raridadePorVotos } from '../core/votos';
import { recusasDe } from '../core/recusas';
import { promptTallies, type PlayerRow } from '../db';

/**
 * Painel da Trivia, só do dono do site: cada pergunta com as respostas, para ele votar nas que a galera
 * mais falaria (core/votos.ts) e ver o que já foi respondido de verdade.
 *
 *   GET  /api/admin/trivia?cat=<id>   as categorias e as perguntas de uma (a primeira, sem `cat`)
 *   POST /api/admin/trivia/voto       {promptId, answerId, delta} soma votos numa resposta (delta de -20 a 20),
 *                                     ou {promptId, reset: true} zera os votos da pergunta; devolve a pergunta
 *   POST /api/admin/trivia/recusa     {promptId, key} apaga um texto recusado da lista (já visto); devolve a pergunta
 */
type Env = { Bindings: { DB: D1Database }; Variables: { player: PlayerRow | null } };
type C = Context<Env>;
/** Teto de votos numa resposta (não precisa de mais para rankear, e segura um clique preso). */
export const MAX_VOTOS = 999;

export function adminTriviaRoutes(app: Hono<Env>, deps: { now: () => Date; isOwner: (nickname: string) => boolean }) {
  const err = (c: C, status: 400 | 401 | 403 | 404, error: string) => c.json({ error }, status);
  const dono = (c: C) => {
    const p = c.get('player');
    if (!p) return err(c, 401, 'token ausente ou inválido');
    return deps.isOwner(p.nickname) ? p : err(c, 403, 'só o dono do site vota nas respostas');
  };

  async function perguntas(db: D1Database, ids: string[]) {
    const [votos, jogadas, recusas] = await Promise.all([lerVotos(db, ids), promptTallies(db, ids), recusasDe(db, ids)]);
    return ids.map((id) => {
      const p = serverPromptById.get(id)!;
      const v = votos.get(id) ?? {};
      const t = jogadas.get(id);
      const votada = raridadePorVotos(p.answers.map((a) => a.id), v);
      return {
        id,
        question: p.question,
        votes: p.answers.reduce((s, a) => s + (v[a.id] ?? 0), 0),
        /** Quantos já jogaram a pergunta de verdade (acertando ou não). */
        plays: t?.plays ?? 0,
        /** O que digitaram e o jogo recusou: quantas vezes no total e os textos mais frequentes. */
        rejectedTotal: recusas.get(id)?.total ?? 0,
        rejected: recusas.get(id)?.rows ?? [],
        answers: p.answers.map((a) => ({
          id: a.id,
          name: a.name,
          /** % estimada do catálogo, % pelos votos (null até ter votos suficientes) e quantos deram a resposta de verdade. */
          estimated: estimativaDoCatalogo(id, a.id),
          voted: votada ? votada[a.id] : null,
          votes: v[a.id] ?? 0,
          given: t?.counts[a.id] ?? 0,
        })),
      };
    });
  }

  app.get('/api/admin/trivia', async (c) => {
    const p = dono(c);
    if (p instanceof Response) return p;
    c.header('Cache-Control', 'private, no-store');
    const todos = await lerVotos(c.env.DB);
    const categories = serverCategories.map((cat) => ({
      id: cat.id,
      name: cat.name,
      emoji: cat.emoji,
      prompts: cat.prompts.length,
      /** Perguntas que já têm votos suficientes para valer. */
      voted: cat.prompts.filter((q) => raridadePorVotos(q.answers.map((a) => a.id), todos.get(q.id) ?? {})).length,
    }));
    const cat = serverCategories.find((x) => x.id === c.req.query('cat')) ?? serverCategories[0];
    return c.json({ minVotes: MIN_VOTOS, categories, category: cat.id, prompts: await perguntas(c.env.DB, cat.prompts.map((q) => q.id)) });
  });

  app.post('/api/admin/trivia/recusa', async (c) => {
    const p = dono(c);
    if (p instanceof Response) return p;
    const b = ((await c.req.json().catch(() => null)) ?? {}) as { promptId?: unknown; key?: unknown };
    const q = typeof b.promptId === 'string' ? serverPromptById.get(b.promptId) : undefined;
    if (!q) return err(c, 404, 'pergunta não encontrada');
    if (typeof b.key !== 'string' || !b.key) return err(c, 400, 'texto inválido');
    await c.env.DB.prepare('DELETE FROM trivia_recusas WHERE prompt_id = ? AND chave = ?').bind(q.id, b.key).run();
    c.header('Cache-Control', 'private, no-store');
    return c.json({ ok: true, prompt: (await perguntas(c.env.DB, [q.id]))[0] });
  });

  app.post('/api/admin/trivia/voto', async (c) => {
    const p = dono(c);
    if (p instanceof Response) return p;
    const b = ((await c.req.json().catch(() => null)) ?? {}) as { promptId?: unknown; answerId?: unknown; delta?: unknown; reset?: unknown };
    const q = typeof b.promptId === 'string' ? serverPromptById.get(b.promptId) : undefined;
    if (!q) return err(c, 404, 'pergunta não encontrada');
    if (b.reset === true) await c.env.DB.prepare('DELETE FROM trivia_votos WHERE prompt_id = ?').bind(q.id).run();
    else {
      if (typeof b.answerId !== 'string' || !q.answers.some((a) => a.id === b.answerId)) return err(c, 400, 'resposta inválida');
      if (typeof b.delta !== 'number' || !Number.isInteger(b.delta) || b.delta === 0 || Math.abs(b.delta) > 20) return err(c, 400, 'delta inválido');
      await c.env.DB.prepare(
        `INSERT INTO trivia_votos (prompt_id, answer_id, n) VALUES (?1, ?2, MAX(0, ?3))
         ON CONFLICT (prompt_id, answer_id) DO UPDATE SET n = MIN(${MAX_VOTOS}, MAX(0, n + ?3))`,
      )
        .bind(q.id, b.answerId, b.delta)
        .run();
    }
    // Este isolate já passa a usar a raridade nova; os outros releem em até 5 minutos.
    await aplicarVotos(c.env.DB, deps.now().getTime(), true);
    c.header('Cache-Control', 'private, no-store');
    return c.json({ ok: true, prompt: (await perguntas(c.env.DB, [q.id]))[0] });
  });
}
