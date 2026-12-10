import type { D1Database } from '@cloudflare/workers-types';
import { RATING_INICIAL, deltaRating } from '../core/rating';
import { isUniqueViolation } from '../db';
import { avatarSql } from './store';

/**
 * Fila de duplas (2v2): rating próprio, separado do x1. Cada jogador tem o seu rating; na partida
 * vale a média da dupla contra a média da outra, e os dois da dupla ganham ou perdem juntos
 * (o K de cada um depende de quantas partidas de duplas ele já jogou).
 */

/** Partidas de duplas para aparecer no ranking. */
export const MIN_PARTIDAS_RANKING_DUPLAS = 3;

export interface DuplasPlayer {
  playerId: string;
  rating: number;
  games: number;
  wins: number;
  losses: number;
  draws: number;
}

const COLS = 'player_id AS playerId, rating, games, wins, losses, draws';

/** Situação na fila de duplas (quem nunca jogou vem como novato, sem gravar nada). */
export async function duplasPlayer(db: D1Database, playerId: string): Promise<DuplasPlayer> {
  return (
    (await db.prepare(`SELECT ${COLS} FROM duplas_players WHERE player_id = ?`).bind(playerId).first<DuplasPlayer>()) ?? { playerId, rating: RATING_INICIAL, games: 0, wins: 0, losses: 0, draws: 0 }
  );
}

export interface DuplasMatchInput {
  matchId: string;
  /** Os quatro jogadores na ordem dos assentos: 0 e 1 (dupla A) contra 2 e 3 (dupla B). */
  players: string[];
  /** Dupla vencedora (0 ou 1), ou null (empate / as duas saíram). */
  winner: number | null;
  /** Itens da partida, para o sorteio das próximas evitar. */
  items: string[];
  now: number;
}

const media = (a: number, b: number) => Math.round((a + b) / 2);

/** Variação do rating de cada assento. Código puro, para testar sem banco. */
export function deltasDuplas(ps: { rating: number; games: number }[], winner: number | null): number[] {
  const times = [media(ps[0].rating, ps[1].rating), media(ps[2].rating, ps[3].rating)];
  return ps.map((p, seat) => {
    const t = seat < 2 ? 0 : 1;
    return deltaRating(times[t], p.games, times[1 - t], winner === null ? 0.5 : winner === t ? 1 : 0);
  });
}

/** Aplica uma partida da fila de duplas. Idempotente pela partida (a linha em `duplas_matches`). */
export async function applyDuplasMatch(db: D1Database, m: DuplasMatchInput): Promise<{ applied: boolean; deltas: number[] }> {
  if (m.players.length !== 4) return { applied: false, deltas: [] };
  const ps = await Promise.all(m.players.map((id) => duplasPlayer(db, id)));
  const deltas = deltasDuplas(ps, m.winner);
  const stmts = [
    db
      .prepare('INSERT INTO duplas_matches (match_id, p0, p1, p2, p3, winner, d0, d1, d2, d3, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(m.matchId, ...m.players, m.winner, ...deltas, m.now),
  ];
  ps.forEach((p, seat) => {
    const o = m.winner === null ? 'draw' : m.winner === (seat < 2 ? 0 : 1) ? 'win' : 'loss';
    stmts.push(
      db
        .prepare(
          `INSERT INTO duplas_players (player_id, rating, games, wins, losses, draws, updated_at) VALUES (?, ?, 1, ?, ?, ?, ?)
           ON CONFLICT(player_id) DO UPDATE SET rating = rating + ?, games = games + 1, wins = wins + excluded.wins,
             losses = losses + excluded.losses, draws = draws + excluded.draws, updated_at = excluded.updated_at`,
        )
        .bind(p.playerId, RATING_INICIAL + deltas[seat], o === 'win' ? 1 : 0, o === 'loss' ? 1 : 0, o === 'draw' ? 1 : 0, m.now, deltas[seat]),
    );
    for (const item of m.items) {
      stmts.push(
        db.prepare('INSERT INTO ranked_seen (player_id, item, seen_at) VALUES (?, ?, ?) ON CONFLICT(player_id, item) DO UPDATE SET seen_at = excluded.seen_at').bind(p.playerId, item, m.now),
      );
    }
  });
  try {
    await db.batch(stmts);
  } catch (e) {
    if (isUniqueViolation(e)) return { applied: false, deltas: [0, 0, 0, 0] };
    throw e;
  }
  return { applied: true, deltas };
}

export interface DuplasTopRow {
  nickname: string;
  avatar: string | null;
  rating: number;
  games: number;
  wins: number;
}

/** Os melhores da fila de duplas por rating (só quem já jogou o mínimo de partidas). */
export async function duplasTop(db: D1Database, limit = 50): Promise<DuplasTopRow[]> {
  const rows = await db
    .prepare(
      `SELECT p.nickname, ${avatarSql('d.player_id')} AS avatar, d.rating, d.games, d.wins
         FROM duplas_players d JOIN players p ON p.id = d.player_id
        WHERE d.games >= ? ORDER BY d.rating DESC, d.wins DESC, p.nickname LIMIT ?`,
    )
    .bind(MIN_PARTIDAS_RANKING_DUPLAS, limit)
    .all<DuplasTopRow>();
  return rows.results;
}

/** Posição do jogador no ranking de duplas (1 = primeiro), ou null se ainda não jogou o mínimo. */
export async function duplasRank(db: D1Database, p: DuplasPlayer): Promise<number | null> {
  if (p.games < MIN_PARTIDAS_RANKING_DUPLAS) return null;
  const r = await db.prepare('SELECT COUNT(*) AS n FROM duplas_players WHERE games >= ? AND rating > ?').bind(MIN_PARTIDAS_RANKING_DUPLAS, p.rating).first<{ n: number }>();
  return Number(r?.n ?? 0) + 1;
}

export interface DuplasLastMatch {
  at: number;
  outcome: 'win' | 'loss' | 'draw';
  delta: number;
  partner: string;
  opponents: string[];
}

/** As últimas partidas do jogador na fila de duplas, da mais nova para a mais antiga. */
export async function duplasHistory(db: D1Database, playerId: string, limit = 10): Promise<DuplasLastMatch[]> {
  const rows = await db
    .prepare(
      `SELECT m.p0, m.p1, m.p2, m.p3, m.winner, m.d0, m.d1, m.d2, m.d3, m.created_at AS at,
              a.nickname AS n0, b.nickname AS n1, c.nickname AS n2, d.nickname AS n3
         FROM duplas_matches m
         JOIN players a ON a.id = m.p0 JOIN players b ON b.id = m.p1 JOIN players c ON c.id = m.p2 JOIN players d ON d.id = m.p3
        WHERE ? IN (m.p0, m.p1, m.p2, m.p3) ORDER BY m.created_at DESC LIMIT ?`,
    )
    .bind(playerId, limit)
    .all<Record<string, string | number | null>>();
  return rows.results.map((r) => {
    const seat = [r.p0, r.p1, r.p2, r.p3].indexOf(playerId);
    const t = seat < 2 ? 0 : 1;
    const nomes = [r.n0, r.n1, r.n2, r.n3].map(String);
    return {
      at: Number(r.at),
      outcome: r.winner === null ? 'draw' : Number(r.winner) === t ? 'win' : 'loss',
      delta: Number(r[`d${seat}`]),
      partner: nomes[seat ^ 1],
      opponents: t === 0 ? nomes.slice(2) : nomes.slice(0, 2),
    };
  });
}
