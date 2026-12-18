-- 144: Inventário no web, etapas 1 e 2 (aprovado em 18/12/2026): contagem e bloqueio para venda.
--      Regras: src/lib/estoque/inventario.ts e src/lib/estoque/bloqueioInventario.ts.
--
-- 1) est_inventario       inventário aberto pelo painel (produtos, localização, marca ou geral).
--    est_inventario_item  produto + armazém a contar ou contado. Contagem avulsa da Estação de
--      Inventário = item sem inventario_id. Um produto só tem UM item em aberto por armazém, e
--      cada funcionário conta um produto por vez.
-- 2) Bloqueio para venda = cad_armazem_produto.arp_bloqueado = 'S' (por armazém), ligado e
--    desligado só pelos itens do inventário (est_inventario_item.bloqueado).
-- 3) dbprod.sit = 'R' (inventário rotativo do Delphi) NÃO bloqueia no web: volta para 'S' (já foi
--    inventariado) ou 'N'. Backup em dbprod_sit_bkp_144.
-- 4) dbinventario_melo e dbregistro_invent continuam sendo o histórico; inventario_item_id separa o
--    que nasceu no web do que veio do Oracle. cad_inventario_rotativo(_item): histórico do Oracle.
-- 5) Tela /estoque/inventario (painel) para quem já tem Estoque.
-- Idempotente. Volta: DROP das tabelas/colunas novas, arp_bloqueado = 'N' e
--   UPDATE dbprod p SET sit = b.sit FROM dbprod_sit_bkp_144 b WHERE b.codprod = p.codprod.

DO $mig$
DECLARE
  s text;
  v_codigo integer;
  v_qtd bigint;
  v_tela constant text := '/estoque/inventario';
