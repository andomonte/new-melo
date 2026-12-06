-- 111_tabela_preco.sql  (05/12/2026)
-- Cadastro das TABELAS DE PREÇO de venda (documento "Alteração Vendas", etapa 1 da proposta).
--
--   cad_tabela_preco      uma linha por tabela; "tipo" = dbformacaoprvenda."TIPOPRECO" = dbclien.prvenda
--                         editar_preco S/N, margem mínima nacional/importado (%), ativa S/N
--   cad_tabela_preco_log  histórico das alterações (quem, quando, valor anterior e novo)
--
-- Já nasce com as 8 tabelas de hoje (0 a 7), margens 20% / 40%. Ainda NÃO muda nada na venda:
-- editar_preco e as margens passam a valer na etapa 2 (regra na Nova Venda V2).
-- Nenhum preço é alterado. Tipo limitado a 0–9 (dbclien.prvenda é varchar(1)).
--
-- Tela "Tabelas de Preço" (/admin/cadastros/tabelasPreco):
--   modelo atual: mesmos grupos da tela Preços (/admin/cadastros/preco);
--   modelo novo: ver/incluir/editar para quem tinha as mesmas ações em Preços.
-- A tela Preços virou só consulta: incluir/editar/excluir dela saem do catálogo (existe_na_tela=false).
-- Idempotente. Depois de aplicar, RE-LOGAR para ver o menu.

DO $mig$
DECLARE
  s        text;
  v_codigo integer;
  v_base   integer;
