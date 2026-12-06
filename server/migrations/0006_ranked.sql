-- Trivia VLR · modo ranked (Duelo de Mapas com ligas semanais)
--
-- O ranked exige a conta vinculada a um login externo (Discord): dificulta contas extras.
-- O vínculo fica à parte de `players` (um por jogador; o mesmo Discord não serve a duas contas).
CREATE TABLE player_links (
  player_id    TEXT PRIMARY KEY REFERENCES players(id),
  provider     TEXT NOT NULL,                 -- discord
  external_id  TEXT NOT NULL,                 -- id do usuário no provedor
  name         TEXT,                          -- nome no provedor (só para mostrar ao dono)
  linked_at    INTEGER NOT NULL,
  UNIQUE (provider, external_id)
);

-- Pedidos de login em andamento (o `state` do OAuth), de uso único e vida curta.
CREATE TABLE oauth_states (
  state       TEXT PRIMARY KEY,
  player_id   TEXT NOT NULL REFERENCES players(id),
  return_to   TEXT NOT NULL,                  -- origem do site para onde voltar
  expires_at  INTEGER NOT NULL
);

-- Chaves extras de uma conta: quem entra pelo Discord em outro aparelho ganha uma chave nova
-- (a original fica só com o hash em `players`), e a chave de uma conta juntada passa a abrir a conta de destino.
CREATE TABLE player_tokens (
  token_hash  TEXT PRIMARY KEY,               -- SHA-256 do token Bearer
  player_id   TEXT NOT NULL REFERENCES players(id),
  created_at  INTEGER NOT NULL
);
CREATE INDEX player_tokens_player ON player_tokens (player_id);

-- Login pendente: o Discord já era de OUTRA conta. O aparelho que pediu confirma (entrar, juntando
-- ou não o histórico da conta em que estava) com um código de uso único e vida curta.
CREATE TABLE discord_logins (
  code_hash    TEXT PRIMARY KEY,
  from_player  TEXT NOT NULL REFERENCES players(id),   -- conta do aparelho que pediu
  to_player    TEXT NOT NULL REFERENCES players(id),   -- conta dona do Discord
  expires_at   INTEGER NOT NULL
);

-- Situação de cada jogador no ranked. `rating` (Elo) é interno: serve à fila e à colocação.
-- `league` fica NULL durante as partidas de colocação (md10); depois, 0 = Ferro … 8 = Radiante.
CREATE TABLE ranked_players (
  player_id      TEXT PRIMARY KEY REFERENCES players(id),
  rating         INTEGER NOT NULL DEFAULT 1000,
  games          INTEGER NOT NULL DEFAULT 0,
  wins           INTEGER NOT NULL DEFAULT 0,
  losses         INTEGER NOT NULL DEFAULT 0,
  draws          INTEGER NOT NULL DEFAULT 0,
  league         INTEGER,
  placed_at      INTEGER,
  last_opponent  TEXT,
  updated_at     INTEGER NOT NULL
);

-- Uma linha por partida ranked: é a trava de idempotência (a mesma partida não conta duas vezes).
CREATE TABLE ranked_matches (
  match_id    TEXT PRIMARY KEY,
  week        TEXT NOT NULL,                  -- segunda-feira da semana (AAAA-MM-DD, Brasília)
  player_a    TEXT NOT NULL REFERENCES players(id),
  player_b    TEXT NOT NULL REFERENCES players(id),
  winner      TEXT,                           -- id do vencedor, ou NULL (empate)
  delta_a     INTEGER NOT NULL,               -- variação do rating
  delta_b     INTEGER NOT NULL,
  points_a    INTEGER NOT NULL,               -- pontos da semana (0 na colocação)
  points_b    INTEGER NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX ranked_matches_week ON ranked_matches (week, player_a, player_b);

-- Lugares (fotos/callouts) que o jogador viu há pouco no ranked: o sorteio evita repetir.
CREATE TABLE ranked_seen (
  player_id  TEXT NOT NULL REFERENCES players(id),
  item       TEXT NOT NULL,                   -- "f:<id>" (foto) ou "c:<id>" (callout)
  seen_at    INTEGER NOT NULL,
  PRIMARY KEY (player_id, item)
);
CREATE INDEX ranked_seen_player ON ranked_seen (player_id, seen_at);

-- Semanas já fechadas (a virada de domingo para segunda roda uma vez por semana).
CREATE TABLE ranked_weeks (
  week       TEXT PRIMARY KEY,
  closed_at  INTEGER NOT NULL
);

-- Grupos da semana: cada liga é dividida em grupos de até 20 jogadores.
CREATE TABLE ranked_groups (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  week    TEXT NOT NULL,
  league  INTEGER NOT NULL,
  size    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX ranked_groups_week ON ranked_groups (week, league);

-- Participação de um jogador numa semana (criada na primeira ranked da semana, já colocado).
CREATE TABLE ranked_entries (
  week        TEXT NOT NULL,
  player_id   TEXT NOT NULL REFERENCES players(id),
  group_id    INTEGER NOT NULL REFERENCES ranked_groups(id),
  league      INTEGER NOT NULL,               -- liga em que disputou a semana
  points      INTEGER NOT NULL DEFAULT 0,
  games       INTEGER NOT NULL DEFAULT 0,
  wins        INTEGER NOT NULL DEFAULT 0,
  result      TEXT,                           -- depois da virada: subiu | caiu | ficou
  new_league  INTEGER,
  PRIMARY KEY (week, player_id)
);
CREATE INDEX ranked_entries_group ON ranked_entries (group_id);
