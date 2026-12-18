-- 145: índice das localizações por produto + armazém.
-- Sem ele, abrir o inventário geral lia as 195 mil localizações uma vez por produto (minutos).
-- Só acrescenta índice; não altera dados. Pode rodar de novo sem efeito.
DO $$
DECLARE s text;
BEGIN
  FOREACH s IN ARRAY ARRAY['db_manaus', 'db_rondonia', 'db_roraima'] LOOP
    IF to_regclass(s || '.cad_armazem_produto_locacao') IS NOT NULL THEN
      EXECUTE format('CREATE INDEX IF NOT EXISTS ix_cad_arm_prod_loc_prod ON %I.cad_armazem_produto_locacao (apl_codprod, apl_arm_id, apl_id)', s);
    END IF;
  END LOOP;
END $$;
