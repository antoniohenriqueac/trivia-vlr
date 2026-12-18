import type { GameRecord, JogadorRecord } from '../game/storage';

/**
 * O que cada modo diário manda para o servidor. Só dados crus da partida —
 * nunca pontos, acerto ou "ganhei": o servidor recalcula tudo.
 */
export type RankedMode = 'trivia_daily' | 'jogador_do_dia' | 'top5' | 'mapas_daily' | ModoPeloAcerto;

/**
 * Jogos que entram no ranking pelo fim da diária mandado em `anotarAcerto` (online/play.ts), e não pela fila de envio:
 * o modo do ranking de cada um e o nome do jogo nesse envio.
 */
export const PELO_ACERTO = {
  linha_do_tempo: 'linha',
  conexoes: 'conexoes',
  trajetoria: 'trajetoria',
  maior_ou_menor: 'maiormenor',
  flash: 'flash',
  agente_do_dia: 'agente',
  habilidade_do_dia: 'habilidade',
  arma_do_dia: 'arma',
  frase_do_dia: 'frase',
  ranking_do_dia: 'rankingdia',
} as const;
export type ModoPeloAcerto = keyof typeof PELO_ACERTO;
export const isPeloAcerto = (m: string): m is ModoPeloAcerto => Object.hasOwn(PELO_ACERTO, m);

export const RANKED_MODES: RankedMode[] = ['trivia_daily', 'jogador_do_dia', 'top5', 'mapas_daily', 'linha_do_tempo', 'conexoes', 'trajetoria', 'maior_ou_menor', 'flash', 'agente_do_dia', 'habilidade_do_dia', 'arma_do_dia', 'frase_do_dia', 'ranking_do_dia'];

export const MODE_LABEL: Record<RankedMode, string> = {
  trivia_daily: 'Trivia',
  jogador_do_dia: 'Jogador do dia',
  top5: 'Top 5',
  mapas_daily: 'Mapas',
  linha_do_tempo: 'Linha do tempo',
  conexoes: 'Conexões',
  trajetoria: 'Trajetória',
  maior_ou_menor: 'Maior ou menor',
  flash: 'Flash',
  agente_do_dia: 'Agente do dia',
  habilidade_do_dia: 'Habilidade do dia',
  arma_do_dia: 'Arma do dia',
  frase_do_dia: 'Frase do dia',
  ranking_do_dia: 'Ranking do dia',
};

export interface TriviaPayload {
  mode: 'trivia_daily';
  rounds: { promptId: string; input: string | null; usedHint: boolean; startedAt: number | null; answeredAt: number | null }[];
}
export interface GuessPayload {
  mode: 'jogador_do_dia' | 'top5';
  guesses: string[];
}
/** Diário de mapas: só os 5 palpites ([x, y] normalizados ou null); o servidor recalcula os pontos. */
export interface MapasPayload {
  mode: 'mapas_daily';
  palpites: ([number, number] | null)[];
}
export type Payload = TriviaPayload | GuessPayload | MapasPayload;

/** Partidas da diária da Trivia que dá para enviar (precisam do texto e dos tempos de cada round). */
export function triviaPayload(rec: GameRecord): TriviaPayload | null {
  if (rec.mode !== 'diaria') return null;
  if (rec.results.some((r) => r.answerId && (r.input == null || r.startedAt == null))) return null;
  return {
    mode: 'trivia_daily',
    rounds: rec.results.map((r) => ({
      promptId: r.promptId,
      input: r.answerId ? r.input ?? null : null,
      usedHint: r.usedHint,
      startedAt: r.startedAt ?? null,
      answeredAt: r.answeredAt ?? null,
    })),
  };
}

export function guessPayload(mode: 'jogador_do_dia' | 'top5', rec: JogadorRecord): GuessPayload {
  return { mode, guesses: [...rec.guesses] };
}
