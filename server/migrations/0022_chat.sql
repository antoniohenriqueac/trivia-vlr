-- Chat global do site. As mensagens vivem só na sala (as últimas 100); aqui ficam os silenciados e as
-- denúncias, que guardam uma cópia do texto denunciado (a mensagem pode já ter saído do chat).
CREATE TABLE chat_mutes (
  player_id   TEXT PRIMARY KEY REFERENCES players(id),
  until       INTEGER NOT NULL,              -- silenciado até este instante (ms)
  created_at  INTEGER NOT NULL
);

CREATE TABLE chat_reports (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  msg_id       INTEGER NOT NULL,
  msg_at       INTEGER NOT NULL,
  text         TEXT NOT NULL,
  author_id    TEXT NOT NULL REFERENCES players(id),
  reporter_id  TEXT NOT NULL REFERENCES players(id),
  created_at   INTEGER NOT NULL,
  status       TEXT NOT NULL DEFAULT 'aberta', -- aberta | resolvida
  UNIQUE (msg_id, msg_at, reporter_id)
);
CREATE INDEX chat_reports_status ON chat_reports (status, created_at);
