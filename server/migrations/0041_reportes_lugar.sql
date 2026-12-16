-- Reporte de lugar errado (rodada de detalhe): o jogador viu o ponto na foto e acha que o lugar certo no mapa é outro.
-- Identifica o detalhe pela foto e pelo ponto nela (fx, fy); guarda o lugar que valia (certo_x, certo_y) e o que o
-- jogador marcou (x, y). Uma vez por jogador e detalhe. O dono vê os reportes no admin Detalhes e resolve.
CREATE TABLE IF NOT EXISTS map_place_reports (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  foto_id    TEXT NOT NULL,
  fx         REAL NOT NULL,
  fy         REAL NOT NULL,
  certo_x    REAL NOT NULL,
  certo_y    REAL NOT NULL,
  x          REAL NOT NULL,
  y          REAL NOT NULL,
  note       TEXT,
  player_id  TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  resolved_at INTEGER,
  UNIQUE (player_id, foto_id, fx, fy)
);
CREATE INDEX IF NOT EXISTS map_place_reports_abertos ON map_place_reports (resolved_at, foto_id);
