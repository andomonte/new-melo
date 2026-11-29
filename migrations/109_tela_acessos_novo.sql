-- 109_tela_acessos_novo.sql  (29/11/2026)
-- Tela "Perfis e Usuários (novo)" — /admin/acessos — administração do modelo novo de acessos
-- (acs_*, migrations 107/108). Plano: documentacao/PLANO_ACESSOS_NOVO.md, etapa 4.
--
-- Modelo ATUAL: a tela aparece para os grupos que já veem "Perfis" (/admin/controleAcesso/perfis).
-- Modelo NOVO: ações da tela no catálogo e concessão aos perfis de administração:
--   GERENTE DE TI e DESENVOLVIMENTO: tudo; DIRETORIA: tudo menos o catálogo;
--   SUPORTE: ver, editar usuários e ligar/desligar o acesso novo.
-- Idempotente. Depois de aplicar, RE-LOGAR (ou F5) para ver o menu.

DO $mig$
DECLARE
  s        text;
  v_codigo integer;
  v_base   integer;
BEGIN
  FOR s IN
    SELECT table_schema FROM information_schema.tables
     WHERE table_name = 'tb_telas' AND table_schema LIKE 'db\_%' ORDER BY 1
  LOOP
    IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = s AND table_name = 'tb_grupo_Permissao') THEN
      RAISE NOTICE '%: sem tb_grupo_Permissao — ignorado', s;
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

    EXECUTE format('SELECT "CODIGO_TELA" FROM %I.tb_telas WHERE "PATH_TELA" = %L LIMIT 1', s, '/admin/controleAcesso/perfis') INTO v_base;
    EXECUTE format('SELECT "CODIGO_TELA" FROM %I.tb_telas WHERE "PATH_TELA" = %L LIMIT 1', s, '/admin/acessos') INTO v_codigo;
    IF v_codigo IS NULL THEN
      EXECUTE format('SELECT COALESCE(MAX("CODIGO_TELA"),0) + 1 FROM %I.tb_telas', s) INTO v_codigo;
      EXECUTE format('INSERT INTO %I.tb_telas ("CODIGO_TELA","NOME_TELA","PATH_TELA") VALUES (%L,%L,%L)',
        s, v_codigo, 'Perfis e Usuários (novo)', '/admin/acessos');
    END IF;

    EXECUTE format($f$
      INSERT INTO %I."tb_grupo_Permissao" ("grupoId", tela, cadastrar, editar, remover, exportar)
      SELECT g."grupoId", %L, true, true, true, true
        FROM (SELECT DISTINCT "grupoId" FROM %I."tb_grupo_Permissao" WHERE tela = %L) g
       WHERE NOT EXISTS (SELECT 1 FROM %I."tb_grupo_Permissao" x WHERE x."grupoId" = g."grupoId" AND x.tela = %L)$f$,
      s, v_codigo, s, COALESCE(v_base, -1), s, v_codigo);
    RAISE NOTICE '%: tela Perfis e Usuários (novo) = %', s, v_codigo;
  END LOOP;
END $mig$;

SET search_path TO db_manaus;

INSERT INTO acs_acao (tela_path, tela_nome, modulo, chave, nome, tipo, descricao, ordem, existe_na_tela) VALUES
  ('/admin/acessos', 'Perfis e Usuários (novo)', 'Acessos', 'ver', 'Ver', 'PADRAO', 'Consulta perfis, usuários, acesso efetivo e auditoria', 2000, true),
  ('/admin/acessos', 'Perfis e Usuários (novo)', 'Acessos', 'editar-perfis', 'Editar perfis', 'ESPECIFICA', 'Cria, duplica, desativa perfis e muda as ações de cada perfil', 2001, true),
  ('/admin/acessos', 'Perfis e Usuários (novo)', 'Acessos', 'editar-usuarios', 'Editar usuários', 'ESPECIFICA', 'Perfil por filial e exceções de cada usuário', 2002, true),
  ('/admin/acessos', 'Perfis e Usuários (novo)', 'Acessos', 'ativar-acesso-novo', 'Ligar/desligar acesso novo', 'ESPECIFICA', 'Liga ou desliga "usar acesso novo" do usuário', 2003, true),
  ('/admin/acessos', 'Perfis e Usuários (novo)', 'Acessos', 'catalogo', 'Catálogo de ações', 'ESPECIFICA', 'Cadastro das ações de cada tela (TI)', 2004, true)
ON CONFLICT (tela_path, chave) DO UPDATE SET
  tela_nome = EXCLUDED.tela_nome, modulo = EXCLUDED.modulo, nome = EXCLUDED.nome, tipo = EXCLUDED.tipo,
  descricao = EXCLUDED.descricao, ordem = EXCLUDED.ordem, existe_na_tela = EXCLUDED.existe_na_tela, atualizado_em = now();

INSERT INTO acs_perfil_acao (perfil_id, acao_id)
SELECT p.id, a.id
  FROM acs_perfil p
  JOIN acs_acao a ON a.tela_path = '/admin/acessos'
 WHERE (p.nome IN ('GERENTE DE TI', 'DESENVOLVIMENTO'))
    OR (p.nome = 'DIRETORIA' AND a.chave <> 'catalogo')
    OR (p.nome = 'SUPORTE' AND a.chave IN ('ver', 'editar-usuarios', 'ativar-acesso-novo'))
ON CONFLICT DO NOTHING;
