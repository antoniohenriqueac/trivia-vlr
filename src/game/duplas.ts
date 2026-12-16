import type { CaosVisto, LojaView } from './duelo';
import type { PalpiteRede, RodadaPublica, RodadaRevelada } from './mapas';

/**
 * Duplas (2v2 do Duelo de Mapas): duas duplas, cada uma com UMA vida. Os quatro veem o mesmo lugar
 * e palpitam; de cada dupla vale o MELHOR palpite. A dupla que ficou atrás perde vida: diferença
 * de pontos × multiplicador, como no duelo. Quando uma dupla inteira já palpitou, a outra tem só
 * APRESSA_MS. Quem cai ou desiste deixa o parceiro jogando sozinho pela dupla.
 *
 * Assentos 0 e 1 = dupla A (0); assentos 2 e 3 = dupla B (1). Aqui só tipos do que o servidor mostra.
 */

export const duplaDe = (seat: number) => (seat < 2 ? 0 : 1);
export const parceiroDe = (seat: number) => seat ^ 1;
/** Loja: o adversário "da frente", que recebe a sacanagem que este assento comprar (0↔2, 1↔3). */
export const rivalDe = (seat: number) => (seat + 2) % 4;

export interface DuplasAtual extends RodadaPublica {
  zoom: number;
  oculto: boolean;
  /** Quem já palpitou (por assento). */
  palpitou: boolean[];
  /** O palpite que o parceiro já mandou nesta rodada (para a dupla combinar); null se ainda não. */
  parceiro: PalpiteRede;
  /** Radar comprado: círculo [x, y, raio] no minimapa com o lugar certo dentro. Só para quem comprou. */
  regiao?: [number, number, number];
}

/** O palpite de um assento numa rodada fechada. */
export type DuplasPalpite = Pick<RodadaRevelada, 'palpite' | 'dist' | 'pontos' | 'mapaErrado'>;

export interface DuplasRodada extends Omit<RodadaRevelada, 'palpite' | 'dist' | 'pontos' | 'mapaErrado'> {
  zoom: number;
  oculto: boolean;
  /** Um por assento. */
  palpites: DuplasPalpite[];
  /** Assento do melhor palpite de cada dupla. */
  melhor: [number, number];
  /** Pontos de cada dupla na rodada (os do melhor palpite). */
  pontos: [number, number];
  /** Dupla que levou o dano (null = empate na rodada). */
  alvo: number | null;
  dano: number;
  mult: number;
  /** Com loja: o que cada assento teve na rodada (vantagem dele e sacanagem que sofreu). */
  caos?: CaosVisto[];
}

export interface DuplasView {
  /** O servidor aceita o ponto marcado sem confirmar (rascunho), que vale se o tempo acabar. Ausente em servidor antigo. */
  rascunhos?: boolean;
  total: number;
  round: number;
  roundStart: number;
  roundEnd: number;
  revealUntil: number | null;
  vidaMax: number;
  /** Vida de cada dupla. */
  vida: [number, number];
  sequencia: [number, number];
  /** Multiplicador se cada dupla vencer a rodada em jogo (ou a próxima, com a rodada fechada). */
  mult: [number, number];
  sal: string;
  /** Assentos fora da partida (caíram ou desistiram). */
  fora: number[];
  /** Com loja, na rodada aberta: as cartas de cada assento. */
  caos?: CaosVisto[] | null;
  /** Com loja: a minha carteira; `opp` é o adversário da frente (quem recebe a minha sacanagem); `pronto.opp` = todos os outros prontos. */
  loja?: LojaView;
  atual: DuplasAtual | null;
  rodadas: DuplasRodada[];
}
