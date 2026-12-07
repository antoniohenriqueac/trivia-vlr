-- Trivia VLR · formas de entrar na conta: senha (usuário ou e-mail), Google e Discord
--
-- Antes só havia o Discord (exigido pelo ranked). Agora uma conta pode ter um login de CADA
-- provedor (um Discord e um Google), e o mesmo login externo continua servindo a uma conta só.
-- O ranked segue exigindo o Discord: senha e Google não liberam a fila.

-- `player_links`: a chave passa a ser (provedor, id externo), com um vínculo por provedor por conta.
CREATE TABLE player_links_v2 (
  player_id    TEXT NOT NULL REFERENCES players(id),
  provider     TEXT NOT NULL,                 -- discord | google
  external_id  TEXT NOT NULL,                 -- id do usuário no provedor
  name         TEXT,                          -- nome (Discord) ou e-mail (Google), só para mostrar ao dono
  linked_at    INTEGER NOT NULL,
  PRIMARY KEY (provider, external_id),
  UNIQUE (player_id, provider)
);
INSERT INTO player_links_v2 (player_id, provider, external_id, name, linked_at)
  SELECT player_id, provider, external_id, name, linked_at FROM player_links;
DROP TABLE player_links;
ALTER TABLE player_links_v2 RENAME TO player_links;

-- Pedidos de login em andamento (o `state` do OAuth). Agora de qualquer provedor e também sem conta
-- (entrar ou criar conta direto pelo Google/Discord). Vida de 10 min: os pendentes no deploy se perdem.
DROP TABLE oauth_states;
CREATE TABLE oauth_states (
  state       TEXT PRIMARY KEY,
  provider    TEXT NOT NULL,
  player_id   TEXT REFERENCES players(id),    -- NULL = aparelho sem conta
  return_to   TEXT NOT NULL,                  -- origem do site para onde voltar
  view        TEXT NOT NULL,                  -- tela da volta: ranked | conta
  expires_at  INTEGER NOT NULL
);

-- Login pendente (substitui `discord_logins`): o login externo já é de OUTRA conta (`to_player`),
-- ou ainda não é de conta nenhuma e o aparelho não tem conta (`to_player` NULL: falta escolher o apelido).
DROP TABLE discord_logins;
CREATE TABLE pending_logins (
  code_hash    TEXT PRIMARY KEY,
  provider     TEXT NOT NULL,
  from_player  TEXT REFERENCES players(id),   -- conta do aparelho que pediu (NULL = sem conta)
  to_player    TEXT REFERENCES players(id),   -- conta dona do login (NULL = criar conta)
  external_id  TEXT NOT NULL,
  name         TEXT,
  expires_at   INTEGER NOT NULL
);

-- Senha: opcional. O usuário é o apelido (o atual); o e-mail, opcional, também serve para entrar.
-- O e-mail ainda não é confirmado nem usado para recuperar a senha.
ALTER TABLE players ADD COLUMN email TEXT;                 -- minúsculo, sem espaços
ALTER TABLE players ADD COLUMN password_hash TEXT;         -- pbkdf2-sha256$<iterações>$<sal>$<hash>
CREATE UNIQUE INDEX players_email ON players (email) WHERE email IS NOT NULL;
