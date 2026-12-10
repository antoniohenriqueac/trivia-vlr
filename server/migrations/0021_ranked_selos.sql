-- Incentivos do competitivo.
-- O primeiro jogador a alcançar cada liga (de Platina para cima): uma linha por liga, para sempre.
CREATE TABLE ranked_firsts (
  league INTEGER PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  week TEXT NOT NULL,           -- a semana em cuja virada chegou
  at INTEGER NOT NULL           -- ms
);
CREATE INDEX ranked_firsts_por_jogador ON ranked_firsts (player_id);

-- O elo final de cada jogador em cada temporada (gravado quando ela acaba).
CREATE TABLE ranked_seasons (
  season INTEGER NOT NULL,
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  league INTEGER NOT NULL,
  division INTEGER NOT NULL,
  rating INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (season, player_id)
);
CREATE INDEX ranked_seasons_por_jogador ON ranked_seasons (player_id, season);
