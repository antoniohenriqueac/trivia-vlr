import type { Context, Hono } from 'hono';
import type { D1Database } from '@cloudflare/workers-types';
import { passeDe } from '../core/passe';
import { tudoLiberado } from '../skins';
import type { PlayerRow } from '../db';

/**
 * Passe (missões diárias e semanais que liberam peças do avatar pixel).
 *
 *   GET /api/passe   o passe do jogador: pontos, nível, prêmios que ele tem e as missões de hoje e da
 *                    semana com o progresso. Abrir o passe grava as missões completadas.
 */
type Env = { Bindings: { DB: D1Database }; Variables: { player: PlayerRow | null } };

export function passeRoutes(app: Hono<Env>, deps: { now: () => Date; isOwner?: (nickname: string) => boolean }) {
  app.get('/api/passe', async (c: Context<Env>) => {
    const player = c.get('player');
    if (!player) return c.json({ error: 'token ausente ou inválido' }, 401);
    c.header('Cache-Control', 'no-store');
    return c.json(await passeDe(c.env.DB, player, deps.now(), !!deps.isOwner?.(player.nickname) || (await tudoLiberado(c.env.DB, player.id))));
  });
}
