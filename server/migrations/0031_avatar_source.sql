-- Foto de perfil: vale a última escolha do jogador.
-- `avatar_source`: 'upload' (foto enviada), 'custom' (avatar montado no site) ou o provedor do login vinculado
--   ('discord', 'google'…) cuja foto ele escolheu usar. NULL = nunca escolheu: com mais de um login vinculado,
--   vale a foto atualizada por último (a regra antiga).
-- Lido sempre pela chave primária (players.id), junto com os outros campos da foto.
ALTER TABLE players ADD COLUMN avatar_source TEXT;
UPDATE players SET avatar_source = 'upload' WHERE avatar_upload IS NOT NULL;
UPDATE players SET avatar_source = 'custom' WHERE avatar_upload IS NULL AND avatar_custom IS NOT NULL;
