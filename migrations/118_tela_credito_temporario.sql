-- 118_tela_credito_temporario.sql  (05/12/2026)
-- A tela Crédito Temporário (/admin/cadastros/creditoTemporario) estava no menu, mas não em
-- tb_telas: no modelo atual de acessos ninguém a via. Cadastra a tela e libera para os perfis
-- ADMINISTRAÇÃO e financeiro (quem libera crédito: CLI_FIN/CLI_FIN_RES, como no Delphi).
-- O modelo novo (acs_acao) já tem as ações da tela. Idempotente.

DO $mig$
DECLARE
  s text;
  v_codigo integer;
BEGIN
  FOR s IN
    SELECT table_schema FROM information_schema.tables
     WHERE table_name = 'tb_telas' AND table_schema LIKE 'db\_%' ORDER BY 1
  LOOP
    IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = s AND table_name = 'tb_grupo_Permissao')
       OR NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = s AND table_name = 'tb_login_perfil') THEN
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

    EXECUTE format('SELECT "CODIGO_TELA" FROM %I.tb_telas WHERE "PATH_TELA" = %L LIMIT 1', s, '/admin/cadastros/creditoTemporario') INTO v_codigo;
    IF v_codigo IS NULL THEN
      EXECUTE format('SELECT COALESCE(MAX("CODIGO_TELA"),0) + 1 FROM %I.tb_telas', s) INTO v_codigo;
      EXECUTE format('INSERT INTO %I.tb_telas ("CODIGO_TELA","NOME_TELA","PATH_TELA") VALUES (%L,%L,%L)',
        s, v_codigo, 'Crédito Temporário', '/admin/cadastros/creditoTemporario');
    END IF;

    EXECUTE format($f$
      INSERT INTO %I."tb_grupo_Permissao" ("grupoId", tela, cadastrar, editar, remover, exportar)
      SELECT p, %L, true, true, true, true
        FROM unnest(ARRAY['ADMINISTRAÇÃO', 'financeiro']) AS p
       WHERE EXISTS (SELECT 1 FROM %I.tb_login_perfil lp WHERE lp.login_perfil_name = p)
         AND NOT EXISTS (SELECT 1 FROM %I."tb_grupo_Permissao" x WHERE x."grupoId" = p AND x.tela = %L)$f$,
      s, v_codigo, s, s, v_codigo);
    RAISE NOTICE '%: tela Crédito Temporário = %', s, v_codigo;
  END LOOP;
END $mig$;
