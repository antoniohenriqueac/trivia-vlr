import type { D1Database } from '@cloudflare/workers-types';

/**
 * Reporte de lugar errado: na revelação de uma rodada de detalhe, o jogador diz onde acha que fica o ponto
 * vermelho no mapa. Uma vez por jogador e detalhe (foto + ponto na foto). O dono vê os reportes abertos de
 * cada foto no admin Detalhes, com os pontos marcados pelos jogadores, e resolve (corrigindo ou não).
 */

export const MAX_NOTA_REPORTE = 200;

export interface NovoReporte {
  fotoId: string;
  fx: number;
  fy: number;
  certoX: number;
  certoY: number;
  x: number;
  y: number;
  note: string | null;
}

/** Grava o reporte. `repetido`: esse jogador já reportou esse detalhe. */
export async function reportarLugar(db: D1Database, playerId: string, r: NovoReporte, agora: number): Promise<'ok' | 'repetido'> {
  const row = await db
    .prepare(
      `INSERT INTO map_place_reports (foto_id, fx, fy, certo_x, certo_y, x, y, note, player_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (player_id, foto_id, fx, fy) DO NOTHING RETURNING id`,
    )
    .bind(r.fotoId, r.fx, r.fy, r.certoX, r.certoY, r.x, r.y, r.note, playerId, agora)
    .first<{ id: number }>();
  return row ? 'ok' : 'repetido';
}

/** Um reporte aberto, como o admin vê. */
export interface ReporteAberto {
  id: number;
  fx: number;
  fy: number;
  certo: { x: number; y: number };
  p: { x: number; y: number };
  nick: string;
  note: string | null;
  at: number;
}

/** Os reportes ainda não resolvidos, por foto (sem a tabela, migração pendente: nenhum). */
export async function reportesAbertos(db: D1Database | null | undefined): Promise<Map<string, ReporteAberto[]>> {
  const out = new Map<string, ReporteAberto[]>();
  if (!db) return out;
  try {
    const { results } = await db
      .prepare(
        `SELECT r.id, r.foto_id, r.fx, r.fy, r.certo_x, r.certo_y, r.x, r.y, r.note, r.created_at, p.nickname
         FROM map_place_reports r JOIN players p ON p.id = r.player_id
         WHERE r.resolved_at IS NULL ORDER BY r.created_at`,
      )
      .all<{ id: number; foto_id: string; fx: number; fy: number; certo_x: number; certo_y: number; x: number; y: number; note: string | null; created_at: number; nickname: string }>();
    for (const r of results) {
      const lista = out.get(r.foto_id) ?? [];
      lista.push({ id: r.id, fx: r.fx, fy: r.fy, certo: { x: r.certo_x, y: r.certo_y }, p: { x: r.x, y: r.y }, nick: r.nickname, note: r.note, at: r.created_at });
      out.set(r.foto_id, lista);
    }
  } catch {
    /* sem a tabela */
  }
  return out;
}

/** O dono resolveu os reportes abertos de uma foto (corrigiu o detalhe ou viu que estava certo). */
export async function resolverReportes(db: D1Database, fotoId: string, agora: number): Promise<number> {
  const r = await db.prepare('UPDATE map_place_reports SET resolved_at = ? WHERE foto_id = ? AND resolved_at IS NULL').bind(agora, fotoId).run();
  return r.meta.changes ?? 0;
}
