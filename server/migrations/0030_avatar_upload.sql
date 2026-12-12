-- Foto de perfil enviada pelo próprio jogador (guardada no R2, binding AVATARS).
-- `avatar_upload`: o endereço público da foto (https://<worker>/api/avatars/<id>/<instante>.webp); NULL = sem foto enviada.
--   A chave no R2 sai do próprio endereço ("avatars/<id>/<instante>.webp"), então não precisa de outra coluna.
-- `avatar_upload_blocked`: 1 = o dono do site bloqueou novos envios desta conta.
-- Tudo é lido pela chave primária (players.id): nenhuma consulta nova varre a tabela.
ALTER TABLE players ADD COLUMN avatar_upload TEXT;
ALTER TABLE players ADD COLUMN avatar_upload_blocked INTEGER NOT NULL DEFAULT 0;
