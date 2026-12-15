import type { LTItem } from '../data/linha';
import { daysBetween, hashString, seededShuffle } from './daily';
import { TAMANHO } from './top5';

/**
 * Regras do modo "Linha do tempo": 5 acontecimentos do VALORANT (lançamentos de agentes e mapas,
 * finais de eventos internacionais) aparecem embaralhados e o jogador os coloca em ordem, do mais
 * antigo ao mais recente. O resto é igual ao Top 5 (tentativas, cores, travas): ver ./top5.ts.
 */

/**
 * Distância mínima, em dias, entre dois itens da mesma rodada. Com menos que isso a ordem viraria
 * decoreba de dia exato (e uma data com um dia de dúvida por fuso poderia decidir a partida).
 */
export const GAP_DIAS = 30;

/**
 * Os 5 itens de uma partida, já na ordem certa (mais antigo → mais recente): a lista embaralhada
 * pela semente, pegando só quem está a GAP_DIAS ou mais de todos os já escolhidos.
 */
export function rodadaLinha(itens: LTItem[], semente: string): LTItem[] {
  const ordenados = [...itens].sort((a, b) => a.id.localeCompare(b.id));
  const escolhidos: LTItem[] = [];
  for (const it of seededShuffle(ordenados, hashString(`linha-do-tempo|${semente}`))) {
    if (escolhidos.length >= TAMANHO) break;
    if (escolhidos.every((e) => Math.abs(daysBetween(e.data, it.data)) >= GAP_DIAS)) escolhidos.push(it);
  }
  return escolhidos.sort((a, b) => a.data.localeCompare(b.data));
}

/** Identificador da rodada (para a ordem inicial embaralhada). */
export const idDaRodada = (rodada: LTItem[]) => rodada.map((i) => i.id).join('+');
