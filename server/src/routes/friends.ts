import type { Context, Hono } from 'hono';
import type { D1Database } from '@cloudflare/workers-types';
import { LIGA_RATING_VISIVEL, degrau, semanaDe } from '../core/leagues';
import { nicknameKey } from '../core/nickname';
import type { PlayerRow } from '../db';
import { MAX_AMIGOS, aceitarAmizade, amizadesDe, contarAmizades, pedirAmizade, removerAmizade, type AmigoRow } from '../ranked/friends';

/**
 * Amigos do competitivo:
 *   GET    /api/friends            amigos (por liga, depois pontos da semana) e pedidos recebidos e feitos
 *   POST   /api/friends            { nickname }: pede amizade (se o outro já tinha pedido, vira amizade)
 *   POST   /api/friends/accept     { nickname }: aceita o pedido recebido
 *   POST   /api/friends/remove     { nickname }: desfaz a amizade, recusa ou cancela o pedido
 */

interface FriendsEnv {
  DB: D1Database;
}
type C = Context<{ Bindings: FriendsEnv; Variables: { player: PlayerRow | null } }>;

export interface FriendsDeps {
  now: () => Date;
  writeLimit: (c: C, route: string, limit: number, windowSec: number) => Promise<boolean>;
}

/** O que os outros veem de um jogador na lista: o rating só de quem já o tem visível. */
const publico = (r: AmigoRow) => ({
  nickname: r.nickname,
  avatar: r.avatar ?? null,
  league: r.league,
  division: r.league === null ? null : r.division,
  rating: r.league !== null && r.league >= LIGA_RATING_VISIVEL ? r.rating : null,
  games: r.games,
  wins: r.wins,
  weekPoints: Number(r.weekPoints),
});

export function friendsRoutes(app: Hono<{ Bindings: FriendsEnv; Variables: { player: PlayerRow | null } }>, deps: FriendsDeps) {
  const err = (c: C, status: 400 | 401 | 404 | 409 | 429, error: string) => c.json({ error }, status);

  /** O jogador do apelido no corpo do pedido (null se não existe). */
  async function alvo(c: C): Promise<{ id: string; nickname: string } | null> {
    const b = (await c.req.json().catch(() => null)) as { nickname?: unknown } | null;
    const key = typeof b?.nickname === 'string' ? nicknameKey(b.nickname.slice(0, 64)) : '';
    // Contas juntadas ficam com uma chave que começa com "~": não são de ninguém.
    if (!key || key.startsWith('~')) return null;
    return c.env.DB.prepare('SELECT id, nickname FROM players WHERE nickname_key = ?').bind(key).first<{ id: string; nickname: string }>();
  }

  app.get('/api/friends', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    const rows = await amizadesDe(c.env.DB, player.id, semanaDe(deps.now()));
    const nivel = (r: AmigoRow) => (r.league === null ? -1 : degrau(r.league, r.division));
    const amigos = rows.filter((r) => r.status === 'accepted').sort((a, b) => nivel(b) - nivel(a) || b.weekPoints - a.weekPoints || a.nickname.localeCompare(b.nickname));
    c.header('Cache-Control', 'no-store');
    return c.json({
      max: MAX_AMIGOS,
      friends: amigos.map(publico),
      incoming: rows.filter((r) => r.status === 'pending' && r.requestedBy !== player.id).map(publico),
      outgoing: rows.filter((r) => r.status === 'pending' && r.requestedBy === player.id).map(publico),
    });
  });

  app.post('/api/friends', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    if (!(await deps.writeLimit(c, 'friends', 30, 3600))) return err(c, 429, 'muitos pedidos de amizade, tente mais tarde');
    const outro = await alvo(c);
    if (!outro) return err(c, 404, 'não achamos nenhum jogador com esse apelido');
    if (outro.id === player.id) return err(c, 400, 'esse é você');
    if ((await contarAmizades(c.env.DB, player.id)) >= MAX_AMIGOS) return err(c, 409, `você já tem ${MAX_AMIGOS} amigos e pedidos; remova algum antes`);
    const r = await pedirAmizade(c.env.DB, player.id, outro.id, deps.now().getTime());
    return c.json({ nickname: outro.nickname, status: r.status });
  });

  app.post('/api/friends/accept', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    const outro = await alvo(c);
    if (!outro || !(await aceitarAmizade(c.env.DB, player.id, outro.id, deps.now().getTime()))) return err(c, 404, 'esse pedido de amizade não existe mais');
    return c.json({ nickname: outro.nickname, status: 'accepted' });
  });

  app.post('/api/friends/remove', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    const outro = await alvo(c);
    if (outro) await removerAmizade(c.env.DB, player.id, outro.id);
    return c.json({ ok: true });
  });
}
