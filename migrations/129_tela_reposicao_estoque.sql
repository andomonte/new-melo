-- 129: tela Compras › Reposição de Estoque (/compras/reposicao) — fase 2 do SAV 4223 no web.
--
-- 1) Cadastra a tela em tb_telas (todos os schemas de filial) e libera para os perfis de compras do
--    modelo atual: ADMINISTRAÇÃO, COMPRAS, COMPRAS ADMIN, COMPRADOR, COMPRADOR ADMIN, DIRETOR.
-- 2) Modelo novo: ação "ver" da tela para COMPRADOR, COMPRADOR 2, GERENTE DE COMPRAS e DIRETORIA.
-- 3) Funções novas (ver migration 127: id acima também dos ids das tabelas de acesso):
--      RPTD  Reposição de Estoque: ver todos os compradores (sem ela, só os grupos do comprador do login)
--      RPPA  Reposição de Estoque: alterar parâmetros e recalcular a filial
--    RPTD → ADMINISTRAÇÃO, COMPRAS ADMIN, DIRETOR | GERENTE DE COMPRAS, DIRETORIA
--    RPPA → ADMINISTRAÇÃO, COMPRAS ADMIN          | GERENTE DE COMPRAS
--    Gerar requisição usa a ação que já existe: Requisições de Compra › nova-requisicao.
-- 4) Índice dbitent(codprod): fornecedor da última entrada do produto (fornecedor sugerido).
-- Idempotente. Volta: apagar a tela de tb_telas/tb_grupo_Permissao, as ações de acs_acao (e acs_perfil_acao,
-- acs_sigla_legada), RPTD/RPPA das tabelas de funções e o índice ix_dbitent_codprod.

DO $mig$
DECLARE
  s text;
  v_codigo integer;
  f record;
  p text;
  v_fid bigint;
  v_acao bigint;
