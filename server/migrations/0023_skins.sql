-- Skins do avatar: o que cada jogador já ganhou. Uma vez ganha, fica (mesmo que a liga caia depois).
-- `origem`: 'meta' (bateu a meta no jogo); fica pronto para outras origens (presente do dono, compra).
CREATE TABLE player_skins (
  player_id   TEXT NOT NULL REFERENCES players(id),
  skin        TEXT NOT NULL,                 -- "fundo:neon", "acessorio:coroa"…
  origem      TEXT NOT NULL DEFAULT 'meta',
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (player_id, skin)
);
