-- =====================================================================================
-- 119 — Curva ABC sugerida e estoque mínimo recalculados toda semana NO BANCO (pg_cron)
--
-- Porte das rotinas semanais do Delphi/Oracle (package JOBS), decisão de 06/12/2026:
--   * a curva usada é a SUGERIDA, recalculada toda semana (aqui ela também vai para dbprod.curva,
--     para busca, compras e relatórios usarem a mesma);
--   * o estoque mínimo continua sendo SOBRESCRITO toda semana pelo cálculo, como no Delphi.
--
--   Oracle                                         →  PostgreSQL (em cada schema de filial)
--   JOBS.ANALISE_ESTMINIMO                          →  fn_analise_estminimo(hoje)
--     RELATORIO_PROJECAO.DIAS_COBERTURA(codprod)       dias com estoque nos últimos 90 dias
--     RELATORIO_PROJECAO.QUANTIDADE_VENDIDA(cod,90)    demanda de 90 dias (-1 = sem venda recente)
--   JOBS.PROJECAO_CURVA_PRODUTO (CALCULA_CURVA)     →  fn_projecao_curva_produto(hoje)
--   JOBS.PROJECAO_ESTMINIMO_PRODUTO                 →  fn_projecao_estminimo_produto()
--   (ordem do Oracle: análise → curva → estoque)    →  fn_projecao_produtos(hoje)
--
-- Curva (por grupo com dbgpprod.ramonegocio = 'S', vendas dos últimos 180 dias):
--   valor vendido por produto, do maior para o menor; acumulado até 80% = A, até 95% = B,
--   resto = C, sem venda = D; o primeiro do grupo é sempre A.
-- Estoque mínimo = round((demanda90 / dias de cobertura) × (dias de projeção do grupo×curva / 2) × 1,2)
--   dias de projeção em dbanalise_gpxcurva; sem venda recente (demanda -1) o produto não muda.
--
-- Diferenças do Oracle (o banco novo não tem):
--   * acertos de estoque (DBACERTO) não entram no extrato da cobertura;
--   * DBCFOP_SAIDA virou a lista fixa abaixo (conteúdo do Oracle em 06/12/2026);
--   * venda ↔ fatura: dbfecharvendas (migradas) + fatura_venda (web).
--   * a fatura emitida pelo web não preenche tipodoc 'V', tipodest 'C' nem cfop1 (grava
--     tipodoc 'N' e deixa os outros vazios): ela é reconhecida pelo vínculo em fatura_venda e
--     pelo CFOP dos itens (dbprodfat.cfop). As migradas seguem a regra do Delphi.
--
-- O AGENDAMENTO NASCE DESLIGADO: o PG ainda é homologação e quase não tem venda nos últimos
-- 180 dias — rodar agora deixaria quase tudo como curva D e zeraria estoque mínimo. Ligar
-- quando o web entrar em produção:  SELECT cron.alter_job(<jobid>, active := true);
-- Rodar na mão (uma filial):        SELECT db_manaus.fn_projecao_produtos();
-- =====================================================================================

DO $mig$
DECLARE
  s text;
