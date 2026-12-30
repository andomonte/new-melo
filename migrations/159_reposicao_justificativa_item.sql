-- 159: Reposição de Estoque — justificativa do comprador por item da requisição.
--
-- Sugestão do cliente (30/12): quando a quantidade pedida sai da faixa da sugestão da reposição
-- (mesmo percentual da discrepância, cmp_reposicao_parametro.pct_discrepancia, padrão 10%), o comprador
-- precisa justificar item por item. Vale para a tela Reposição de Estoque (Gerar requisições) e para a
-- tela de Requisições (incluir/alterar item). Arredondar para cima até o múltiplo de compra não exige
-- justificativa. Produto sem sugestão gravada (fora da posição) não exige.
--
-- A justificativa aparece no relatório de discrepância (tela e planilha).
--
-- Idempotente. Volta: ALTER TABLE db_manaus.cmp_it_requisicao DROP COLUMN itr_justificativa;

ALTER TABLE db_manaus.cmp_it_requisicao
  ADD COLUMN IF NOT EXISTS itr_justificativa varchar(500);

COMMENT ON COLUMN db_manaus.cmp_it_requisicao.itr_justificativa IS
  'Justificativa do comprador quando a quantidade sai da faixa da sugestão da Reposição de Estoque (migration 159)';
