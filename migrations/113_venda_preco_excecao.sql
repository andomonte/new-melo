-- 113_venda_preco_excecao.sql  (05/12/2026)
-- Regra de preço na venda (documento "Alteração Vendas", etapa 2).
--
--   vda_preco_excecao   item vendido por quem tem MPV abaixo da margem mínima (ou sem custo).
--                       Não bloqueia a venda: só registra para conferência (quem, quanto, contra qual tabela).
--
-- Gravada por finalizarVenda (lib/vendas/regraPrecoServidor.ts). Nenhum dado existente é alterado.
-- Idempotente.

DO $mig$
DECLARE
  s text;
BEGIN
  FOR s IN
    SELECT table_schema FROM information_schema.tables
     WHERE table_name = 'dbitvenda' AND table_schema LIKE 'db\_%' ORDER BY 1
  LOOP
    EXECUTE format($f$
      CREATE TABLE IF NOT EXISTS %I.vda_preco_excecao (
        id             bigserial     PRIMARY KEY,
        codvenda       varchar(20)   NOT NULL,
        codprod        varchar(20)   NOT NULL,
        tipo_preco     smallint,
        preco_tabela   numeric(14,2),
        preco_vendido  numeric(14,2) NOT NULL,
        preco_margem   numeric(14,2),
        custo          numeric(14,4),
        qtd            numeric(14,3),
        permissao      varchar(5),
        motivo         varchar(60),
        usuario        varchar(30),
        data           timestamp     NOT NULL DEFAULT now()
      )$f$, s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_vda_preco_excecao_venda ON %I.vda_preco_excecao (codvenda)', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_vda_preco_excecao_data ON %I.vda_preco_excecao (data DESC)', s);
    RAISE NOTICE '%: vda_preco_excecao ok', s;
  END LOOP;
END
$mig$;
