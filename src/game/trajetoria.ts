import { itemDoDia } from './daily';

/**
 * Regras do modo "Trajetória": adivinhe o pro player pela sequência de times em que ele jogou.
 * Começa com o(s) primeiro(s) time(s) da carreira; cada palpite errado revela o time seguinte.
 * Quando os times acabam, as pistas extras são o país e a função do jogador.
 */

export const MAX_PALPITES_TRAJ = 6;
/** Pistas extras depois que todos os times apareceram, nesta ordem. */
export const EXTRAS_TRAJ = ['pais', 'funcao'] as const;

/** Uma passagem por um time. Anos da primeira e da última partida pelo time no VLR.gg. */
export interface Passagem {
  time: string;
  de: number;
  ate: number;
  /** É o time atual do jogador (a passagem não terminou). */
  atual?: boolean;
}

export interface TrajJogador {
  id: string;
  nome: string;
  times: Passagem[];
}

/**
 * Quantas passagens aparecem depois de `erros` palpites errados. Quem tem mais times do que
 * palpites começa com vários à mostra, para o último palpite sempre ter a carreira inteira.
 */
export function passagensVisiveis(total: number, erros: number): number {
  const inicio = Math.max(1, total - (MAX_PALPITES_TRAJ - 1));
  return Math.min(total, inicio + Math.max(0, erros));
}

/** Quantas pistas extras (país, função) aparecem depois de `erros` palpites errados. */
export function extrasVisiveis(total: number, erros: number): number {
  const inicio = Math.max(1, total - (MAX_PALPITES_TRAJ - 1));
  return Math.max(0, Math.min(EXTRAS_TRAJ.length, inicio + erros - total));
}

/** "2022–2023", "2024" ou "2026–hoje". */
export function periodo(p: Passagem): string {
  if (p.atual) return `${p.de}–hoje`;
  return p.de === p.ate ? String(p.de) : `${p.de}–${p.ate}`;
}

export function trajetoriaDoDia<T extends { id: string }>(dateKey: string, jogadores: T[], sal = 'trajetoria', inicio?: string): T {
  return itemDoDia(dateKey, jogadores, sal, inicio);
}

/** 🟥 por palpite errado e 🟩 no acerto (sem spoiler). */
export function gradeTraj(palpites: number, won: boolean): string {
  return '🟥'.repeat(won ? palpites - 1 : palpites) + (won ? '🟩' : '');
}
