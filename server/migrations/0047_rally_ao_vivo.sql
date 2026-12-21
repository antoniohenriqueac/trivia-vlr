-- Valorun Rally · 1x1 ao vivo: cada rodada que termina numa sala (o Durable Object RallyRoom grava aqui).
-- Só para o painel do dono (#/admin/rally); o jogo não lê esta tabela.
CREATE TABLE rally_ao_vivo (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  code         TEXT NOT NULL,      -- código da sala
  rodada       INTEGER NOT NULL,   -- 1, 2, … (revanches na mesma sala)
  etapa        TEXT NOT NULL,
  carro        TEXT NOT NULL,
  p1_id        TEXT NOT NULL,      -- quem criou a sala
  p1_nick      TEXT NOT NULL,
  p1_tempo_ms  INTEGER,            -- NULL = abandonou
  p2_id        TEXT NOT NULL,
  p2_nick      TEXT NOT NULL,
  p2_tempo_ms  INTEGER,
  vencedor_id  TEXT,               -- NULL = empate ou ninguém chegou
  terminou_em  INTEGER NOT NULL
);
CREATE INDEX rally_ao_vivo_quando ON rally_ao_vivo (terminou_em);
