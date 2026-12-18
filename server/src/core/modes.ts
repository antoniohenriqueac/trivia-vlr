/**
 * Modos que entram no ranking. Cada partida vira UMA linha na tabela `results`
 * com `mode`, a data BRT, a pontuação normalizada (0–1000 por dia) e os dados brutos.
 * Modos livres/ilimitados nunca são aceitos. Para um modo novo (ex.: 1x1 ao vivo),
 * adicione o id aqui, um validador em core/ e o caso em routes.
 */
export const MODES = ['trivia_daily', 'jogador_do_dia', 'top5', 'mapas_daily', 'linha_do_tempo', 'conexoes', 'trajetoria', 'maior_ou_menor', 'flash', 'agente_do_dia', 'habilidade_do_dia', 'arma_do_dia', 'frase_do_dia', 'ranking_do_dia'] as const;
export type GameMode = (typeof MODES)[number];

export const MODE_NAMES: Record<GameMode, string> = {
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

/**
 * Modos enviados por `/api/daily/:date/submit`. Os outros (Linha do tempo, Conexões, Trajetória, Maior ou menor,
 * Flash, Agente do dia, Habilidade do dia, Arma do dia, Frase do dia e Ranking do dia) entram no ranking pelo `/api/play/acerto`, que refaz a partida com as jogadas.
 */
export const MODES_POR_ENVIO = ['trivia_daily', 'jogador_do_dia', 'top5', 'mapas_daily'] as const satisfies readonly GameMode[];
export const isModoPorEnvio = (s: string): s is (typeof MODES_POR_ENVIO)[number] => (MODES_POR_ENVIO as readonly string[]).includes(s);

export const isMode = (s: string): s is GameMode => (MODES as readonly string[]).includes(s);

/** Teto da pontuação normalizada de cada modo por dia. */
export const NORMALIZED_MAX = 1000;
