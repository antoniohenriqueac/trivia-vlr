-- Banimento do site (só o dono aplica): até quando a conta fica bloqueada.
-- NULL = não banida. O prazo vencido é limpo quando a conta volta a usar o site.
ALTER TABLE players ADD COLUMN banned_until INTEGER;
