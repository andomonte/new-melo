-- 123: índices em dbprodfat e fatura_venda.
--
-- dbprodfat (itens da fatura) não tinha índice nenhum: com a carga do Oracle de 06/12/2026 passou de
-- ~400 para ~900 mil linhas, e qualquer busca por fatura ou venda (comissão, DANFE, consultas) lia a
-- tabela inteira. fatura_venda só tinha a PK (id).
-- Só cria índices (não altera dados). Volta: DROP INDEX dos nomes abaixo.

DO $$
DECLARE s text;
BEGIN
  FOR s IN SELECT table_schema FROM information_schema.tables WHERE table_name = 'dbprodfat' AND (table_schema LIKE 'db\_%' OR table_schema = 'public')
  LOOP
    EXECUTE format('CREATE INDEX IF NOT EXISTS ix_dbprodfat_codfat ON %I.dbprodfat (codfat)', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS ix_dbprodfat_codvenda ON %I.dbprodfat (codvenda)', s);
  END LOOP;
  FOR s IN SELECT table_schema FROM information_schema.tables WHERE table_name = 'fatura_venda' AND (table_schema LIKE 'db\_%' OR table_schema = 'public')
  LOOP
    EXECUTE format('CREATE INDEX IF NOT EXISTS ix_fatura_venda_codfat ON %I.fatura_venda (codfat)', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS ix_fatura_venda_codvenda ON %I.fatura_venda (codvenda)', s);
  END LOOP;
END $$;
