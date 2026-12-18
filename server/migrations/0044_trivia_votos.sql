-- Votos do dono do site nas respostas da Trivia: com votos suficientes numa pergunta, a divisão deles
-- vira a raridade estimada dela (no lugar da estimativa do catálogo). O que a galera joga continua valendo por cima.
CREATE TABLE trivia_votos (
  prompt_id TEXT NOT NULL,
  answer_id TEXT NOT NULL,
  n         INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (prompt_id, answer_id)
);
