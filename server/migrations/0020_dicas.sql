-- Dicas dos jogadores: ideia de jogo novo ou melhoria num jogo que já existe. Só o dono do site lê.
CREATE TABLE dicas (
  id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL,          -- 'jogo-novo' | 'melhoria'
  jogo TEXT,                   -- só na melhoria: qual jogo
  texto TEXT NOT NULL,
  created_at INTEGER NOT NULL, -- ms
  lida INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX dicas_por_data ON dicas (lida, created_at DESC);
CREATE INDEX dicas_por_jogador ON dicas (player_id, created_at);
