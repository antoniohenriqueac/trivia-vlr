-- Chat de amigos: as mensagens vivem no Durable Object da conversa (um por par de amigos). Aqui fica só
-- o aviso de "tem mensagem nova": quantas mensagens `from_id` mandou enquanto `player_id` não estava
-- com a conversa aberta. Abrir a conversa apaga a linha.
CREATE TABLE dm_unread (
  player_id  TEXT NOT NULL REFERENCES players(id),
  from_id    TEXT NOT NULL REFERENCES players(id),
  count      INTEGER NOT NULL,
  at         INTEGER NOT NULL,
  PRIMARY KEY (player_id, from_id)
);
