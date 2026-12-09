import type { D1Database } from '@cloudflare/workers-types';

/**
 * Detalhes das fotos do modo Mapas (#/detalhes, só o dono do site): um ponto na foto e o lugar
 * dele no minimapa. A ideia é o recorte com zoom ficar em volta do detalhe e o jogo pontuar o
 * lugar do DETALHE (o que o jogador vê), não o da câmera. Por enquanto é só a ferramenta de
 * marcação: nada do jogo lê esta tabela.
 *
 * Fica no D1 como histórico (map_details_log); vale a última linha de cada foto + slot.
 */
/** Teto de detalhes por foto (na prática, livre: é só uma trava contra lixo). */
export const SLOTS_DETALHE = 500;
export type EstadoDetalhe = 'ok' | 'sem' | 'descartada' | 'apagada';
export const isEstadoDetalhe = (s: unknown): s is EstadoDetalhe => s === 'ok' || s === 'sem' || s === 'descartada' || s === 'apagada';

export interface Detalhe {
  slot: number;
  estado: Exclude<EstadoDetalhe, 'apagada'>;
  /** Ponto na foto (0..1), só com estado 'ok'. */
  fx: number | null;
  fy: number | null;
  /** Lugar no minimapa (0..1), só com estado 'ok'. */
  x: number | null;
  y: number | null;
}

interface Linha {
  foto_id: string;
  slot: number;
  estado: string;
  fx: number | null;
  fy: number | null;
  x: number | null;
  y: number | null;
  at: number;
}

/** A última marcação de cada foto + slot (as apagadas somem), por foto e em ordem de slot. */
export function ultimosDetalhes(linhas: Linha[]): Map<string, Detalhe[]> {
  const ult = new Map<string, Linha>();
  for (const l of linhas) {
    const k = `${l.foto_id}|${l.slot}`;
    const prev = ult.get(k);
    if (!prev || l.at >= prev.at) ult.set(k, l);
  }
  const out = new Map<string, Detalhe[]>();
  for (const l of ult.values()) {
    if (l.estado !== 'ok' && l.estado !== 'sem' && l.estado !== 'descartada') continue;
    const lista = out.get(l.foto_id) ?? [];
    lista.push({ slot: l.slot, estado: l.estado, fx: l.fx, fy: l.fy, x: l.x, y: l.y });
    out.set(l.foto_id, lista);
  }
  for (const lista of out.values()) lista.sort((a, b) => a.slot - b.slot);
  return out;
}

/** Lê o histórico inteiro (só o dono usa: sem cache). Sem a tabela (migração pendente) = vazio. */
export async function lerDetalhes(db: D1Database | null | undefined): Promise<Map<string, Detalhe[]>> {
  if (!db) return new Map();
  try {
    const rows = await db.prepare('SELECT foto_id, slot, estado, fx, fy, x, y, at FROM map_details_log ORDER BY at').all<Linha>();
    return ultimosDetalhes(rows.results);
  } catch {
    return new Map();
  }
}

export interface MarcacaoDetalhe {
  estado: EstadoDetalhe;
  fx?: number;
  fy?: number;
  x?: number;
  y?: number;
}

/** Grava uma marcação (estado 'ok' leva os quatro números; os outros estados, nenhum). */
export async function marcarDetalhe(db: D1Database, fotoId: string, slot: number, m: MarcacaoDetalhe, agora: number) {
  const ok = m.estado === 'ok';
  await db
    .prepare('INSERT OR REPLACE INTO map_details_log (foto_id, slot, estado, fx, fy, x, y, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(fotoId, slot, m.estado, ok ? m.fx! : null, ok ? m.fy! : null, ok ? m.x! : null, ok ? m.y! : null, agora)
    .run();
}
