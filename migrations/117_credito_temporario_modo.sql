-- 117_credito_temporario_modo.sql  (05/12/2026)
-- Crédito temporário: modelo escolhido pelo Financeiro, auditoria e permissão igual ao Delphi.
--
--   dbclien_creditotmp.modo   TOTAL     = igual ao Delphi: o crédito sozinho cobre a venda (libera
--                                         mesmo com atraso) e a venda consome o total dela.
--                             DIFERENCA = só o que falta: saldo normal + crédito cobrem a venda, o
--                                         atraso fica liberado e a venda consome só a parte acima
--                                         do saldo normal.
--                             As linhas existentes ficam TOTAL (era a única regra).
--   Validade: o crédito vale até o fim do dia de datavencimento (conferido na consulta, por data;
--             não há rotina diária no PG).
--   dbclien_creditotmpaud     auditoria de alteração/cancelamento (no Oracle existe com esse nome).
--   vda_solicitacao_credito.modo  modelo escolhido na aprovação.
--   Permissão: liberar crédito = CLI_FIN ou CLI_FIN_RES (como no Delphi). O perfil "financeiro"
--             recebe CLI_FIN (no Delphi todos do Financeiro têm CLI_FIN = S). A função LCV criada na
--             116 sai (não chegou a ser usada).
--
-- Idempotente. Não altera valores de crédito existentes.

DO $mig$
DECLARE
  s text;
  v_lcv bigint;
  v_clifin bigint;
BEGIN
  FOR s IN
    SELECT table_schema FROM information_schema.tables
     WHERE table_name = 'dbclien_creditotmp' AND table_schema LIKE 'db\_%' ORDER BY 1
  LOOP
    EXECUTE format($f$ALTER TABLE %I.dbclien_creditotmp ADD COLUMN IF NOT EXISTS modo varchar(10) NOT NULL DEFAULT 'TOTAL'$f$, s);
    EXECUTE format($f$
      CREATE TABLE IF NOT EXISTS %I.dbclien_creditotmpaud (
        id                bigserial     PRIMARY KEY,
        credito_id        bigint,
        codcli            varchar(10)   NOT NULL,
        usuario           varchar(30),
        data              timestamp     NOT NULL DEFAULT now(),
        acao              varchar(12)   NOT NULL,      -- ALTERADO | CANCELADO
        datavencimento    timestamp,
        limite            numeric(14,2),
        modo              varchar(10),
        datavencimentoant timestamp,
        limiteant         numeric(14,2),
        limite_usadoant   numeric(14,2),
        modoant           varchar(10),
        status            varchar(1),
        origem            varchar(40)
      )$f$, s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_creditotmpaud_cli ON %I.dbclien_creditotmpaud (codcli, data DESC)', s);
    RAISE NOTICE '%: dbclien_creditotmp.modo + dbclien_creditotmpaud ok', s;
  END LOOP;

  FOR s IN
    SELECT table_schema FROM information_schema.tables
     WHERE table_name = 'vda_solicitacao_credito' AND table_schema LIKE 'db\_%' ORDER BY 1
  LOOP
    EXECUTE format('ALTER TABLE %I.vda_solicitacao_credito ADD COLUMN IF NOT EXISTS modo varchar(10)', s);
  END LOOP;

  -- CLI_FIN para o perfil financeiro (ACL central em db_manaus) --------------------
  SELECT id_functions INTO v_clifin FROM db_manaus.tb_login_functions WHERE sigla = 'CLI_FIN';
  IF v_clifin IS NOT NULL THEN
    INSERT INTO db_manaus.tb_login_access_perfil (login_perfil_name, id_functions)
    SELECT 'financeiro', v_clifin
     WHERE EXISTS (SELECT 1 FROM db_manaus.tb_login_perfil p WHERE p.login_perfil_name = 'financeiro')
       AND NOT EXISTS (SELECT 1 FROM db_manaus.tb_login_access_perfil x
                        WHERE x.login_perfil_name = 'financeiro' AND x.id_functions = v_clifin);
  END IF;

  -- Remove a LCV (criada na 116, substituída por CLI_FIN/CLI_FIN_RES) ---------------
  SELECT id_functions INTO v_lcv FROM db_manaus.tb_login_functions WHERE sigla = 'LCV';
  IF v_lcv IS NOT NULL THEN
    DELETE FROM db_manaus.tb_login_access_perfil WHERE id_functions = v_lcv;
    DELETE FROM db_manaus.tb_login_access_user WHERE id_functions = v_lcv;
    DELETE FROM db_manaus.tb_login_functions WHERE id_functions = v_lcv;
    RAISE NOTICE 'função LCV removida (id=%)', v_lcv;
  END IF;
  IF to_regclass('db_manaus.acs_acao') IS NOT NULL THEN
    DELETE FROM db_manaus.acs_sigla_legada WHERE sigla = 'LCV';
    DELETE FROM db_manaus.acs_acao
     WHERE tela_path = '/admin/cadastros/creditoTemporario' AND chave = 'liberar-credito-venda';
  END IF;
END
$mig$;
