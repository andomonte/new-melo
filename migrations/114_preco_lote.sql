-- 114_preco_lote.sql  (05/12/2026)
-- Preços em lote (documento "Alteração Vendas", etapa 3).
--
--   cad_preco_lote        um lote aplicado na tela Tabelas de Preço: origem, destino, ajuste, filtros,
--                         quem/quando, totais e situação (andamento / concluido / desfeito).
--   cad_preco_lote_item   cada preço que o lote criou (I) ou alterou (U), com o preço e a margem
--                         ANTERIORES — é o que permite "Desfazer lote".
--
-- Só nos schemas que têm dbformacaoprvenda. Nenhum dado existente é alterado. Idempotente.

DO $mig$
DECLARE
  s text;
BEGIN
  FOR s IN
    SELECT table_schema FROM information_schema.tables
     WHERE table_name = 'dbformacaoprvenda' AND table_schema LIKE 'db\_%' ORDER BY 1
  LOOP
    EXECUTE format($f$
      CREATE TABLE IF NOT EXISTS %I.cad_preco_lote (
        id             bigserial    PRIMARY KEY,
        origem         smallint     NOT NULL,
        destino        smallint     NOT NULL,
        ajuste_pct     numeric(8,2) NOT NULL DEFAULT 0,
        substituir     boolean      NOT NULL DEFAULT false,
        filtros        jsonb,
        situacao       varchar(12)  NOT NULL DEFAULT 'andamento',
        criados        integer      NOT NULL DEFAULT 0,
        alterados      integer      NOT NULL DEFAULT 0,
        sem_custo      integer      NOT NULL DEFAULT 0,
        usuario        varchar(30),
        criado_em      timestamp    NOT NULL DEFAULT now(),
        concluido_em   timestamp,
        desfeito_por   varchar(30),
        desfeito_em    timestamp,
        desfeito_qtd   integer,
        desfeito_ignorados integer
      )$f$, s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_cad_preco_lote_destino ON %I.cad_preco_lote (destino, criado_em DESC)', s);

    EXECUTE format($f$
      CREATE TABLE IF NOT EXISTS %I.cad_preco_lote_item (
        lote_id          bigint        NOT NULL REFERENCES %I.cad_preco_lote(id) ON DELETE CASCADE,
        codprod          varchar(20)   NOT NULL,
        acao             char(1)       NOT NULL CHECK (acao IN ('I','U')),
        preco_anterior   numeric,
        margem_anterior  numeric,
        preco_novo       numeric       NOT NULL,
        margem_nova      numeric,
        PRIMARY KEY (lote_id, codprod)
      )$f$, s, s);
    RAISE NOTICE '%: cad_preco_lote ok', s;
  END LOOP;
END
$mig$;
