-- Fila de duplas (2v2) do competitivo: rating e ranking próprios, separados do x1.
CREATE TABLE duplas_players (
  player_id   TEXT PRIMARY KEY REFERENCES players(id),
  rating      INTEGER NOT NULL DEFAULT 1000,
  games       INTEGER NOT NULL DEFAULT 0,
  wins        INTEGER NOT NULL DEFAULT 0,
  losses      INTEGER NOT NULL DEFAULT 0,
  draws       INTEGER NOT NULL DEFAULT 0,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX duplas_players_rating ON duplas_players (rating DESC);

-- Uma linha por partida da fila de duplas: trava de idempotência e a variação de cada jogador.
-- Assentos 0 e 1 (dupla A) contra 2 e 3 (dupla B). `winner`: 0 ou 1 (a dupla), NULL = empate.
CREATE TABLE duplas_matches (
  match_id    TEXT PRIMARY KEY,
  p0          TEXT NOT NULL REFERENCES players(id),
  p1          TEXT NOT NULL REFERENCES players(id),
  p2          TEXT NOT NULL REFERENCES players(id),
  p3          TEXT NOT NULL REFERENCES players(id),
  winner      INTEGER,
  d0          INTEGER NOT NULL,
  d1          INTEGER NOT NULL,
  d2          INTEGER NOT NULL,
  d3          INTEGER NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX duplas_matches_at ON duplas_matches (created_at);
