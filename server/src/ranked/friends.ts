import type { D1Database } from '@cloudflare/workers-types';
import { avatarSql } from './store';

/**
 * Amizades do competitivo: um jogador pede (pelo apelido), o outro aceita. Uma linha por par,
 * com os ids em ordem (`player_lo` < `player_hi`), então o mesmo par nunca aparece duas vezes.
 */

/** Máximo de amizades (aceitas + pedidos pendentes) por jogador. */
export const MAX_AMIGOS = 100;

const par = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);

export type Amizade = { status: 'pending' | 'accepted'; requestedBy: string } | null;

export async function amizade(db: D1Database, a: string, b: string): Promise<Amizade> {
  const [lo, hi] = par(a, b);
  const r = await db.prepare('SELECT status, requested_by AS requestedBy FROM friendships WHERE player_lo = ? AND player_hi = ?').bind(lo, hi).first<{ status: string; requestedBy: string }>();
  return r ? { status: r.status === 'accepted' ? 'accepted' : 'pending', requestedBy: r.requestedBy } : null;
}

export async function contarAmizades(db: D1Database, id: string): Promise<number> {
  const r = await db.prepare('SELECT COUNT(*) AS n FROM friendships WHERE player_lo = ?1 OR player_hi = ?1').bind(id).first<{ n: number }>();
  return Number(r?.n ?? 0);
}

/**
 * Pede amizade de `de` para `para`. Se `para` já tinha pedido a `de`, o pedido vira amizade.
 * Devolve o estado depois da chamada, e se algo mudou.
 */
export async function pedirAmizade(db: D1Database, de: string, para: string, now: number): Promise<{ status: 'pending' | 'accepted'; mudou: boolean }> {
  const atual = await amizade(db, de, para);
  if (atual?.status === 'accepted') return { status: 'accepted', mudou: false };
  if (atual && atual.requestedBy === de) return { status: 'pending', mudou: false };
  const [lo, hi] = par(de, para);
  if (atual) {
    await db.prepare("UPDATE friendships SET status = 'accepted', accepted_at = ? WHERE player_lo = ? AND player_hi = ? AND status = 'pending'").bind(now, lo, hi).run();
    return { status: 'accepted', mudou: true };
  }
  await db.prepare("INSERT OR IGNORE INTO friendships (player_lo, player_hi, requested_by, status, created_at) VALUES (?, ?, ?, 'pending', ?)").bind(lo, hi, de, now).run();
  return { status: 'pending', mudou: true };
}

/** Aceita o pedido que `de` fez a `eu`. false se não havia pedido dele. */
export async function aceitarAmizade(db: D1Database, eu: string, de: string, now: number): Promise<boolean> {
  const [lo, hi] = par(eu, de);
  const r = await db
    .prepare("UPDATE friendships SET status = 'accepted', accepted_at = ? WHERE player_lo = ? AND player_hi = ? AND status = 'pending' AND requested_by = ? RETURNING player_lo AS lo")
    .bind(now, lo, hi, de)
    .first<{ lo: string }>();
  return !!r;
}

/** Desfaz a amizade, recusa o pedido recebido ou cancela o pedido feito. false se não havia nada. */
export async function removerAmizade(db: D1Database, a: string, b: string): Promise<boolean> {
  const [lo, hi] = par(a, b);
  const r = await db.prepare('DELETE FROM friendships WHERE player_lo = ? AND player_hi = ? RETURNING player_lo AS lo').bind(lo, hi).first<{ lo: string }>();
  return !!r;
}

export interface AmigoRow {
  playerId: string;
  nickname: string;
  avatar: string | null;
  league: number | null;
  division: number;
  rating: number;
  games: number;
  wins: number;
  /** Pontos na semana `week` (0 sem partida). */
  weekPoints: number;
  status: 'pending' | 'accepted';
  requestedBy: string;
}

/** Todas as amizades do jogador (aceitas e pendentes), com a situação de cada amigo no competitivo. */
export async function amizadesDe(db: D1Database, id: string, week: string): Promise<AmigoRow[]> {
  const { results } = await db
    .prepare(
      `SELECT p.id AS playerId, p.nickname AS nickname, ${avatarSql('p.id')} AS avatar, r.league AS league, COALESCE(r.division, 1) AS division,
              COALESCE(r.rating, 1000) AS rating, COALESCE(r.games, 0) AS games, COALESCE(r.wins, 0) AS wins, COALESCE(e.points, 0) AS weekPoints,
              f.status AS status, f.requested_by AS requestedBy
       FROM friendships f
       JOIN players p ON p.id = CASE WHEN f.player_lo = ?1 THEN f.player_hi ELSE f.player_lo END
       LEFT JOIN ranked_players r ON r.player_id = p.id
       LEFT JOIN ranked_entries e ON e.player_id = p.id AND e.week = ?2
       WHERE f.player_lo = ?1 OR f.player_hi = ?1
       ORDER BY p.nickname_key`,
    )
    .bind(id, week)
    .all<AmigoRow>();
  return results;
}
