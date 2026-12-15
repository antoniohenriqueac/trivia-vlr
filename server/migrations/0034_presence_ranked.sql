-- Números do dono: separa quem está numa partida do competitivo (solo ou duo) de quem está em outra partida 1x1.
-- 1 = a partida em que o jogador está vale rating; só faz sentido com state = 'partida'.
ALTER TABLE presence ADD COLUMN ranked INTEGER NOT NULL DEFAULT 0;
