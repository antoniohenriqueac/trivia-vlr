-- O dono do site joga o competitivo, mas fica fora dos grupos e dos rankings.
-- Tira dele as entradas de grupo de semanas ainda abertas (as fechadas ficam como histórico) e acerta o tamanho dos grupos.
UPDATE ranked_groups SET size = MAX(0, size - 1)
 WHERE id IN (SELECT e.group_id FROM ranked_entries e JOIN players p ON p.id = e.player_id WHERE p.nickname_key = 'opalatv' AND e.result IS NULL);
DELETE FROM ranked_entries
 WHERE result IS NULL AND player_id IN (SELECT id FROM players WHERE nickname_key = 'opalatv');
