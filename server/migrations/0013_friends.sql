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

-- Presença: o site bate aqui de tempos em tempos enquanto está aberto. Só os amigos veem.
-- `state`: 'online' (com o site aberto), 'fila' (procurando partida) ou 'partida' (jogando um 1x1).
CREATE TABLE presence (
  player_id  TEXT PRIMARY KEY REFERENCES players(id),
  seen_at    INTEGER NOT NULL,
  state      TEXT NOT NULL DEFAULT 'online'
);

-- Convites para um 1x1: quem convida já criou a sala; o amigo vê o convite na barra de amigos e entra pelo código.
-- Um convite por par (o novo troca o antigo) e ele vence em poucos minutos.
CREATE TABLE friend_invites (
  from_id     TEXT NOT NULL REFERENCES players(id),
  to_id       TEXT NOT NULL REFERENCES players(id),
  code        TEXT NOT NULL,                 -- código da sala 1x1
  mode        TEXT NOT NULL,                 -- trivia | jogador | top5 | mapas | duelo
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  PRIMARY KEY (from_id, to_id)
);
CREATE INDEX friend_invites_to ON friend_invites (to_id, expires_at);
