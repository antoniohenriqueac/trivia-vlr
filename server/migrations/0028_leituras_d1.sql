-- Corta as leituras do D1 que cresciam com o histórico ou com o número de instâncias do Worker.

-- 1) Retrato dos históricos do modo Mapas: o histórico inteiro em JSON, numa linha por assunto
--    ('cameras' e 'detalhes'). O jogo lê 1 linha em vez do log inteiro (ver core/snapshot.ts).
--    Começa vazio: o primeiro leitor monta a partir dos logs, que continuam sendo a verdade.
CREATE TABLE map_snapshot (
  k      TEXT PRIMARY KEY,
  versao INTEGER NOT NULL,
  ate    INTEGER NOT NULL,   -- o `at` mais novo que o retrato cobre
  dados  TEXT NOT NULL
);
-- "Qual é a marcação mais nova?" sem varrer o log (confere se o retrato está em dia).
CREATE INDEX map_cameras_log_at ON map_cameras_log (at);
CREATE INDEX map_details_log_at ON map_details_log (at);

-- 2) Números públicos (/api/stats/public): os dias já fechados, somados uma vez (um dia fechado
--    não muda mais). Cada linha leva também o acumulado e o recorde até aquele dia, então os
--    totais saem da última linha, e cada pedido só conta as linhas de hoje e da semana.
CREATE TABLE stats_days (
  date        TEXT PRIMARY KEY,
  players     INTEGER NOT NULL,   -- jogadores diferentes no dia (diárias + 1x1)
  matches     INTEGER NOT NULL,   -- diárias enviadas no dia
  duels       INTEGER NOT NULL,   -- partidas do 1x1 no dia
  cum_matches INTEGER NOT NULL,   -- diárias enviadas até este dia
  cum_duels   INTEGER NOT NULL,   -- partidas do 1x1 até este dia
  rec_date    TEXT,               -- dia com mais jogadores até aqui
  rec_players INTEGER NOT NULL
);

-- 3) Índices para as consultas "do jogador" que varriam a tabela inteira.
CREATE INDEX live_results_player ON live_results (player_id, date);
CREATE INDEX live_results_opponent ON live_results (opponent_id);
CREATE INDEX ranked_matches_a ON ranked_matches (player_a, created_at);
CREATE INDEX ranked_matches_b ON ranked_matches (player_b, created_at);
CREATE INDEX presence_seen ON presence (seen_at);
CREATE INDEX ranked_players_liga ON ranked_players (league, division);