BEGIN
  FOR s IN
    SELECT n.nspname FROM pg_namespace n
     WHERE n.nspname LIKE 'db\_%'
       AND to_regclass(n.nspname || '.dbprod') IS NOT NULL
       AND to_regclass(n.nspname || '.dbvenda') IS NOT NULL
       AND to_regclass(n.nspname || '.dbfatura') IS NOT NULL
       AND to_regclass(n.nspname || '.dbprodfat') IS NOT NULL
       AND to_regclass(n.nspname || '.dbent') IS NOT NULL
       AND to_regclass(n.nspname || '.dbanalise_gpxcurva') IS NOT NULL
  LOOP
    -- resultado da análise semanal (Oracle: LG_ANALISE_ESTMINIMO)
    EXECUTE format($f$
      CREATE TABLE IF NOT EXISTS %I.lg_analise_estminimo (
        codprod          varchar(6) PRIMARY KEY,
        diascobertura90  numeric NOT NULL,
        demanda90        numeric NOT NULL,
        calculado_em     timestamptz NOT NULL DEFAULT now()
      )$f$, s);

    -- histórico das execuções
    EXECUTE format($f$
      CREATE TABLE IF NOT EXISTS %I.prd_projecao_log (
        id               bigserial PRIMARY KEY,
        data_base        date NOT NULL,
        inicio           timestamptz NOT NULL DEFAULT now(),
        fim              timestamptz,
        analisados       integer,
        curvas_alteradas integer,
        estmin_alterados integer,
        erro             text
      )$f$, s);

    -- 1) análise: dias de cobertura (90 dias) e demanda (90 dias)
    EXECUTE format($f$
      CREATE OR REPLACE FUNCTION %I.fn_analise_estminimo(p_hoje date DEFAULT current_date)
      RETURNS integer LANGUAGE plpgsql SET search_path = %I, public AS $fn$
      DECLARE
        v_ini date := p_hoje - 90;
        n integer;
      BEGIN
        DELETE FROM lg_analise_estminimo;
        INSERT INTO lg_analise_estminimo (codprod, diascobertura90, demanda90)
        WITH prods AS (
          SELECT p.codprod, COALESCE(p.qtest, 0)::numeric AS qtest
            FROM dbprod p
           WHERE p.est = 'S'
             AND p.codmarca IN (
                   SELECT m.codmarca FROM dbprod p2 JOIN dbmarcas m ON m.codmarca = p2.codmarca
                    WHERE p2.excluido = 0 AND p2.est = 'S'
                      AND COALESCE(m.mar_id, 0) NOT IN (30680, 31482, 30681, 31483))
        ),
        -- extrato do item desde o início do período (UNION = sem linhas repetidas, como no Delphi)
        mov AS (
          SELECT i.codprod, g.dt_gar::date AS data, 'S'::text AS sit, i.qtde::numeric AS quant
            FROM dbitgarantiaprod i
            JOIN dbgarantiaprod g ON g.codgar = i.codgar
            JOIN dbclien c ON c.codcli = g.codcli
           WHERE g.dt_gar >= v_ini AND g.dt_gar <= p_hoje AND COALESCE(g.cancel, 'N') = 'N'
          UNION
          SELECT iv.codprod, v.data::date, 'S', iv.qtd::numeric
            FROM dbvenda v
            JOIN dbitvenda iv ON iv.codvenda = v.codvenda
            JOIN dbclien c ON c.codcli = v.codcli
           WHERE v.data >= v_ini AND v.data <= p_hoje
             AND COALESCE(v.cancel, 'N') = 'N' AND v.status = 'F'
             AND v.codcli NOT IN (SELECT codcli FROM dbclien_filial WHERE codcli IS NOT NULL)
          UNION
          SELECT ie.codprod, e.dtent::date, 'E', ie.quant - COALESCE(ie.quant_filial, 0)
            FROM dbent e
            JOIN dbitent ie ON ie.codent = e.codent
            JOIN dbcredor c ON c.cod_credor = e.cod_credor
           WHERE e.dtent::date BETWEEN v_ini AND p_hoje AND COALESCE(e.status, '') <> 'C'
        ),
        liquido AS (
          SELECT codprod, SUM(CASE WHEN sit = 'E' THEN quant ELSE -quant END) AS q FROM mov GROUP BY codprod
        ),
        -- estoque antes de cada movimento (partindo do estoque no início do período)
        ord AS (
          SELECT m.codprod, m.data, m.sit,
                 pr.qtest - COALESCE(l.q, 0)
                   + COALESCE(SUM(CASE WHEN m.sit = 'E' THEN m.quant ELSE -m.quant END) OVER w_ant, 0) AS est_antes,
                 COALESCE(LAG(m.data) OVER w, v_ini) AS data_ant
            FROM mov m
            JOIN prods pr ON pr.codprod = m.codprod
            LEFT JOIN liquido l ON l.codprod = m.codprod
          WINDOW w AS (PARTITION BY m.codprod ORDER BY m.data, m.sit, m.quant),
                 w_ant AS (PARTITION BY m.codprod ORDER BY m.data, m.sit, m.quant
                           ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING)
        ),
        -- dias sem estoque: do movimento anterior até a entrada que repôs o estoque zerado
        falta AS (
          SELECT codprod, SUM(CASE WHEN sit = 'E' AND est_antes <= 0 THEN data - data_ant ELSE 0 END) AS dias
            FROM ord GROUP BY codprod
        ),
        -- vendas faturadas a cliente (não filial) com CFOP de saída (Oracle: DBCFOP_SAIDA)
        vfat AS (
          SELECT DISTINCT pf.codprod, pf.codvenda, f.data::date AS dfat
            FROM dbprodfat pf
            JOIN dbfatura f ON f.codfat = pf.codfat
            JOIN dbvenda v ON v.codvenda = pf.codvenda
           WHERE COALESCE(v.cancel, 'N') = 'N' AND v.status = 'F' AND COALESCE(f.cancel, 'N') = 'N'
             AND (   -- emitida pelo Delphi (migrada)
                     (f.tipodoc = 'V' AND f.tipodest = 'C'
                      AND COALESCE(f.cfop1, '0') IN ('0','5102','5110','5403','5405','5551','5922','6102','6108',
                                                    '6110','6117','6403','6404','7102'))
                     -- emitida pelo web: vínculo em fatura_venda + CFOP do item
                  OR (EXISTS (SELECT 1 FROM fatura_venda w
                               WHERE w.codfat = f.codfat AND w.codvenda = v.codvenda
                                 AND COALESCE(w.status, '') <> 'cancelado')
                      AND COALESCE(pf.cfop, '0') IN ('5102','5110','5403','5405','5551','5922','6102','6108',
                                                    '6110','6117','6403','6404','7102')))
             AND v.codcli NOT IN (SELECT codcli FROM dbclien_filial WHERE codcli IS NOT NULL)
             AND f.data >= date_trunc('month', p_hoje - 240) AND f.data <= p_hoje - 1
        ),
        -- só tem demanda quem vendeu entre o 1º dia do mês de 240 dias atrás e 60 dias atrás
        tem AS (
          SELECT DISTINCT codprod FROM vfat
           WHERE dfat BETWEEN date_trunc('month', p_hoje - 240)::date AND p_hoje - 60
        ),
        dem AS (
          SELECT vf.codprod, SUM(COALESCE(iv.qtd, 0)) AS qtd
            FROM (SELECT DISTINCT codprod, codvenda FROM vfat
                   WHERE dfat >= date_trunc('month', p_hoje - 90)::date) vf
            JOIN dbitvenda iv ON iv.codvenda = vf.codvenda AND iv.codprod = vf.codprod
           GROUP BY vf.codprod
        )
        SELECT pr.codprod,
               90 - COALESCE(fa.dias, 0),
               CASE WHEN t.codprod IS NULL THEN -1 ELSE COALESCE(d.qtd, 0) END
          FROM prods pr
          LEFT JOIN falta fa ON fa.codprod = pr.codprod
          LEFT JOIN tem t ON t.codprod = pr.codprod
          LEFT JOIN dem d ON d.codprod = pr.codprod;
        GET DIAGNOSTICS n = ROW_COUNT;
        RETURN n;
      END $fn$$f$, s, s);

    -- 2) curva sugerida (180 dias) por grupo ramo de negócio; vai também para dbprod.curva
    EXECUTE format($f$
      CREATE OR REPLACE FUNCTION %I.fn_projecao_curva_produto(p_hoje date DEFAULT current_date)
      RETURNS integer LANGUAGE plpgsql SET search_path = %I, public AS $fn$
      DECLARE
        v_ini date := p_hoje - 180;
        n integer;
      BEGIN
        WITH liga AS (
          -- migradas: dbfecharvendas + regra do Delphi (cliente, CFOP de venda no cabeçalho)
          SELECT fv.codvenda, fv.codfat
            FROM dbfecharvendas fv JOIN dbfatura f ON f.codfat = fv.codfat
           WHERE f.tipodest = 'C'
             AND COALESCE(f.cfop1, '0') IN ('5102','5403','5405','5922','6108','6404','6403','6102','0','7102','6117')
          UNION
          -- web: fatura_venda + algum item com CFOP de venda (o web não preenche tipodest/cfop1)
          SELECT w.codvenda, w.codfat
            FROM fatura_venda w
           WHERE COALESCE(w.status, '') <> 'cancelado'
             AND EXISTS (SELECT 1 FROM dbprodfat x
                          WHERE x.codfat = w.codfat
                            AND x.cfop IN ('5102','5403','5405','5922','6108','6404','6403','6102','7102','6117'))
        ),
        vendas AS (
          SELECT iv.codprod, COALESCE(iv.qtd, 0)::numeric * COALESCE(iv.prunit, 0) AS valor
            FROM dbvenda v
            JOIN liga fv ON fv.codvenda = v.codvenda
            JOIN dbfatura f ON f.codfat = fv.codfat
            JOIN dbitvenda iv ON iv.codvenda = v.codvenda
           WHERE COALESCE(f.cancel, 'N') = 'N'
             AND v.status = 'F' AND COALESCE(v.cancel, 'N') = 'N'
             AND v.data >= v_ini AND v.data <= p_hoje
          UNION ALL
          SELECT iv.codprod, COALESCE(iv.qtd, 0)::numeric * COALESCE(iv.prunit, 0)
            FROM dbvenda v
            JOIN dbitvenda iv ON iv.codvenda = v.codvenda
           WHERE v.status = 'F' AND COALESCE(v.cancel, 'N') = 'N' AND v.tipo = '1'
             AND v.data >= v_ini AND v.data <= p_hoje
        ),
        val AS (
          SELECT p.codgpp, p.codprod, ROUND(COALESCE(SUM(vd.valor), 0), 2) AS valor
            FROM dbprod p
            JOIN dbgpprod g ON g.codgpp = p.codgpp AND g.ramonegocio = 'S'
            LEFT JOIN vendas vd ON vd.codprod = p.codprod
           GROUP BY p.codgpp, p.codprod
        ),
        cls AS (
          SELECT codprod,
                 CASE
                   WHEN valor = 0 THEN 'D'
                   WHEN rn = 1 THEN 'A'
                   WHEN acum <= total * 0.80 THEN 'A'
                   WHEN acum <= total * 0.95 THEN 'B'
                   ELSE 'C'
                 END AS curva
            FROM (SELECT codprod, valor,
                         SUM(valor) OVER (PARTITION BY codgpp ORDER BY valor DESC, codprod
                                          ROWS UNBOUNDED PRECEDING) AS acum,
                         SUM(valor) OVER (PARTITION BY codgpp) AS total,
                         ROW_NUMBER() OVER (PARTITION BY codgpp ORDER BY valor DESC, codprod) AS rn
                    FROM val) x
        )
        UPDATE dbprod p
           SET curva_sugerido = c.curva,
               curva = c.curva
          FROM cls c
         WHERE p.codprod = c.codprod
           AND (p.curva_sugerido IS DISTINCT FROM c.curva OR p.curva IS DISTINCT FROM c.curva);
        GET DIAGNOSTICS n = ROW_COUNT;
        RETURN n;
      END $fn$$f$, s, s);

    -- 3) estoque mínimo pela curva sugerida (sobrescreve qtestmin, como no Delphi)
    EXECUTE format($f$
      CREATE OR REPLACE FUNCTION %I.fn_projecao_estminimo_produto()
      RETURNS integer LANGUAGE plpgsql SET search_path = %I, public AS $fn$
      DECLARE n integer;
      BEGIN
        WITH proj AS (
          SELECT DISTINCT ON (codgpp, curva) codgpp, curva, diasprojecao
            FROM dbanalise_gpxcurva ORDER BY codgpp, curva, diasprojecao DESC
        ),
        calc AS (
          SELECT p.codprod,
                 CASE WHEN e.diascobertura90 <= 0 THEN 0
                      ELSE ROUND((e.demanda90 / e.diascobertura90) * (a.diasprojecao::numeric / 2) * 1.2)
                 END::integer AS qmin
            FROM dbprod p
            JOIN dbmarcas m ON m.codmarca = p.codmarca
            JOIN lg_analise_estminimo e ON e.codprod = p.codprod
            JOIN dbgpprod g ON g.codgpp = p.codgpp
            JOIN proj a ON a.codgpp = p.codgpp AND a.curva = p.curva_sugerido
           WHERE p.est = 'S' AND p.inf NOT IN ('D', 'S', '^')
             AND p.curva_sugerido IS NOT NULL
             AND COALESCE(m.mar_id, 0) NOT IN (30680, 30681, 31482, 31483)
             AND e.demanda90 <> -1
        )
        UPDATE dbprod p
           SET qtestmin_sugerido = c.qmin,
               qtestmin = c.qmin
          FROM calc c
         WHERE p.codprod = c.codprod
           AND (p.qtestmin_sugerido IS DISTINCT FROM c.qmin OR p.qtestmin IS DISTINCT FROM c.qmin);
        GET DIAGNOSTICS n = ROW_COUNT;
        RETURN n;
      END $fn$$f$, s, s);

    -- 4) as três na ordem do Oracle, com registro em prd_projecao_log
    EXECUTE format($f$
      CREATE OR REPLACE FUNCTION %I.fn_projecao_produtos(p_hoje date DEFAULT current_date)
      RETURNS text LANGUAGE plpgsql SET search_path = %I, public AS $fn$
      DECLARE
        v_log bigint;
        a integer; c integer; e integer;
      BEGIN
        INSERT INTO prd_projecao_log (data_base) VALUES (p_hoje) RETURNING id INTO v_log;
        a := fn_analise_estminimo(p_hoje);
        c := fn_projecao_curva_produto(p_hoje);
        e := fn_projecao_estminimo_produto();
        UPDATE prd_projecao_log
           SET fim = now(), analisados = a, curvas_alteradas = c, estmin_alterados = e
         WHERE id = v_log;
        RETURN format('%%s: %%s analisados, %%s curvas e %%s estoques mínimos alterados', current_schema(), a, c, e);
      END $fn$$f$, s, s);
  END LOOP;
END
$mig$;

-- Agendamento semanal (domingo 06:00 de Manaus = 10:00 UTC), criado DESLIGADO.
DO $cron$
DECLARE
  v_cmd text;
  v_id  bigint;
BEGIN
  IF to_regclass('cron.job') IS NULL THEN
    RAISE NOTICE 'pg_cron não instalado: agendamento não criado (rodar fn_projecao_produtos na mão)';
    RETURN;
  END IF;
  SELECT string_agg(format('SELECT %I.fn_projecao_produtos();', n.nspname), ' ' ORDER BY n.nspname)
    INTO v_cmd
    FROM pg_namespace n
   WHERE n.nspname LIKE 'db\_%'
     AND to_regprocedure(n.nspname || '.fn_projecao_produtos(date)') IS NOT NULL;
  IF v_cmd IS NULL THEN RETURN; END IF;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'projecao_curva_estminimo_semanal';
  SELECT cron.schedule('projecao_curva_estminimo_semanal', '0 10 * * 0', v_cmd) INTO v_id;
  PERFORM cron.alter_job(v_id, active := false);
END
$cron$;
