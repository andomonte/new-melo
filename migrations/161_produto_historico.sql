-- =====================================================================================
-- 161 — Histórico do produto (quem cadastrou, quando, e cada alteração) — 30/12/2026
--
-- Pedido do usuário: ver no produto quem cadastrou, quando, e as alterações depois.
-- Não existia nada (nem coluna de cadastro/alteração em dbprod).
--
-- Gatilho em dbprod (AFTER INSERT/UPDATE/DELETE, por linha) grava em dbprod_historico:
--   * CRIACAO   — produto incluído (referência, descrição e marca no campo "campos");
--   * ALTERACAO — campos de cadastro que mudaram: {"campo": {"de": ..., "para": ...}};
--   * INATIVACAO / REATIVACAO — produto deixa de ser / volta a ser ativo (junto com o que mais mudou).
--     Ativo = inf <> 'D' e excluido <> 1 (a tela inativa com inf = 'D'; o Delphi também usa excluido);
--   * EXCLUSAO  — linha apagada.
-- Fica de fora o que é movimento, não cadastro: estoque e reservas (qtest, qtdreservada,
-- qtest_filial, estoque_contabil, qtdinicial, qtdcompra), custo médio/atual (prmedio, prmediof,
-- prcustoatual, pratualdesp, txdolarcompramedio), datas de movimento (dtcompra, dtvenda,
-- dtinventario, dtprcustoatual) e as sugestões automáticas (curva_sugerido, qtestmin_sugerido,
-- qtestmax_sugerido, curva_fornecedor). Update que só mexe nisso não gera linha.
--
-- Quem fez: a rota grava, dentro da transação, set_config('sysmelo.usuario', login, true) e
-- set_config('sysmelo.origem', tela, true) (src/lib/produtos/historico.ts). Sem isso fica 'sistema'.
-- Carga do Oracle e outras cargas em massa: SET sysmelo.sem_historico = 'S' (não grava).
--
-- Idempotente. Volta: DROP TRIGGER trg_dbprod_historico ON dbprod; DROP FUNCTION fn_dbprod_historico();
--                     DROP TABLE dbprod_historico (em cada schema).
-- =====================================================================================

DO $mig$
DECLARE
  s text;
BEGIN
  FOR s IN
    SELECT table_schema FROM information_schema.tables
     WHERE table_name = 'dbprod' AND table_type = 'BASE TABLE' AND table_schema LIKE 'db\_%'
     ORDER BY 1
  LOOP
    EXECUTE format($t$
      CREATE TABLE IF NOT EXISTS %1$I.dbprod_historico (
        id        bigserial    PRIMARY KEY,
        codprod   varchar(20)  NOT NULL,
        acao      varchar(12)  NOT NULL,       -- CRIACAO | ALTERACAO | INATIVACAO | REATIVACAO | EXCLUSAO
        quando    timestamp    NOT NULL DEFAULT (now() AT TIME ZONE 'America/Manaus'),
        usuario   varchar(60)  NOT NULL DEFAULT 'sistema',
        origem    varchar(80),                 -- tela/rota que gravou
        campos    jsonb                        -- {"campo": {"de": x, "para": y}}
      )$t$, s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS ix_dbprod_historico_codprod ON %I.dbprod_historico (codprod, quando DESC)', s);

    EXECUTE format($f$
      CREATE OR REPLACE FUNCTION %1$I.fn_dbprod_historico() RETURNS trigger
      LANGUAGE plpgsql AS $b$
      DECLARE
        ignorar constant text[] := ARRAY[
          'qtest','qtdreservada','qtest_filial','estoque_contabil','qtdinicial','qtdcompra',
          'prmedio','prmediof','prcustoatual','pratualdesp','txdolarcompramedio',
          'dtcompra','dtvenda','dtinventario','dtprcustoatual',
          'curva_sugerido','qtestmin_sugerido','qtestmax_sugerido','curva_fornecedor'];
        v_old jsonb;
        v_new jsonb;
        dif jsonb := '{}'::jsonb;
        k text;
        v_acao text;
        v_usuario text := COALESCE(NULLIF(current_setting('sysmelo.usuario', true), ''), 'sistema');
        v_origem text := NULLIF(current_setting('sysmelo.origem', true), '');
      BEGIN
        IF COALESCE(current_setting('sysmelo.sem_historico', true), '') = 'S' THEN
          RETURN NULL;
        END IF;

        IF TG_OP = 'INSERT' THEN
          INSERT INTO %1$I.dbprod_historico (codprod, acao, usuario, origem, campos)
          VALUES (NEW.codprod, 'CRIACAO', left(v_usuario, 60), left(v_origem, 80),
                  jsonb_build_object('ref', NEW.ref, 'descr', NEW.descr, 'codmarca', NEW.codmarca));
          RETURN NULL;
        END IF;

        IF TG_OP = 'DELETE' THEN
          INSERT INTO %1$I.dbprod_historico (codprod, acao, usuario, origem, campos)
          VALUES (OLD.codprod, 'EXCLUSAO', left(v_usuario, 60), left(v_origem, 80),
                  jsonb_build_object('ref', OLD.ref, 'descr', OLD.descr, 'codmarca', OLD.codmarca));
          RETURN NULL;
        END IF;

        v_old := to_jsonb(OLD) - ignorar;
        v_new := to_jsonb(NEW) - ignorar;
        IF v_old = v_new THEN
          RETURN NULL;
        END IF;
        FOR k IN SELECT jsonb_object_keys(v_new) LOOP
          IF (v_old -> k) IS DISTINCT FROM (v_new -> k) THEN
            dif := dif || jsonb_build_object(k, jsonb_build_object('de', v_old -> k, 'para', v_new -> k));
          END IF;
        END LOOP;
        IF dif = '{}'::jsonb THEN
          RETURN NULL;
        END IF;

        v_acao := CASE
          WHEN (COALESCE(OLD.excluido, 0) <> 1 AND COALESCE(OLD.inf, '') <> 'D')
           AND NOT (COALESCE(NEW.excluido, 0) <> 1 AND COALESCE(NEW.inf, '') <> 'D') THEN 'INATIVACAO'
          WHEN NOT (COALESCE(OLD.excluido, 0) <> 1 AND COALESCE(OLD.inf, '') <> 'D')
           AND (COALESCE(NEW.excluido, 0) <> 1 AND COALESCE(NEW.inf, '') <> 'D') THEN 'REATIVACAO'
          ELSE 'ALTERACAO' END;
        INSERT INTO %1$I.dbprod_historico (codprod, acao, usuario, origem, campos)
        VALUES (NEW.codprod, v_acao, left(v_usuario, 60), left(v_origem, 80), dif);
        RETURN NULL;
      END
      $b$$f$, s);

    EXECUTE format('DROP TRIGGER IF EXISTS trg_dbprod_historico ON %I.dbprod', s);
    EXECUTE format('CREATE TRIGGER trg_dbprod_historico AFTER INSERT OR UPDATE OR DELETE ON %1$I.dbprod
                      FOR EACH ROW EXECUTE FUNCTION %1$I.fn_dbprod_historico()', s);
    RAISE NOTICE 'Histórico de produto criado em %', s;
  END LOOP;
END
$mig$;
