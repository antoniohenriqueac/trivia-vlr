import { distDuelo } from './duelo';
import type { PalpiteRede, RodadaPublica } from './mapas';

/**
 * Battle royale de Mapas (modo streamer): uma sala com muita gente, a MESMA foto para todos ao mesmo
 * tempo (o sorteio, a pontuação e o minimapa são os do Duelo de Mapas) e, a cada rodada, os piores
 * palpites caem. Sobra um: o campeão.
 *
 * Aqui ficam as constantes, a conta de quem cai (pura, testada em tests/royale.test.ts) e os tipos do
 * que o servidor manda. Nada de gabarito: o lugar certo só chega quando a rodada fecha.
 */

/** Quantas pessoas cabem numa sala. */
export const ROYALE_MAX_JOGADORES = 300;
/** Com menos que isso não dá para começar. */
export const ROYALE_MIN_JOGADORES = 2;
/** Tempo de cada rodada (fecha antes se todos os vivos palpitarem). */
export const ROYALE_RODADA_MS = 30_000;
/** Pausa entre rodadas, com o lugar certo, quem caiu e os melhores palpites na tela. */
export const ROYALE_REVELA_MS = 9_000;
/** Contagem entre o "começar" do streamer e a primeira foto. */
export const ROYALE_LARGADA_MS = 5_000;
/** Fração dos vivos que cai em cada rodada (arredondada; sempre ao menos 1). */
export const ROYALE_CORTE = 0.25;

/** Um palpite fechado de uma rodada, do jeito que a conta de quem cai precisa. */
export interface PalpiteRoyale {
  pid: string;
  pontos: number;
  /** Distância em px de minimapa; null = sem palpite ou mapa errado. */
  dist: number | null;
  /** Palpitou? (quem não palpitou cai sempre, a não ser que ninguém tenha palpitado). */
  palpitou: boolean;
  /** Tempo até o palpite (ms); desempata. */
  ms: number;
}

/** Ordem da rodada: mais pontos; depois mais perto; depois mais rápido. */
export function compararPalpites(a: PalpiteRoyale, b: PalpiteRoyale): number {
  if (a.pontos !== b.pontos) return b.pontos - a.pontos;
  const da = Math.round(distDuelo(a.dist));
  const db = Math.round(distDuelo(b.dist));
  if (da !== db) return da - db;
  return a.ms - b.ms;
}

/** Quantos caem numa rodada com `vivos` jogadores (antes de olhar empates e quem não palpitou). */
export const quantosCaem = (vivos: number) => (vivos <= 1 ? 0 : Math.min(vivos - 1, Math.max(1, Math.round(vivos * ROYALE_CORTE))));

/**
 * Fecha a rodada: devolve os palpites em ordem (o melhor primeiro) e quem cai.
 * - Caem os `quantosCaem` piores. Quem empata em tudo com o último que cairia fica (cai menos gente).
 * - Quem não palpitou cai sempre (é quem está parado), mesmo passando da conta.
 * - Ninguém palpitou: ninguém cai (a rodada não vale). Sempre sobra ao menos um.
 */
export function corteDaRodada(palpites: PalpiteRoyale[]): { ordem: PalpiteRoyale[]; caem: string[] } {
  const ordem = [...palpites].sort(compararPalpites);
  const n = ordem.length;
  if (n <= 1 || !ordem.some((p) => p.palpitou)) return { ordem, caem: [] };
  let corte = n - quantosCaem(n); // índice do primeiro que cai
  // Empate exato com quem fica: esse também fica.
  while (corte < n && corte > 0 && compararPalpites(ordem[corte], ordem[corte - 1]) === 0) corte++;
  // Parados caem mesmo acima do corte (mas o melhor nunca cai: ele palpitou, já que alguém palpitou).
  const caem = ordem.filter((p, i) => i >= corte || !p.palpitou).map((p) => p.pid);
  return { ordem, caem };
}

// ------------------------------------------------------------------ o que o servidor manda

export type FaseRoyale = 'lobby' | 'largada' | 'rodada' | 'revela' | 'fim';

export interface JogadorRoyale {
  nick: string;
  avatar: string | null;
}

/** Um palpite mostrado na revelação (os melhores da rodada). */
export interface DestaqueRoyale extends JogadorRoyale {
  pontos: number;
  dist: number | null;
  mapaErrado?: string;
}

/** A rodada que acabou de fechar. */
export interface FechoRoyale {
  round: number;
  /** O lugar certo (e a foto, para mostrar inteira). */
  certo: { mapa: string; x: number; y: number; foto?: string; nome: string; nomePt?: string; det?: [number, number] };
  /** Os melhores palpites da rodada, em ordem. */
  top: DestaqueRoyale[];
  /** Quem caiu nesta rodada (apelidos). */
  caiu: string[];
  /** Ninguém palpitou: a rodada não valeu. */
  anulada: boolean;
}

/** O resultado do próprio jogador na rodada que fechou. */
export interface MeuFecho {
  pontos: number;
  dist: number | null;
  palpite: PalpiteRede;
  mapaErrado?: string;
  /** Posição dele na rodada (1 = melhor) entre os que estavam vivos. */
  pos: number;
  caiu: boolean;
}

export interface EuRoyale {
  /** Está na partida (entrou antes de começar)? Fora dela, só assiste. */
  jogando: boolean;
  vivo: boolean;
  palpitei: boolean;
  /** Rodada (0-based) em que caiu. */
  caiuNa: number | null;
  /** Posição final (só quando caiu ou a partida acabou). */
  posicao: number | null;
  /** Pontos somados na partida. */
  pontos: number;
  fecho?: MeuFecho;
}

export interface RoyaleView {
  code: string;
  fase: FaseRoyale;
  dono: string;
  souDono: boolean;
  /** Quantos estão na partida (ou na sala, no lobby) e quantos seguem vivos. */
  jogadores: number;
  vivos: number;
  /** Rodada atual (0-based). */
  round: number;
  roundStart: number;
  roundEnd: number;
  revealUntil: number | null;
  /** A revelação em curso é a da última rodada (depois dela, o pódio). */
  final: boolean;
  sal: string;
  /** Rodada aberta: a foto (ou o callout), sem posição. */
  atual: (RodadaPublica & { zoom: number; oculto: boolean }) | null;
  fecho: FechoRoyale | null;
  /** Fim: o campeão e os primeiros colocados. */
  podio: (JogadorRoyale & { pos: number })[];
  /** Lobby: os últimos que entraram. */
  recentes: JogadorRoyale[];
  eu: EuRoyale | null;
  /** Só a tela do streamer: todos, e na revelação os palpites de quem estava vivo (para os pontinhos no mapa). */
  tela?: {
    todos: (JogadorRoyale & { vivo: boolean })[];
    palpitaram: number;
    pontos?: { x: number; y: number; caiu: boolean }[];
  };
}

/** Mensagens do servidor. */
export type RoyaleMsg =
  | { t: 'estado'; serverNow: number; v: RoyaleView }
  /** Só a tela do streamer: quantos dos vivos já palpitaram. */
  | { t: 'palpitaram'; n: number }
  /** Só a tela do streamer, no lobby: chegou gente (sem redesenhar tudo para cada um). */
  | { t: 'entrou'; j: JogadorRoyale; n: number }
  | { t: 'ok' }
  | { t: 'erro'; error: string };
