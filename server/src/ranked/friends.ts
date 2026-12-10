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
  /** Última batida de presença (null = nunca) e o que ele fazia. */
  seenAt: number | null;
  state: string | null;
  /** Sala do Duelo de Mapas em que ele está jogando agora (para os amigos assistirem). */
  room: string | null;
}

/** Todas as amizades do jogador (aceitas e pendentes), com a situação de cada amigo no competitivo. */
export async function amizadesDe(db: D1Database, id: string, week: string): Promise<AmigoRow[]> {
  const { results } = await db
    .prepare(
      `SELECT p.id AS playerId, p.nickname AS nickname, ${avatarSql('p.id')} AS avatar, r.league AS league, COALESCE(r.division, 1) AS division,
              COALESCE(r.rating, 1000) AS rating, COALESCE(r.games, 0) AS games, COALESCE(r.wins, 0) AS wins, COALESCE(e.points, 0) AS weekPoints,
              f.status AS status, f.requested_by AS requestedBy, pr.seen_at AS seenAt, pr.state AS state, pr.room AS room
       FROM friendships f
       JOIN players p ON p.id = CASE WHEN f.player_lo = ?1 THEN f.player_hi ELSE f.player_lo END
       LEFT JOIN ranked_players r ON r.player_id = p.id
       LEFT JOIN ranked_entries e ON e.player_id = p.id AND e.week = ?2
       LEFT JOIN presence pr ON pr.player_id = p.id
       WHERE f.player_lo = ?1 OR f.player_hi = ?1
       ORDER BY p.nickname_key`,
    )
    .bind(id, week)
    .all<AmigoRow>();
  return results;
}

// ------------------------------------------------------------------ presença

/** O site bate a presença a cada PRESENCA_BATIDA_MS; sem batida há mais que PRESENCA_ONLINE_MS, o jogador está offline. */
export const PRESENCA_BATIDA_MS = 60_000;
export const PRESENCA_ONLINE_MS = 150_000;
export const ESTADOS_PRESENCA = ['online', 'fila', 'partida'] as const;
export type EstadoPresenca = (typeof ESTADOS_PRESENCA)[number];

export async function baterPresenca(db: D1Database, id: string, state: EstadoPresenca, now: number, room: string | null = null): Promise<void> {
  await db
    .prepare('INSERT INTO presence (player_id, seen_at, state, room) VALUES (?, ?, ?, ?) ON CONFLICT (player_id) DO UPDATE SET seen_at = excluded.seen_at, state = excluded.state, room = excluded.room')
    .bind(id, now, state, room)
    .run();
}

/** Sai do ar na hora (fechou o site ou saiu da conta). */
export async function sairDoAr(db: D1Database, id: string): Promise<void> {
  await db.prepare('UPDATE presence SET seen_at = 0 WHERE player_id = ?').bind(id).run();
}

/** Quantos pedidos de amizade o jogador tem para responder. */
export async function pedidosRecebidos(db: D1Database, id: string): Promise<number> {
  const r = await db
    .prepare("SELECT COUNT(*) AS n FROM friendships WHERE (player_lo = ?1 OR player_hi = ?1) AND status = 'pending' AND requested_by <> ?1")
    .bind(id)
    .first<{ n: number }>();
  return Number(r?.n ?? 0);
}

// ------------------------------------------------------------------ convites para o 1x1

/** Quanto tempo um convite fica valendo. */
export const CONVITE_MS = 3 * 60_000;

/** Convida o amigo para a sala `code` (o convite novo troca o anterior para o mesmo amigo). */
export async function convidar(db: D1Database, de: string, para: string, code: string, mode: string, now: number): Promise<void> {
  await db
    .prepare(
      `INSERT INTO friend_invites (from_id, to_id, code, mode, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (from_id, to_id) DO UPDATE SET code = excluded.code, mode = excluded.mode, created_at = excluded.created_at, expires_at = excluded.expires_at`,
    )
    .bind(de, para, code, mode, now, now + CONVITE_MS)
    .run();
}

export interface ConviteRow {
  nickname: string;
  avatar: string | null;
  code: string;
  mode: string;
  at: number;
  expiresAt: number;
}

/** Convites que o jogador recebeu e ainda valem, do mais novo para o mais antigo. */
export async function convitesPara(db: D1Database, id: string, now: number): Promise<ConviteRow[]> {
  const { results } = await db
    .prepare(
      `SELECT p.nickname AS nickname, ${avatarSql('p.id')} AS avatar, i.code AS code, i.mode AS mode, i.created_at AS at, i.expires_at AS expiresAt
       FROM friend_invites i JOIN players p ON p.id = i.from_id
       WHERE i.to_id = ? AND i.expires_at > ? ORDER BY i.created_at DESC LIMIT 10`,
    )
    .bind(id, now)
    .all<ConviteRow>();
  return results;
}

/** Apaga o convite de `de` para `para` (recusado, aceito ou cancelado) e os vencidos de quem recebe. */
export async function apagarConvite(db: D1Database, de: string, para: string, now: number): Promise<void> {
  await db.prepare('DELETE FROM friend_invites WHERE (from_id = ? AND to_id = ?) OR (to_id = ? AND expires_at <= ?)').bind(de, para, para, now).run();
}
