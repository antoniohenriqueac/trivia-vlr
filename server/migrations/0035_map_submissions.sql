-- Fotos de mapas enviadas pelos jogadores (#/mapas/enviar). A imagem fica no R2 (binding AVATARS,
-- chave "mapas/<id>.<ext>"); aqui ficam de quem é, o mapa, onde o jogador disse que a câmera estava
-- e a decisão do dono do site.
--   id: 16 dígitos hex sorteados; é também o nome neutro do arquivo (não diz o lugar).
--   status: 'pendente' (esperando o dono) · 'aprovada' (vira foto nova do jogo, id "com-<id>") · 'recusada'.
--   x, y: a câmera no minimapa (0..1). Na aprovação fica a posição que o dono confirmou.
--   foto: o endereço público da imagem (https://<worker>/api/mapas/fotos/<id>.<ext>).
-- A foto aprovada entra no jogo como as outras fotos novas: com a câmera marcada, a partir do dia
-- seguinte; nos modos de zoom e no competitivo, quando o dono marcar e publicar um detalhe nela.
CREATE TABLE map_submissions (
  id          TEXT PRIMARY KEY,
  player_id   TEXT NOT NULL,
  mapa        TEXT NOT NULL,
  x           REAL NOT NULL,
  y           REAL NOT NULL,
  foto        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pendente',
  motivo      TEXT,
  created_at  INTEGER NOT NULL,
  reviewed_at INTEGER
);
-- "Os meus envios" e a contagem de pendentes do jogador, sem varrer a tabela.
CREATE INDEX map_submissions_player ON map_submissions (player_id, created_at);
-- A fila do dono (por status) e "qual foi a última decisão?" (confere se o retrato está em dia).
CREATE INDEX map_submissions_status ON map_submissions (status, created_at);
CREATE INDEX map_submissions_reviewed ON map_submissions (reviewed_at);
