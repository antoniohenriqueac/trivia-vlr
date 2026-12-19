import { api } from './api';
import type { AgenteFicha } from '../data/agentes-dia';
import type { ArmaFicha } from '../data/armas-dia';
import type { PlayerCard } from '../data/players';
import type { CelulaAg } from '../game/agente';
import type { CelulaArma } from '../game/arma';
import type { Celula } from '../game/jogador';
import type { OpcaoRk } from '../game/rankingdia';

/** Cliente do Desafio do dia na live (prévia, só do dono do site). Ver server/src/routes/desafio-live.ts. */

export type RodadaDesafio =
  | { jogo: 'agente' }
  | { jogo: 'arma' }
  | { jogo: 'frase'; en: string; pt: string }
  | { jogo: 'jogador' }
  | { jogo: 'ranking'; titulo: string; evento: string; explica: string; media: boolean; opcoes: OpcaoRk[] };

export type JogoDesafio = RodadaDesafio['jogo'];

export interface ResultadoPalpite {
  acertou?: boolean;
  /** Agente, Arma e Jogador: a ficha chutada e as cores. */
  linha?: { agente: AgenteFicha; cells: CelulaAg[] } | { arma: ArmaFicha; cells: CelulaArma[] } | { player: PlayerCard; cells: Celula[] };
  /** Ranking: o lugar (0–4) da opção no top 5, ou -1 se ela está fora. */
  lugar?: number;
}

export interface RespostaRodada {
  nome?: string;
  situacao?: string;
  top5?: { nome: string; time: string; valor: string }[];
  gabarito?: number[];
}

export const desafioDeHoje = () => api<{ date: string; rodadas: RodadaDesafio[] }>('/api/desafio-live');
export const palpiteDesafio = (rodada: number, palpite: string) =>
  api<ResultadoPalpite>('/api/desafio-live/palpite', { method: 'POST', body: { rodada, palpite } });
export const revelarDesafio = (rodada: number) => api<RespostaRodada>('/api/desafio-live/revelar', { method: 'POST', body: { rodada } });
