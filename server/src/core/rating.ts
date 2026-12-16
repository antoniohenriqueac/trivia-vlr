/**
 * Rating do ranked (código puro): Elo clássico. Serve para a fila achar adversários parecidos e
 * decide o elo de cada jogador, por faixas. As contas ficam em `src/game/elo.ts` (o site mostra as mesmas).
 */
export {
  RATING_INICIAL,
  PARTIDAS_COLOCACAO,
  K_COLOCACAO,
  K_NORMAL,
  PISOS,
  MARGEM_QUEDA,
  esperado,
  fatorK,
  deltaRating,
  degrauDoRating,
  degrauDepois,
} from '../../../src/game/elo';
