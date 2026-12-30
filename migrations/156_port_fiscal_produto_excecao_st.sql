-- 156 — PRODUTO_ICMS: verificação de EXCEÇÃO à ST (pacote GERAL.CALCULO_IMPOSTO, linhas 911–983).
-- A 011 portou a busca do NCM na lei, mas não o bloco final do Oracle que ANULA o resultado quando:
--   (a) a linha do NCM na lei está com LIN_STATUS = 'EXCECAO' (6 linhas hoje), ou
--   (b) PRODUTO_EXCECAO_ST: NCM 85437099/83026000/85389010/85399010 com marca 01094 (PST; ~296 produtos ativos).
-- Efeito no PG antes desta migration: esses produtos saíam com ST (CFOP 5405, ICMS 0, CST x60) na venda
-- dentro do AM; o Oracle dá sem ST (5102, ICMS 20%, CST x20). Achado na comparação Oracle × PG de 30/12/2026.
-- PRODUTO_ICMS também é usada no MVA (_legislacao_icms_leiid), como no Oracle.
-- 1) contexto ganha prod_codmarca; 2) _inicializar_contexto = cópia da 025 lendo também p.codmarca;
-- 3) produto_excecao_st + produto_icms com o bloco de exceção.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute a JOIN pg_type t ON t.typrelid = a.attrelid
     WHERE t.typname = 'ctx_calculo_imposto' AND t.typnamespace = 'db_manaus'::regnamespace
       AND a.attname = 'prod_codmarca' AND NOT a.attisdropped
  ) THEN
    ALTER TYPE db_manaus.ctx_calculo_imposto ADD ATTRIBUTE prod_codmarca text CASCADE;
  END IF;
END $$;

-- _inicializar_contexto: cópia da 025, só com p.codmarca → ctx.prod_codmarca.
CREATE OR REPLACE FUNCTION db_manaus._inicializar_contexto(
  p_tipo_mov      text,
  p_tipo_op       text,
  p_codprod       text,
  p_codigo        text,
  p_codterceiro   text
) RETURNS db_manaus.ctx_calculo_imposto
LANGUAGE plpgsql AS $$
DECLARE
  ctx        db_manaus.ctx_calculo_imposto;
  v_emp_uf   text;
  v_emp_mun  text;
  v_ter      text := COALESCE(NULLIF(trim(p_codterceiro), ''), p_codigo);
  v_orig_kind text;  v_orig_code text;   -- 'EMP' | 'CLI' | 'FOR'
  v_dest_kind text;  v_dest_code text;
