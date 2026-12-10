/**
 * Rating do ranked (código puro): Elo clássico. É interno — serve para a fila achar
 * adversários parecidos e para decidir a liga inicial depois das partidas de colocação.
 */

export const RATING_INICIAL = 1000;
/** Partidas de colocação (a "md3"): enquanto durarem, o jogador não tem liga. */
export const PARTIDAS_COLOCACAO = 3;
export const K_COLOCACAO = 40;
export const K_NORMAL = 24;

/** Chance esperada de `a` vencer `b` (0..1). */
export const esperado = (a: number, b: number) => 1 / (1 + 10 ** ((b - a) / 400));

export const fatorK = (partidasJogadas: number) => (partidasJogadas < PARTIDAS_COLOCACAO ? K_COLOCACAO : K_NORMAL);

/** Variação do rating de quem tinha `rating` e `partidas` jogadas. `resultado`: 1 vitória, 0,5 empate, 0 derrota. */
export function deltaRating(rating: number, partidas: number, ratingOponente: number, resultado: 0 | 0.5 | 1): number {
  return Math.round(fatorK(partidas) * (resultado - esperado(rating, ratingOponente)));
}

/**
 * Liga inicial (0 = Ferro … 3 = Ouro, o teto da colocação) pelo rating ao fim da md3. Contra adversários
 * do mesmo nível, 3 vitórias levam a ~1057 (Ouro), 2 a ~1020 (Prata), 1 a ~980 (Bronze) e nenhuma a ~943 (Ferro);
 * por ser pelo rating, vencer gente mais forte pesa mais.
 */
export const LIMITES_COLOCACAO = [960, 1000, 1040];
export const ligaDaColocacao = (rating: number) => LIMITES_COLOCACAO.filter((lim) => rating >= lim).length;
