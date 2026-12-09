import type { D1Database } from '@cloudflare/workers-types';
import type { Ponto } from '../../../src/game/mapas';

/**
 * Câmeras do modo Mapas (onde cada foto foi tirada), marcadas pelo dono do site em #/cameras.
 * Ficam no D1 como histórico (map_cameras_log). A posição que vale num dia é a última marcação
 * feita antes do dia começar: marcar hoje só muda o jogo a partir de amanhã, e a diária de hoje
 * (e quem já jogou) não muda no meio do dia.
 */
export interface MarcacaoCamera {
  fotoId: string;
  x: number | null;
  y: number | null;
  at: number;
}

/** Meia-noite de Brasília (UTC−3) do dia, em ms. */
export const inicioDoDiaBRT = (date: string) => Date.parse(`${date}T03:00:00Z`);

/** Câmeras que valem antes de `corte` (ms): a última marcação de cada foto; apagada = some. */
export function camerasAte(historico: MarcacaoCamera[], corte: number): Map<string, Ponto> {
  const ult = new Map<string, MarcacaoCamera>();
  for (const m of historico) {
    if (m.at >= corte) continue;
    const prev = ult.get(m.fotoId);
    if (!prev || m.at >= prev.at) ult.set(m.fotoId, m);
  }
  const out = new Map<string, Ponto>();
  for (const [id, m] of ult) if (m.x !== null && m.y !== null) out.set(id, { x: m.x, y: m.y });
  return out;
}

// ---------------------------------------------------------------- cache por isolate

let historico: MarcacaoCamera[] = [];
let carregadoEm = -Infinity;
/** O histórico muda pouco (só o dono marca): relê no máximo a cada 2 min. */
export const CAMERAS_TTL_MS = 2 * 60_000;

/** O histórico já carregado (vazio até a primeira sincronização). */
export const historicoCameras = () => historico;

/** Relê o histórico do D1 se o cache venceu. Falha no D1 = segue com o que tinha. */
export async function sincronizarCameras(db: D1Database | null | undefined, agora: number, forcar = false): Promise<void> {
  if (!db || (!forcar && agora - carregadoEm < CAMERAS_TTL_MS)) return;
  try {
    const rows = await db
      .prepare('SELECT foto_id, x, y, at FROM map_cameras_log ORDER BY at')
      .all<{ foto_id: string; x: number | null; y: number | null; at: number }>();
    historico = rows.results.map((r) => ({ fotoId: r.foto_id, x: r.x, y: r.y, at: r.at }));
    carregadoEm = agora;
  } catch {
    /* sem a tabela (migração pendente) ou D1 fora: fica com o último histórico */
  }
}

/** Para testes: esquece o cache. */
export function zerarCacheCameras() {
  historico = [];
  carregadoEm = -Infinity;
}

/** Grava uma marcação (x/y null = apagar). */
export async function marcarCamera(db: D1Database, fotoId: string, p: Ponto | null, agora: number) {
  await db
    .prepare('INSERT OR REPLACE INTO map_cameras_log (foto_id, x, y, at) VALUES (?, ?, ?, ?)')
    .bind(fotoId, p ? p.x : null, p ? p.y : null, agora)
    .run();
}
