-- 124: permissões do Dashboard de Vendas.
--
-- O dashboard passa a mostrar só os dados do vendedor logado (vendedor do item, dbitvenda.codvend,
-- ligado ao login por tb_user_perfil.codvend). Duas funções novas, concedidas por perfil ou usuário:
--   VTDV  Dashboard de Vendas: ver todos os vendedores (gerência; quem tem DBV também vê, como na Central)
--   VCOM  Dashboard de Vendas: ver comissão (decisão da diretoria, por perfil ou por vendedor)
-- Concedidas ao perfil ADMINISTRAÇÃO (padrão das migrations de função). No modelo novo de acessos,
-- viram as ações ver-todos-vendedores / ver-comissao da tela /vendas/dashboard.
-- ACL é central (db_manaus). Idempotente. Volta: apagar as duas siglas de tb_login_functions,
-- tb_login_access_perfil, tb_login_access_user, acs_sigla_legada e as duas ações de acs_acao.

DO $mig$
DECLARE
  f record;
  v_fid bigint;
BEGIN
  FOR f IN SELECT * FROM (VALUES
      ('VTDV', 'Dashboard de Vendas: ver todos os vendedores', 'ver-todos-vendedores', 'Ver todos os vendedores',
       'Vê os números de todos os vendedores e escolhe o vendedor; sem ela, só os próprios', 1),
      ('VCOM', 'Dashboard de Vendas: ver comissão', 'ver-comissao', 'Ver comissão',
       'Mostra a comissão no dashboard (a própria; com "ver todos", a de todos)', 2)
    ) AS t(sigla, descricao, chave, nome, texto, ordem)
  LOOP
    SELECT id_functions INTO v_fid FROM db_manaus.tb_login_functions WHERE sigla = f.sigla;
    IF v_fid IS NULL THEN
      -- id explícito: a sequence de tb_login_functions está dessincronizada (ver migration 073)
      SELECT COALESCE(MAX(id_functions), 0) + 1 INTO v_fid FROM db_manaus.tb_login_functions;
      INSERT INTO db_manaus.tb_login_functions (id_functions, descricao, sigla, "usadoEm")
      VALUES (v_fid, f.descricao, f.sigla, 'Vendas');
    END IF;
    INSERT INTO db_manaus.tb_login_access_perfil (login_perfil_name, id_functions)
    SELECT 'ADMINISTRAÇÃO', v_fid
     WHERE NOT EXISTS (SELECT 1 FROM db_manaus.tb_login_access_perfil x
                        WHERE x.login_perfil_name = 'ADMINISTRAÇÃO' AND x.id_functions = v_fid);

    IF to_regclass('db_manaus.acs_acao') IS NOT NULL THEN
      INSERT INTO db_manaus.acs_acao (tela_path, tela_nome, modulo, chave, nome, tipo, descricao, ordem, existe_na_tela)
      VALUES ('/vendas/dashboard', 'Dashboard', 'Vendas', f.chave, f.nome, 'ESPECIFICA', f.texto, f.ordem, true)
      ON CONFLICT (tela_path, chave) DO NOTHING;
      INSERT INTO db_manaus.acs_sigla_legada (sigla, acao_id)
      SELECT f.sigla, a.id FROM db_manaus.acs_acao a
       WHERE a.tela_path = '/vendas/dashboard' AND a.chave = f.chave
         AND NOT EXISTS (SELECT 1 FROM db_manaus.acs_sigla_legada x WHERE x.sigla = f.sigla);
    END IF;
  END LOOP;
END
$mig$;
