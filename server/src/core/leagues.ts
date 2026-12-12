import { addDays } from '../../../src/game/daily';
import { todayBRT, weekRange } from './dates';

/**
 * Ligas do ranked (código puro). Cada semana (segunda a domingo, Brasília) os jogadores de
 * uma liga disputam em grupos de até TAMANHO_GRUPO (as divisões 1, 2 e 3 da liga jogam juntas);
 * na virada, os dois primeiros sobem duas divisões, os três seguintes sobem uma e os dois últimos caem uma.
 */

export const LIGAS = ['Ferro', 'Bronze', 'Prata', 'Ouro', 'Platina', 'Diamante', 'Ascendente', 'Imortal', 'Radiante'] as const;
export const LIGA_MAX = LIGAS.length - 1;
export const TAMANHO_GRUPO = 20;
/** Num grupo cheio: quantos sobem ao todo, quantos desses sobem duas divisões, e quantos caem. */
export const VAGAS_SUBIDA = 5;
export const VAGAS_DUPLA = 2;
export const VAGAS_QUEDA = 2;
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

/**
 * Quantos sobem (ao todo, contando os da subida dupla), quantos desses sobem duas divisões e quantos
 * caem num grupo de `n` jogadores. Grupo cheio: 2 sobem duas, 3 sobem uma, 2 caem. Grupos pequenos têm menos vagas.
 */
export const vagasSubida = (n: number) => Math.min(VAGAS_SUBIDA, Math.ceil(n / 4));
export const vagasDupla = (n: number) => Math.min(VAGAS_DUPLA, Math.floor(n / 8));
export const vagasQueda = (n: number) => Math.min(VAGAS_QUEDA, Math.floor(n / 6));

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
  /** Desempate final (rating interno). */
  rating: number;
  /** Divisão do jogador dentro da liga do grupo (1 a 3); sem ela, 1. */
  division?: number;
}

/** Classificação do grupo: pontos, depois vitórias, depois rating, depois menos partidas. */
export function ordenarGrupo<T extends EntradaGrupo>(entradas: T[]): T[] {
  return entradas
    .slice()
    .sort((a, b) => b.points - a.points || b.wins - a.wins || b.rating - a.rating || a.games - b.games || a.playerId.localeCompare(b.playerId));
}

/** A partir desta liga (Ouro) o rating do jogador fica visível para ele e ele entra no ranking global. */
export const LIGA_RATING_VISIVEL = 3;

/** 'sobe2' = sobe duas divisões; 'sobe' = uma; 'cai' = cai uma. */
export type Zona = 'sobe2' | 'sobe' | 'cai' | null;

/** Zona de cada posição da classificação AGORA (o que aconteceria se a semana fechasse já). */
export function zonas<T extends EntradaGrupo>(ordenado: T[], liga: number): Zona[] {
  const n = ordenado.length;
  const zona: Zona[] = ordenado.map(() => null);
  const dg = (e: T) => degrau(liga, e.division ?? 1);
  let vagas = vagasSubida(n);
  let duplas = vagasDupla(n);
  for (let i = 0; i < n && vagas > 0; i++, vagas--, duplas--) {
    const e = ordenado[i];
    // Sem o mínimo de partidas (ou sem pontos) a vaga não passa para o seguinte: fica vazia. No topo não há para onde subir.
    if (e.games < MIN_PARTIDAS_SUBIR || e.points <= 0 || dg(e) >= DEGRAU_MAX) continue;
    zona[i] = duplas > 0 && dg(e) + 2 <= DEGRAU_MAX ? 'sobe2' : 'sobe';
  }
  vagas = vagasQueda(n);
  for (let i = n - 1; i >= 0 && vagas > 0; i--, vagas--) {
    // Ninguém sobe e cai ao mesmo tempo; no Ferro 1 não há para onde cair. Quem entrou no grupo ao terminar a
    // colocação e ainda não jogou na semana (0 partida) não cai: a vaga fica vazia, como na subida.
    if (zona[i] === null && dg(ordenado[i]) > 0 && ordenado[i].games > 0) zona[i] = 'cai';
  }
  return zona;
}

export interface FechoEntrada {
  playerId: string;
  result: 'subiu' | 'caiu' | 'ficou';
  newLeague: number;
  newDivision: number;
}

/** Fecha um grupo: quem sobe, quem cai e a liga e a divisão de cada um na semana seguinte. */
export function fecharGrupo(entradas: EntradaGrupo[], liga: number): FechoEntrada[] {
  const ordenado = ordenarGrupo(entradas);
  const z = zonas(ordenado, liga);
  return ordenado.map((e, i) => {
    const novo = doDegrau(degrau(liga, e.division ?? 1) + (z[i] === 'sobe2' ? 2 : z[i] === 'sobe' ? 1 : z[i] === 'cai' ? -1 : 0));
    return { playerId: e.playerId, result: z[i] === 'sobe' || z[i] === 'sobe2' ? 'subiu' : z[i] === 'cai' ? 'caiu' : 'ficou', newLeague: novo.league, newDivision: novo.division };
  });
}
