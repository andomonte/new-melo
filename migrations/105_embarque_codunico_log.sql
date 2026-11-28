-- 105_embarque_codunico_log.sql  (28/11/2026)
-- Histórico das mudanças de dbprod.codunico feitas pela associação de itens do embarque.
--
-- No Delphi (EMBARQUE.ASS_ITEM_EMBARQUE / ALT_ITEM_EMBARQUE) associar sobrescreve o codunico do
-- produto local sem aviso e "Limpar associação" grava NULL, perdendo o código que o produto já
-- tinha. No web cada mudança fica registrada aqui (valor anterior e novo) e o Limpar devolve ao
-- produto o valor anterior, só se ninguém o tiver mudado depois.
-- Idempotente.

DO $mig$
DECLARE
  s text;
BEGIN
  FOR s IN
    SELECT table_schema FROM information_schema.tables
     WHERE table_name = 'dbxml_embarque' AND table_schema LIKE 'db\_%' ORDER BY 1
  LOOP
    EXECUTE format($f$
      CREATE TABLE IF NOT EXISTS %I.dbxml_embarque_codunico_log (
        id                 bigserial PRIMARY KEY,
        emb_id             numeric      NOT NULL,
        melo               numeric      NOT NULL,
        codprod_origem     varchar(6)   NOT NULL,   -- item do XML (produto na filial de origem)
        acao               varchar(10)  NOT NULL,   -- ASSOCIAR | LIMPAR
        lote               uuid         NOT NULL,   -- mesma ação (pode mudar mais de um produto)
        codprod            varchar(6)   NOT NULL,   -- produto local cujo codunico mudou
        codunico_anterior  numeric,
        codunico_novo      numeric,
        revertido          boolean      NOT NULL DEFAULT false,
        usuario            varchar(100),
        codusr             varchar(4),
        data               timestamp    NOT NULL DEFAULT now()
      )$f$, s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_emb_codunico_log_item ON %I.dbxml_embarque_codunico_log (emb_id, melo, codprod_origem)', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_dbprod_codunico ON %I.dbprod (codunico)', s);
  END LOOP;
END
$mig$;
