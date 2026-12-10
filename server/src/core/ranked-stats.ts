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

/** Quantas partidas entram no gráfico do rating. */
export const TAMANHO_GRAFICO = 15;

/**
 * O rating depois de cada partida, a partir das variações (da mais antiga para a mais nova) e do
 * rating inicial. Devolve os últimos `n` pontos (com o ponto de partida deles na frente) e o pico.
 */
export function serieRating(deltas: number[], inicial: number, n = TAMANHO_GRAFICO): { series: number[]; peak: number } {
  const todos = [inicial];
  for (const d of deltas) todos.push(todos[todos.length - 1] + d);
  return { series: todos.slice(-(n + 1)), peak: Math.max(...todos) };
}

/** Taxa de vitória 0–100 (inteiro). */
export const taxaVitoria = (wins: number, games: number) => (games ? Math.round((100 * wins) / games) : 0);
