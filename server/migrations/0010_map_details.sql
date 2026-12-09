-- Detalhes das fotos do modo Mapas, marcados pelo dono do site na página #/detalhes:
-- um ponto NA FOTO (fx, fy) e o lugar dele NO MINIMAPA (x, y), tudo normalizado em 0..1.
-- Histórico (só cresce): vale a última linha de cada (foto_id, slot).
-- estado: 'ok' (detalhe marcado) · 'sem' (foto sem detalhe bom: fica valendo a câmera) ·
--         'descartada' (foto nova recusada) · 'apagada' (volta a ficar pendente).
-- Ainda NÃO é usado pelo jogo: só a ferramenta de marcação lê e escreve aqui.
CREATE TABLE map_details_log (
  foto_id TEXT NOT NULL,
  slot    INTEGER NOT NULL DEFAULT 0,
  estado  TEXT NOT NULL,
  fx      REAL,
  fy      REAL,
  x       REAL,
  y       REAL,
  at      INTEGER NOT NULL,
  PRIMARY KEY (foto_id, slot, at)
);
