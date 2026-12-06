-- 116_solicitacao_credito_venda.sql  (05/12/2026)
-- Solicitação de crédito da venda para o Financeiro (cliente com atraso acima do permitido ou sem
-- saldo para venda a prazo). A venda fica como ORÇAMENTO; o vendedor pede o crédito; o Financeiro
-- recebe o aviso no topo, aprova (vira crédito temporário em dbclien_creditotmp, que já entra no
-- saldo da venda) ou recusa.
--
--   vda_solicitacao_credito   uma solicitação (por filial). situacao: PENDENTE, APROVADA, RECUSADA,
--                             UTILIZADA (venda finalizada com ela), CANCELADA.
--   LCV                       função "Liberar crédito de venda" (tb_login_functions), dada aos perfis
--                             ADMINISTRAÇÃO e financeiro; no modelo novo, ação da tela Crédito Temporário.
--
-- Nenhum dado existente é alterado. Idempotente.

DO $mig$
DECLARE
  s text;
  v_fid bigint;
BEGIN
  FOR s IN
    SELECT table_schema FROM information_schema.tables
     WHERE table_name = 'dbvenda' AND table_schema LIKE 'db\_%' ORDER BY 1
  LOOP
    EXECUTE format($f$
      CREATE TABLE IF NOT EXISTS %I.vda_solicitacao_credito (
        id              bigserial     PRIMARY KEY,
        codcli          varchar(10)   NOT NULL,
        draft_id        varchar(30),
        valor_venda     numeric(14,2) NOT NULL,
        valor_solicitado numeric(14,2) NOT NULL,
        saldo_cliente   numeric(14,2),
        dias_atraso     integer,
        motivo          varchar(20)   NOT NULL,
        forma_pagamento varchar(60),
        prazo           varchar(80),
        obs             varchar(500),
        codvend         varchar(10),
        usuario         varchar(30),
        criado_em       timestamp     NOT NULL DEFAULT now(),
        situacao        varchar(12)   NOT NULL DEFAULT 'PENDENTE',
        valor_aprovado  numeric(14,2),
        validade        date,
        libera_atraso   boolean       NOT NULL DEFAULT false,
        resposta        varchar(500),
        analisado_por   varchar(30),
        analisado_em    timestamp,
        credito_tmp_id  bigint,
        codvenda        varchar(20),
        utilizado_em    timestamp
      )$f$, s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_vda_solic_cred_situacao ON %I.vda_solicitacao_credito (situacao, criado_em DESC)', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_vda_solic_cred_cli ON %I.vda_solicitacao_credito (codcli, criado_em DESC)', s);
    RAISE NOTICE '%: vda_solicitacao_credito ok', s;
  END LOOP;

  -- Função LCV (ACL central em db_manaus) -------------------------------------
  SELECT id_functions INTO v_fid FROM db_manaus.tb_login_functions WHERE sigla = 'LCV';
  IF v_fid IS NULL THEN
    -- id explícito (MAX+1): a sequence de tb_login_functions.id_functions está dessincronizada.
    SELECT COALESCE(MAX(id_functions), 0) + 1 INTO v_fid FROM db_manaus.tb_login_functions;
    INSERT INTO db_manaus.tb_login_functions (id_functions, descricao, sigla, "usadoEm")
    VALUES (v_fid, 'Liberar crédito de venda (solicitações do vendedor)', 'LCV', 'Financeiro');
    RAISE NOTICE 'função LCV criada: id=%', v_fid;
  END IF;
  INSERT INTO db_manaus.tb_login_access_perfil (login_perfil_name, id_functions)
  SELECT p, v_fid FROM unnest(ARRAY['ADMINISTRAÇÃO', 'financeiro']) AS p
   WHERE NOT EXISTS (SELECT 1 FROM db_manaus.tb_login_access_perfil x WHERE x.login_perfil_name = p AND x.id_functions = v_fid);

  -- Modelo novo de acessos: ação na tela Crédito Temporário + ligação com a sigla
  IF to_regclass('db_manaus.acs_acao') IS NOT NULL THEN
    INSERT INTO db_manaus.acs_acao (tela_path, tela_nome, modulo, chave, nome, tipo, descricao, ordem, existe_na_tela)
    VALUES ('/admin/cadastros/creditoTemporario', 'Crédito Temporário', 'Cadastro', 'liberar-credito-venda',
            'Liberar crédito de venda', 'ESPECIFICA',
            'Recebe o aviso e aprova/recusa as solicitações de crédito feitas na venda', 93, true)
    ON CONFLICT (tela_path, chave) DO NOTHING;
    INSERT INTO db_manaus.acs_sigla_legada (sigla, acao_id)
    SELECT 'LCV', a.id FROM db_manaus.acs_acao a
     WHERE a.tela_path = '/admin/cadastros/creditoTemporario' AND a.chave = 'liberar-credito-venda'
       AND NOT EXISTS (SELECT 1 FROM db_manaus.acs_sigla_legada x WHERE x.sigla = 'LCV');
  END IF;
END
$mig$;
