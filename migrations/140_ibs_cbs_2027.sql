-- =====================================================================================
-- 140 — IBS/CBS por ano de emissão (prepara 2027) — decisão de 17/12/2026
--
-- Até aqui o motor (calcular_imposto_item → calcular_ibs_cbs) usava SEMPRE as alíquotas-teste
-- de 2026 (CBS 0,9%, IBS UF 0,1%). A partir de 01/01/2027 (LC 214/2025):
--   * CBS = alíquota de referência − 0,1 p.p. (art. 347). Referência 2027 = 10,5%
--     (Resolução do Senado de 11/12/2026) → 10,4%.
--   * IBS = 0,05% estadual + 0,05% municipal (art. 344).
--   * PIS/COFINS deixam de existir (EC 132, art. 126 ADCT) → saída com CST 08 e valor zero.
--   * Zona Franca: CBS zero na venda de bem de ORIGEM NACIONAL de quem está na ZFM para
--     quem está na ZFM (art. 451); o IBS continua. Importado paga CBS normal.
--   * ZFM (art. 445) e ALC (art. 463) vindos de fora: alíquota zero só para bem nacional.
--
-- O ano vem da "data fiscal": a data de hoje em Manaus, ou a data forçada na sessão
-- (SET LOCAL sysmelo.data_fiscal = '2027-01-04') — usada SÓ para simular 2027 antes da hora.
-- Em 2026 o resultado é idêntico ao de antes (mesmas alíquotas, mesmos CST/cClassTrib).
--
-- Correção junto: o vIBS do grupo tributado somava a ALÍQUOTA municipal em vez do VALOR
-- (fiel a um defeito do Oracle). Em 2026 a alíquota municipal é 0, então nada muda; em 2027
-- daria valor errado.
--
-- Correção 2: _inicializar_contexto procurava a cidade da empresa diferenciando maiúsculas
-- ('Manaus' × 'MANAUS') e a origem ficava vazia; com isso venda para ALC (Tabatinga, Boa Vista)
-- saía com IBS/CBS cheios em vez de 200024. Agora casa — muda só o IBS/CBS dessas vendas.
--
-- Pendente de confirmação (contadora / tabela oficial cClassTrib):
--   * cClassTrib da regra do art. 451 → coluna cclasstrib_cbs_zero_zfm (NULL até definir);
--   * origens 3 e 8 contadas como "origem nacional" (conteúdo de importação > 40%/70%).
-- =====================================================================================

DO $mig$
DECLARE
  s text;
  tpl text := $tpl$

-- CST/cClassTrib do IBS/CBS por item da fatura (antes não eram gravados e o XML saía sempre
-- 000/000001 — errado para ALC 200024, transferência 410002 etc.). Nomes = os que o XML lê.
ALTER TABLE __S__.dbprodfat ADD COLUMN IF NOT EXISTS cstibscbs  varchar(3);
ALTER TABLE __S__.dbprodfat ADD COLUMN IF NOT EXISTS cclasstrib varchar(6);

CREATE TABLE IF NOT EXISTS __S__.fis_ibscbs_ano (
  ano                      integer PRIMARY KEY,
  pibsuf                   numeric(7,4) NOT NULL,   -- IBS estadual (%)
  pibsmun                  numeric(7,4) NOT NULL,   -- IBS municipal (%)
  pcbs                     numeric(7,4) NOT NULL,   -- CBS (%)
  pis_cofins_extintos      boolean      NOT NULL DEFAULT false,
  cclasstrib_cbs_zero_zfm  varchar(6),              -- art. 451 (a confirmar)
  observacao               text
);

INSERT INTO __S__.fis_ibscbs_ano (ano, pibsuf, pibsmun, pcbs, pis_cofins_extintos, observacao) VALUES
  (2026, 0.1000, 0.0000, 0.9000, false, 'Ano-teste (LC 214 arts. 343 e 346). IBS UF segue dbuf_n.ibs, municipal dbmunicipio.ibs.'),
  (2027, 0.0500, 0.0500, 10.4000, true, 'LC 214 arts. 344 e 347: referência 10,5% (Senado, dez/2026) − 0,1 p.p.'),
  (2028, 0.0500, 0.0500, 10.4000, true, 'Repete 2027 até o Senado fixar a referência de 2028.')
ON CONFLICT (ano) DO NOTHING;

