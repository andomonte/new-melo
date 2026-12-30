-- 155 — VALIDAR_CSTIPI: ramos ENTRADA e ENTRADA_COMPRAS (pacote GERAL.CALCULO_IMPOSTO, linhas 2358–2423).
-- A 017 só portou o ramo SAIDA; na entrada o PG devolvia '99' e o Oracle 00/01/05/49.
-- Achado na comparação Oracle × PG de 30/12/2026 (devolução de venda e de transferência: só o CST IPI divergia).
-- Tradução FIEL; os dois ramos de entrada são idênticos no Oracle. SAIDA inalterado.
CREATE OR REPLACE FUNCTION db_manaus.validar_cstipi(
  ctx        db_manaus.ctx_calculo_imposto,
  p_tipo_mov text,
  p_tipo_op  text
) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  xresult text := '99';
BEGIN
  IF p_tipo_mov IN ('ENTRADA_COMPRAS', 'ENTRADA') THEN
    IF ((ctx.prod_isentoipi = 'C') AND (ctx.uf_origem <> ctx.uf_destino) AND (p_tipo_op IN ('DEVOLUCAO_VENDA','DEVOLUCAO_TRANSFERENCIA')))
       OR ((ctx.prod_isentoipi = 'C') AND (p_tipo_op NOT IN ('DEVOLUCAO_VENDA','DEVOLUCAO_TRANSFERENCIA')))
       OR ((ctx.prod_isentoipi = 'P') AND (p_tipo_op NOT IN ('DEVOLUCAO_VENDA','DEVOLUCAO_TRANSFERENCIA')))
       OR ((ctx.prod_isentoipi = 'S') AND (ctx.uf_dest_zona_isentivada = 'N'))
    THEN
      xresult := '00';
    ELSIF (ctx.prod_isentoipi = 'Z') THEN
      xresult := '01';
    ELSIF ((ctx.prod_isentoipi = 'S') AND (ctx.uf_dest_zona_isentivada = 'S')) THEN
      xresult := '05';
    ELSE
      xresult := '49';
    END IF;
  ELSIF p_tipo_mov = 'SAIDA' THEN
    IF ((ctx.prod_isentoipi = 'S') AND (ctx.uf_dest_zona_isentivada = 'N'))
       OR (ctx.prod_isentoipi IN ('I','T'))
       OR ((ctx.prod_isentoipi = 'C') AND (ctx.uf_origem <> ctx.uf_destino) AND (p_tipo_op NOT IN ('DEVOLUCAO_COMPRA','DEVOLUCAO_TRANSFERENCIA','REMESSA_GARANTIA_FABRICA','REMESSA_CONSERTO')))
       OR ((ctx.prod_isentoipi = 'C') AND (p_tipo_op IN ('DEVOLUCAO_COMPRA','DEVOLUCAO_TRANSFERENCIA','REMESSA_GARANTIA_FABRICA','REMESSA_CONSERTO')))
       OR ((ctx.prod_isentoipi = 'P') AND (p_tipo_op IN ('DEVOLUCAO_COMPRA','DEVOLUCAO_TRANSFERENCIA','REMESSA_GARANTIA_FABRICA','REMESSA_CONSERTO')))
    THEN
      xresult := '50';
    ELSIF (ctx.prod_isentoipi = 'Z') THEN
      xresult := '51';
    ELSIF ((ctx.prod_isentoipi = 'S') AND (ctx.uf_dest_zona_isentivada = 'S')) THEN
      xresult := '55';
    ELSE
      xresult := '99';
    END IF;
  END IF;
  RETURN xresult;
END;
$$;
