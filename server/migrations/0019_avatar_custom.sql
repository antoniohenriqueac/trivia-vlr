-- Avatar do site: o jogador monta um (fundo + figura) no lugar da foto do Discord/Google.
-- Código curto "av:<fundo>:<figura>"; NULL = usa a foto do login vinculado (se houver).
ALTER TABLE players ADD COLUMN avatar_custom TEXT;
