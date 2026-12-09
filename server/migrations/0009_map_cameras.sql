-- Onde cada foto do modo Mapas foi tirada, marcado pelo dono do site na página #/cameras.
-- Histórico (só cresce): a posição que vale num dia é a última marcação feita ANTES desse dia
-- começar (meia-noite de Brasília) — assim a diária de hoje nunca muda no meio do dia.
-- x/y NULL = marcação apagada (a foto volta para o marcador do callout).
CREATE TABLE map_cameras_log (
  foto_id TEXT NOT NULL,
  x       REAL,
  y       REAL,
  at      INTEGER NOT NULL,
  PRIMARY KEY (foto_id, at)
);
