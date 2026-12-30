-- 154 — Port de MVA_DERIVADO_PETROLEO (pacote GERAL.CALCULO_IMPOSTO do Oracle, linhas 1161–1218).
-- Era stub desde a 014 ("ainda nao portado (FASE 4)") e travava a fatura com óleo lubrificante
-- (NCM 2710193*, 1.211 produtos ativos) para cliente contribuinte sem MVA antecipado.
--
-- Tradução FIEL do trecho ativo do Oracle (os blocos comentados lá ficaram de fora):
--   mesma UF e movimento <> 'SAIDA'  → 61,31%
--   UF diferente, destino AC         → 94,35%
--   UF diferente, demais destinos    → 96,72%
--   senão (saída dentro da UF)       → NULL, como no Oracle (xResult sem valor): MVA > 0 é falso,
--                                      não há ST; a fatura grava 0 (num(null)).
-- A função do Oracle lia as UFs das variáveis do pacote; aqui recebe o contexto. Por isso
-- calcular_icms_subst (014) é recriada igual, só com a chamada mva_derivado_petroleo(ctx, p_tipo_mov).
-- Volta: rodar de novo a 014 e DROP FUNCTION db_manaus.mva_derivado_petroleo(db_manaus.ctx_calculo_imposto, text).
CREATE OR REPLACE FUNCTION db_manaus.mva_derivado_petroleo(
  ctx        db_manaus.ctx_calculo_imposto,
  v_tipo_mov text
) RETURNS numeric
LANGUAGE plpgsql AS $$
BEGIN
  IF ctx.uf_destino = ctx.uf_origem AND v_tipo_mov <> 'SAIDA' THEN
    RETURN 61.31 / 100;
  ELSIF ctx.uf_destino <> ctx.uf_origem AND ctx.uf_destino = 'AC' THEN
    RETURN 94.35 / 100;
  ELSIF ctx.uf_destino <> ctx.uf_origem THEN
    RETURN 96.72 / 100;
  END IF;
  RETURN NULL;
END;
$$;

-- calcular_icms_subst: cópia da 014, só com a chamada nova.
CREATE OR REPLACE FUNCTION db_manaus.calcular_icms_subst(
  ctx             db_manaus.ctx_calculo_imposto,
  p_tipo_mov      text,
  p_tipo_op       text,
  zerar_subst     text,
  valor_ipi       numeric,
  total_produto   numeric,
  mva_antecipado  numeric,
  base_produto    numeric,
  valoricms       numeric,
  OUT base_calc_icms_subst numeric,
  OUT valor_icms_subst     numeric,
  OUT mva                  numeric,
  OUT icms_interno_destino numeric,
  OUT icms_externo_origem  numeric
)
LANGUAGE plpgsql AS $$
DECLARE
  v_emp_uf text;
  v_lei_id numeric;
