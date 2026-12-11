-- Indique um amigo: quem criou a conta pelo link de convite de quem. Uma linha por conta indicada
-- (cada conta só é indicada por uma pessoa). A indicação "vale" quando o indicado joga 3 dias de diário.
CREATE TABLE referrals (
  invited_id  TEXT PRIMARY KEY REFERENCES players(id),
  inviter_id  TEXT NOT NULL REFERENCES players(id),
  created_at  INTEGER NOT NULL
);
CREATE INDEX referrals_inviter ON referrals (inviter_id);