BEGIN
  FOR s IN
    SELECT table_schema FROM information_schema.tables
     WHERE table_name = 'dbformacaoprvenda' AND table_schema LIKE 'db\_%' ORDER BY 1
  LOOP
    EXECUTE format($f$
      CREATE TABLE IF NOT EXISTS %I.cad_tabela_preco (
        tipo              smallint     NOT NULL,
        descricao         varchar(40)  NOT NULL,
        editar_preco      varchar(1)   NOT NULL DEFAULT 'N',
        margem_nacional   numeric(7,2) NOT NULL DEFAULT 20,
        margem_importado  numeric(7,2) NOT NULL DEFAULT 40,
        ativa             varchar(1)   NOT NULL DEFAULT 'S',
        criado_em         timestamp    NOT NULL DEFAULT now(),
        criado_por        varchar(30),
        alterado_em       timestamp,
        alterado_por      varchar(30),
        CONSTRAINT pk_cad_tabela_preco PRIMARY KEY (tipo),
        CONSTRAINT ck_cad_tabela_preco_tipo CHECK (tipo BETWEEN 0 AND 9),
        CONSTRAINT ck_cad_tabela_preco_editar CHECK (editar_preco IN ('S','N')),
        CONSTRAINT ck_cad_tabela_preco_ativa CHECK (ativa IN ('S','N')),
        CONSTRAINT ck_cad_tabela_preco_margens CHECK (margem_nacional >= 0 AND margem_importado >= 0)
      )$f$, s);

    EXECUTE format($f$
      CREATE TABLE IF NOT EXISTS %I.cad_tabela_preco_log (
        id              bigserial    PRIMARY KEY,
        tipo            smallint     NOT NULL,
        campo           varchar(30)  NOT NULL,
        valor_anterior  text,
        valor_novo      text,
        usuario         varchar(30),
        data            timestamp    NOT NULL DEFAULT now()
      )$f$, s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_cad_tabela_preco_log_tipo ON %I.cad_tabela_preco_log (tipo, data DESC)', s);

    EXECUTE format($f$
      INSERT INTO %I.cad_tabela_preco (tipo, descricao, editar_preco, margem_nacional, margem_importado, ativa, criado_por)
      VALUES (0, 'BALCÃO', 'N', 20, 40, 'S', 'MIGRATION 111'),
             (1, 'ZFM', 'S', 20, 40, 'S', 'MIGRATION 111'),
             (2, 'INTERIOR', 'S', 20, 40, 'S', 'MIGRATION 111'),
             (3, 'ALC', 'S', 20, 40, 'S', 'MIGRATION 111'),
             (4, 'AMAZ. OCIDENTAL', 'S', 20, 40, 'S', 'MIGRATION 111'),
             (5, 'FORA ESTADO', 'S', 20, 40, 'S', 'MIGRATION 111'),
             (6, 'FORA ESTADO VAREJO', 'S', 20, 40, 'S', 'MIGRATION 111'),
             (7, 'RORAIMA', 'S', 20, 40, 'S', 'MIGRATION 111')
      ON CONFLICT (tipo) DO NOTHING$f$, s);
    RAISE NOTICE '%: cad_tabela_preco pronta', s;
  END LOOP;

  -- Tela (modelo atual de acessos)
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

    EXECUTE format('SELECT "CODIGO_TELA" FROM %I.tb_telas WHERE "PATH_TELA" = %L LIMIT 1', s, '/admin/cadastros/preco') INTO v_base;
    EXECUTE format('SELECT "CODIGO_TELA" FROM %I.tb_telas WHERE "PATH_TELA" = %L LIMIT 1', s, '/admin/cadastros/tabelasPreco') INTO v_codigo;
    IF v_codigo IS NULL THEN
      EXECUTE format('SELECT COALESCE(MAX("CODIGO_TELA"),0) + 1 FROM %I.tb_telas', s) INTO v_codigo;
      EXECUTE format('INSERT INTO %I.tb_telas ("CODIGO_TELA","NOME_TELA","PATH_TELA") VALUES (%L,%L,%L)',
        s, v_codigo, 'Tabelas de Preço', '/admin/cadastros/tabelasPreco');
    END IF;

    EXECUTE format($f$
      INSERT INTO %I."tb_grupo_Permissao" ("grupoId", tela, cadastrar, editar, remover, exportar)
      SELECT g."grupoId", %L, g.cadastrar, g.editar, false, true
        FROM (SELECT "grupoId", bool_or(cadastrar) AS cadastrar, bool_or(editar) AS editar
                FROM %I."tb_grupo_Permissao" WHERE tela = %L GROUP BY "grupoId") g
       WHERE NOT EXISTS (SELECT 1 FROM %I."tb_grupo_Permissao" x WHERE x."grupoId" = g."grupoId" AND x.tela = %L)$f$,
      s, v_codigo, s, COALESCE(v_base, -1), s, v_codigo);
    RAISE NOTICE '%: tela Tabelas de Preço = %', s, v_codigo;
  END LOOP;
END $mig$;

-- Modelo novo de acessos (catálogo central em db_manaus)
SET search_path TO db_manaus;

INSERT INTO acs_acao (tela_path, tela_nome, modulo, chave, nome, tipo, descricao, ordem, existe_na_tela) VALUES
  ('/admin/cadastros/tabelasPreco', 'Tabelas de Preço', 'Cadastros', 'ver', 'Ver', 'PADRAO', 'Consulta as tabelas de preço e o histórico', 2100, true),
  ('/admin/cadastros/tabelasPreco', 'Tabelas de Preço', 'Cadastros', 'incluir', 'Incluir', 'PADRAO', 'Cadastra uma tabela de preço nova', 2101, true),
  ('/admin/cadastros/tabelasPreco', 'Tabelas de Preço', 'Cadastros', 'editar', 'Editar', 'PADRAO', 'Altera descrição, editar preço, margens e ativa', 2102, true)
ON CONFLICT (tela_path, chave) DO UPDATE SET
  tela_nome = EXCLUDED.tela_nome, modulo = EXCLUDED.modulo, nome = EXCLUDED.nome, tipo = EXCLUDED.tipo,
  descricao = EXCLUDED.descricao, ordem = EXCLUDED.ordem, existe_na_tela = EXCLUDED.existe_na_tela, atualizado_em = now();

-- Quem tem a ação X em Preços recebe a mesma ação aqui (excluir não existe nesta tela).
INSERT INTO acs_perfil_acao (perfil_id, acao_id)
SELECT DISTINCT pa.perfil_id, nova.id
  FROM acs_perfil_acao pa
  JOIN acs_acao velha ON velha.id = pa.acao_id AND velha.tela_path = '/admin/cadastros/preco'
  JOIN acs_acao nova ON nova.tela_path = '/admin/cadastros/tabelasPreco' AND nova.chave = velha.chave
ON CONFLICT DO NOTHING;

-- Preços (/admin/cadastros/preco) virou só consulta.
UPDATE acs_acao SET existe_na_tela = false, atualizado_em = now()
 WHERE tela_path = '/admin/cadastros/preco' AND chave IN ('incluir', 'editar', 'excluir') AND existe_na_tela;
