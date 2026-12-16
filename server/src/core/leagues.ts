import { addDays } from '../../../src/game/daily';
import { todayBRT, weekRange } from './dates';

/**
 * Ligas do ranked (código puro). O elo (liga e divisão) sai do rating, por faixas (`core/rating`).
 * À parte, cada semana (segunda a domingo, Brasília) os jogadores disputam em grupos de até
 * TAMANHO_GRUPO, somando pontos: na virada, os três primeiros de cada grupo ganham a medalha da semana.
 */

export const LIGAS = ['Ferro', 'Bronze', 'Prata', 'Ouro', 'Platina', 'Diamante', 'Ascendente', 'Imortal', 'Radiante'] as const;
export const LIGA_MAX = LIGAS.length - 1;
export const TAMANHO_GRUPO = 20;
/** Mínimo de partidas na semana para ganhar medalha. */
export const MIN_PARTIDAS_MEDALHA = 3;

export const PONTOS_VITORIA = 25;
/** Bônus por liga que o adversário está ACIMA de você. */
export const BONUS_POR_LIGA = 5;
export const PONTOS_DERROTA = -10;
/** Só as primeiras partidas da semana contra o mesmo adversário valem pontos. */
export const MAX_PONTUADAS_MESMO_ADVERSARIO = 3;
/** Depois delas, a variação de rating da partida vale só esta parte. */
export const FATOR_RATING_REPETIDA = 0.5;

/** A semana (chave = a segunda-feira) de um instante. */
export const semanaDe = (now: Date) => weekRange(todayBRT(now)).from;
export const semanaAnterior = (semana: string) => addDays(semana, -7);
/** Instante da virada: a meia-noite de Brasília (03h00 UTC) da segunda seguinte. */
export const fimDaSemana = (semana: string) => Date.parse(`${addDays(semana, 7)}T03:00:00Z`);

/** Pontos da semana por uma partida. `minhaLiga`/`ligaOponente` null = ainda na colocação. */
export function pontosDaPartida(resultado: 'win' | 'loss' | 'draw', minhaLiga: number, ligaOponente: number | null): number {
  if (resultado === 'draw') return 0;
  if (resultado === 'loss') return PONTOS_DERROTA;
  return PONTOS_VITORIA + BONUS_POR_LIGA * Math.max(0, (ligaOponente ?? minhaLiga) - minhaLiga);
}

/** Divisões de cada liga (1 = a mais baixa). O Radiante, no topo, não tem divisões. */
export const DIVISOES = 3;
/** Posição na escada inteira: Ferro 1 = 0, Ferro 2 = 1 … Imortal 3 = 23, Radiante = 24. */
export const degrau = (liga: number, divisao: number) => (liga >= LIGA_MAX ? LIGA_MAX * DIVISOES : liga * DIVISOES + Math.min(DIVISOES, Math.max(1, divisao)) - 1);
export const DEGRAU_MAX = LIGA_MAX * DIVISOES;
export function doDegrau(d: number): { league: number; division: number } {
  const x = Math.min(DEGRAU_MAX, Math.max(0, d));
  return x >= DEGRAU_MAX ? { league: LIGA_MAX, division: 1 } : { league: Math.floor(x / DIVISOES), division: (x % DIVISOES) + 1 };
}

export interface EntradaGrupo {
  playerId: string;
  points: number;
  games: number;
  wins: number;
  /** Desempate final. */
  rating: number;
}

/** Classificação do grupo: pontos, depois vitórias, depois rating, depois menos partidas. */
export function ordenarGrupo<T extends EntradaGrupo>(entradas: T[]): T[] {
  return entradas
    .slice()
    .sort((a, b) => b.points - a.points || b.wins - a.wins || b.rating - a.rating || a.games - b.games || a.playerId.localeCompare(b.playerId));
}

/** A medalha da semana de cada posição do grupo. */
export const MEDALHAS = ['ouro', 'prata', 'bronze'] as const;
export type Medalha = (typeof MEDALHAS)[number];

/**
 * A medalha de cada posição da classificação AGORA (o que aconteceria se a semana fechasse já): os três
 * primeiros, desde que tenham pontos e o mínimo de partidas. Sem isso a medalha não passa para o seguinte.
 */
export function medalhas<T extends EntradaGrupo>(ordenado: T[]): (Medalha | null)[] {
  return ordenado.map((e, i) => (i < MEDALHAS.length && e.points > 0 && e.games >= MIN_PARTIDAS_MEDALHA ? MEDALHAS[i] : null));
}
