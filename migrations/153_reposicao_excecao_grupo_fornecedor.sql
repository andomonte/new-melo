-- 153 — Reposição de Estoque: exceção por GRUPO + FORNECEDOR (pedido do cliente, 28/12).
-- Um grupo tem vários fornecedores (307 dos 472 grupos com entrada nos últimos 3 anos); a regra vale só
-- para os produtos do grupo cujo fornecedor atual é aquele credor. codigo = 'codgpp/cod_credor'.
-- Cascata por campo: produto → grupo + fornecedor → fornecedor → grupo → geral.
-- Idempotente. Volta: recriar o CHECK sem 'GRUPO_FORN' (depois de apagar as exceções desse tipo).
ALTER TABLE db_manaus.cmp_reposicao_parametro_excecao
  DROP CONSTRAINT IF EXISTS cmp_reposicao_parametro_excecao_tipo_check;
ALTER TABLE db_manaus.cmp_reposicao_parametro_excecao
  ADD CONSTRAINT cmp_reposicao_parametro_excecao_tipo_check
  CHECK (tipo IN ('PRODUTO', 'FORNECEDOR', 'GRUPO', 'GRUPO_FORN'));
