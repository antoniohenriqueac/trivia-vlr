import type { D1Database, D1PreparedStatement } from '@cloudflare/workers-types';
import type { PalpiteRede } from '../../../src/game/mapas';
import { PONTOS_CRAVADO } from '../../../src/game/maestria';
import { dadosMapas } from '../core/mapas';
import { localDoItem, type DueloItem } from '../live/modes/duelo';

/**
 * Maestria por mapa (tabela map_mastery): o que o jogador já fez em cada mapa nas partidas da
 * fila do competitivo (1x1). Cada LUGAR (um detalhe de uma foto; a foto inteira, na rodada sem
 * detalhe) tem a melhor pontuação dele; com PONTOS_CRAVADO (a pontuação máxima), o lugar está
 * "cravado". A maestria de um mapa é quantos lugares ele já cravou: uma conta que só sobe. O site
 * não recebe quantos lugares existem (não entrega o tamanho do acervo).
 */

/** Uma rodada de foto da partida, para a maestria dos dois jogadores. */
export interface RodadaMaestria {
  mapa: string;
  /** A chave do lugar: a foto e, na rodada de detalhe, onde o detalhe fica nela. */
  lugar: string;
  pontos: [number, number];
  /** Quem palpitou (rodada sem palpite não conta para aquele jogador). */
  jogou: [boolean, boolean];
  /** Assento que venceu a rodada; null = empate. */
  vencedor: 0 | 1 | null;
}

interface ResumoDuelo {
  itens?: DueloItem[];
  rodadas?: { palpites?: PalpiteRede[]; pontos?: number[]; alvo?: number | null }[];
}

/** Só ids que cabem num caminho JSON entre aspas sem escapar nada. */
const RE_ID = /^[A-Za-z0-9_-]{1,80}$/;

/**
 * A chave do lugar de um item: `foto` ou `foto:fx:fy` (o detalhe, em milésimos da foto). Dois
 * detalhes da mesma foto são lugares diferentes; o mesmo detalhe dá sempre a mesma chave.
 */
export function chaveDoLugar(item: Pick<DueloItem, 'id' | 'det'>): string {
  const mil = (v: number) => Math.max(0, Math.min(1000, Math.round(v * 1000)));
  return item.det ? `${item.id}:${mil(item.det.fx)}:${mil(item.det.fy)}` : item.id;
}

/** As rodadas de foto de uma partida 1x1 acabada (o resumo gravado em `results.data.game`). */
export function rodadasDeMaestria(resumo: unknown): RodadaMaestria[] {
  const g = (resumo ?? {}) as ResumoDuelo;
  return (g.rodadas ?? []).flatMap((rd, i) => {
    const item = g.itens?.[i];
    if (!item || item.tipo !== 'foto' || !RE_ID.test(item.id)) return [];
    const local = localDoItem(item);
    if (!local) return [];
    const pts = (s: number) => Math.max(0, Math.min(1000, Math.round(Number(rd.pontos?.[s]) || 0)));
    const jogou = (s: number) => Array.isArray(rd.palpites?.[s]);
    return [{ mapa: local.mapa, lugar: chaveDoLugar(item), pontos: [pts(0), pts(1)], jogou: [jogou(0), jogou(1)], vencedor: rd.alvo === 0 ? 1 : rd.alvo === 1 ? 0 : null }];
  });
}

/** As gravações da maestria de um assento, para entrar no lote da partida. */
export function stmtsMaestria(db: D1Database, playerId: string, seat: 0 | 1, rodadas: RodadaMaestria[], now: number): D1PreparedStatement[] {
  return rodadas
    .filter((r) => r.jogou[seat])
    .map((r) => {
      const caminho = `$."${r.lugar}"`;
      return db
        .prepare(
          `INSERT INTO map_mastery (player_id, mapa, rounds, points, wins, lugares, updated_at) VALUES (?, ?, 1, ?, ?, json_object(?, ?), ?)
           ON CONFLICT(player_id, mapa) DO UPDATE SET rounds = rounds + 1, points = points + excluded.points, wins = wins + excluded.wins,
             lugares = json_set(lugares, ?, MAX(COALESCE(json_extract(lugares, ?), 0), ?)), updated_at = excluded.updated_at`,
        )
        .bind(playerId, r.mapa, r.pontos[seat], r.vencedor === seat ? 1 : 0, r.lugar, r.pontos[seat], now, caminho, caminho, r.pontos[seat]);
    });
}

interface LinhaMaestria {
  mapa: string;
  rounds: number;
  points: number;
  wins: number;
  lugares: string;
}

/** As linhas de maestria de um jogador (até uma por mapa). Sem a tabela (migração pendente) = nenhuma. */
export async function lerMaestria(db: D1Database, playerId: string): Promise<LinhaMaestria[]> {
  try {
    return (await db.prepare('SELECT mapa, rounds, points, wins, lugares FROM map_mastery WHERE player_id = ?').bind(playerId).all<LinhaMaestria>()).results;
  } catch {
    return [];
  }
}

export interface MaestriaMapa {
  id: string;
  name: string;
  /** Lugares do mapa que o jogador já cravou. */
  mastered: number;
  rounds: number;
  /** Média de pontos por rodada no mapa (0 a 1000); null sem rodadas. */
  average: number | null;
  wins: number;
}

/** A maestria como o site mostra: um bloco por mapa (todos, mesmo sem rodadas) e o total. */
export function maestriaJson(linhas: LinhaMaestria[]) {
  const porMapa = new Map(linhas.map((l) => [l.mapa, l]));
  const maps: MaestriaMapa[] = dadosMapas.mapas.map((m) => {
    const l = porMapa.get(m.id);
    let melhores: Record<string, unknown> = {};
    try {
      melhores = l ? (JSON.parse(l.lugares) as Record<string, unknown>) : {};
    } catch {
      /* linha estragada: conta só os números */
    }
    return {
      id: m.id,
      name: m.nome,
      mastered: Object.values(melhores).filter((p) => Number(p) >= PONTOS_CRAVADO).length,
      rounds: l?.rounds ?? 0,
      average: l?.rounds ? Math.round(l.points / l.rounds) : null,
      wins: l?.wins ?? 0,
    };
  });
  const soma = (k: 'mastered' | 'rounds') => maps.reduce((s, m) => s + m[k], 0);
  return { threshold: PONTOS_CRAVADO, mastered: soma('mastered'), rounds: soma('rounds'), maps };
}
