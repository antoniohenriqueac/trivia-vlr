import type { ArmaFicha } from '../data/armas-dia';
import { itemDoDia } from './daily';
import type { Cor, Seta } from './jogador';

/**
 * Regras do modo "Arma do dia" (estilo Wordle): adivinhe a arma secreta em até MAX_PALPITES_ARMA tentativas.
 * Cada palpite mostra, atributo por atributo, o quão perto ele está da arma secreta.
 */

export const MAX_PALPITES_ARMA = 6;

export const ATRIBUTOS_ARMA = ['tipo', 'preco', 'danoCabeca', 'cadencia', 'pente', 'disparo'] as const;
export type AtributoArma = (typeof ATRIBUTOS_ARMA)[number];

/** Até quanto de diferença um número conta como "quase" (amarelo). */
export const PERTO_ARMA = { preco: 400, danoCabeca: 20, cadencia: 1.5, pente: 5 } as const;

export interface CelulaArma {
  attr: AtributoArma;
  cor: Cor;
  seta: Seta;
}

/**
 * Compara um palpite com a arma secreta.
 * - Tipo e disparo: verde ou cinza.
 * - Preço, dano na cabeça, cadência e pente: verde = igual; amarelo = perto (PERTO_ARMA); a seta diz se o certo é
 *   maior (↑) ou menor (↓).
 */
export function compararArma(palpite: ArmaFicha, secreto: ArmaFicha): CelulaArma[] {
  const igual = (certo: boolean): CelulaArma['cor'] => (certo ? 'certo' : 'errado');
  const numero = (attr: keyof typeof PERTO_ARMA): CelulaArma => {
    const diff = secreto[attr] - palpite[attr];
    const cor: Cor = diff === 0 ? 'certo' : Math.abs(diff) <= PERTO_ARMA[attr] ? 'parcial' : 'errado';
    return { attr, cor, seta: diff === 0 ? null : diff > 0 ? 'cima' : 'baixo' };
  };
  return [
    { attr: 'tipo', cor: igual(palpite.tipo === secreto.tipo), seta: null },
    numero('preco'),
    numero('danoCabeca'),
    numero('cadencia'),
    numero('pente'),
    { attr: 'disparo', cor: igual(palpite.disparo === secreto.disparo), seta: null },
  ];
}

/** Arma secreta do dia: nenhuma se repete antes de todas terem saído (mesmo sorteio dos outros jogos diários). */
export function armaDoDia<T extends { id: string }>(dateKey: string, armas: T[], sal = 'arma-do-dia', inicio?: string): T {
  return itemDoDia(dateKey, armas, sal, inicio);
}