BEGIN
  SELECT uf, municipio INTO v_emp_uf, v_emp_mun FROM db_manaus.dadosempresa LIMIT 1;

  -- ---- decide quem é ORIGEM e quem é DESTINO por movimento+operação ----
  IF p_tipo_mov = 'SAIDA' THEN
    IF p_tipo_op IN ('DEVOLUCAO_COMPRA','DEVOLUCAO_TRANSFERENCIA',
                     'REMESSA_GARANTIA_FABRICA','REMESSA_CONSERTO') THEN
      v_orig_kind:='CLI'; v_orig_code:=p_codigo;  v_dest_kind:='EMP';
    ELSIF p_tipo_op = 'EXTRAVIO_AVARIA_FABRICA' THEN
      v_orig_kind:='CLI'; v_orig_code:=v_ter;     v_dest_kind:='EMP';
    ELSIF p_tipo_op = 'EXTRAVIO_AVARIA_CLIENTE' THEN
      v_orig_kind:='EMP';                          v_dest_kind:='CLI'; v_dest_code:=v_ter;
    ELSE
      v_orig_kind:='EMP';                          v_dest_kind:='CLI'; v_dest_code:=v_ter;
    END IF;

  ELSIF p_tipo_mov = 'ENTRADA_COMPRAS' THEN
    IF p_tipo_op IN ('DEVOLUCAO_VENDA','DEVOLUCAO_TRANSFERENCIA',
                     'RETORNO_GARANTIA_CLIENTE','RETORNO_CONSERTO') THEN
      v_orig_kind:='EMP';                          v_dest_kind:='FOR'; v_dest_code:=p_codigo;
    ELSE
      v_orig_kind:='FOR'; v_orig_code:=p_codigo;   v_dest_kind:='EMP';
    END IF;

  ELSIF p_tipo_mov = 'ENTRADA' THEN
    IF p_tipo_op IN ('DEVOLUCAO_VENDA','DEVOLUCAO_TRANSFERENCIA',
                     'RETORNO_GARANTIA_CLIENTE','RETORNO_CONSERTO') THEN
      v_orig_kind:='EMP';                          v_dest_kind:='CLI'; v_dest_code:=p_codigo;
    ELSE
      v_orig_kind:='CLI'; v_orig_code:=p_codigo;   v_dest_kind:='EMP';
    END IF;
  ELSE
    RAISE EXCEPTION 'tipo_movimentacao % nao suportado', p_tipo_mov;
  END IF;

  -- ---- ORIGEM ----
  IF v_orig_kind = 'EMP' THEN
    ctx.uf_origem := v_emp_uf;
    SELECT "ICMSINTERNO","ICMSEXTERNO" INTO ctx.uf_orig_icmsinterno, ctx.uf_orig_icmsexterno
      FROM db_manaus.dbuf_n WHERE "UF" = v_emp_uf;
    ctx.cidade_orig_codmun := (SELECT m.codmunicipio FROM db_manaus.dbmunicipio m
                                WHERE m.descricao = v_emp_mun AND m.uf = v_emp_uf LIMIT 1);
    ctx.orig_regimetributario := '2';  ctx.orig_fabricante := 'N';   -- SETDADOS MELO
  ELSIF v_orig_kind = 'CLI' THEN
    SELECT c.uf, c.codmunicipio, c.sit_tributaria INTO ctx.uf_origem, ctx.cidade_orig_codmun, ctx.orig_regimetributario
      FROM db_manaus.dbclien c WHERE c.codcli = v_orig_code;
    SELECT "ICMSINTERNO","ICMSEXTERNO" INTO ctx.uf_orig_icmsinterno, ctx.uf_orig_icmsexterno
      FROM db_manaus.dbuf_n WHERE "UF" = ctx.uf_origem;
    ctx.orig_fabricante := 'N';         -- SETDADOS cliente usa fabricante 'N'
  ELSE  -- FOR (fornecedor)
    SELECT f.uf, f.codmunicipio, f.regime_tributacao, f.fabricante
      INTO ctx.uf_origem, ctx.cidade_orig_codmun, ctx.orig_regimetributario, ctx.orig_fabricante
      FROM db_manaus.dbcredor f WHERE f.cod_credor = v_orig_code;
    SELECT "ICMSINTERNO","ICMSEXTERNO" INTO ctx.uf_orig_icmsinterno, ctx.uf_orig_icmsexterno
      FROM db_manaus.dbuf_n WHERE "UF" = ctx.uf_origem;
    -- RowRegraCredor (cad_credor_regra_faturamento por crf_id = cod_credor)
    SELECT r.piscofins_365, r.piscofins_925, r.piscofins_1150, r.piscofins_1310,
           r.desc_icms_sufra_piscofins, r.basereduzida_st, r.desc_icms_sufra_st,
           r.desc_piscofins_st, r.acres_piscofins_st
      INTO ctx.rc_piscofins_365, ctx.rc_piscofins_925, ctx.rc_piscofins_1150, ctx.rc_piscofins_1310,
           ctx.rc_desc_icms_sufra_piscofins, ctx.rc_basereduzida_st, ctx.rc_desc_icms_sufra_st,
           ctx.rc_desc_piscofins_st, ctx.rc_acres_piscofins_st
      FROM db_manaus.cad_credor_regra_faturamento r WHERE r.crf_id = v_orig_code;
  END IF;

  -- ---- DESTINO ----
  IF v_dest_kind = 'EMP' THEN
    ctx.uf_destino := v_emp_uf;
    SELECT "ICMSINTERNO","ICMSEXTERNO","ZONA_ISENTIVADA"
      INTO ctx.uf_dest_icmsinterno, ctx.uf_dest_icmsexterno, ctx.uf_dest_zona_isentivada
      FROM db_manaus.dbuf_n WHERE "UF" = v_emp_uf;
    ctx.cidade_dest_codmun := (SELECT m.codmunicipio FROM db_manaus.dbmunicipio m
                                WHERE m.descricao = v_emp_mun AND m.uf = v_emp_uf LIMIT 1);
    ctx.dest_codigo:='000'; ctx.dest_tipodestino:='R'; ctx.dest_inscestadual:='MELO'; ctx.dest_regimetributario:='2';
  ELSIF v_dest_kind = 'CLI' THEN
    SELECT c.uf, c.tipocliente, COALESCE(c.iest,'ISENTO'), c.sit_tributaria, c.codmunicipio, c.codcli
      INTO ctx.uf_destino, ctx.dest_tipodestino, ctx.dest_inscestadual, ctx.dest_regimetributario,
           ctx.cidade_dest_codmun, ctx.dest_codigo
      FROM db_manaus.dbclien c WHERE c.codcli = v_dest_code;
    SELECT "ICMSINTERNO","ICMSEXTERNO","ZONA_ISENTIVADA"
      INTO ctx.uf_dest_icmsinterno, ctx.uf_dest_icmsexterno, ctx.uf_dest_zona_isentivada
      FROM db_manaus.dbuf_n WHERE "UF" = ctx.uf_destino;
  ELSE  -- FOR (fornecedor) — SETDADOS DESTINO fornecedor: tipo 'R', iest, regime
    SELECT f.uf, COALESCE(f.iest,'ISENTO'), f.regime_tributacao, f.codmunicipio, f.cod_credor
      INTO ctx.uf_destino, ctx.dest_inscestadual, ctx.dest_regimetributario, ctx.cidade_dest_codmun, ctx.dest_codigo
      FROM db_manaus.dbcredor f WHERE f.cod_credor = v_dest_code;
    ctx.dest_tipodestino := 'R';
    SELECT "ICMSINTERNO","ICMSEXTERNO","ZONA_ISENTIVADA"
      INTO ctx.uf_dest_icmsinterno, ctx.uf_dest_icmsexterno, ctx.uf_dest_zona_isentivada
      FROM db_manaus.dbuf_n WHERE "UF" = ctx.uf_destino;
  END IF;

  -- ---- produto / NCM / flags (comum) ----
  SELECT p.strib, p.isentoipi, COALESCE(p.ipi,0), COALESCE(p.percsubst,0), p.clasfiscal, p.pis, p.cofins, p.tipo, p.codmarca
    INTO ctx.prod_strib, ctx.prod_isentoipi, ctx.prod_ipi, ctx.prod_percsubst, ctx.prod_clasfiscal,
         ctx.prod_pis, ctx.prod_cofins, ctx.prod_tipo, ctx.prod_codmarca
    FROM db_manaus.dbprod p WHERE p.codprod = p_codprod;

  ctx.ncm_ipi        := COALESCE(ctx.prod_ipi, 0);
  ctx.ncm_agregado   := COALESCE(ctx.prod_percsubst, 0);
  ctx.ncm_pis        := ctx.prod_pis;
  ctx.ncm_cofins     := ctx.prod_cofins;
  ctx.ncm_clasfiscal := substr(ctx.prod_clasfiscal, 1, 8);
  ctx.prodimportado  := substr(ctx.prod_strib, 1, 1) IN ('1','2','3','8');
  ctx.basereduzida   := false;
  ctx.regra_cobrar_ipi_import := NULL;

  RETURN ctx;
