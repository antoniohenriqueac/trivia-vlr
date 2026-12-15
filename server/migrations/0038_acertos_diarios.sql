-- Acertos dos jogos diários que não entram no ranking (Linha do tempo, Conexões, Trajetória), para as
-- missões do passe. O servidor refaz a partida com as jogadas enviadas antes de gravar; um por jogo e dia.
CREATE TABLE IF NOT EXISTS acertos_diarios (
  player_id  TEXT NOT NULL REFERENCES players(id),
  jogo       TEXT NOT NULL,   -- linha | conexoes | trajetoria
  date       TEXT NOT NULL,   -- AAAA-MM-DD em America/Sao_Paulo
  won        INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (player_id, jogo, date)
);
