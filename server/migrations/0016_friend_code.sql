-- Código do link de convite de cada jogador (#/convite/<código>): quem abre o link vira amigo
-- na hora, sem pedido. Criado na primeira vez que o jogador copia o link.
ALTER TABLE players ADD COLUMN friend_code TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_players_friend_code ON players (friend_code) WHERE friend_code IS NOT NULL;
