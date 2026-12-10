import type { Registry } from '../engine';
import { dueloRules } from './duelo';
import { duplasRules } from './duplas';
import { jogadorRules } from './jogador';
import { mapasRules } from './mapas';
import { top5Rules } from './top5';
import { triviaRules } from './trivia';

/**
 * Regras plugadas no motor da sala. Para um modo novo: implemente `LiveRules`
 * num arquivo aqui, registre abaixo e adicione o id em LIVE_MODES (engine.ts).
 */
export const RULES: Registry = {
  trivia: triviaRules,
  jogador: jogadorRules,
  top5: top5Rules,
  mapas: mapasRules,
  duelo: dueloRules,
  duplas: duplasRules,
};
