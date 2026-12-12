-- Registro das ações do dono sobre as contas (banir, silenciar, suspender, editar, zerar, julgar denúncia).
-- Só acrescenta linhas: nada aqui é alterado ou apagado pelo site.
CREATE TABLE admin_log (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  at           INTEGER NOT NULL,
  admin_id     TEXT NOT NULL,               -- quem fez (a conta do dono)
  action       TEXT NOT NULL,               -- ban, unban, mute, unmute, suspend, unsuspend, rename, clear-avatar, reset-daily, reset-ranked, report-judge, chat-report-resolve
  target_id    TEXT,                        -- a conta afetada (NULL quando a ação não é sobre uma conta)
  target_nick  TEXT,                        -- o apelido dela naquele momento
  detail       TEXT                         -- prazo, apelido novo, resultado do julgamento
);
CREATE INDEX admin_log_at ON admin_log (at);
CREATE INDEX admin_log_target ON admin_log (target_id, at);
