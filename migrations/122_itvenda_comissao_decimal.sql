-- 122: comissão dos itens de venda com casas decimais, como no Oracle.
--
-- dbitvenda.comissaovend e comissao_operador são NUMBER no Oracle (percentual, ex.: 5.5) e foram
-- criadas como bigint no PG, o que arredondava a comissão na importação. Passam a numeric(9,4)
-- em todo schema que tiver a tabela. Os valores já arredondados são recarregados do Oracle à parte
-- (scripts/atualizar-pg-do-oracle.cjs --so-comissao).
--
-- Volta: ALTER ... TYPE bigint USING round(<coluna>) (perde as casas decimais).

DO $$
DECLARE s text;
BEGIN
  FOR s IN
    SELECT c.table_schema FROM information_schema.columns c
     WHERE c.table_name = 'dbitvenda' AND c.column_name = 'comissaovend' AND c.data_type = 'bigint'
       AND (c.table_schema LIKE 'db\_%' OR c.table_schema = 'public')
  LOOP
    EXECUTE format('ALTER TABLE %I.dbitvenda ALTER COLUMN comissaovend TYPE numeric(9,4), ALTER COLUMN comissao_operador TYPE numeric(9,4)', s);
  END LOOP;
END $$;
