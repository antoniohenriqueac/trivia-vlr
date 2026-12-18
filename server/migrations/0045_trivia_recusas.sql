-- O que os jogadores digitaram na Trivia e não foi aceito, por pergunta: só o texto e quantas vezes
-- (sem ligar à conta de ninguém). Serve para o dono achar respostas e grafias que faltam no catálogo.
CREATE TABLE trivia_recusas (
  prompt_id TEXT NOT NULL,
  chave     TEXT NOT NULL,              -- o texto normalizado (sem acento, caixa ou pontuação)
  exemplo   TEXT NOT NULL,              -- como foi digitado da primeira vez
  sugestao  TEXT NOT NULL DEFAULT '',   -- a resposta do "Você quis dizer…?", se o jogo sugeriu uma
  n         INTEGER NOT NULL DEFAULT 1,
  ultima_at INTEGER NOT NULL,
  PRIMARY KEY (prompt_id, chave)
);
