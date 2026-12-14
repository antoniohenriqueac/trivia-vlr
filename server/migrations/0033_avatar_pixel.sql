-- O último avatar pixel ("av:x:…") que o jogador montou. Fica guardado mesmo se ele trocar para uma foto:
-- o perfil continua mostrando o boneco inteiro girando. NULL = nunca montou um (ou a moderação tirou).
-- Lido sempre pela chave primária (players.id).
ALTER TABLE players ADD COLUMN avatar_pixel TEXT;
UPDATE players SET avatar_pixel = avatar_custom WHERE avatar_custom LIKE 'av:x:%';
