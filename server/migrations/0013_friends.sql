-- Amizades do competitivo. Uma linha por par de jogadores (player_lo < player_hi, na ordem do texto do id).
-- 'pending' = pedido feito por `requested_by`, esperando o outro aceitar; 'accepted' = amigos.
CREATE TABLE friendships (
  player_lo     TEXT NOT NULL REFERENCES players(id),
  player_hi     TEXT NOT NULL REFERENCES players(id),
  requested_by  TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'pending',
  created_at    INTEGER NOT NULL,
  accepted_at   INTEGER,
  PRIMARY KEY (player_lo, player_hi)
);
CREATE INDEX friendships_hi ON friendships (player_hi);
