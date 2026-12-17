-- Tudo liberado pelo dono: a conta tem todas as skins e todos os prêmios do passe, como a do dono (para streamers e parceiros).
ALTER TABLE players ADD COLUMN all_unlocked INTEGER NOT NULL DEFAULT 0;
