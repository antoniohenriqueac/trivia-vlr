/**
 * Números pessoais do competitivo (código puro): forma recente e sequências de vitórias,
 * tirados da lista de resultados do jogador, da partida mais antiga para a mais nova.
 */

export type Resultado = 'win' | 'loss' | 'draw';

/** Quantos resultados entram na tira de forma recente. */
export const TAMANHO_FORMA = 10;

/** Sequência de vitórias atual (até a última partida) e a melhor de todas. Empate e derrota quebram. */
export function sequencias(resultados: Resultado[]): { current: number; best: number } {
  let current = 0;
  let best = 0;
  for (const r of resultados) {
    current = r === 'win' ? current + 1 : 0;
    if (current > best) best = current;
  }
  return { current, best };
}

/** Os últimos resultados, do mais antigo para o mais novo. */
export const formaRecente = (resultados: Resultado[], n = TAMANHO_FORMA) => resultados.slice(-n);

/** Taxa de vitória 0–100 (inteiro). */
export const taxaVitoria = (wins: number, games: number) => (games ? Math.round((100 * wins) / games) : 0);
