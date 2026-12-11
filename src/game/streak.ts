import { addDays } from './daily';

/**
 * Sequência de dias (o foguinho do topo): dias seguidos em que a pessoa terminou pelo menos um jogo
 * diário. `last` é o último dia jogado. A sequência continua viva se o último dia foi hoje ou ontem.
 */
export interface Sequencia {
  current: number;
  best: number;
  last: string | null;
}

/** `datas`: os dias jogados (AAAA-MM-DD), em qualquer ordem, podendo repetir. */
export function sequenciaDe(datas: readonly string[], hoje: string): Sequencia {
  const dias = [...new Set(datas)].filter((d) => d <= hoje).sort();
  if (!dias.length) return { current: 0, best: 0, last: null };
  let best = 1;
  let corrida = 1;
  for (let i = 1; i < dias.length; i++) {
    corrida = dias[i] === addDays(dias[i - 1], 1) ? corrida + 1 : 1;
    if (corrida > best) best = corrida;
  }
  const last = dias[dias.length - 1];
  return { current: last >= addDays(hoje, -1) ? corrida : 0, best, last };
}

/** Como o foguinho aparece agora: o número, e se já está garantido hoje. Vale para um valor guardado há dias. */
export function fogoDe(s: Sequencia | null, hoje: string): { n: number; aceso: boolean } {
  if (!s || !s.last) return { n: 0, aceso: false };
  if (s.last === hoje) return { n: s.current, aceso: true };
  return { n: s.last === addDays(hoje, -1) ? s.current : 0, aceso: false };
}
