-- Campeonatos (mata-mata de Duelo de Mapas). O estado inteiro (inscritos, chave, salas) fica no JSON
-- `estado`, lido e gravado pela chave primária; `versao` evita que dois pedidos ao mesmo tempo se atropelem.
CREATE TABLE IF NOT EXISTS torneios (
  code       TEXT PRIMARY KEY,
  owner_id   TEXT NOT NULL,
  nome       TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'inscricoes',
  estado     TEXT NOT NULL,
  versao     INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
-- "Meus campeonatos" e o limite de campeonatos abertos por organizador.
CREATE INDEX IF NOT EXISTS idx_torneios_owner ON torneios (owner_id, created_at DESC);
