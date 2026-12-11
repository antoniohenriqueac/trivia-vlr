-- Borda na foto de perfil: quem usa a foto do Discord/Google (em vez do avatar montado no site) também pode
-- pôr uma borda que ganhou. O número é a posição da borda na lista do site (0 = sem borda).
ALTER TABLE players ADD COLUMN photo_border INTEGER NOT NULL DEFAULT 0;
-- A conta do dono do site já começa com a borda de Radiante (posição 28) na foto.
UPDATE players SET photo_border = 28 WHERE nickname_key = 'opalatv';
