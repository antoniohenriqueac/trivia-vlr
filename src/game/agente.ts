import type { AgenteFicha } from '../data/agentes-dia';
import { itemDoDia } from './daily';
import type { Cor, Seta } from './jogador';

/**
 * Regras do modo "Agente do dia" (estilo Wordle): adivinhe o agente secreto em até MAX_PALPITES_AG tentativas.
 * Cada palpite mostra, atributo por atributo, o quão perto ele está do agente secreto.
 */

export const MAX_PALPITES_AG = 6;

export const ATRIBUTOS_AG = ['funcao', 'genero', 'origem', 'radiante', 'ano'] as const;
export type AtributoAg = (typeof ATRIBUTOS_AG)[number];

export interface CelulaAg {
  attr: AtributoAg;
  cor: Cor;
  seta: Seta;
}

/**
 * Compara um palpite com o agente secreto.
 * - Função, gênero e Radiante: verde ou cinza.
 * - Origem: verde = mesmo país; amarelo = mesmo continente. País não revelado só bate com outro não revelado.
 * - Ano de lançamento: verde = mesmo ano; amarelo = 1 ano de diferença; a seta indica a direção.
 */
export function compararAgente(palpite: AgenteFicha, secreto: AgenteFicha): CelulaAg[] {
  const cor = (certo: boolean, parcial = false): Cor => (certo ? 'certo' : parcial ? 'parcial' : 'errado');
  const a = palpite.origem;
  const b = secreto.origem;
  const mesmoPais = a === null || b === null ? a === b : a.pais === b.pais;
  const mesmoContinente = !!a && !!b && a.continentes.some((c) => b.continentes.includes(c));
  const diff = secreto.ano - palpite.ano;
  return [
    { attr: 'funcao', cor: cor(palpite.funcao === secreto.funcao), seta: null },
    { attr: 'genero', cor: cor(palpite.genero === secreto.genero), seta: null },
    { attr: 'origem', cor: cor(mesmoPais, mesmoContinente), seta: null },
    { attr: 'radiante', cor: cor(palpite.radiante === secreto.radiante), seta: null },
    { attr: 'ano', cor: cor(diff === 0, Math.abs(diff) === 1), seta: diff === 0 ? null : diff > 0 ? 'cima' : 'baixo' },
  ];
}

/** Agente secreto do dia: ninguém se repete antes de todos terem saído (mesmo sorteio dos outros jogos diários). */
export function agenteDoDia<T extends { id: string }>(dateKey: string, agentes: T[], sal = 'agente-do-dia', inicio?: string): T {
  return itemDoDia(dateKey, agentes, sal, inicio);
}
