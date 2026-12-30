-- 157 — BaseReduzida (pacote GERAL.CALCULO_IMPOSTO, INICIALIZACAO linhas 48–62).
-- O PG tinha ctx.basereduzida fixo em false desde a 010; calcular_icms (ICMS efetivo de 7%) e icms_cst
-- (CST x20/x70) já tratavam o caso, mas nunca era ligado. Oracle liga para:
--   PST (marca 01094) com NCM 85437099 ou 85319000, excluido = 0 e inf <> 'D'; e os produtos 397302 e 438962.
-- Achado na comparação Oracle × PG de 30/12/2026 (venda 5102: Oracle ICMS sobre 35% da base, CST 420; PG base cheia, CST 400).
-- _inicializar_contexto = cópia da 156, só com essa regra no lugar do false.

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
  -- BaseReduzida (Oracle INICIALIZACAO, linhas 48–62): PST (marca 01094) com NCM 85437099/85319000
  -- ativo e inf <> 'D' (inf nulo não entra, como no Oracle), ou os produtos fixos 397302 e 438962.
  ctx.basereduzida := EXISTS (
      SELECT 1 FROM db_manaus.dbprod b
       WHERE b.codprod = p_codprod AND b.clasfiscal IN ('85437099','85319000') AND b.codmarca = '01094'
         AND b.excluido = 0 AND b.inf <> 'D')
    OR p_codprod IN ('397302','438962');
  ctx.regra_cobrar_ipi_import := NULL;

  RETURN ctx;
END;
$$;
