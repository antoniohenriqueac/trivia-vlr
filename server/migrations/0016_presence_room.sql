-- Assistir partidas: a presença guarda a sala do Duelo de Mapas em que o jogador está agora,
-- para os amigos poderem assistir (NULL = não está em partida que dê para assistir).
ALTER TABLE presence ADD COLUMN room TEXT;
