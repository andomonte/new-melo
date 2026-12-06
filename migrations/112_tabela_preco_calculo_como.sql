-- 112_tabela_preco_calculo_como.sql  (05/12/2026)
-- Tabela de preço nova (8, 9) calcula o preço com a mesma regra de impostos da tabela de onde
-- foi iniciada. A fórmula (calcularPrecoVenda) muda por código: 3/4/5 usam o divisor de fora do
-- estado e zeram IPI/II, 7 zera IPI, 0/1/2/7 zeram II. Uma tabela 8 copiada da ZFM (1) precisa
-- continuar calculando como 1 quando a entrada confirmar o preço ou na Análise de Margem.
--
--   cad_tabela_preco.calculo_como  tipo cuja regra vale para esta tabela (NULL = o próprio tipo)
--
-- Preenchido pela tela Tabelas de Preço ao "Preencher preços" a partir de outra tabela.
-- Nenhum preço é alterado. Idempotente.
-- Obs.: as 3 filiais usam a mesma sequência de id (db_manaus.dbformacaoprvenda_id_seq), já em dia.

DO $mig$
DECLARE
  s text;
BEGIN
  FOR s IN
    SELECT table_schema FROM information_schema.tables
     WHERE table_name = 'cad_tabela_preco' AND table_schema LIKE 'db\_%' ORDER BY 1
  LOOP
    EXECUTE format('ALTER TABLE %I.cad_tabela_preco ADD COLUMN IF NOT EXISTS calculo_como smallint', s);
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.table_constraints
       WHERE table_schema = s AND table_name = 'cad_tabela_preco'
         AND constraint_name = 'ck_cad_tabela_preco_calculo_como'
    ) THEN
      EXECUTE format('ALTER TABLE %I.cad_tabela_preco ADD CONSTRAINT ck_cad_tabela_preco_calculo_como
                        CHECK (calculo_como IS NULL OR calculo_como BETWEEN 0 AND 7)', s);
    END IF;
    RAISE NOTICE '%: calculo_como ok', s;
  END LOOP;
END
$mig$;
