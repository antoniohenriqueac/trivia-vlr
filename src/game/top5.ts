import type { Top5Round } from '../data/top5';
import { hashString, itemDoDia, seededShuffle } from './daily';
import { EMOJI_COR, type Cor } from './jogador';

/**
 * Regras do modo "Top 5": os 5 primeiros de uma estatística aparecem
 * embaralhados e o jogador tem MAX_TENTATIVAS para colocá-los em ordem.
 *
 * Uma "ordem" é um array de 5 índices: ordem[posição] = colocação real do item
 * que está naquela posição (0 = 1º lugar). A ordem certa é [0, 1, 2, 3, 4].
 */

/** 3: com 4, seguir as cores resolvia qualquer Top 5 (fácil demais); com 2, ficava punitivo. */
export const MAX_TENTATIVAS = 3;
export const TAMANHO = 5;

export type Ordem = number[];

/** Verde = posição certa; amarelo = a uma posição de distância; cinza = mais longe. */
export function avaliarOrdem(ordem: Ordem): Cor[] {
  return ordem.map((real, pos) => (real === pos ? 'certo' : Math.abs(real - pos) === 1 ? 'parcial' : 'errado'));
}

export const ordemCerta = (ordem: Ordem) => ordem.every((real, pos) => real === pos);

export const codificar = (ordem: Ordem) => ordem.join('');

/** Lê uma ordem salva; devolve null se não for uma permutação de 0–4. */
export function decodificar(texto: string): Ordem | null {
  const ordem = [...texto].map(Number);
  const ok = ordem.length === TAMANHO && [...ordem].sort().every((v, i) => v === i);
  return ok ? ordem : null;
}

/**
 * Ordem inicial (embaralhada) de uma partida: determinística pela rodada + chave
 * e sempre sem nenhum item já no lugar certo, para ninguém começar com verde de graça.
 */
export function ordemInicial(roundId: string, chave: string): Ordem {
  const base = Array.from({ length: TAMANHO }, (_, i) => i);
  for (let n = 0; ; n++) {
    const ordem = seededShuffle(base, hashString(`top5|${roundId}|${chave}|${n}`));
    if (ordem.every((real, pos) => real !== pos)) return ordem;
  }
}

/** Troca duas posições (devolve uma ordem nova). */
export function trocar(ordem: Ordem, a: number, b: number): Ordem {
  const nova = [...ordem];
  [nova[a], nova[b]] = [nova[b], nova[a]];
  return nova;
}

/** Posições já confirmadas (verdes) em alguma tentativa: ficam travadas. */
export function posicoesTravadas(tentativas: Ordem[]): Set<number> {
  const travadas = new Set<number>();
  for (const t of tentativas) t.forEach((real, pos) => real === pos && travadas.add(pos));
  return travadas;
}

/** Vizinho livre mais próximo acima (dir = -1) ou abaixo (dir = 1), pulando os travados. */
export function vizinhoLivre(pos: number, dir: -1 | 1, travadas: Set<number>): number | null {
  for (let i = pos + dir; i >= 0 && i < TAMANHO; i += dir) if (!travadas.has(i)) return i;
  return null;
}

/** Rodada do dia: a mesma para todo mundo na data (America/Sao_Paulo). */
export function top5DoDia(dateKey: string, rounds: Top5Round[], sal = 'top5', inicio?: string): Top5Round {
  return itemDoDia(dateKey, rounds, sal, inicio);
}

export function top5Aleatorio(rounds: Top5Round[], evitarId?: string, rand: () => number = Math.random): Top5Round {
  const pool = rounds.length > 1 ? rounds.filter((r) => r.id !== evitarId) : rounds;
  return pool[Math.floor(rand() * pool.length)];
}

/** Uma linha de quadradinhos por tentativa (sem spoiler). */
export function gradeTop5(tentativas: Ordem[]): string {
  return tentativas.map((t) => avaliarOrdem(t).map((c) => EMOJI_COR[c]).join('')).join('\n');
}
