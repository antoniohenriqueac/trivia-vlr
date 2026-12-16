/**
 * Rating e elo do competitivo (código puro, usado no site e no servidor).
 *
 * O rating é um Elo clássico: começa em RATING_INICIAL e muda a cada partida. O elo (liga e divisão)
 * sai direto do rating, por faixas: cada degrau da escada (Ferro I = 0 … Imortal III = 23, Radiante = 24)
 * tem um piso de rating.
 */

export const RATING_INICIAL = 1000;
/** Partidas de colocação (a "md3"): enquanto durarem, o jogador não tem liga. */
export const PARTIDAS_COLOCACAO = 3;
export const K_COLOCACAO = 40;
export const K_NORMAL = 24;
/** Diferença de rating em que o favorito tem ~91% de chance de vencer. */
export const ESCALA_ELO = 400;

/** Chance esperada de `a` vencer `b` (0..1). */
export const esperado = (a: number, b: number) => 1 / (1 + 10 ** ((b - a) / ESCALA_ELO));

export const fatorK = (partidasJogadas: number) => (partidasJogadas < PARTIDAS_COLOCACAO ? K_COLOCACAO : K_NORMAL);

/** Variação do rating de quem tinha `rating` e `partidas` jogadas. `resultado`: 1 vitória, 0,5 empate, 0 derrota. */
export function deltaRating(rating: number, partidas: number, ratingOponente: number, resultado: 0 | 0.5 | 1): number {
  return Math.round(fatorK(partidas) * (resultado - esperado(rating, ratingOponente)));
}

/**
 * Piso de rating de cada degrau (índice = degrau). O Ferro I não tem piso; as faixas têm 30 de largura
 * até o Ouro, 35 na Platina e no Diamante e 40 no Ascendente e no Imortal. A migração 0040 repete estes números.
 */
export const PISOS: readonly number[] = [
  0, 850, 880, // Ferro
  910, 940, 970, // Bronze
  1000, 1030, 1060, // Prata
  1090, 1120, 1150, // Ouro
  1180, 1215, 1250, // Platina
  1285, 1320, 1355, // Diamante
  1390, 1430, 1470, // Ascendente
  1510, 1550, 1590, // Imortal
  1630, // Radiante
];
export const DEGRAU_TOPO = PISOS.length - 1;
/** Para cair de degrau o rating precisa ficar este tanto ABAIXO do piso (uma derrota na beirada não derruba). */
export const MARGEM_QUEDA = 15;

/** O degrau de um rating, só pelas faixas. */
export const degrauDoRating = (rating: number): number => PISOS.reduce((d, piso, i) => (i > 0 && rating >= piso ? i : d), 0);

/** O degrau depois de uma partida: sobe assim que o rating alcança o piso de cima; só cai passando da margem. */
export function degrauDepois(atual: number, rating: number): number {
  const alvo = degrauDoRating(rating);
  if (alvo >= atual) return alvo;
  return rating < PISOS[Math.min(DEGRAU_TOPO, Math.max(0, atual))] - MARGEM_QUEDA ? alvo : atual;
}

/** Liga (0 a 8) e divisão (1 a 3) de um degrau. O Radiante é um degrau só. */
export function ligaDoDegrau(d: number): { league: number; division: number } {
  const x = Math.min(DEGRAU_TOPO, Math.max(0, d));
  return x >= DEGRAU_TOPO ? { league: 8, division: 1 } : { league: Math.floor(x / 3), division: (x % 3) + 1 };
}

/** Quanto falta para o degrau de cima: o piso dele e o caminho andado dentro da faixa atual (0 a 1). null no topo. */
export function proximoDegrau(degrau: number, rating: number): { degrau: number; piso: number; falta: number; progresso: number } | null {
  if (degrau < 0 || degrau >= DEGRAU_TOPO) return null;
  const piso = PISOS[degrau + 1];
  // O Ferro I não tem piso: a barra conta os últimos 30 pontos até o Ferro II.
  const base = degrau === 0 ? piso - 30 : PISOS[degrau];
  return { degrau: degrau + 1, piso, falta: Math.max(0, piso - rating), progresso: Math.min(1, Math.max(0, (rating - base) / (piso - base))) };
}
