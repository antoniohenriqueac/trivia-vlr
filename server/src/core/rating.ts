/**
 * Rating do ranked (código puro): Elo clássico. É interno — serve para a fila achar
 * adversários parecidos e para decidir a liga inicial depois das partidas de colocação.
 */

export const RATING_INICIAL = 1000;
/** Partidas de colocação (a "md10"): enquanto durarem, o jogador não tem liga. */
export const PARTIDAS_COLOCACAO = 10;
export const K_COLOCACAO = 40;
export const K_NORMAL = 24;

/** Chance esperada de `a` vencer `b` (0..1). */
export const esperado = (a: number, b: number) => 1 / (1 + 10 ** ((b - a) / 400));

export const fatorK = (partidasJogadas: number) => (partidasJogadas < PARTIDAS_COLOCACAO ? K_COLOCACAO : K_NORMAL);

/** Variação do rating de quem tinha `rating` e `partidas` jogadas. `resultado`: 1 vitória, 0,5 empate, 0 derrota. */
export function deltaRating(rating: number, partidas: number, ratingOponente: number, resultado: 0 | 0.5 | 1): number {
  return Math.round(fatorK(partidas) * (resultado - esperado(rating, ratingOponente)));
}

/** Liga inicial (0 = Ferro … 4 = Platina, o teto da colocação) pelo rating ao fim da md10. */
export const LIMITES_COLOCACAO = [900, 1000, 1100, 1200];
export const ligaDaColocacao = (rating: number) => LIMITES_COLOCACAO.filter((lim) => rating >= lim).length;
