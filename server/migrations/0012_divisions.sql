-- Divisões: cada liga (menos o Radiante) tem os níveis 1, 2 e 3 (1 = o mais baixo). Na virada o jogador
-- sobe ou cai de divisão; passando da 3, vai para a divisão 1 da liga de cima.
-- Quem já tinha liga começa na divisão 1 dela.
ALTER TABLE ranked_players ADD COLUMN division INTEGER NOT NULL DEFAULT 1;
-- A divisão do jogador na semana e a que ele ficou depois da virada.
ALTER TABLE ranked_entries ADD COLUMN division INTEGER NOT NULL DEFAULT 1;
ALTER TABLE ranked_entries ADD COLUMN new_division INTEGER;
