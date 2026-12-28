-- 152 — Discrepância da Reposição: limite de 10% do sugerido, para mais e para menos (decisão de 28/12).
-- Antes era 20% (migration 150). O valor mínimo de R$ 400 continua. Segue editável em Parâmetros.
ALTER TABLE db_manaus.cmp_reposicao_parametro ALTER COLUMN pct_discrepancia SET DEFAULT 10;
UPDATE db_manaus.cmp_reposicao_parametro SET pct_discrepancia = 10 WHERE pct_discrepancia = 20;
