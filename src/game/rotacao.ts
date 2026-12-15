import { addDays, hashString } from './daily';

/**
 * Rotação de mapas do competitivo (código puro, usado no site e no servidor).
 *
 * Toda semana (segunda a domingo, Brasília) o competitivo sorteia fotos só de MAPAS_NA_ROTACAO
 * mapas. Na virada saem TROCAS_POR_SEMANA e entram outros tantos. Os mapas ficam numa roda de
 * ordem fixa (a mesma para sempre, tirada do id) e a semana pega uma janela dela, que anda
 * TROCAS_POR_SEMANA casas por semana: dá para saber hoje o que entra e o que sai na próxima
 * virada, e nenhum mapa fica esquecido (cada um passa o mesmo número de semanas dentro).
 *
 * Vale só nas partidas da fila (1x1 e duplas). Salas entre amigos, o solo, a diária e o desafio
 * semanal continuam com todos os mapas.
 */
export const MAPAS_NA_ROTACAO = 7;
export const TROCAS_POR_SEMANA = 2;
/** A primeira semana com rotação (uma segunda-feira). Antes dela, todos os mapas. */
export const ROTACAO_INICIO = '2026-12-21';

/** A roda: os mapas numa ordem fixa, que não depende da ordem em que chegam. */
export function rodaDeMapas(ids: readonly string[]): string[] {
  return [...new Set(ids)].sort((a, b) => hashString(`rotacao|${a}`) - hashString(`rotacao|${b}`) || a.localeCompare(b));
}

/** Quantas semanas depois da primeira (negativo = a rotação ainda não começou). */
const indiceDaSemana = (semana: string) => Math.round((Date.parse(`${semana}T00:00:00Z`) - Date.parse(`${ROTACAO_INICIO}T00:00:00Z`)) / (7 * 86_400_000));

/**
 * Os mapas da semana (`semana` = a segunda-feira), na ordem de `ids`. null = sem rotação: a semana
 * é anterior à primeira, ou há mapas de menos para rodar.
 */
export function rotacaoDaSemana(semana: string, ids: readonly string[]): string[] | null {
  const roda = rodaDeMapas(ids);
  const n = indiceDaSemana(semana);
  if (n < 0 || !Number.isFinite(n) || roda.length <= MAPAS_NA_ROTACAO) return null;
  const inicio = (n * TROCAS_POR_SEMANA) % roda.length;
  const dentro = new Set(Array.from({ length: MAPAS_NA_ROTACAO }, (_, i) => roda[(inicio + i) % roda.length]));
  return ids.filter((id) => dentro.has(id));
}

export interface TrocaDeMapas {
  /** Os mapas da semana seguinte (null = ainda sem rotação). */
  mapas: string[] | null;
  /** O que entra e o que sai na virada, em relação a `semana`. */
  entram: string[];
  saem: string[];
}

/** O que muda na virada de `semana` para a seguinte. Sem rotação em `semana`, tudo o que não entra "sai". */
export function proximaTroca(semana: string, ids: readonly string[]): TrocaDeMapas {
  const agora = rotacaoDaSemana(semana, ids) ?? [...ids];
  const mapas = rotacaoDaSemana(addDays(semana, 7), ids);
  if (!mapas) return { mapas: null, entram: [], saem: [] };
  return { mapas, entram: mapas.filter((id) => !agora.includes(id)), saem: agora.filter((id) => !mapas.includes(id)) };
}
