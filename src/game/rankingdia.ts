import type { MetricaId, Top5Item } from '../data/top5';
import { hashString, itemDoDia, seededShuffle } from './daily';
import { EMOJI_COR, type Cor } from './jogador';

/**
 * Regras do "Ranking do dia": uma estatística de um evento do VCT e 12 jogadores na mesa. Só 5 deles são o top 5
 * de verdade; os outros 7 são os do 6º ao 12º lugar. O jogador monta o top 5 na ordem e envia; cada posição volta
 * verde (jogador certo no lugar certo), amarela (está no top 5, mas em outro lugar) ou cinza (não está no top 5).
 * São MAX_TENTATIVAS_RK tentativas.
 *
 * As opções vão numa ordem fixa por rodada (embaralhadas pelo id), e um palpite é a lista dos índices das 5 opções
 * escolhidas, do 1º ao 5º lugar ("3,7,0,11,5").
 */

export const MAX_TENTATIVAS_RK = 5;
export const TAMANHO_RK = 5;
/** 5 certos + 7 de fora. */
export const OPCOES_RK = 12;

/** Uma rodada completa (só no servidor): o top 5 na ordem e os 7 seguintes (6º ao 12º), também na ordem. */
export interface RankingRodada {
  id: string;
  evento: string;
  metrica: MetricaId;
  itens: Top5Item[];
  iscas: Top5Item[];
}

/** O que o site vê de cada opção: só o nick e a sigla do time no evento. */
export interface OpcaoRk {
  nome: string;
  time: string;
}

/** As 12 opções da rodada, sempre na mesma ordem para a mesma rodada. */
export function opcoesRk(r: RankingRodada): (OpcaoRk & { lugar: number })[] {
  const todas = [...r.itens, ...r.iscas].map(([nome, time], lugar) => ({ nome, time, lugar }));
  return seededShuffle(todas, hashString(`ranking-dia|${r.id}`));
}

/** Índices (na lista de opções) do 1º ao 5º lugar de verdade. */
export function gabaritoRk(r: RankingRodada): number[] {
  const ops = opcoesRk(r);
  return Array.from({ length: TAMANHO_RK }, (_, lugar) => ops.findIndex((o) => o.lugar === lugar));
}

export const codificarRk = (p: number[]) => p.join(',');

/** Lê um palpite salvo: 5 índices diferentes de 0 a 11; null se não for isso. */
export function decodificarRk(texto: unknown): number[] | null {
  if (typeof texto !== 'string' || !/^\d{1,2}(,\d{1,2}){4}$/.test(texto)) return null;
  const p = texto.split(',').map(Number);
  if (p.some((i) => i >= OPCOES_RK) || new Set(p).size !== TAMANHO_RK) return null;
  return p;
}

/** Cor de cada posição do palpite: verde no lugar certo, amarelo no top 5 em outro lugar, cinza fora do top 5. */
export function avaliarRk(palpite: number[], gabarito: number[]): Cor[] {
  return palpite.map((op, pos) => (gabarito[pos] === op ? 'certo' : gabarito.includes(op) ? 'parcial' : 'errado'));
}

export const acertouRk = (cores: Cor[]) => cores.every((c) => c === 'certo');

/** Rodada do dia: a mesma para todo mundo na data (America/Sao_Paulo). */
export function rankingDoDia<T extends { id: string }>(dateKey: string, rodadas: T[], sal = 'ranking-dia', inicio?: string): T {
  return itemDoDia(dateKey, rodadas, sal, inicio);
}

/** Uma linha de quadradinhos por tentativa (sem spoiler). */
export function gradeRk(cores: Cor[][]): string {
  return cores.map((l) => l.map((c) => EMOJI_COR[c]).join('')).join('\n');
}
