import { METRICAS } from '../../../src/data/top5';
import type { AgenteFicha } from '../../../src/data/agentes-dia';
import { agenteById } from '../../../src/data/agentes-dia';
import type { ArmaFicha } from '../../../src/data/armas-dia';
import type { ProPlayer } from '../../../src/data/players';
import type { Frase } from '../../../src/game/frase';
import { SITUACOES } from '../../../src/game/frase';
import { gabaritoRk, opcoesRk, type RankingRodada } from '../../../src/game/rankingdia';
import { agenteLivre, armaLivre, fraseLivre, jogadorLivre, rankingLivre } from './dailies';
import type { Calendar } from './calendar';

/**
 * "Desafio do dia na live" (prévia, só para o dono do site): 5 rodadas do dia para jogar com o chat da live —
 * Agente, Arma, Frase, Jogador e Ranking. São sorteadas à parte das diárias do site (o mesmo sorteio do modo livre,
 * que já evita as diárias de ontem e de hoje), então quem assiste a live ainda pode jogar as diárias sem spoiler.
 * Todo mundo que abrir no mesmo dia vê as mesmas rodadas.
 */

export const JOGOS_DESAFIO = ['agente', 'arma', 'frase', 'jogador', 'ranking'] as const;
export type JogoDesafio = (typeof JOGOS_DESAFIO)[number];

export interface DesafioDoDia {
  agente: AgenteFicha;
  arma: ArmaFicha;
  frase: Frase;
  jogador: ProPlayer;
  ranking: RankingRodada;
}

export function desafioDoDia(date: string, cal: Calendar): DesafioDoDia {
  const s = `desafio-live|${date}`;
  return {
    agente: agenteLivre(s, cal, date),
    arma: armaLivre(s, cal, date),
    frase: fraseLivre(s, cal, date),
    jogador: jogadorLivre(s, cal, date),
    ranking: rankingLivre(s, cal, date),
  };
}

/** O que a tela mostra de cada rodada antes de alguém acertar (sem a resposta). */
export function rodadasPublicas(d: DesafioDoDia) {
  const m = METRICAS[d.ranking.metrica];
  return [
    { jogo: 'agente' as const },
    { jogo: 'arma' as const },
    { jogo: 'frase' as const, en: d.frase.en, pt: d.frase.pt },
    { jogo: 'jogador' as const },
    {
      jogo: 'ranking' as const,
      titulo: m.titulo,
      evento: d.ranking.evento,
      explica: m.explica,
      media: m.media,
      opcoes: opcoesRk(d.ranking).map(({ nome, time }) => ({ nome, time })),
    },
  ];
}

/** A resposta de uma rodada, para mostrar no fim dela. */
export function respostaDaRodada(d: DesafioDoDia, jogo: JogoDesafio) {
  switch (jogo) {
    case 'agente':
      return { nome: d.agente.nome };
    case 'arma':
      return { nome: d.arma.nome };
    case 'frase':
      return { nome: agenteById.get(d.frase.agente)!.nome, situacao: SITUACOES[d.frase.situacao] };
    case 'jogador':
      return { nome: d.jogador.nome };
    case 'ranking': {
      const m = METRICAS[d.ranking.metrica];
      return { top5: d.ranking.itens.map(([nome, time, valor]) => ({ nome, time, valor: m.formata(valor) })), gabarito: gabaritoRk(d.ranking) };
    }
  }
}