END;
$$;

-- PRODUTO_EXCECAO_ST (Oracle 969–983): lista fixa no código do Oracle.
CREATE OR REPLACE FUNCTION db_manaus.produto_excecao_st(
  ctx db_manaus.ctx_calculo_imposto
) RETURNS boolean
LANGUAGE plpgsql AS $$
BEGIN
  RETURN COALESCE(
    ctx.ncm_clasfiscal IN ('85437099', '83026000', '85389010', '85399010') AND ctx.prod_codmarca = '01094',
    false);
END;
$$;

-- PRODUTO_ICMS: igual à 011 + bloco "Verifica Excecao" do Oracle (959–964).
CREATE OR REPLACE FUNCTION db_manaus.produto_icms(
  ctx      db_manaus.ctx_calculo_imposto,
  v_lei_id numeric
) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE
  xencontrou integer;
  v_len      integer;
  xresult    boolean := false;
BEGIN
  SELECT COUNT(*) INTO xencontrou FROM db_manaus.cad_legislacao_icmsst_ncm
   WHERE "LIN_LEI_ID" = v_lei_id AND "LIN_NCM" = ctx.ncm_clasfiscal;
  IF xencontrou > 0 THEN
    xresult := true;
  ELSE
    FOREACH v_len IN ARRAY ARRAY[7,6,5,4,3] LOOP
      SELECT COUNT(*) INTO xencontrou FROM db_manaus.cad_legislacao_icmsst_ncm
       WHERE "LIN_LEI_ID" = v_lei_id
         AND "LIN_NCM" = substr(ctx.ncm_clasfiscal, 1, v_len)
         AND length("LIN_NCM") = v_len;
      IF xencontrou > 0 THEN xresult := true; EXIT; END IF;
    END LOOP;
  END IF;
  -- Verifica Exceção (Oracle): NCM cheio marcado EXCECAO na lei, ou exceção fixa por marca
  SELECT COUNT(*) INTO xencontrou FROM db_manaus.cad_legislacao_icmsst_ncm
   WHERE "LIN_LEI_ID" = v_lei_id AND "LIN_NCM" = ctx.ncm_clasfiscal AND "LIN_STATUS" = 'EXCECAO';
  IF (xencontrou > 0) OR db_manaus.produto_excecao_st(ctx) THEN
    xresult := false;
  END IF;
  RETURN xresult;
END;
$$;
