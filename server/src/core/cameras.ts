import type { D1Database } from '@cloudflare/workers-types';
import type { Ponto } from '../../../src/game/mapas';
import { anexarAoSnapshot, estadoSnapshot, gravarSnapshot, lerSnapshot } from './snapshot';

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
/** Versão do retrato que está na memória (null = veio do log, ou nada ainda). */
let versaoCarregada: number | null = null;
/** O histórico muda pouco (só o dono marca): confere no máximo a cada 2 min. */
export const CAMERAS_TTL_MS = 2 * 60_000;

/** Uma marcação no retrato: [foto, x, y, at]. */
type LinhaSnap = [string, number | null, number | null, number];
const doSnap = (l: LinhaSnap): MarcacaoCamera => ({ fotoId: l[0], x: l[1], y: l[2], at: l[3] });
const paraSnap = (m: MarcacaoCamera): LinhaSnap => [m.fotoId, m.x, m.y, m.at];

/** O histórico já carregado (vazio até a primeira sincronização). */
export const historicoCameras = () => historico;

/** O log inteiro (só quando o retrato não existe ou ficou para trás). */
async function lerLog(db: D1Database): Promise<MarcacaoCamera[]> {
  const rows = await db
    .prepare('SELECT foto_id, x, y, at FROM map_cameras_log ORDER BY at')
    .all<{ foto_id: string; x: number | null; y: number | null; at: number }>();
  return rows.results.map((r) => ({ fotoId: r.foto_id, x: r.x, y: r.y, at: r.at }));
}

/**
 * Confere o histórico no D1 se o cache venceu. Lê o retrato (1 linha; e só baixa de novo se a
 * versão mudou); sem retrato, ou com o retrato atrasado, relê o log e regrava o retrato.
 * Falha no D1 = segue com o que tinha.
 */
export async function sincronizarCameras(db: D1Database | null | undefined, agora: number, forcar = false): Promise<void> {
  if (!db || (!forcar && agora - carregadoEm < CAMERAS_TTL_MS)) return;
  try {
    const e = await estadoSnapshot(db, 'cameras');
    if (e.emDia) {
      if (e.versao !== versaoCarregada) {
        const snap = await lerSnapshot<LinhaSnap[]>(db, 'cameras');
        if (!snap) throw new Error('retrato sumiu');
        historico = snap.dados.map(doSnap);
        versaoCarregada = snap.versao;
      }
      carregadoEm = agora;
      return;
    }
    historico = await lerLog(db);
    versaoCarregada = await gravarSnapshot(db, 'cameras', historico.map(paraSnap), historico.reduce((m, x) => Math.max(m, x.at), 0));
    carregadoEm = agora;
    return;
  } catch {
    /* sem a tabela do retrato (migração pendente): lê o log, como antes */
  }
  try {
    historico = await lerLog(db);
    versaoCarregada = null;
    carregadoEm = agora;
  } catch {
    /* sem a tabela (migração pendente) ou D1 fora: fica com o último histórico */
  }
}

/** Para testes: esquece o cache. */
export function zerarCacheCameras(marcacoes: MarcacaoCamera[] = []) {
  historico = marcacoes;
  carregadoEm = marcacoes.length ? Infinity : -Infinity;
  versaoCarregada = null;
}

/** Grava uma marcação (x/y null = apagar). */
export async function marcarCamera(db: D1Database, fotoId: string, p: Ponto | null, agora: number) {
  await db
    .prepare('INSERT OR REPLACE INTO map_cameras_log (foto_id, x, y, at) VALUES (?, ?, ?, ?)')
    .bind(fotoId, p ? p.x : null, p ? p.y : null, agora)
    .run();
  const nova: LinhaSnap = [fotoId, p ? p.x : null, p ? p.y : null, agora];
  await anexarAoSnapshot<LinhaSnap[]>(db, 'cameras', agora, (linhas) => {
    // Mesma foto no mesmo milissegundo: a linha do log foi trocada; troca aqui também.
    const i = linhas.findIndex((l) => l[0] === fotoId && l[3] === agora);
    if (i >= 0) linhas[i] = nova;
    else linhas.push(nova);
  });
}
