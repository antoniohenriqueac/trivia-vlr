-- Dustline Rally · 1x1 por link: quem cria corre um especial e manda o link; quem abre corre o mesmo especial,
-- com o mesmo carro, contra o fantasma (a gravação da volta) de quem criou.
CREATE TABLE rally_desafios (
  code       TEXT PRIMARY KEY,          -- 6 letras/números, vai no link (#d=CODE)
  player_id  TEXT NOT NULL,             -- quem criou
  nickname   TEXT NOT NULL,             -- apelido de quem criou, na hora de criar
  etapa      TEXT NOT NULL,             -- id do especial (ex.: fi1)
  carro      TEXT NOT NULL,             -- id do carro (os dois correm com ele)
  pintura    INTEGER NOT NULL,
  tempo_ms   INTEGER NOT NULL,          -- tempo de quem criou, com as punições
  parciais   TEXT NOT NULL DEFAULT '',  -- tempos de passagem (ms), separados por vírgula
  fantasma   TEXT NOT NULL,             -- a volta gravada (formato do jogo: "x,y,a|base64")
  criado_em  INTEGER NOT NULL,
  expira_em  INTEGER NOT NULL
);
CREATE INDEX rally_desafios_expira ON rally_desafios (expira_em);

-- Quem aceitou o desafio: só o melhor tempo de cada conta.
CREATE TABLE rally_resultados (
  code       TEXT NOT NULL,
  player_id  TEXT NOT NULL,
  nickname   TEXT NOT NULL,
  tempo_ms   INTEGER NOT NULL,
  tentativas INTEGER NOT NULL DEFAULT 1,
  criado_em  INTEGER NOT NULL,
  PRIMARY KEY (code, player_id)
);
