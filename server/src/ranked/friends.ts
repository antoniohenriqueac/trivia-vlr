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

/** Amizade aceita na hora (link de convite): cria o par ou aceita o pedido que já existia, de qualquer lado. */
export async function amizadeDireta(db: D1Database, de: string, para: string, now: number): Promise<void> {
  const [lo, hi] = par(de, para);
  await db
    .prepare(
      `INSERT INTO friendships (player_lo, player_hi, requested_by, status, created_at, accepted_at) VALUES (?, ?, ?, 'accepted', ?, ?)
       ON CONFLICT (player_lo, player_hi) DO UPDATE SET status = 'accepted', accepted_at = COALESCE(friendships.accepted_at, excluded.accepted_at)`,
    )
    .bind(lo, hi, de, now, now)
    .run();
}

// ------------------------------------------------------------------ link de convite

const LETRAS_CODIGO = 'abcdefghjkmnpqrstuvwxyz23456789';
export const CODIGO_RE = /^[a-z0-9]{10}$/;
const novoCodigo = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => LETRAS_CODIGO[b % LETRAS_CODIGO.length]).join('');

/** O código do link de convite do jogador (criado na primeira vez). */
export async function codigoDeConvite(db: D1Database, id: string): Promise<string> {
  for (let i = 0; i < 3; i++) {
    const r = await db.prepare('SELECT friend_code AS code FROM players WHERE id = ?').bind(id).first<{ code: string | null }>();
    if (r?.code) return r.code;
    // Só grava se ainda não havia código (duas abas ao mesmo tempo ficam com o mesmo).
    await db.prepare('UPDATE OR IGNORE players SET friend_code = ? WHERE id = ? AND friend_code IS NULL').bind(novoCodigo(), id).run();
  }
  throw new Error('não deu para criar o código de convite');
}

/** De quem é o código (null se não existe ou a conta foi juntada a outra). */
export async function donoDoCodigo(db: D1Database, code: string): Promise<{ id: string; nickname: string; avatar: string | null } | null> {
  if (!CODIGO_RE.test(code)) return null;
  return db
    .prepare(`SELECT p.id AS id, p.nickname AS nickname, ${avatarSql('p.id')} AS avatar FROM players p WHERE p.friend_code = ? AND p.nickname_key NOT LIKE '~%'`)
    .bind(code)
    .first<{ id: string; nickname: string; avatar: string | null }>();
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
  /** Mensagens do chat de amigos que ele mandou e o jogador ainda não abriu. */
  unread: number;
}

/** Todas as amizades do jogador (aceitas e pendentes), com a situação de cada amigo no competitivo. */
export async function amizadesDe(db: D1Database, id: string, week: string): Promise<AmigoRow[]> {
  const { results } = await db
    .prepare(
      `SELECT p.id AS playerId, p.nickname AS nickname, ${avatarSql('p.id')} AS avatar, r.league AS league, COALESCE(r.division, 1) AS division,
              COALESCE(r.rating, 1000) AS rating, COALESCE(r.games, 0) AS games, COALESCE(r.wins, 0) AS wins, COALESCE(e.points, 0) AS weekPoints,
              f.status AS status, f.requested_by AS requestedBy, pr.seen_at AS seenAt, pr.state AS state, pr.room AS room,
              COALESCE((SELECT u.count FROM dm_unread u WHERE u.player_id = ?1 AND u.from_id = p.id), 0) AS unread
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

/**
 * Bate a presença. Devolve true quando o que os amigos veem mudou: ele entrou no ar, trocou de estado
 * (online, fila, partida) ou de sala. Aí os amigos que estão no ar recebem um aviso na hora.
 */
export async function baterPresenca(db: D1Database, id: string, state: EstadoPresenca, now: number, room: string | null = null, ranked = false): Promise<boolean> {
  const antes = await db.prepare('SELECT seen_at AS seenAt, state, room FROM presence WHERE player_id = ?').bind(id).first<{ seenAt: number | null; state: string | null; room: string | null }>();
  await db
    .prepare(
      'INSERT INTO presence (player_id, seen_at, state, room, ranked) VALUES (?, ?, ?, ?, ?) ON CONFLICT (player_id) DO UPDATE SET seen_at = excluded.seen_at, state = excluded.state, room = excluded.room, ranked = excluded.ranked',
    )
    .bind(id, now, state, room, state === 'partida' && ranked ? 1 : 0)
    .run();
  const estavaNoAr = !!antes?.seenAt && now - antes.seenAt < PRESENCA_ONLINE_MS;
  return !estavaNoAr || antes!.state !== state || (antes!.room ?? null) !== room;
}

/** Sai do ar na hora (fechou o site ou saiu da conta). Devolve true se ele estava no ar. */
export async function sairDoAr(db: D1Database, id: string, now = Date.now()): Promise<boolean> {
  const r = await db.prepare('UPDATE presence SET seen_at = 0 WHERE player_id = ? AND seen_at > ?').bind(id, now - PRESENCA_ONLINE_MS).run();
  return (r.meta?.changes ?? 0) > 0;
}

/**
 * A conexão de avisos do jogador caiu em `caiu` (fechou o navegador sem avisar) e nada voltou: sai do ar,
 * a não ser que alguma aba tenha batido a presença depois disso. Devolve true se ele estava no ar.
 */
export async function caiuDoAr(db: D1Database, id: string, caiu: number, now: number): Promise<boolean> {
  const r = await db.prepare('UPDATE presence SET seen_at = 0 WHERE player_id = ? AND seen_at > ? AND seen_at <= ?').bind(id, now - PRESENCA_ONLINE_MS, caiu).run();
  return (r.meta?.changes ?? 0) > 0;
}

/** Os amigos aceitos do jogador que estão no ar agora (os que têm a lista aberta para ver a mudança). */
export async function amigosNoAr(db: D1Database, id: string, now: number): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT pr.player_id AS id FROM friendships f
       JOIN presence pr ON pr.player_id = CASE WHEN f.player_lo = ?1 THEN f.player_hi ELSE f.player_lo END
       WHERE (f.player_lo = ?1 OR f.player_hi = ?1) AND f.status = 'accepted' AND pr.seen_at > ?2`,
    )
    .bind(id, now - PRESENCA_ONLINE_MS)
    .all<{ id: string }>();
  return results.map((r) => r.id);
}

/**
 * Quantos jogadores estão com o site aberto agora, pelo que fazem (para os números do dono): `fila` = na fila do
 * competitivo; `competitivo` = em partida do competitivo; `partida` = em outra partida do 1x1 (não vale rating).
 */
export async function contarOnline(db: D1Database, now: number): Promise<{ total: number; online: number; fila: number; partida: number; competitivo: number }> {
  const { results } = await db
    .prepare('SELECT state, ranked, COUNT(*) AS n FROM presence WHERE seen_at > ? GROUP BY state, ranked')
    .bind(now - PRESENCA_ONLINE_MS)
    .all<{ state: string | null; ranked: number; n: number }>();
  const r = { total: 0, online: 0, fila: 0, partida: 0, competitivo: 0 };
  for (const x of results) {
    const e = x.state === 'fila' ? 'fila' : x.state === 'partida' ? (Number(x.ranked) ? 'competitivo' : 'partida') : 'online';
    r[e] += Number(x.n);
    r.total += Number(x.n);
  }
  return r;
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