BEGIN
  SELECT uf INTO v_emp_uf FROM db_manaus.dadosempresa LIMIT 1;
  icms_interno_destino := ctx.uf_dest_icmsinterno;
  IF ctx.prodimportado THEN icms_externo_origem := 4.00; ELSE icms_externo_origem := ctx.uf_orig_icmsexterno; END IF;

  -- Determinação do MVA
  IF zerar_subst = 'S' THEN
    icms_interno_destino := 0.00; icms_externo_origem := 0.00; mva := 0;
  ELSIF ctx.dest_tipodestino = 'F' AND ctx.dest_inscestadual = 'ISENTO' THEN
    icms_interno_destino := 0.00; icms_externo_origem := 0.00; mva := 0;
  ELSIF mva_antecipado > 0 THEN
    mva := mva_antecipado / 100;
  ELSIF db_manaus.derivado_petroleo(ctx) THEN
    mva := db_manaus.mva_derivado_petroleo(ctx, p_tipo_mov);
  ELSIF (ctx.uf_origem <> ctx.uf_destino)
        AND (db_manaus._legislacao_icms_leiid(ctx, 'CONVENIO') IS NOT NULL) THEN
    mva := db_manaus.mva_produto_legislacao(ctx, db_manaus._legislacao_icms_leiid(ctx, 'CONVENIO'), p_tipo_mov);
  ELSIF (ctx.uf_origem <> ctx.uf_destino)
        AND (db_manaus._legislacao_icms_leiid(ctx, 'PROTOCOLO') IS NOT NULL) THEN
    mva := db_manaus.mva_produto_legislacao(ctx, db_manaus._legislacao_icms_leiid(ctx, 'PROTOCOLO'), p_tipo_mov);
  ELSIF (ctx.uf_origem <> ctx.uf_destino)
        AND (db_manaus._legislacao_icms_leiid(ctx, 'DECRETO') IS NOT NULL) THEN
    mva := db_manaus.mva_produto_legislacao(ctx, db_manaus._legislacao_icms_leiid(ctx, 'DECRETO'), p_tipo_mov);
  ELSIF (ctx.uf_origem <> ctx.uf_destino)
        AND (db_manaus._legislacao_icms_leiid(ctx, 'RESOLUCAO') IS NOT NULL) THEN
    mva := db_manaus.mva_produto_legislacao(ctx, db_manaus._legislacao_icms_leiid(ctx, 'RESOLUCAO'), p_tipo_mov);
  ELSIF (COALESCE(ctx.ncm_agregado,0) > 0) AND (ctx.uf_origem <> ctx.uf_destino) THEN
    IF v_emp_uf = 'RO' THEN
      mva := ROUND(COALESCE(ctx.ncm_agregado,0.00) / 100, 4);
    ELSE
      mva := ROUND((((1 + (COALESCE(ctx.ncm_agregado,0.00)/100)) * (1 - (icms_externo_origem/100)) /
                    (1 - (icms_interno_destino/100))) - 1), 4);
    END IF;
  ELSE
    mva := 0;
  END IF;

  -- Base e Valor da ST
  IF mva > 0 THEN
    IF ctx.uf_destino = 'MT' THEN
      mva := 0.18;
      base_calc_icms_subst := ROUND(((total_produto*(icms_externo_origem/100)) + ((total_produto+valor_ipi)*0.18)) / (icms_interno_destino/100), 2);
      valor_icms_subst := ROUND(((total_produto+valor_ipi)*0.18), 2);
    ELSIF ctx.uf_destino = 'MS' THEN
      mva := 0.18;
      base_calc_icms_subst := ROUND(((total_produto*(icms_externo_origem/100)) + ((total_produto+valor_ipi)*0.18)) / (icms_interno_destino/100), 2);
      valor_icms_subst := ROUND(((total_produto+valor_ipi)*0.18), 2);
    ELSIF ctx.dest_tipodestino = 'F' AND ctx.dest_inscestadual <> 'ISENTO' THEN
      mva := 0.00;
      base_calc_icms_subst := ROUND(total_produto + valor_ipi, 2);
      valor_icms_subst := ROUND((base_calc_icms_subst*(icms_interno_destino/100)) - ((base_produto)*(icms_externo_origem/100)), 2);
    -- (ramo ENTRADA_COMPRAS BaseReduzida_ST: escopo ENTRADA/FASE 4)
    ELSE
      base_calc_icms_subst := ROUND(((total_produto+valor_ipi)*(1+mva)), 2);
      IF db_manaus.derivado_petroleo(ctx) THEN
        valor_icms_subst := ROUND((base_calc_icms_subst*(icms_interno_destino/100)), 2);
      ELSE
        valor_icms_subst := ROUND((base_calc_icms_subst*(icms_interno_destino/100)) - ((base_produto)*(icms_externo_origem/100)), 2);
      END IF;
    END IF;
  ELSE
    base_calc_icms_subst := 0.00;
    valor_icms_subst := 0.00;
  END IF;
END;
$$;

-- o stub antigo (só tipo de movimento) não é mais chamado
DROP FUNCTION IF EXISTS db_manaus.mva_derivado_petroleo(text);
