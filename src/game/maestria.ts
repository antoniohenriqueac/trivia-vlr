/**
 * Maestria por mapa no competitivo (código puro, usado no site e no servidor).
 *
 * Cada foto que o competitivo sorteia é um "lugar". O jogador CRAVA um lugar quando faz
 * PONTOS_CRAVADO ou mais nele numa partida da fila (vale a melhor pontuação: uma vez cravado,
 * fica cravado). A maestria de um mapa é a parte dos lugares dele que já foram cravados.
 */
export const PONTOS_CRAVADO = 900;

export interface NivelMaestria {
  nome: string;
  /** A partir de quanto (0 a 1) dos lugares cravados. */
  de: number;
  classe: string;
}
/** Do mais alto para o mais baixo. */
export const NIVEIS_MAESTRIA: readonly NivelMaestria[] = [
  { nome: 'Mestre', de: 1, classe: 'mestre' },
  { nome: 'Especialista', de: 0.75, classe: 'especialista' },
  { nome: 'Conhecedor', de: 0.5, classe: 'conhecedor' },
  { nome: 'Explorador', de: 0.2, classe: 'explorador' },
  { nome: 'Turista', de: 0, classe: 'turista' },
];

/** Parte dos lugares cravados (0 a 1); mapa sem lugares = 0. */
export const fracaoMaestria = (cravados: number, lugares: number) => (lugares > 0 ? Math.min(1, Math.max(0, cravados / lugares)) : 0);

/** O nível de um mapa. Sem nenhuma rodada no mapa ainda, null. */
export function nivelMaestria(cravados: number, lugares: number, rodadas: number): NivelMaestria | null {
  if (rodadas <= 0) return null;
  const f = fracaoMaestria(cravados, lugares);
  return NIVEIS_MAESTRIA.find((n) => f >= n.de) ?? NIVEIS_MAESTRIA[NIVEIS_MAESTRIA.length - 1];
}
