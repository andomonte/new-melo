-- 126: permissão do Dashboard de Compras por comprador.
--
-- O dashboard passa a mostrar só os números do comprador ligado ao login (tb_user_perfil.codcomprador da
-- filial, o mesmo campo editado em Controle de Acesso > Usuários). Função nova, por perfil ou usuário:
--   CTDC  Dashboard de Compras: ver todos os compradores (gerência; escolhe o comprador)
-- Concedida ao perfil ADMINISTRAÇÃO. No modelo novo de acessos vira a ação ver-todos-compradores
-- da tela /compras/dashBoard.
-- ACL é central (db_manaus). Idempotente. Volta: apagar CTDC de tb_login_functions, tb_login_access_perfil,
-- tb_login_access_user, acs_sigla_legada e a ação de acs_acao.

DO $mig$
DECLARE
  v_fid bigint;
BEGIN
  SELECT id_functions INTO v_fid FROM db_manaus.tb_login_functions WHERE sigla = 'CTDC';
  IF v_fid IS NULL THEN
    -- id explícito: a sequence de tb_login_functions está dessincronizada (ver migration 073)
    SELECT COALESCE(MAX(id_functions), 0) + 1 INTO v_fid FROM db_manaus.tb_login_functions;
    INSERT INTO db_manaus.tb_login_functions (id_functions, descricao, sigla, "usadoEm")
    VALUES (v_fid, 'Dashboard de Compras: ver todos os compradores', 'CTDC', 'Compras');
  END IF;
  INSERT INTO db_manaus.tb_login_access_perfil (login_perfil_name, id_functions)
  SELECT 'ADMINISTRAÇÃO', v_fid
   WHERE NOT EXISTS (SELECT 1 FROM db_manaus.tb_login_access_perfil x
                      WHERE x.login_perfil_name = 'ADMINISTRAÇÃO' AND x.id_functions = v_fid);

  IF to_regclass('db_manaus.acs_acao') IS NOT NULL THEN
    INSERT INTO db_manaus.acs_acao (tela_path, tela_nome, modulo, chave, nome, tipo, descricao, ordem, existe_na_tela)
    VALUES ('/compras/dashBoard', 'Dashboard', 'Compras', 'ver-todos-compradores', 'Ver todos os compradores', 'ESPECIFICA',
            'Vê os números de todos os compradores e escolhe o comprador; sem ela, só os do comprador ligado ao login', 1, true)
    ON CONFLICT (tela_path, chave) DO NOTHING;
    INSERT INTO db_manaus.acs_sigla_legada (sigla, acao_id)
    SELECT 'CTDC', a.id FROM db_manaus.acs_acao a
     WHERE a.tela_path = '/compras/dashBoard' AND a.chave = 'ver-todos-compradores'
       AND NOT EXISTS (SELECT 1 FROM db_manaus.acs_sigla_legada x WHERE x.sigla = 'CTDC');
  END IF;
END
$mig$;
