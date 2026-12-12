-- Publicação dos detalhes das fotos: o dono marca à vontade e só o que foi PUBLICADO vale no jogo.
-- Cada linha é uma publicação (histórico, só cresce); vale a mais recente: entram no jogo os
-- detalhes marcados antes desse instante. Antes desta tabela, valiam sozinhos no dia seguinte.
CREATE TABLE map_details_publish (
  at INTEGER NOT NULL PRIMARY KEY
);
-- Tudo o que já estava marcado até aqui começa publicado.
INSERT INTO map_details_publish (at) VALUES (CAST(strftime('%s', 'now') AS INTEGER) * 1000);
