-- Flash (o mapa pela foto que pisca): como todo mundo foi em cada carta do dia, para a tela de
-- resultado ("acertaram de primeira", "o erro mais comum", "melhor que X%").
-- carta 0..4 = as cartas; carta 5 = o dia inteiro.
-- chave: '1'..'5' = acertou nessa olhada; 'x' = não acertou; 'm:<mapa>' = chutou esse mapa errado;
--        no dia inteiro, 'e<olhadas gastas sem acertar>' (e0..e25).
CREATE TABLE IF NOT EXISTS flash_tally (
  date  TEXT NOT NULL,     -- AAAA-MM-DD em America/Sao_Paulo
  carta INTEGER NOT NULL,
  chave TEXT NOT NULL,
  n     INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date, carta, chave)
);

-- Cada jogador (ou IP, sem conta) conta uma vez por carta e por dia.
CREATE TABLE IF NOT EXISTS flash_seen (
  date  TEXT NOT NULL,
  carta INTEGER NOT NULL,
  who   TEXT NOT NULL,
  PRIMARY KEY (date, carta, who)
);
