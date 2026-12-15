-- Maestria por mapa no competitivo: o que cada jogador já fez em cada mapa nas partidas da fila (1x1).
-- Uma linha por jogador + mapa, lida e gravada sempre pela chave primária (nenhuma consulta varre a tabela).
--   rounds / points / wins: rodadas de foto jogadas no mapa, a soma dos pontos delas e quantas o jogador venceu.
--   lugares: JSON { "<id da foto>": melhor pontuação do jogador nela }. "Cravado" = 900 pontos ou mais.
-- Gravada no mesmo lote da partida (ranked_matches), então a mesma partida nunca conta duas vezes.
CREATE TABLE map_mastery (
  player_id  TEXT NOT NULL,
  mapa       TEXT NOT NULL,
  rounds     INTEGER NOT NULL DEFAULT 0,
  points     INTEGER NOT NULL DEFAULT 0,
  wins       INTEGER NOT NULL DEFAULT 0,
  lugares    TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (player_id, mapa)
);
