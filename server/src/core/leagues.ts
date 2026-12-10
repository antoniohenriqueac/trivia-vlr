import { addDays } from '../../../src/game/daily';
import { todayBRT, weekRange } from './dates';

/**
 * Ligas do ranked (código puro). Cada semana (segunda a domingo, Brasília) os jogadores de
 * uma liga disputam em grupos de até TAMANHO_GRUPO; na virada, os primeiros sobem e os
 * últimos caem uma liga. O 1º de um grupo grande sobe duas.
 */

export const LIGAS = ['Ferro', 'Bronze', 'Prata', 'Ouro', 'Platina', 'Diamante', 'Ascendente', 'Imortal', 'Radiante'] as const;
export const LIGA_MAX = LIGAS.length - 1;
export const TAMANHO_GRUPO = 20;
/** Quantos sobem / caem num grupo cheio. */
export const VAGAS = 3;
/** Mínimo de partidas na semana para poder subir. */
export const MIN_PARTIDAS_SUBIR = 5;

export const PONTOS_VITORIA = 25;
/** Bônus por liga que o adversário está ACIMA de você. */
export const BONUS_POR_LIGA = 5;
export const PONTOS_DERROTA = -10;
/** Só as primeiras partidas da semana contra o mesmo adversário valem pontos. */
export const MAX_PONTUADAS_MESMO_ADVERSARIO = 3;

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

/** Quantos sobem / caem num grupo de `n` jogadores (grupos pequenos têm menos vagas). */
export const vagasSubida = (n: number) => Math.min(VAGAS, Math.ceil(n / 4));
export const vagasQueda = (n: number) => Math.min(VAGAS, Math.floor(n / 4));

export interface EntradaGrupo {
  playerId: string;
  points: number;
  games: number;
  wins: number;
  /** Desempate final (rating interno). */
  rating: number;
}

/** Classificação do grupo: pontos, depois vitórias, depois rating, depois menos partidas. */
export function ordenarGrupo<T extends EntradaGrupo>(entradas: T[]): T[] {
  return entradas
    .slice()
    .sort((a, b) => b.points - a.points || b.wins - a.wins || b.rating - a.rating || a.games - b.games || a.playerId.localeCompare(b.playerId));
}

/** Tamanho mínimo do grupo para o 1º colocado subir DUAS ligas de uma vez. */
export const MIN_GRUPO_PROMOCAO_DUPLA = 10;
/** A partir desta liga (Ouro) o rating do jogador fica visível para ele e ele entra no ranking global. */
export const LIGA_RATING_VISIVEL = 3;

export type Zona = 'sobe2' | 'sobe' | 'cai' | null;

/** Zona de cada posição da classificação AGORA (o que aconteceria se a semana fechasse já). */
export function zonas<T extends EntradaGrupo>(ordenado: T[], liga: number): Zona[] {
  const n = ordenado.length;
  const zona: Zona[] = ordenado.map(() => null);
  if (liga < LIGA_MAX) {
    let vagas = vagasSubida(n);
    for (let i = 0; i < n && vagas > 0; i++) {
      // Sem o mínimo de partidas (ou sem pontos) a vaga não passa para o seguinte: fica vazia.
      if (ordenado[i].games >= MIN_PARTIDAS_SUBIR && ordenado[i].points > 0) zona[i] = 'sobe';
      vagas--;
    }
    // Promoção dupla: o 1º de um grupo grande pula uma liga (se houver duas acima).
    if (zona[0] === 'sobe' && n >= MIN_GRUPO_PROMOCAO_DUPLA && liga + 2 <= LIGA_MAX) zona[0] = 'sobe2';
  }
  if (liga > 0) {
    let vagas = vagasQueda(n);
    for (let i = n - 1; i >= 0 && vagas > 0; i--) {
      if (zona[i] === null) zona[i] = 'cai';
      vagas--;
    }
  }
  return zona;
}

export interface FechoEntrada {
  playerId: string;
  result: 'subiu' | 'caiu' | 'ficou';
  newLeague: number;
}

/** Fecha um grupo: quem sobe, quem cai e a liga de cada um na semana seguinte. */
export function fecharGrupo(entradas: EntradaGrupo[], liga: number): FechoEntrada[] {
  const ordenado = ordenarGrupo(entradas);
  const z = zonas(ordenado, liga);
  return ordenado.map((e, i) => ({
    playerId: e.playerId,
    result: z[i] === 'sobe' || z[i] === 'sobe2' ? 'subiu' : z[i] === 'cai' ? 'caiu' : 'ficou',
    newLeague: z[i] === 'sobe2' ? liga + 2 : z[i] === 'sobe' ? liga + 1 : z[i] === 'cai' ? liga - 1 : liga,
  }));
}