BEGIN
  FOR s IN
    SELECT table_schema FROM information_schema.tables
     WHERE table_name = 'est_expedicao' AND table_schema LIKE 'db\_%' ORDER BY 1
  LOOP
    EXECUTE format($q$
      CREATE TABLE IF NOT EXISTS %1$I.est_inventario (
        id             bigserial    PRIMARY KEY,
        tipo           varchar(12)  NOT NULL CHECK (tipo IN ('PRODUTOS', 'LOCALIZACAO', 'MARCA', 'GERAL')),
        descricao      varchar(120) NOT NULL,
        filtro         varchar(200),
        arm_id         numeric      NOT NULL,
        bloquear_venda boolean      NOT NULL DEFAULT false,
        situacao       varchar(1)   NOT NULL DEFAULT 'A' CHECK (situacao IN ('A', 'F', 'C')),
        criado_por     varchar(60),
        criado_em      timestamptz  NOT NULL DEFAULT now(),
        encerrado_por  varchar(60),
        encerrado_em   timestamptz
      )$q$, s);
    EXECUTE format($q$
      CREATE TABLE IF NOT EXISTS %1$I.est_inventario_item (
        id              bigserial   PRIMARY KEY,
        inventario_id   bigint      REFERENCES %1$I.est_inventario (id),
        codprod         varchar(6)  NOT NULL,
        arm_id          numeric     NOT NULL,
        locacao         varchar(15),
        situacao        varchar(10) NOT NULL DEFAULT 'PENDENTE'
                        CHECK (situacao IN ('PENDENTE', 'CONTANDO', 'CONTADO', 'CANCELADO')),
        bloqueado       boolean     NOT NULL DEFAULT false,
        bloqueado_em    timestamptz,
        matricula       varchar(20),
        inicio          timestamptz,
        fim             timestamptz,
        esperado_inicio numeric,
        contada         numeric,
        esperado        numeric,
        ajuste          numeric,
        qtest_anterior  numeric,
        qtest_final     numeric,
        metodo          varchar(20),
        reinventario    boolean     NOT NULL DEFAULT false,
        criado_em       timestamptz NOT NULL DEFAULT now()
      )$q$, s);
    EXECUTE format('CREATE UNIQUE INDEX IF NOT EXISTS ux_est_inv_item_aberto ON %I.est_inventario_item (codprod, arm_id) WHERE situacao IN (''PENDENTE'', ''CONTANDO'')', s);
    EXECUTE format('CREATE UNIQUE INDEX IF NOT EXISTS ux_est_inv_item_func ON %I.est_inventario_item (matricula) WHERE situacao = ''CONTANDO''', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS ix_est_inv_item_inv ON %I.est_inventario_item (inventario_id, situacao, locacao)', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS ix_est_inv_item_fim ON %I.est_inventario_item (fim DESC) WHERE situacao = ''CONTADO''', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS ix_est_inv_item_prod ON %I.est_inventario_item (codprod, arm_id, fim DESC)', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS ix_est_inv_item_bloq ON %I.est_inventario_item (bloqueado_em) WHERE bloqueado', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS ix_cad_arm_prod_bloqueado ON %I.cad_armazem_produto (arp_codprod) WHERE arp_bloqueado = ''S''', s);

    -- histórico: as tabelas do Delphi
    EXECUTE format($q$
      CREATE TABLE IF NOT EXISTS %1$I.dbinventario_melo (
        codprod varchar(10), usuario varchar(20), data timestamp, qtd_ant numeric, qtd_cont numeric,
        operacao varchar(50), qtd_final numeric, met_invetario varchar(50), descr varchar(100), ref varchar(20),
        marca varchar(50), c_merc numeric, pr_venda numeric, ajuste numeric, arm_id numeric)$q$, s);
    EXECUTE format($q$
      CREATE TABLE IF NOT EXISTS %1$I.dbregistro_invent (
        data timestamp, usuario varchar(50), codprod varchar(50), ref varchar(50), descr varchar(100), qtd numeric,
        locacao varchar(30), inventariado varchar(1), reinventariado varchar(1), arm_id numeric)$q$, s);
    EXECUTE format('ALTER TABLE %I.dbinventario_melo ADD COLUMN IF NOT EXISTS inventario_item_id bigint', s);
    EXECUTE format('ALTER TABLE %I.dbregistro_invent ADD COLUMN IF NOT EXISTS inventario_item_id bigint', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS ix_dbinventario_melo_prod ON %I.dbinventario_melo (codprod, arm_id, data DESC)', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS ix_dbinventario_melo_data ON %I.dbinventario_melo (data)', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS ix_dbregistro_invent_prod ON %I.dbregistro_invent (codprod, arm_id)', s);
    EXECUTE format($q$
      CREATE TABLE IF NOT EXISTS %1$I.cad_inventario_rotativo (
        id numeric PRIMARY KEY, data timestamp, tipo varchar(60), descricao varchar(200), codusr varchar(10))$q$, s);
    EXECUTE format($q$
      CREATE TABLE IF NOT EXISTS %1$I.cad_inventario_rotativo_item (
        id_inventario numeric NOT NULL, codprod varchar(10) NOT NULL)$q$, s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS ix_cad_inv_rot_item ON %I.cad_inventario_rotativo_item (id_inventario)', s);

    -- o que veio do Delphi não bloqueia no web
    EXECUTE format('CREATE TABLE IF NOT EXISTS %I.dbprod_sit_bkp_144 (codprod varchar(10) PRIMARY KEY, sit varchar(5), em timestamptz NOT NULL DEFAULT now())', s);
    EXECUTE format('INSERT INTO %1$I.dbprod_sit_bkp_144 (codprod, sit) SELECT codprod, sit FROM %1$I.dbprod WHERE sit = ''R'' ON CONFLICT DO NOTHING', s);
    EXECUTE format('UPDATE %I.dbprod SET sit = CASE WHEN dtinventario IS NOT NULL THEN ''S'' ELSE ''N'' END WHERE sit = ''R''', s);
    GET DIAGNOSTICS v_qtd = ROW_COUNT;
    RAISE NOTICE '%: % produto(s) saíram de "R"', s, v_qtd;
    EXECUTE format('UPDATE %1$I.cad_armazem_produto a SET arp_bloqueado = ''N''
                     WHERE arp_bloqueado = ''S''
                       AND NOT EXISTS (SELECT 1 FROM %1$I.est_inventario_item i
                                        WHERE i.bloqueado AND i.codprod = a.arp_codprod AND i.arm_id = a.arp_arm_id)', s);
    GET DIAGNOSTICS v_qtd = ROW_COUNT;
    RAISE NOTICE '%: % bloqueio(s) antigos desligados', s, v_qtd;
  END LOOP;

  FOR s IN
    SELECT table_schema FROM information_schema.tables
     WHERE table_name = 'tb_telas' AND table_schema LIKE 'db\_%' ORDER BY 1
  LOOP
    IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = s AND table_name = 'tb_grupo_Permissao') THEN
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
    EXECUTE format('SELECT "CODIGO_TELA" FROM %I.tb_telas WHERE "PATH_TELA" = %L LIMIT 1', s, v_tela) INTO v_codigo;
    IF v_codigo IS NULL THEN
      EXECUTE format('SELECT COALESCE(MAX("CODIGO_TELA"),0) + 1 FROM %I.tb_telas', s) INTO v_codigo;
      EXECUTE format('INSERT INTO %I.tb_telas ("CODIGO_TELA","NOME_TELA","PATH_TELA") VALUES (%L,%L,%L)',
        s, v_codigo, 'Inventário', v_tela);
    END IF;
    EXECUTE format($f$
      INSERT INTO %1$I."tb_grupo_Permissao" ("grupoId", tela, cadastrar, editar, remover, exportar)
      SELECT DISTINCT g."grupoId", %2$L::int, true, true, true, true
        FROM %1$I."tb_grupo_Permissao" g
        JOIN %1$I.tb_telas t ON t."CODIGO_TELA" = g.tela
       WHERE t."PATH_TELA" = '/admin/estoque'
         AND NOT EXISTS (SELECT 1 FROM %1$I."tb_grupo_Permissao" x WHERE x."grupoId" = g."grupoId" AND x.tela = %2$L::int)$f$,
      s, v_codigo);
  END LOOP;

  IF to_regclass('db_manaus.acs_acao') IS NOT NULL THEN
    INSERT INTO db_manaus.acs_acao (tela_path, tela_nome, modulo, chave, nome, tipo, descricao, ordem, existe_na_tela, nivel, sensivel)
    VALUES (v_tela, 'Inventário', 'Estoque', 'ver', 'Ver', 'PADRAO', NULL, 0, true, 1, false),
           (v_tela, 'Inventário', 'Estoque', 'abrir', 'Abrir e encerrar inventário', 'ESPECIFICA',
            'Escolhe os produtos a contar e se ficam bloqueados para venda', 1, true, 2, false),
           (v_tela, 'Inventário', 'Estoque', 'bloquear', 'Bloquear e liberar para venda', 'ESPECIFICA',
            'Liga ou desliga o bloqueio para venda dos produtos em inventário', 2, true, 3, true)
    ON CONFLICT (tela_path, chave) DO NOTHING;
    INSERT INTO db_manaus.acs_perfil_acao (perfil_id, acao_id)
    SELECT DISTINCT pa.perfil_id, n.id
      FROM db_manaus.acs_perfil_acao pa
      JOIN db_manaus.acs_acao a ON a.id = pa.acao_id AND a.chave = 'ver' AND a.tela_path = '/admin/estoque'
      JOIN db_manaus.acs_perfil p ON p.id = pa.perfil_id
      JOIN db_manaus.acs_acao n ON n.tela_path = v_tela
       -- abrir e bloquear mexem na venda: só gestão; os outros perfis do Estoque consultam
       AND (n.chave = 'ver' OR p.nome IN ('ACESSO TOTAL', 'DESENVOLVIMENTO', 'DIRETORIA', 'GERENTE', 'GERENTE DE TI',
                                          'GERENTE LOGISTICA', 'SUPERVISOR'))
     WHERE NOT EXISTS (SELECT 1 FROM db_manaus.acs_perfil_acao y WHERE y.perfil_id = pa.perfil_id AND y.acao_id = n.id);
  END IF;
END
$mig$;
