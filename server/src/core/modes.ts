/**
 * Modos que entram no ranking. Cada partida vira UMA linha na tabela `results`
 * com `mode`, a data BRT, a pontuação normalizada (0–1000 por dia) e os dados brutos.
 * Modos livres/ilimitados nunca são aceitos. Para um modo novo (ex.: 1x1 ao vivo),
 * adicione o id aqui, um validador em core/ e o caso em routes.
 */
export const MODES = ['trivia_daily', 'jogador_do_dia', 'top5', 'mapas_daily'] as const;
export type GameMode = (typeof MODES)[number];

export const MODE_NAMES: Record<GameMode, string> = {
  trivia_daily: 'Trivia',
  jogador_do_dia: 'Jogador do dia',
  top5: 'Top 5',
  mapas_daily: 'Mapas',
};

export const isMode = (s: string): s is GameMode => (MODES as readonly string[]).includes(s);

/** Teto da pontuação normalizada de cada modo por dia. */
export const NORMALIZED_MAX = 1000;
