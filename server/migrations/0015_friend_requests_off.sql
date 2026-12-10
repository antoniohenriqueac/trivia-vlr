-- Amigos: o jogador pode parar de receber pedidos de amizade (streamer não leva spam de pedidos).
-- Quem desligou ainda pode pedir amizade aos outros; e quem ele pediu pode aceitar.
ALTER TABLE players ADD COLUMN friend_requests_off INTEGER NOT NULL DEFAULT 0;
