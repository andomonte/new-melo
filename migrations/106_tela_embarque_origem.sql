-- 106_tela_embarque_origem.sql  (28/11/2026)
-- Tela "Embarque" (Delphi: Operação de compra › Embarque — monta e envia o lote de NFs de
-- transferência para outra filial). Path /compras/embarque.
-- Permissão inicial: os mesmos grupos da tela "XML de Embarque" (/compras/entrada-xml/embarque).
-- Outros grupos: Acessos > Perfis. Idempotente. Depois de aplicar, RE-LOGAR para ver o menu.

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

    EXECUTE format('SELECT "CODIGO_TELA" FROM %I.tb_telas WHERE "PATH_TELA" = %L LIMIT 1', s, '/compras/entrada-xml/embarque') INTO v_base;
    EXECUTE format('SELECT "CODIGO_TELA" FROM %I.tb_telas WHERE "PATH_TELA" = %L LIMIT 1', s, '/compras/embarque') INTO v_codigo;
    IF v_codigo IS NULL THEN
      EXECUTE format('SELECT COALESCE(MAX("CODIGO_TELA"),0) + 1 FROM %I.tb_telas', s) INTO v_codigo;
      EXECUTE format('INSERT INTO %I.tb_telas ("CODIGO_TELA","NOME_TELA","PATH_TELA") VALUES (%L,%L,%L)',
        s, v_codigo, 'Embarque', '/compras/embarque');
    END IF;

    EXECUTE format($f$
      INSERT INTO %I."tb_grupo_Permissao" ("grupoId", tela, cadastrar, editar, remover, exportar)
      SELECT g."grupoId", %L, true, true, true, true
        FROM (SELECT DISTINCT "grupoId" FROM %I."tb_grupo_Permissao" WHERE tela = %L OR "grupoId" = 'DIRETOR') g
       WHERE NOT EXISTS (SELECT 1 FROM %I."tb_grupo_Permissao" x WHERE x."grupoId" = g."grupoId" AND x.tela = %L)$f$,
      s, v_codigo, s, COALESCE(v_base, -1), s, v_codigo);
    RAISE NOTICE '%: tela Embarque = %', s, v_codigo;
  END LOOP;
END $mig$;
