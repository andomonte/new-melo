-- 136: Perfil ACESSO TOTAL (09/12/2026).
--
-- Pedido do usuário: liberar acesso total para MARIO, REGINALDO, LIBERATO, KARLA e ALBERTO.
-- Nenhum perfil tinha todas as ações (até o DESENVOLVIMENTO estava sem as 13 dos dashboards
-- e da Reposição). Então:
--   1. cria o perfil ACESSO TOTAL com todas as ações do catálogo;
--   2. trigger em acs_acao: toda ação nova entra sozinha nesse perfil (continua "total");
--   3. coloca os 5 logins nesse perfil, nas filiais em que já estavam (MARIO, que ainda
--      estava no modelo atual, entra na filial 1) e liga o acesso novo. Tudo em acs_auditoria.
-- As exceções que eles já tinham ficam (são todas PERMITIR, sem efeito agora).
-- Idempotente. Volta: trocar o perfil dos 5 pela tela de Acessos e desativar o perfil.

DO $mig$
DECLARE
  v_perfil integer;
  v_login  text;
  v_antes  jsonb;
  v_n      integer;
BEGIN
  IF to_regclass('db_manaus.acs_perfil') IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO db_manaus.acs_perfil (nome, setor)
  VALUES ('ACESSO TOTAL', 'DIRETORIA')
  ON CONFLICT (nome) DO NOTHING;
  SELECT id INTO v_perfil FROM db_manaus.acs_perfil WHERE nome = 'ACESSO TOTAL';

  INSERT INTO db_manaus.acs_perfil_acao (perfil_id, acao_id)
  SELECT v_perfil, a.id FROM db_manaus.acs_acao a
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n > 0 THEN
    INSERT INTO db_manaus.acs_auditoria (usuario, entidade, entidade_id, operacao, antes, depois)
    VALUES ('REGINALDO', 'PERFIL', v_perfil::text, 'INCLUIR', NULL,
            jsonb_build_object('nome', 'ACESSO TOTAL', 'acoes', v_n, 'migration', '136'));
  END IF;

  FOREACH v_login IN ARRAY ARRAY['MARIO', 'REGINALDO', 'LIBERATO', 'KARLA', 'ALBERTO'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM db_manaus.tb_login_user WHERE login_user_login = v_login);

    SELECT jsonb_build_object(
             'usa_acesso_novo', u.usa_acesso_novo,
             'perfis', (SELECT jsonb_agg(jsonb_build_object('filial', up.codigo_filial, 'perfil', p.nome) ORDER BY up.codigo_filial)
                          FROM db_manaus.acs_usuario_perfil up JOIN db_manaus.acs_perfil p ON p.id = up.perfil_id
                         WHERE up.login = v_login))
      INTO v_antes
      FROM db_manaus.acs_usuario u WHERE u.login = v_login;

    INSERT INTO db_manaus.acs_usuario (login, usa_acesso_novo, ativado_em, ativado_por)
    VALUES (v_login, true, now(), 'REGINALDO')
    ON CONFLICT (login) DO UPDATE
       SET usa_acesso_novo = true,
           ativado_em  = COALESCE(db_manaus.acs_usuario.ativado_em, now()),
           ativado_por = COALESCE(db_manaus.acs_usuario.ativado_por, 'REGINALDO'),
           atualizado_em = now();

    UPDATE db_manaus.acs_usuario_perfil SET perfil_id = v_perfil
     WHERE login = v_login AND perfil_id <> v_perfil;
    IF NOT EXISTS (SELECT 1 FROM db_manaus.acs_usuario_perfil WHERE login = v_login) THEN
      INSERT INTO db_manaus.acs_usuario_perfil (login, codigo_filial, perfil_id) VALUES (v_login, 1, v_perfil);
    END IF;

    INSERT INTO db_manaus.acs_auditoria (usuario, entidade, entidade_id, operacao, antes, depois)
    SELECT 'REGINALDO', 'USUARIO_PERFIL', v_login, 'ALTERAR', v_antes,
           jsonb_build_object('usa_acesso_novo', true, 'perfil', 'ACESSO TOTAL',
                              'filiais', (SELECT jsonb_agg(codigo_filial ORDER BY codigo_filial)
                                            FROM db_manaus.acs_usuario_perfil WHERE login = v_login),
                              'migration', '136')
     WHERE v_antes IS DISTINCT FROM jsonb_build_object(
             'usa_acesso_novo', true,
             'perfis', (SELECT jsonb_agg(jsonb_build_object('filial', up.codigo_filial, 'perfil', 'ACESSO TOTAL') ORDER BY up.codigo_filial)
                          FROM db_manaus.acs_usuario_perfil up WHERE up.login = v_login));
  END LOOP;
END
$mig$;

-- Ação nova no catálogo entra sozinha no ACESSO TOTAL.
CREATE OR REPLACE FUNCTION db_manaus.acs_acao_no_acesso_total()
RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN
  INSERT INTO db_manaus.acs_perfil_acao (perfil_id, acao_id)
  SELECT p.id, NEW.id FROM db_manaus.acs_perfil p WHERE p.nome = 'ACESSO TOTAL'
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END
$f$;

DROP TRIGGER IF EXISTS acs_acao_acesso_total_trg ON db_manaus.acs_acao;
CREATE TRIGGER acs_acao_acesso_total_trg
  AFTER INSERT ON db_manaus.acs_acao
  FOR EACH ROW EXECUTE FUNCTION db_manaus.acs_acao_no_acesso_total();
