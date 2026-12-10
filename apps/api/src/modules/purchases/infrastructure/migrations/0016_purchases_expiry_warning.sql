-- purchases (F2.4, D-13 aviso prévio): marca UMA vez por compra pendente que o
-- paciente já foi avisado da expiração próxima. O job faz UPDATE condicional
-- (expiry_warned_at IS NULL) — idempotente por construção, sem evento duplicado.
ALTER TABLE purchases.purchases ADD COLUMN expiry_warned_at timestamptz NULL;
