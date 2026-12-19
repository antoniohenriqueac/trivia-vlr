import type { Top5Item } from '../../src/data/top5';
import type { RankingRodada } from '../../src/game/rankingdia';
import { top5Rounds } from './top5';
import iscas from './ranking-iscas.json';

/**
 * Rodadas do "Ranking do dia" (só no servidor): as mesmas estatísticas do Top 5 (server/data/top5.ts), mais os
 * jogadores do 6º ao 12º lugar de cada uma, que entram como opções de fora do top 5. Fonte: estatísticas de evento do
 * VLR.gg (mesmas regras do Top 5: médias só de quem jogou 200 rounds ou mais), conferidas em dez/2026 — o top 5
 * baixado de novo bateu com o do Top 5 em todas as rodadas. Os nicks e as siglas são os do VLR.gg, exceto spikeziN
 * (hoje "spike" lá) e cNed e SUYGETSU no LOCK//IN 2023 (NAVI; o VLR.gg mostra o time atual deles).
 */
const lista = iscas as unknown as Record<string, Top5Item[]>;

export const rodadasRanking: RankingRodada[] = top5Rounds.filter((r) => lista[r.id]?.length === 7).map((r) => ({ ...r, iscas: lista[r.id] }));
export const rodadaRankingById = new Map(rodadasRanking.map((r) => [r.id, r]));