BEGIN
  -- 1) tela no modelo atual
  FOR s IN
    SELECT table_schema FROM information_schema.tables
     WHERE table_name = 'tb_telas' AND table_schema LIKE 'db\_%' ORDER BY 1
  LOOP
    IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = s AND table_name = 'tb_grupo_Permissao')
       OR NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = s AND table_name = 'tb_login_perfil') THEN
      CONTINUE;
    END IF;
    IF EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE c.relkind = 'S' AND n.nspname = s AND c.relname = 'tb_grupo_Permissao_id_seq'
    ) THEN
      EXECUTE format(
        'SELECT setval(%L, GREATEST((SELECT COALESCE(MAX(id),0) FROM %I."tb_grupo_Permissao"), (SELECT last_value FROM %I."tb_grupo_Permissao_id_seq")), true)',
        s || '."tb_grupo_Permissao_id_seq"', s, s);
    END IF;
    EXECUTE format('SELECT "CODIGO_TELA" FROM %I.tb_telas WHERE "PATH_TELA" = %L LIMIT 1', s, '/compras/reposicao') INTO v_codigo;
    IF v_codigo IS NULL THEN
      EXECUTE format('SELECT COALESCE(MAX("CODIGO_TELA"),0) + 1 FROM %I.tb_telas', s) INTO v_codigo;
      EXECUTE format('INSERT INTO %I.tb_telas ("CODIGO_TELA","NOME_TELA","PATH_TELA") VALUES (%L,%L,%L)',
        s, v_codigo, 'Reposição de Estoque', '/compras/reposicao');
    END IF;
    EXECUTE format($f$
      INSERT INTO %I."tb_grupo_Permissao" ("grupoId", tela, cadastrar, editar, remover, exportar)
      SELECT p, %L, true, true, true, true
        FROM unnest(ARRAY['ADMINISTRAÇÃO', 'COMPRAS', 'COMPRAS ADMIN', 'COMPRADOR', 'COMPRADOR ADMIN', 'DIRETOR']) AS p
       WHERE EXISTS (SELECT 1 FROM %I.tb_login_perfil lp WHERE lp.login_perfil_name = p)
         AND NOT EXISTS (SELECT 1 FROM %I."tb_grupo_Permissao" x WHERE x."grupoId" = p AND x.tela = %L)$f$,
      s, v_codigo, s, s, v_codigo);
  END LOOP;

  IF to_regclass('db_manaus.acs_acao') IS NOT NULL THEN
    -- 2) ação "ver" da tela no modelo novo
    INSERT INTO db_manaus.acs_acao (tela_path, tela_nome, modulo, chave, nome, tipo, descricao, ordem, existe_na_tela)
    VALUES ('/compras/reposicao', 'Reposição de Estoque', 'Compras', 'ver', 'Ver', 'PADRAO', NULL, 0, true)
    ON CONFLICT (tela_path, chave) DO NOTHING;
    SELECT id INTO v_acao FROM db_manaus.acs_acao WHERE tela_path = '/compras/reposicao' AND chave = 'ver';
    INSERT INTO db_manaus.acs_perfil_acao (perfil_id, acao_id)
    SELECT pf.id, v_acao FROM db_manaus.acs_perfil pf
     WHERE pf.nome IN ('COMPRADOR', 'COMPRADOR 2', 'GERENTE DE COMPRAS', 'DIRETORIA')
       AND NOT EXISTS (SELECT 1 FROM db_manaus.acs_perfil_acao x WHERE x.perfil_id = pf.id AND x.acao_id = v_acao);
  END IF;

  -- 3) funções
  FOR f IN
    SELECT * FROM (VALUES
      ('RPTD', 'Reposição de Estoque: ver todos os compradores', 'ver-todos-compradores', 'Ver todos os compradores',
       'Vê a reposição de todos os grupos e escolhe o comprador; sem ela, só os grupos do comprador ligado ao login', 1,
       ARRAY['ADMINISTRAÇÃO', 'COMPRAS ADMIN', 'DIRETOR'], ARRAY['GERENTE DE COMPRAS', 'DIRETORIA']),
      ('RPPA', 'Reposição de Estoque: alterar parâmetros e recalcular', 'alterar-parametros', 'Alterar parâmetros',
       'Altera prazos, limites e janelas do cálculo e recalcula a posição da filial inteira', 2,
       ARRAY['ADMINISTRAÇÃO', 'COMPRAS ADMIN'], ARRAY['GERENTE DE COMPRAS'])
    ) AS t(sigla, descricao, chave, nome, texto, ordem, perfis_antigos, perfis_novos)
  LOOP
    SELECT id_functions INTO v_fid FROM db_manaus.tb_login_functions WHERE sigla = f.sigla;
    IF v_fid IS NULL THEN
      SELECT GREATEST(
               (SELECT COALESCE(MAX(id_functions::bigint), 0) FROM db_manaus.tb_login_functions),
               (SELECT COALESCE(MAX(id_functions::bigint), 0) FROM db_manaus.tb_login_access_perfil),
               (SELECT COALESCE(MAX(id_functions::bigint), 0) FROM db_manaus.tb_login_access_user)) + 1
        INTO v_fid;
      INSERT INTO db_manaus.tb_login_functions (id_functions, descricao, sigla, "usadoEm")
      VALUES (v_fid, f.descricao, f.sigla, 'Compras');
    END IF;
    FOREACH p IN ARRAY f.perfis_antigos LOOP
      INSERT INTO db_manaus.tb_login_access_perfil (login_perfil_name, id_functions)
      SELECT p, v_fid
       WHERE EXISTS (SELECT 1 FROM db_manaus.tb_login_perfil x WHERE x.login_perfil_name = p)
         AND NOT EXISTS (SELECT 1 FROM db_manaus.tb_login_access_perfil x
                          WHERE x.login_perfil_name = p AND x.id_functions = v_fid);
    END LOOP;
    IF to_regclass('db_manaus.acs_acao') IS NOT NULL THEN
      INSERT INTO db_manaus.acs_acao (tela_path, tela_nome, modulo, chave, nome, tipo, descricao, ordem, existe_na_tela)
      VALUES ('/compras/reposicao', 'Reposição de Estoque', 'Compras', f.chave, f.nome, 'ESPECIFICA', f.texto, f.ordem, true)
      ON CONFLICT (tela_path, chave) DO NOTHING;
      SELECT a.id INTO v_acao FROM db_manaus.acs_acao a WHERE a.tela_path = '/compras/reposicao' AND a.chave = f.chave;
      INSERT INTO db_manaus.acs_sigla_legada (sigla, acao_id)
      SELECT f.sigla, v_acao WHERE NOT EXISTS (SELECT 1 FROM db_manaus.acs_sigla_legada x WHERE x.sigla = f.sigla);
      FOREACH p IN ARRAY f.perfis_novos LOOP
        INSERT INTO db_manaus.acs_perfil_acao (perfil_id, acao_id)
        SELECT pf.id, v_acao FROM db_manaus.acs_perfil pf
         WHERE pf.nome = p
           AND NOT EXISTS (SELECT 1 FROM db_manaus.acs_perfil_acao x WHERE x.perfil_id = pf.id AND x.acao_id = v_acao);
      END LOOP;
    END IF;
  END LOOP;
END
$mig$;

-- 4) fornecedor da última entrada do produto
CREATE INDEX IF NOT EXISTS ix_dbitent_codprod ON db_manaus.dbitent (codprod);
