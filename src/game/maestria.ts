/**
 * Maestria por mapa no competitivo (código puro, usado no site e no servidor).
 *
 * Cada DETALHE que o competitivo sorteia é um "lugar" (uma foto pode ter vários). O jogador CRAVA
 * um lugar quando faz a pontuação máxima nele (PONTOS_CRAVADO) numa partida da fila; uma vez
 * cravado, fica cravado. A maestria de um mapa é QUANTOS lugares dele já foram cravados: a conta
 * só sobe, sem total à vista (o tamanho do acervo não aparece para ninguém).
 */
export const PONTOS_CRAVADO = 1000;

export interface NivelMaestria {
  nome: string;
  /** A partir de quantos lugares cravados no mapa. */
  de: number;
  classe: string;
}
/** Do mais alto para o mais baixo. */
export const NIVEIS_MAESTRIA: readonly NivelMaestria[] = [
  { nome: 'Mestre', de: 50, classe: 'mestre' },
  { nome: 'Especialista', de: 25, classe: 'especialista' },
  { nome: 'Conhecedor', de: 10, classe: 'conhecedor' },
  { nome: 'Explorador', de: 3, classe: 'explorador' },
  { nome: 'Turista', de: 0, classe: 'turista' },
];

/** O nível de um mapa. Sem nenhuma rodada no mapa ainda, null. */
export function nivelMaestria(cravados: number, rodadas: number): NivelMaestria | null {
  if (rodadas <= 0) return null;
  return NIVEIS_MAESTRIA.find((n) => cravados >= n.de) ?? NIVEIS_MAESTRIA[NIVEIS_MAESTRIA.length - 1];
}

/** O nível seguinte ao dos `cravados` (null no último). */
export const proximoNivel = (cravados: number): NivelMaestria | null => [...NIVEIS_MAESTRIA].reverse().find((n) => n.de > cravados) ?? null;

/** Caminho andado do nível atual até o seguinte (0 a 1); no último nível, 1. */
export function progressoMaestria(cravados: number): number {
  const prox = proximoNivel(cravados);
  if (!prox) return 1;
  const base = NIVEIS_MAESTRIA.find((n) => cravados >= n.de)?.de ?? 0;
  return Math.min(1, Math.max(0, (cravados - base) / (prox.de - base)));
}
