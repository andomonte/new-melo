-- 141: Estoque da venda — reserva, separação e expedição (aprovado em 14/12/2026).
--      Documento: "Estoque na venda: do pré-pedido à entrega" no plano do Inventário
--      (https://claude.ai/artifact/Ctf2DXmzfqtCpWMQU26r6Y).
--
-- Antes (modelo A, igual ao Delphi): a venda baixava arp_qtest ao ser salva.
-- Agora (modelo R):
--   - salvar o pré-pedido RESERVA (a peça continua na prateleira; arp_qtest não muda);
--   - a separação tira da prateleira e põe na EXPEDIÇÃO, presa à venda;
--   - a conferência marca as peças como conferidas;
--   - o faturamento entrega (sai da expedição). Venda faturada sem separação baixa a
--     prateleira na hora do faturamento;
--   - cancelar ou reduzir depois da separação deixa a peça como LIVRE na expedição;
--     a livre só é usada numa venda nova quando faltar na prateleira e volta à prateleira
--     pela tela "Devolver à prateleira".
--
-- 1) cad_armazem_produto:
--      arp_qtest_reserva_venda  reservado da prateleira para vendas ainda não separadas
--      arp_qtest_expedicao      peças na expedição (presas a venda + livres), vindas deste armazém
--      arp_qtest_livre          livres na expedição e ainda não reservadas por outra venda
--      arp_disponivel           (calculado) arp_qtest − arp_qtest_reservada (entrada)
--                               − arp_qtest_reserva_venda + arp_qtest_livre
--    arp_qtest continua sendo a PRATELEIRA, e dbprod.qtest a soma das prateleiras.
-- 2) est_reserva_venda: reserva da prateleira por venda/produto/armazém.
-- 3) est_expedicao: peças na expedição, com a situação
--      SEPARADA | CONFERIDA | LIVRE | ENTREGUE | DEVOLVIDA.
--    Livre reservada por uma venda nova ainda não separada: situacao LIVRE + codvenda_reserva.
-- 4) dbvenda.modelo_estoque: 'R' = venda do modelo novo. Vazio = venda antiga, que já baixou
--    o estoque ao ser salva (continua pelo caminho antigo: cancelar devolve à prateleira).
--
-- A carga do Oracle (scripts/atualizar-pg-do-oracle.cjs) só grava as colunas que existem
-- no Oracle, então as colunas novas não são tocadas por ela.
-- Idempotente. Volta: DROP das 2 tabelas e das colunas novas (arp_disponivel primeiro).

DO $mig$
DECLARE
  s text;
BEGIN
  FOR s IN
    SELECT table_schema FROM information_schema.tables
     WHERE table_name = 'cad_armazem_produto'
       AND table_schema LIKE 'db\_%'
  LOOP
    EXECUTE format($q$
      ALTER TABLE %1$I.cad_armazem_produto
        ADD COLUMN IF NOT EXISTS arp_qtest_reserva_venda numeric NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS arp_qtest_expedicao     numeric NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS arp_qtest_livre         numeric NOT NULL DEFAULT 0
    $q$, s);

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = s AND table_name = 'cad_armazem_produto'
                      AND column_name = 'arp_disponivel') THEN
      EXECUTE format($q$
        ALTER TABLE %1$I.cad_armazem_produto
          ADD COLUMN arp_disponivel numeric GENERATED ALWAYS AS (
            COALESCE(arp_qtest, 0) - COALESCE(arp_qtest_reservada, 0)
            - arp_qtest_reserva_venda + arp_qtest_livre
          ) STORED
      $q$, s);
    END IF;

    EXECUTE format($q$
      CREATE TABLE IF NOT EXISTS %1$I.est_reserva_venda (
        codvenda  varchar(9)  NOT NULL,
        codprod   varchar(6)  NOT NULL,
        arm_id    numeric     NOT NULL,
        qtd       numeric     NOT NULL CHECK (qtd > 0),
        criado_em timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (codvenda, codprod, arm_id)
      )
    $q$, s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS ix_est_reserva_venda_prod ON %1$I.est_reserva_venda (codprod, arm_id)', s);

    EXECUTE format($q$
      CREATE TABLE IF NOT EXISTS %1$I.est_expedicao (
        id               bigserial   PRIMARY KEY,
        codvenda         varchar(9),            -- venda dona da peça (NULL quando livre)
        codvenda_origem  varchar(9)  NOT NULL,  -- venda que separou a peça
        codvenda_reserva varchar(9),            -- livre reservada por uma venda ainda não separada
        codprod          varchar(6)  NOT NULL,
        arm_id           numeric     NOT NULL,  -- armazém de onde a peça saiu
        qtd              numeric     NOT NULL CHECK (qtd > 0),
        situacao         varchar(10) NOT NULL,
        codfat           varchar(9),            -- fatura que entregou
        arm_id_destino   numeric,               -- devolvida: armazém para onde voltou
        motivo           varchar(200),
        usuario          varchar(30),
        criado_em        timestamptz NOT NULL DEFAULT now(),
        atualizado_em    timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_est_expedicao_situacao
          CHECK (situacao IN ('SEPARADA', 'CONFERIDA', 'LIVRE', 'ENTREGUE', 'DEVOLVIDA'))
      )
    $q$, s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS ix_est_expedicao_venda ON %1$I.est_expedicao (codvenda)', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS ix_est_expedicao_reserva ON %1$I.est_expedicao (codvenda_reserva) WHERE codvenda_reserva IS NOT NULL', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS ix_est_expedicao_fat ON %1$I.est_expedicao (codfat) WHERE codfat IS NOT NULL', s);
    EXECUTE format($q$CREATE INDEX IF NOT EXISTS ix_est_expedicao_livre ON %1$I.est_expedicao (codprod, arm_id, id) WHERE situacao = 'LIVRE'$q$, s);

    EXECUTE format('ALTER TABLE %1$I.dbvenda ADD COLUMN IF NOT EXISTS modelo_estoque varchar(1)', s);
  END LOOP;
END
$mig$;
