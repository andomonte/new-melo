-- 147: custo, preço e quantidades do histórico de inventário com casas decimais.
--      dbinventario_melo já existia no Postgres com numeric(38,0) e a carga do Oracle perdeu os
--      centavos de c_merc e pr_venda. Depois desta migration: node scripts/carregar-historico-inventario.cjs --gravar
--      (só troca o que veio do Oracle). As contagens do web recebem o preço do cadastro de novo.
-- Idempotente. Volta: não precisa (só aumenta a precisão).
DO $mig$
DECLARE
  s text;
  c record;
BEGIN
  FOR s IN
    SELECT table_schema FROM information_schema.tables
     WHERE table_name = 'dbinventario_melo' AND table_schema LIKE 'db\_%' ORDER BY 1
  LOOP
    FOR c IN
      SELECT column_name FROM information_schema.columns
       WHERE table_schema = s AND table_name = 'dbinventario_melo' AND numeric_scale = 0 AND data_type = 'numeric'
         AND column_name IN ('c_merc', 'pr_venda', 'qtd_ant', 'qtd_cont', 'qtd_final', 'ajuste')
    LOOP
      EXECUTE format('ALTER TABLE %I.dbinventario_melo ALTER COLUMN %I TYPE numeric', s, c.column_name);
    END LOOP;
    EXECUTE format($q$
      UPDATE %1$I.dbinventario_melo h SET c_merc = p.prcompra, pr_venda = p.prvenda
        FROM %1$I.dbprod p
       WHERE p.codprod = h.codprod AND h.inventario_item_id IS NOT NULL
         AND h.c_merc = round(p.prcompra) AND h.pr_venda = round(p.prvenda)$q$, s);
  END LOOP;
END
$mig$;
