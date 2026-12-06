-- 115_cliente_tabela_lote.sql  (05/12/2026)
-- Sugestão de clientes por média de compras (documento "Alteração Vendas", etapa 4).
--
--   cli_tabela_lote        uma aplicação da tela "Sugestão de clientes": tabela de destino, critérios
--                          usados (período, média mínima...), quem/quando, situação (concluido / desfeito).
--   cli_tabela_lote_item   cada cliente movido, com a tabela ANTERIOR (dbclien.prvenda) — é o que
--                          permite "Desfazer".
--
-- Só nos schemas que têm dbclien e cad_tabela_preco. Nenhum dado existente é alterado. Idempotente.

DO $mig$
DECLARE
  s text;
BEGIN
  FOR s IN
    SELECT c.table_schema FROM information_schema.tables c
     WHERE c.table_name = 'dbclien' AND c.table_schema LIKE 'db\_%'
       AND EXISTS (SELECT 1 FROM information_schema.tables t WHERE t.table_schema = c.table_schema AND t.table_name = 'cad_tabela_preco')
     ORDER BY 1
  LOOP
    EXECUTE format($f$
      CREATE TABLE IF NOT EXISTS %I.cli_tabela_lote (
        id             bigserial    PRIMARY KEY,
        destino        smallint     NOT NULL,
        criterios      jsonb,
        situacao       varchar(12)  NOT NULL DEFAULT 'concluido',
        clientes       integer      NOT NULL DEFAULT 0,
        usuario        varchar(30),
        criado_em      timestamp    NOT NULL DEFAULT now(),
        desfeito_por   varchar(30),
        desfeito_em    timestamp,
        desfeito_qtd   integer,
        desfeito_ignorados integer
      )$f$, s);
    EXECUTE format($f$
      CREATE TABLE IF NOT EXISTS %I.cli_tabela_lote_item (
        lote_id           bigint       NOT NULL REFERENCES %I.cli_tabela_lote(id) ON DELETE CASCADE,
        codcli            varchar(10)  NOT NULL,
        prvenda_anterior  varchar(5),
        prvenda_nova      varchar(5)   NOT NULL,
        media_mensal      numeric(14,2),
        PRIMARY KEY (lote_id, codcli)
      )$f$, s, s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_cli_tabela_lote_item_cli ON %I.cli_tabela_lote_item (codcli)', s);
    RAISE NOTICE '%: cli_tabela_lote ok', s;
  END LOOP;
END
$mig$;
