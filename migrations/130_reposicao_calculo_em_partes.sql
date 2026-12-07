-- 130: Reposição de Estoque — cálculo da filial em partes (tela "Recalcular filial").
--
-- Na Vercel a função é congelada assim que responde: o cálculo disparado em segundo plano ficava
-- parado em EXECUTANDO (execução 9, 07/12/2026). A tela passa a conduzir o cálculo por faixas de
-- código; cada faixa grava aqui e, no fim, a posição da filial é trocada numa transação só.
-- Mesma estrutura de cmp_reposicao_posicao, sem chave (as linhas vivem só durante o cálculo).
-- Volta: DROP TABLE db_manaus.cmp_reposicao_posicao_lote.

CREATE TABLE IF NOT EXISTS db_manaus.cmp_reposicao_posicao_lote
  (LIKE db_manaus.cmp_reposicao_posicao INCLUDING DEFAULTS);
CREATE INDEX IF NOT EXISTS ix_cmp_reposicao_posicao_lote_exec
  ON db_manaus.cmp_reposicao_posicao_lote (execucao_id, codprod);

-- execução que ficou presa pelo cálculo em segundo plano
UPDATE db_manaus.cmp_reposicao_execucao
   SET status = 'ABANDONADO', finalizado_em = now(),
       mensagem = 'Interrompido: na Vercel o cálculo em segundo plano não termina'
 WHERE status = 'EXECUTANDO' AND codprod IS NULL AND iniciado_em < now() - interval '15 minutes';
