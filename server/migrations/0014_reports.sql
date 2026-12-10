-- Competitivo, fase 3: denúncia e revisão.
-- Quem jogou uma partida ranked pode denunciar o adversário (uma vez por partida). O dono revê no admin,
-- com a partida rodada a rodada, e marca como procedente ou improcedente; pode suspender do competitivo.
CREATE TABLE ranked_reports (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  match_id     TEXT NOT NULL,
  reporter_id  TEXT NOT NULL REFERENCES players(id),
  reported_id  TEXT NOT NULL REFERENCES players(id),
  reason       TEXT NOT NULL,                 -- trapaca | abandono | ofensa | outro
  note         TEXT,                          -- comentário opcional de quem denunciou
  created_at   INTEGER NOT NULL,
  status       TEXT NOT NULL DEFAULT 'aberta', -- aberta | procedente | improcedente
  resolved_at  INTEGER,
  UNIQUE (match_id, reporter_id)
);
CREATE INDEX ranked_reports_status ON ranked_reports (status, created_at);
CREATE INDEX ranked_reports_reported ON ranked_reports (reported_id);

-- Suspensão do competitivo: até quando o jogador não entra na fila (NULL = livre).
ALTER TABLE ranked_players ADD COLUMN suspended_until INTEGER;
