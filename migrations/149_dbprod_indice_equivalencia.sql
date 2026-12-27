-- 149: índice no grupo de equivalência do produto (dbprod.codgpe).
-- Usado para somar estoque e venda dos equivalentes na Reposição de Estoque
-- e para listar equivalentes no cadastro de produtos e na venda (F9).
-- Só cria índice: não altera dados.
CREATE INDEX IF NOT EXISTS ix_dbprod_codgpe
  ON db_manaus.dbprod (codgpe)
  WHERE codgpe IS NOT NULL;