CREATE OR REPLACE FUNCTION __S__.fis_data_fiscal() RETURNS date
LANGUAGE sql STABLE AS $f$
  SELECT COALESCE(NULLIF(current_setting('sysmelo.data_fiscal', true), '')::date,
                  (now() AT TIME ZONE 'America/Manaus')::date)
$f$;

CREATE OR REPLACE FUNCTION __S__.calcular_ibs_cbs(ctx __S__.ctx_calculo_imposto, tipooperacao text, cfop text, total_produto numeric, OUT ibscbs_cst text, OUT ibscbs_cclasstrib text, OUT gibscbs_vbc numeric, OUT gibsuf_pibsuf numeric, OUT gibsuf_vibsuf numeric, OUT gibsmun_pibsmun numeric, OUT gibsmun_vibsmun numeric, OUT gibscbs_vibs numeric, OUT gcbs_pcbs numeric, OUT gcbs_vcbs numeric, OUT tribreg_vibsuf numeric, OUT tribreg_vibsmun numeric, OUT tribreg_vcbs numeric)
 RETURNS record
 LANGUAGE plpgsql
AS $function$
DECLARE
  xibsuf  numeric;
  xibsmun numeric;
  xcbs    numeric;
  alc integer[] := ARRAY[1100106,1200104,1200203,1200252,1304062,1400100,1400159,1400456,1600303,1600600];
  zfm integer[] := ARRAY[1302603,1303569,1303536];   -- Manaus, Rio Preto da Eva, Presidente Figueiredo
  v_ano integer := extract(year FROM __S__.fis_data_fiscal())::integer;
  a __S__.fis_ibscbs_ano;
  -- bem de origem nacional (1º dígito do CST de origem); 1, 2, 6 e 7 são estrangeiros
  v_nacional boolean := COALESCE(substr(ctx.prod_strib, 1, 1) IN ('0','3','4','5','8'), false);
  v_mesma_zfm boolean;
