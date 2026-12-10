-- credits (F2.3): lote totalmente estornado chega a total = 0 (todos os créditos
-- devolvidos via REVERSE) — situação legítima e auditável (o ledger aponta para o
-- lote). O CHECK original (total > 0, migração 0013) barrava esse estado final
-- válido; relaxado para total >= 0. Migrações aplicadas são imutáveis (§8.3),
-- logo a correção vem em arquivo novo.
ALTER TABLE credits.credit_lots DROP CONSTRAINT credit_lots_total_check;
ALTER TABLE credits.credit_lots ADD CONSTRAINT credit_lots_total_check CHECK (total >= 0);
