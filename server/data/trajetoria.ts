import type { TrajJogador } from '../../src/game/trajetoria';
import { playerById } from './players';
import lista from './trajetoria.json';

/**
 * Trajetórias do modo "Trajetória" (só no servidor), geradas por scripts/trajetoria/ a partir do
 * VLR.gg. DADOS ATÉ: 15/12/2026. Regras e conferência: ver scripts/trajetoria/gerar.mjs.
 * Só entram jogadores que também estão no Jogador do dia (de lá vêm o país e a função das pistas extras).
 */
export const trajJogadores: TrajJogador[] = (lista as TrajJogador[]).filter((j) => playerById.has(j.id));
export const trajById = new Map(trajJogadores.map((j) => [j.id, j]));
