import type { D1Database } from '@cloudflare/workers-types';

/**
 * Registro das ações do dono sobre as contas: quem fez, o quê, com quem, quando e o detalhe
 * (prazo, apelido novo, resultado do julgamento). Só acrescenta linhas.
 */

export interface AcaoRegistrada {
  adminId: string;
  action: string;
  targetId?: string | null;
  targetNick?: string | null;
  detail?: string | null;
  now: number;
}

/** Grava a ação. Uma falha aqui não desfaz a ação (ela já aconteceu): só fica sem a linha. */
export async function registrarAcao(db: D1Database, a: AcaoRegistrada): Promise<void> {
  try {
    await db
      .prepare('INSERT INTO admin_log (at, admin_id, action, target_id, target_nick, detail) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(a.now, a.adminId, a.action, a.targetId ?? null, a.targetNick ?? null, a.detail?.slice(0, 200) ?? null)
      .run();
  } catch (e) {
    console.error('falha ao registrar ação do dono', e);
  }
}

export interface LinhaRegistro {
  at: number;
  /** Quem fez (apelido de agora). */
  admin: string;
  action: string;
  /** A conta afetada: o apelido de agora e o que ela tinha na hora. */
  target: string | null;
  targetThen: string | null;
  detail: string | null;
}

/** As últimas ações, da mais nova para a mais antiga; com `targetId`, só as feitas sobre essa conta. */
export async function ultimasAcoes(db: D1Database, o: { targetId?: string; limit?: number } = {}): Promise<LinhaRegistro[]> {
  const r = await db
    .prepare(
      `SELECT l.at AS at, a.nickname AS admin, l.action AS action, t.nickname AS target, l.target_nick AS targetThen, l.detail AS detail
       FROM admin_log l JOIN players a ON a.id = l.admin_id LEFT JOIN players t ON t.id = l.target_id
       WHERE (?1 IS NULL OR l.target_id = ?1) ORDER BY l.id DESC LIMIT ?2`,
    )
    .bind(o.targetId ?? null, o.limit ?? 50)
    .all<LinhaRegistro>();
  return (r.results ?? []).map((x) => ({ at: Number(x.at), admin: x.admin, action: x.action, target: x.target ?? null, targetThen: x.targetThen ?? null, detail: x.detail ?? null }));
}

/** "7 dias", "1 dia" ou "para sempre" (0). */
export const prazoTexto = (dias: number) => (dias === 0 ? 'para sempre' : `${dias} dia${dias === 1 ? '' : 's'}`);
