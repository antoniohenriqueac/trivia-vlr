-- Foto de perfil: vem do login vinculado (Discord ou Google). Guarda só o endereço da imagem no provedor,
-- atualizado a cada volta do OAuth. Fica por (provedor, id externo) para valer em qualquer fluxo de login.
CREATE TABLE link_avatars (
  provider     TEXT NOT NULL,
  external_id  TEXT NOT NULL,
  url          TEXT NOT NULL,
  updated_at   INTEGER NOT NULL,
  PRIMARY KEY (provider, external_id)
);

-- O jogador pode esconder a foto (volta ao brasão da liga).
ALTER TABLE players ADD COLUMN avatar_hidden INTEGER NOT NULL DEFAULT 0;