BEGIN
  SELECT * INTO a FROM __S__.fis_ibscbs_ano WHERE ano <= v_ano ORDER BY ano DESC LIMIT 1;
  v_mesma_zfm := EXISTS (SELECT 1 FROM __S__.zfm_combinacoes z
                          WHERE z.municipio_emitente::text = ctx.cidade_orig_codmun::text
                            AND z.municipio_destinatario::text = ctx.cidade_dest_codmun::text);

  IF v_ano < 2027 OR a.ano IS NULL OR a.ano < 2027 THEN
    -- 2026: exatamente como antes
    xibsuf  := round((SELECT ibs FROM __S__.dbuf_n WHERE "UF" = ctx.uf_destino), 4);
    xibsmun := round(COALESCE((SELECT ibs FROM __S__.dbmunicipio WHERE codmunicipio = ctx.cidade_dest_codmun::text), 0), 4);
    xcbs    := round(COALESCE(a.pcbs, 0.9), 4);
    v_nacional := true;   -- em 2026 as reduções não olham a origem do produto
  ELSE
    xibsuf  := a.pibsuf;
    xibsmun := a.pibsmun;
    xcbs    := a.pcbs;
  END IF;

  IF tipooperacao = 'TRANSFERENCIA' THEN
    ibscbs_cst := '410'; ibscbs_cclasstrib := '410002';
  ELSIF substr(cfop, 1, 1) IN ('7') THEN
    ibscbs_cst := '410'; ibscbs_cclasstrib := '410004';
  ELSIF tipooperacao IN ('REMESSA_CONSERTO','RETORNO_CONSERTO') THEN
    ibscbs_cst := '410'; ibscbs_cclasstrib := '410999';
  ELSIF v_nacional AND (ctx.cidade_orig_codmun <> ALL(alc)) AND (ctx.cidade_dest_codmun = ANY(alc)) THEN
    -- ALC: alíquota zero (art. 463)
    ibscbs_cst := '200'; ibscbs_cclasstrib := '200024';
    gibscbs_vbc := total_produto;
    gibsuf_pibsuf := 0.0000; gibsuf_vibsuf := 0.00;
    gibsmun_pibsmun := 0.0000; gibsmun_vibsmun := 0.00;
    gibscbs_vibs := 0.00;
    gcbs_pcbs := 0; gcbs_vcbs := 0.00;
    tribreg_vibsuf := round(gibscbs_vbc * xibsuf / 100, 2);
    tribreg_vibsmun := round(gibscbs_vbc * xibsmun / 100, 2);
    tribreg_vcbs := round(gibscbs_vbc * xcbs / 100, 2);
  ELSIF v_nacional AND (ctx.cidade_orig_codmun <> ALL(ARRAY[9999999,1302603,1303569,1303536]))
        AND (ctx.cidade_dest_codmun = ANY(zfm)) THEN
    -- de fora para a ZFM: alíquota zero (art. 445)
    ibscbs_cst := '200'; ibscbs_cclasstrib := '200022';
    gibscbs_vbc := total_produto;
    gibsuf_pibsuf := 0.0000; gibsuf_vibsuf := 0.00;
    gibsmun_pibsmun := 0.0000; gibsmun_vibsmun := 0.00;
    gibscbs_vibs := 0.00;
    gcbs_pcbs := 0.0000; gcbs_vcbs := 0.00;
    tribreg_vibsuf := round(gibscbs_vbc * xibsuf / 100, 2);
    tribreg_vibsmun := round(gibscbs_vbc * xibsmun / 100, 2);
    tribreg_vcbs := round(gibscbs_vbc * xcbs / 100, 2);
  ELSIF v_ano >= 2027 AND v_nacional AND v_mesma_zfm THEN
    -- dentro da ZFM, bem nacional: CBS zero, IBS normal (art. 451). Sem cClassTrib oficial
    -- definido, sai como o Delphi já emite em 2026 (CST 000/000001 com pCBS 0, aceito pela SEFAZ).
    IF a.cclasstrib_cbs_zero_zfm IS NOT NULL THEN
      ibscbs_cst := '200'; ibscbs_cclasstrib := a.cclasstrib_cbs_zero_zfm;
    ELSE
      ibscbs_cst := '000'; ibscbs_cclasstrib := '000001';
    END IF;
    gibscbs_vbc := total_produto;
    gibsuf_pibsuf := xibsuf;
    gibsuf_vibsuf := round(gibscbs_vbc * xibsuf / 100, 2);
    gibsmun_pibsmun := xibsmun;
    gibsmun_vibsmun := round(gibscbs_vbc * xibsmun / 100, 2);
    gibscbs_vibs := round(gibsuf_vibsuf + gibsmun_vibsmun, 2);
    gcbs_pcbs := 0.0000; gcbs_vcbs := 0.00;
    tribreg_vcbs := round(gibscbs_vbc * xcbs / 100, 2);
  ELSE
    -- 2026 (fiel ao Oracle CALCULO_IMPOSTO): origem e destino na ZFM (zfm_combinacoes) e
    -- destinatário com inscrição Suframa habilitada → CBS zero, CST continua 000.
    IF v_ano < 2027 AND v_mesma_zfm AND EXISTS (
         SELECT 1 FROM __S__.dbclien c
          WHERE c.codcli = ctx.dest_codigo
            AND NULLIF(trim(c.isuframa), '') IS NOT NULL
            AND COALESCE(c.habilitasuframa, 'N') = 'S') THEN
      xcbs := 0;
    END IF;
    ibscbs_cst := '000'; ibscbs_cclasstrib := '000001';
    gibscbs_vbc := total_produto;
    gibsuf_pibsuf := xibsuf;
    gibsuf_vibsuf := round(gibscbs_vbc * xibsuf / 100, 2);
    gibsmun_pibsmun := xibsmun;
    gibsmun_vibsmun := round(gibscbs_vbc * xibsmun / 100, 2);
    gibscbs_vibs := round(gibsuf_vibsuf + gibsmun_vibsmun, 2);
    gcbs_pcbs := xcbs;
    gcbs_vcbs := round(gibscbs_vbc * xcbs / 100, 2);
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION __S__.calcular_pis_cofins_saida(ctx __S__.ctx_calculo_imposto, tipooperacao text, base_produto numeric, OUT aliquota_pis numeric, OUT aliquota_cofins numeric, OUT base_pis numeric, OUT base_cofins numeric, OUT valor_pis numeric, OUT valor_cofins numeric, OUT cstpis text, OUT cstcofins text)
 RETURNS record
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_cidade_dest text;
BEGIN
  -- 2027+: PIS/COFINS extintos (substituídos pela CBS)
  IF COALESCE((SELECT x.pis_cofins_extintos FROM __S__.fis_ibscbs_ano x
                WHERE x.ano <= extract(year FROM __S__.fis_data_fiscal())
                ORDER BY x.ano DESC LIMIT 1), false) THEN
    cstpis := '08'; aliquota_pis := 0.00; base_pis := 0.00; valor_pis := 0.00;
    cstcofins := '08'; aliquota_cofins := 0.00; base_cofins := 0.00; valor_cofins := 0.00;
    RETURN;
  END IF;

  v_cidade_dest := (SELECT descricao FROM __S__.dbmunicipio
                     WHERE codmunicipio = ctx.cidade_dest_codmun::text);

  IF ctx.uf_destino = 'EX' THEN
    cstpis := '08'; aliquota_pis := 0.00; base_pis := 0.00; valor_pis := 0.00;
    cstcofins := '08'; aliquota_cofins := 0.00; base_cofins := 0.00; valor_cofins := 0.00;
  ELSIF __S__.ncm_monofasico(ctx) AND (tipooperacao IN ('VENDA')) THEN
    cstpis := '04'; aliquota_pis := 0.00; base_pis := 0.00; base_cofins := 0.00; valor_pis := 0.00;
    cstcofins := '04'; aliquota_cofins := 0.00; valor_cofins := 0.00;
  ELSIF (((COALESCE(ctx.prod_pis,0) + COALESCE(ctx.prod_cofins,0)) = 13.10)
      OR ((COALESCE(ctx.prod_pis,0) + COALESCE(ctx.prod_cofins,0)) = 11.50))
      AND (tipooperacao IN ('VENDA')) THEN
    cstpis := '04'; aliquota_pis := 0.00; base_pis := 0.00; valor_pis := 0.00;
    cstcofins := '04'; aliquota_cofins := 0.00; base_cofins := 0.00; valor_cofins := 0.00;
  ELSIF (tipooperacao IN ('VENDA'))
      AND (v_cidade_dest IN ('MANAUS','BRASILEIA','MACAPA','SANTANA','TABATINGA','BOA VISTA','BONFIM','GUAJARA-MIRIM'))
      AND (ctx.uf_origem = 'AM') THEN
    cstpis := '06'; aliquota_pis := 0.00; base_pis := 0.00; base_cofins := 0.00; valor_pis := 0.00;
    cstcofins := '06'; aliquota_cofins := 0.00; valor_cofins := 0.00;
  ELSIF (tipooperacao IN ('VENDA')) THEN
    cstpis := '01'; aliquota_pis := 1.65; base_pis := base_produto; valor_pis := round((base_produto * 0.0165), 2);
    cstcofins := '01'; aliquota_cofins := 7.60; base_cofins := base_produto; valor_cofins := round((base_produto * 0.076), 2);
  ELSE
    cstpis := '49'; aliquota_pis := 0.00; base_pis := 0.00; base_cofins := 0.00; valor_pis := 0.00;
    cstcofins := '49'; aliquota_cofins := 0.00; valor_cofins := 0.00;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION __S__.buscar_aliquota_ncm(p_ncm character varying, p_ano integer DEFAULT 2026)
 RETURNS TABLE(aliquota_ibs numeric, aliquota_cbs numeric, categoria character varying, observacao text)
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF p_ano < 2026 THEN
    RETURN QUERY SELECT 0.00::numeric, 0.00::numeric, 'NAO_APLICAVEL'::varchar(50),
                        'IBS/CBS não aplicável antes de 2026'::text;
    RETURN;
  END IF;
  -- Alíquota padrão do ano (a regra por operação/ZFM fica em calcular_ibs_cbs)
  RETURN QUERY
  SELECT (x.pibsuf + x.pibsmun)::numeric, x.pcbs::numeric,
         ('ANO_' || x.ano)::varchar(50), COALESCE(x.observacao, '')::text
    FROM __S__.fis_ibscbs_ano x
   WHERE x.ano <= p_ano
   ORDER BY x.ano DESC LIMIT 1;
END;
$function$;

$tpl$;
BEGIN
  FOR s IN
    SELECT n.nspname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE p.proname = 'calcular_ibs_cbs' AND n.nspname LIKE 'db\_%'
     ORDER BY 1
  LOOP
    EXECUTE replace(tpl, '__S__', s);
    -- cidade da empresa: dadosempresa grava 'Manaus' e dbmunicipio 'MANAUS' → a origem ficava
    -- NULL e as regras de ALC/ZFM do IBS/CBS nunca casavam. Só calcular_ibs_cbs usa esse campo.
    EXECUTE replace(
      pg_get_functiondef(format('%I._inicializar_contexto(text,text,text,text,text)', s)::regprocedure),
      'm.descricao = v_emp_mun', 'upper(m.descricao) = upper(v_emp_mun)');
    RAISE NOTICE 'IBS/CBS 2027 aplicado em %', s;
  END LOOP;
END
$mig$;
