-- Passe: as missões (diárias e semanais) que cada jogador já completou. Os pontos do passe são a soma
-- desta tabela; os prêmios liberados ficam em player_skins ("px:…", origem 'passe' ou 'legado').
-- `chave`: "d:<AAAA-MM-DD>:<missão>" ou "s:<segunda-feira>:<missão>" (a mesma missão não conta duas vezes).
CREATE TABLE IF NOT EXISTS passe_missoes (
  player_id  TEXT NOT NULL REFERENCES players(id),
  chave      TEXT NOT NULL,
  pontos     INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (player_id, chave)
);
