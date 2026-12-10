/**
 * Denúncia e revisão do competitivo: quem jogou uma partida denuncia o adversário (uma vez por partida);
 * o dono do site revê a fila, com a partida inteira, e pode suspender o jogador da fila do ranked.
 */

export const MOTIVOS_DENUNCIA = ['trapaca', 'abandono', 'ofensa', 'outro'] as const;
export type MotivoDenuncia = (typeof MOTIVOS_DENUNCIA)[number];
export const isMotivoDenuncia = (s: unknown): s is MotivoDenuncia => typeof s === 'string' && (MOTIVOS_DENUNCIA as readonly string[]).includes(s);

export const STATUS_DENUNCIA = ['aberta', 'procedente', 'improcedente'] as const;
export type StatusDenuncia = (typeof STATUS_DENUNCIA)[number];
export const isStatusDenuncia = (s: unknown): s is StatusDenuncia => typeof s === 'string' && (STATUS_DENUNCIA as readonly string[]).includes(s);

export const MAX_NOTA_DENUNCIA = 300;
/** Dias de suspensão que o dono pode aplicar ao julgar uma denúncia procedente. */
export const DIAS_SUSPENSAO = [0, 1, 7, 30] as const;

/** Grava a denúncia do adversário de uma partida. `nao-jogou`: a partida não existe ou não é dele; `repetida`: já denunciou. */
export async function denunciar(db: D1Database, matchId: string, reporterId: string, reason: MotivoDenuncia, note: string | null, now: number): Promise<'ok' | 'nao-jogou' | 'repetida'> {
  const m = await db.prepare('SELECT player_a AS a, player_b AS b FROM ranked_matches WHERE match_id = ? AND (player_a = ? OR player_b = ?)').bind(matchId, reporterId, reporterId).first<{ a: string; b: string }>();
  if (!m) return 'nao-jogou';
  const r = await db
    .prepare('INSERT INTO ranked_reports (match_id, reporter_id, reported_id, reason, note, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (match_id, reporter_id) DO NOTHING RETURNING id')
    .bind(matchId, reporterId, m.a === reporterId ? m.b : m.a, reason, note, now)
    .first<{ id: number }>();
  return r ? 'ok' : 'repetida';
}

/** O jogador já denunciou esta partida? */
export async function jaDenunciou(db: D1Database, matchId: string, reporterId: string): Promise<boolean> {
  return !!(await db.prepare('SELECT 1 AS n FROM ranked_reports WHERE match_id = ? AND reporter_id = ?').bind(matchId, reporterId).first());
}

export interface DenunciaRow {
  id: number;
  matchId: string;
  reporterId: string;
  reporter: string;
  reportedId: string;
  reported: string;
  reason: MotivoDenuncia;
  note: string | null;
  at: number;
  status: StatusDenuncia;
  resolvedAt: number | null;
  /** Quantas denúncias o denunciado já recebeu (de quaisquer partidas) e quantas foram procedentes. */
  total: number;
  procedentes: number;
  suspendedUntil: number | null;
}

const COLS = `r.id AS id, r.match_id AS matchId, r.reporter_id AS reporterId, a.nickname AS reporter, r.reported_id AS reportedId, b.nickname AS reported,
  r.reason AS reason, r.note AS note, r.created_at AS at, r.status AS status, r.resolved_at AS resolvedAt,
  (SELECT COUNT(*) FROM ranked_reports x WHERE x.reported_id = r.reported_id) AS total,
  (SELECT COUNT(*) FROM ranked_reports x WHERE x.reported_id = r.reported_id AND x.status = 'procedente') AS procedentes,
  rp.suspended_until AS suspendedUntil`;
const FROM = `FROM ranked_reports r JOIN players a ON a.id = r.reporter_id JOIN players b ON b.id = r.reported_id LEFT JOIN ranked_players rp ON rp.player_id = r.reported_id`;

/** A fila de revisão: as abertas (mais antigas primeiro) ou as já julgadas (mais recentes primeiro). */
export async function listarDenuncias(db: D1Database, abertas: boolean, limit = 100): Promise<DenunciaRow[]> {
  const q = abertas ? `WHERE r.status = 'aberta' ORDER BY r.created_at ASC` : `WHERE r.status <> 'aberta' ORDER BY r.resolved_at DESC`;
  return (await db.prepare(`SELECT ${COLS} ${FROM} ${q} LIMIT ?`).bind(limit).all<DenunciaRow>()).results;
}

export async function denunciaPorId(db: D1Database, id: number): Promise<DenunciaRow | null> {
  return db.prepare(`SELECT ${COLS} ${FROM} WHERE r.id = ?`).bind(id).first<DenunciaRow>();
}

export async function contarAbertas(db: D1Database): Promise<number> {
  return (await db.prepare(`SELECT COUNT(*) AS n FROM ranked_reports WHERE status = 'aberta'`).first<{ n: number }>())?.n ?? 0;
}

/** Julga uma denúncia (ou a reabre, com 'aberta'). */
export async function julgarDenuncia(db: D1Database, id: number, status: StatusDenuncia, now: number): Promise<boolean> {
  return !!(await db.prepare('UPDATE ranked_reports SET status = ?, resolved_at = ? WHERE id = ? RETURNING id').bind(status, status === 'aberta' ? null : now, id).first());
}

/** Suspende o jogador da fila do competitivo até `until` (null tira a suspensão). */
export async function suspender(db: D1Database, playerId: string, until: number | null, now: number): Promise<void> {
  await db
    .prepare('INSERT INTO ranked_players (player_id, updated_at, suspended_until) VALUES (?, ?, ?) ON CONFLICT (player_id) DO UPDATE SET suspended_until = excluded.suspended_until')
    .bind(playerId, now, until)
    .run();
}

/** Até quando o jogador está suspenso (null = livre). */
export async function suspensoAte(db: D1Database, playerId: string, now: number): Promise<number | null> {
  const r = await db.prepare('SELECT suspended_until AS u FROM ranked_players WHERE player_id = ?').bind(playerId).first<{ u: number | null }>();
  return r?.u && r.u > now ? r.u : null;
}
