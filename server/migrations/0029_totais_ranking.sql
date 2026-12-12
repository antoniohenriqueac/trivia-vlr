-- Rankings "desde sempre" (diárias e 1x1) sem reler o histórico inteiro a cada atualização.
-- Os dias já fechados ficam somados por jogador; o ranking lê esses totais + só os dias em aberto.
-- Começam vazios: a primeira leitura soma todo o passado uma vez (ver fecharTotais em db.ts).

-- Diárias: pontos e dias jogados por modo. mode = 'all' é o Geral (sem o desafio semanal de mapas),
-- guardado à parte porque "dias jogados" do Geral não é a soma dos dias de cada modo.
CREATE TABLE board_totals (
  mode      TEXT NOT NULL,
  player_id TEXT NOT NULL,
  score     INTEGER NOT NULL,
  days      INTEGER NOT NULL,
  PRIMARY KEY (mode, player_id)
);

-- 1x1: vitórias, derrotas e empates por modo.
CREATE TABLE duel_totals (
  mode      TEXT NOT NULL,
  player_id TEXT NOT NULL,
  wins      INTEGER NOT NULL,
  losses    INTEGER NOT NULL,
  draws     INTEGER NOT NULL,
  played    INTEGER NOT NULL,
  PRIMARY KEY (mode, player_id)
);

-- Até que dia (inclusive) os totais acima já somaram. Uma linha só (k = 'totais').
CREATE TABLE totals_ate (
  k   TEXT PRIMARY KEY,
  ate TEXT NOT NULL
);
