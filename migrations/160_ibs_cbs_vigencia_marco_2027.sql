-- =====================================================================================
-- 160 — IBS/CBS: regras de 2027 passam a valer em 01/03/2027 (adiamento) — 30/12/2026
--
-- A 140 escolhia as regras pelo ANO da data fiscal: em 01/01/2027 a nota já sairia com CBS 10,4%,
-- IBS 0,05 + 0,05 e PIS/COFINS extintos. O governo adiou a virada para 01/03/2027 (informado pelo
-- usuário). Até lá continua o regime de 2026 (CBS 0,9%, IBS UF 0,1%, PIS/COFINS normais).
--
-- Como fica:
--   * fis_ibscbs_ano ganha vigencia_inicio (2026 → 01/01/2026, 2027 → 01/03/2027, 2028 → 01/01/2028);
--   * fis_ano_ibscbs() = o ano da tabela vigente na data fiscal (ano com vigencia_inicio <= data);
--   * calcular_ibs_cbs e calcular_pis_cofins_saida trocam "extract(year FROM fis_data_fiscal())"
--     por fis_ano_ibscbs(). Nada mais muda nelas.
-- Se a data mudar de novo: UPDATE fis_ibscbs_ano SET vigencia_inicio = '...' WHERE ano = 2027;
--
-- Simular antes da hora continua igual: SET LOCAL sysmelo.data_fiscal = '2027-03-01'.
-- Idempotente. Volta: trocar fis_ano_ibscbs() de volta pelo extract nas duas funções.
-- =====================================================================================

DO $mig$
DECLARE
  s text;
  f oid;
  qtd integer;
  def text;
  novo text;
  antigo constant text := 'extract(year FROM %s.fis_data_fiscal())';
BEGIN
  FOR s IN
    SELECT DISTINCT ns.nspname FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
     WHERE p.proname = 'calcular_ibs_cbs' AND ns.nspname LIKE 'db\_%'
     ORDER BY 1
  LOOP
    EXECUTE format('ALTER TABLE %I.fis_ibscbs_ano ADD COLUMN IF NOT EXISTS vigencia_inicio date', s);
    EXECUTE format($q$UPDATE %I.fis_ibscbs_ano
                         SET vigencia_inicio = CASE WHEN ano = 2027 THEN DATE '2027-03-01' ELSE make_date(ano, 1, 1) END
                       WHERE vigencia_inicio IS NULL$q$, s);
    EXECUTE format('ALTER TABLE %I.fis_ibscbs_ano ALTER COLUMN vigencia_inicio SET NOT NULL', s);
    EXECUTE format($q$COMMENT ON COLUMN %I.fis_ibscbs_ano.vigencia_inicio IS
      'Dia em que as regras do ano passam a valer (migration 160: 2027 adiado para 01/03/2027)'$q$, s);

    EXECUTE format($f$
      CREATE OR REPLACE FUNCTION %1$I.fis_ano_ibscbs() RETURNS integer
      LANGUAGE sql STABLE AS $b$
        SELECT COALESCE(
          (SELECT x.ano FROM %1$I.fis_ibscbs_ano x
            WHERE x.vigencia_inicio <= %1$I.fis_data_fiscal()
            ORDER BY x.vigencia_inicio DESC LIMIT 1),
          extract(year FROM %1$I.fis_data_fiscal())::integer)
      $b$$f$, s);

    -- calcular_ibs_cbs e calcular_pis_cofins_saida: só as versões que usam o ano da data fiscal
    -- (Rondônia/Roraima têm uma sobrecarga antiga, com o tipo de contexto de outro schema, sem ela).
    qtd := 0;
    FOR f IN
      SELECT p.oid FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
       WHERE ns.nspname = s AND p.proname IN ('calcular_ibs_cbs', 'calcular_pis_cofins_saida')
         AND (position('fis_data_fiscal' IN pg_get_functiondef(p.oid)) > 0
              OR position('fis_ano_ibscbs' IN pg_get_functiondef(p.oid)) > 0)
    LOOP
      def := pg_get_functiondef(f);
      novo := replace(replace(def, format(antigo, s) || '::integer', format('%s.fis_ano_ibscbs()', s)),
                      format(antigo, s), format('%s.fis_ano_ibscbs()', s));
      IF novo <> def THEN
        EXECUTE novo;
      END IF;
      IF position(format(antigo, s) IN novo) > 0 THEN
        RAISE EXCEPTION 'Sobrou o ano da data fiscal em % (%)', f::regprocedure, s;
      END IF;
      qtd := qtd + 1;
    END LOOP;
    IF qtd <> 2 THEN
      RAISE EXCEPTION 'Esperava 2 funções com a regra do ano em %, achei %', s, qtd;
    END IF;

    RAISE NOTICE 'IBS/CBS: vigência de 2027 em 01/03/2027 aplicada em %', s;
  END LOOP;
END
$mig$;
