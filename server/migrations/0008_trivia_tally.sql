-- Raridade aprendida da Trivia: quantas pessoas deram cada resposta, somando todos os modos
-- (diária, ilimitado, categorias, desafio por link). answer_id = '' guarda o total de jogadas
-- da pergunta (acertos + erros), que é o denominador.
CREATE TABLE trivia_tally (
  prompt_id TEXT NOT NULL,
  answer_id TEXT NOT NULL,
  n         INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (prompt_id, answer_id)
);

-- Cada jogador (ou IP, sem conta) conta uma vez por pergunta.
CREATE TABLE trivia_tally_seen (
  prompt_id TEXT NOT NULL,
  who       TEXT NOT NULL,
  PRIMARY KEY (prompt_id, who)
);

-- Semente: o histórico das diárias que já existe (um registro por jogador e pergunta).
INSERT OR IGNORE INTO trivia_tally_seen (prompt_id, who)
  SELECT DISTINCT prompt_id, 'p:' || player_id FROM trivia_answers;
INSERT INTO trivia_tally (prompt_id, answer_id, n)
  SELECT prompt_id, '', COUNT(DISTINCT player_id) FROM trivia_answers GROUP BY prompt_id;
INSERT INTO trivia_tally (prompt_id, answer_id, n)
  SELECT prompt_id, answer_id, COUNT(DISTINCT player_id) FROM trivia_answers WHERE answer_id IS NOT NULL GROUP BY prompt_id, answer_id;
