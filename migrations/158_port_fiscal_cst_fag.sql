-- 158: CST do ICMS na FAG
-- Oracle CALCULO_IMPOSTO.Calcular_Impostos devolve Valor_Icms/Valor_Icms_Subst = 0 na FAG;
-- o port devolve NULL e ICMS_CST caía no ELSE (x40) em vez de x60 (óleo, protocolo, convênio...).
-- Histórico Delphi: 91 itens FAG de óleo com 060; maioria das FAG com x60.
-- Única mudança em relação à definição atual: COALESCE na chamada de icms_cst.

CREATE OR REPLACE FUNCTION db_manaus.calcular_imposto_item(p_codprod text, p_codcli text, p_quantidade numeric, p_valor_unitario numeric, p_tipo_movimentacao text DEFAULT 'SAIDA'::text, p_tipo_operacao text DEFAULT 'VENDA'::text, p_tipofat text DEFAULT 'NOTA_FISCAL'::text, p_insc_estadual text DEFAULT '04'::text, p_zerar_substituicao text DEFAULT 'N'::text, p_mva_antecipado numeric DEFAULT 0, p_zerar_ipi text DEFAULT 'N'::text, p_zerar_icms text DEFAULT 'N'::text, p_desconto_suframa text DEFAULT 'N'::text, p_cfop_manual text DEFAULT NULL::text, OUT ncm text, OUT cfop text, OUT totalproduto numeric, OUT icms numeric, OUT baseicms numeric, OUT totalicms numeric, OUT icmsinterno_dest numeric, OUT icmsexterno_orig numeric, OUT csticms text, OUT mva numeric, OUT basesubst_trib numeric, OUT totalsubst_trib numeric, OUT ipi numeric, OUT baseipi numeric, OUT totalipi numeric, OUT cstipi text, OUT pis numeric, OUT basepis numeric, OUT valorpis numeric, OUT cstpis text, OUT cofins numeric, OUT basecofins numeric, OUT valorcofins numeric, OUT cstcofins text, OUT ibs_e numeric, OUT ibs_m numeric, OUT valor_ibs numeric, OUT cbs_aliquota numeric, OUT valor_cbs numeric, OUT ibscbs_cst text, OUT ibscbs_cclasstrib text)
 RETURNS record
 LANGUAGE plpgsql
AS $function$
DECLARE
  ctx        db_manaus.ctx_calculo_imposto;
  v_icms_real numeric;      -- alíquota ICMS "cheia" (Validar_ICMS), usada no desconto Suframa
  v_aliq_ipi  numeric;
  v_aliq_icms numeric;      -- alíquota efetivamente passada (pode ser 0 por zerar/suframa)
  v_suframa   boolean;
  v_total     numeric;      -- Total_Produto (reduzido pela Suframa quando aplicável)
  v_base      numeric;      -- Base_Produto (SEMPRE cheio)
  r          record;
  ibs        record;
  v_ibs_base numeric;
BEGIN
  ctx := db_manaus._inicializar_contexto(p_tipo_movimentacao, p_tipo_operacao, p_codprod, p_codcli, NULL);

  -- alíquota ICMS "cheia" (idempotente; usada no desconto Suframa e como fallback)
  v_icms_real := db_manaus.validar_icms(ctx, p_insc_estadual, p_cfop_manual);

  -- Suframa aplica? (fiel: strib NULL -> condição falsa, sem desconto)
  v_suframa := COALESCE(
    (p_desconto_suframa = 'S') AND (substr(ctx.prod_strib, 1, 1) NOT IN ('1','2','6','7')),
    false);

  -- IPI (caller L195-209): zerar, ou TRANSFERENCIA/DEVOLUCAO_TRANSFERENCIA + AM + Insc '04' -> 0
  IF p_zerar_ipi = 'S' THEN
    v_aliq_ipi := 0.00;
  ELSE
    v_aliq_ipi := db_manaus.validar_ipi(ctx, p_tipo_movimentacao, p_tipo_operacao);
    IF (ctx.uf_origem = 'AM')
       AND (p_tipo_operacao IN ('TRANSFERENCIA','DEVOLUCAO_TRANSFERENCIA'))
       AND (p_insc_estadual = '04') THEN
      -- (Oracle também busca custo de última entrada via GET_LAST_ENTRADA; não afeta o imposto)
      v_aliq_ipi := 0.00;
    END IF;
  END IF;

  -- ICMS (caller L212-219): zerar ou Suframa -> 0
  IF (p_zerar_icms = 'S') OR v_suframa THEN
    v_aliq_icms := 0.00;
  ELSE
    v_aliq_icms := v_icms_real;
  END IF;

  -- Total_Produto: reduzido pela Suframa (caller L221-226); Base_Produto sempre cheio (param 8, L240)
  IF v_suframa THEN
    v_total := round(p_quantidade * p_valor_unitario * (100 - v_icms_real) / 100, 2);
  ELSE
    v_total := round(p_quantidade * p_valor_unitario, 2);
  END IF;
  v_base := round(p_quantidade * p_valor_unitario, 2);

  SELECT * INTO r FROM db_manaus.calcular_impostos_saida(
    ctx, p_tipo_movimentacao, p_tipofat, p_tipo_operacao, p_zerar_substituicao,
    v_aliq_ipi, v_aliq_icms, v_total, v_base, p_mva_antecipado);

  -- CST ICMS (caller L574): ICMS_CST(desconto_suframa, cfop, valor_icms, valor_icms_subst)
  -- 158: na FAG o motor devolve ICMS/ST NULL; o Oracle devolve 0. Sem COALESCE o ramo 60 (Valor_Icms = 0) era pulado e dava 40.
  csticms := db_manaus.icms_cst(ctx, p_desconto_suframa, r.cfop, COALESCE(r.valor_icms, 0), COALESCE(r.valor_icms_subst, 0));

  -- Base do IBS/CBS = Total - PIS - COFINS - ICMS
  v_ibs_base := v_total - r.valor_pis - r.valor_cofins - r.valor_icms;
  SELECT * INTO ibs FROM db_manaus.calcular_ibs_cbs(ctx, p_tipo_operacao, r.cfop, v_ibs_base);

  ncm := r.ncm; cfop := r.cfop; totalproduto := v_total;
  icms := v_aliq_icms; baseicms := r.base_calc_icms; totalicms := r.valor_icms;
  icmsinterno_dest := r.icms_interno_destino; icmsexterno_orig := r.icms_externo_origem;
  mva := r.mva; basesubst_trib := r.base_calc_icms_subst; totalsubst_trib := r.valor_icms_subst;
  ipi := v_aliq_ipi; baseipi := r.base_ipi; totalipi := r.valor_ipi; cstipi := r.cstipi;
  pis := r.aliquota_pis; basepis := r.base_pis; valorpis := r.valor_pis; cstpis := r.cstpis;
  cofins := r.aliquota_cofins; basecofins := r.base_cofins; valorcofins := r.valor_cofins; cstcofins := r.cstcofins;
  ibs_e := ibs.gibsuf_pibsuf; ibs_m := ibs.gibsmun_pibsmun; valor_ibs := ibs.gibscbs_vibs;
  cbs_aliquota := ibs.gcbs_pcbs; valor_cbs := ibs.gcbs_vcbs;
  ibscbs_cst := ibs.ibscbs_cst; ibscbs_cclasstrib := ibs.ibscbs_cclasstrib;
END;
$function$;
