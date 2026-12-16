-- Trivia VLR · o elo do competitivo passa a sair do rating, por faixas (como no GeoGuessr).
--
-- Antes a liga só mudava na virada da semana, pela posição no grupo. Agora cada degrau da escada
-- (Ferro I … Imortal III, Radiante) tem um piso de rating, e o jogador sobe ou cai ao fim de cada partida.
-- Aqui todo mundo que já terminou a colocação é recalculado pelo rating que tem hoje.
-- Os pisos são os de `src/game/elo.ts` (PISOS); a soma abaixo dá o degrau (0 a 24).
UPDATE ranked_players
   SET league = MIN(8, ((rating >= 850) + (rating >= 880) + (rating >= 910) + (rating >= 940) + (rating >= 970) + (rating >= 1000) + (rating >= 1030) + (rating >= 1060) + (rating >= 1090) + (rating >= 1120) + (rating >= 1150) + (rating >= 1180) + (rating >= 1215) + (rating >= 1250) + (rating >= 1285) + (rating >= 1320) + (rating >= 1355) + (rating >= 1390) + (rating >= 1430) + (rating >= 1470) + (rating >= 1510) + (rating >= 1550) + (rating >= 1590) + (rating >= 1630)) / 3),
       division = CASE WHEN ((rating >= 850) + (rating >= 880) + (rating >= 910) + (rating >= 940) + (rating >= 970) + (rating >= 1000) + (rating >= 1030) + (rating >= 1060) + (rating >= 1090) + (rating >= 1120) + (rating >= 1150) + (rating >= 1180) + (rating >= 1215) + (rating >= 1250) + (rating >= 1285) + (rating >= 1320) + (rating >= 1355) + (rating >= 1390) + (rating >= 1430) + (rating >= 1470) + (rating >= 1510) + (rating >= 1550) + (rating >= 1590) + (rating >= 1630)) >= 24 THEN 1 ELSE ((rating >= 850) + (rating >= 880) + (rating >= 910) + (rating >= 940) + (rating >= 970) + (rating >= 1000) + (rating >= 1030) + (rating >= 1060) + (rating >= 1090) + (rating >= 1120) + (rating >= 1150) + (rating >= 1180) + (rating >= 1215) + (rating >= 1250) + (rating >= 1285) + (rating >= 1320) + (rating >= 1355) + (rating >= 1390) + (rating >= 1430) + (rating >= 1470) + (rating >= 1510) + (rating >= 1550) + (rating >= 1590) + (rating >= 1630)) % 3 + 1 END
 WHERE league IS NOT NULL;
