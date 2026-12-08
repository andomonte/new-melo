-- 132: Estoque › Transferência por Referência (/estoque/transferencia-referencia).
--      Porte do Delphi frmTransferenciadeReferencia (enviarNfe.dll → PRODUTO.TRANSFERIR_REF).
--
-- 1) dbdocinterno / dbitdocinterno: "documento interno" do Oracle (DOCINTERNO.INC_DOCINTERNO),
--    mesmo formato. Na transferência ele é o documento creditado: origem da fatura de entrada
--    (CFOP 1949) do produto destino (dbprodfat.codint).
-- 2) est_transf_referencia: controle de cada transferência no web (documentos gerados e etapa),
--    para retomar se uma NF-e falhar e para desfazer (cancelar as NF-e e estornar).
-- 3) Tela em tb_telas. Modelo atual: mesmos grupos da tela Estoque (/admin/estoque). Modelo
--    novo: ações "ver" e "desfazer" para os perfis que têm a ação "transferencia-de-referencia"
--    da tela Estoque.
-- Idempotente. Volta: DROP das 3 tabelas; apagar a tela de tb_telas/tb_grupo_Permissao e as
-- ações de acs_acao/acs_perfil_acao com tela_path '/estoque/transferencia-referencia'.

CREATE TABLE IF NOT EXISTS db_manaus.dbdocinterno (
  codint    varchar(9)  NOT NULL PRIMARY KEY,
  codusr    varchar(4),
  codvend   varchar(5),
  codcli    varchar(5),
  data      date,
  transp    varchar(30),
  pedido    varchar(100),
  prazo     varchar(40),
  obs       varchar(150),
  total     numeric(11,2),
  tipodesc  varchar(2),
  status    varchar(1),
  cancel    varchar(1)
);

CREATE TABLE IF NOT EXISTS db_manaus.dbitdocinterno (
  codint   varchar(9) NOT NULL,
  codprod  varchar(6) NOT NULL,
  qtd      numeric(12,0),
  prunit   numeric(9,2),
  descr    varchar(60),
  nrequis  varchar(15),
  nritem   varchar(6)
);
CREATE INDEX IF NOT EXISTS ix_dbitdocinterno_codint ON db_manaus.dbitdocinterno (codint);

CREATE TABLE IF NOT EXISTS db_manaus.est_transf_referencia (
  id               bigserial PRIMARY KEY,
  criado_em        timestamp NOT NULL DEFAULT now(),
  usuario          varchar(30),
  codusr           varchar(4),
  codprod_origem   varchar(6) NOT NULL,
  codprod_destino  varchar(6) NOT NULL,
  qtd              numeric(12,0) NOT NULL,
  arm_id           integer NOT NULL,
  prunit_origem    numeric(12,2),
  prunit_destino   numeric(12,2),
  codvenda         varchar(9),
  codint           varchar(9),
  codfat_saida     varchar(9),
  codfat_entrada   varchar(9),
  codent           varchar(9),
  -- FATURADA → SAIDA_AUTORIZADA → ENTRADA_AUTORIZADA → CONCLUIDA; ou ESTORNADA (NF de saída
  -- rejeitada, nada autorizado) / DESFEITA (desfeita pelo usuário).
  status           varchar(20) NOT NULL,
  mensagem         text,
  atualizado_em    timestamp NOT NULL DEFAULT now(),
  desfeita_em      timestamp,
  desfeita_por     varchar(30),
  motivo_desfazer  varchar(255)
);
CREATE INDEX IF NOT EXISTS ix_est_transf_ref_criado ON db_manaus.est_transf_referencia (criado_em DESC);

DO $mig$
DECLARE
  s text;
  v_codigo integer;
  v_estoque integer;
  v_acao bigint;
  v_acao_desf bigint;
BEGIN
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
    EXECUTE format('SELECT "CODIGO_TELA" FROM %I.tb_telas WHERE "PATH_TELA" = %L LIMIT 1', s, '/estoque/transferencia-referencia') INTO v_codigo;
    IF v_codigo IS NULL THEN
      EXECUTE format('SELECT COALESCE(MAX("CODIGO_TELA"),0) + 1 FROM %I.tb_telas', s) INTO v_codigo;
      EXECUTE format('INSERT INTO %I.tb_telas ("CODIGO_TELA","NOME_TELA","PATH_TELA") VALUES (%L,%L,%L)',
        s, v_codigo, 'Transferência por Referência', '/estoque/transferencia-referencia');
    END IF;
    -- mesmos perfis que já acessam a tela Estoque
    EXECUTE format('SELECT "CODIGO_TELA" FROM %I.tb_telas WHERE "PATH_TELA" = %L LIMIT 1', s, '/admin/estoque') INTO v_estoque;
    IF v_estoque IS NOT NULL THEN
      EXECUTE format($f$
        INSERT INTO %I."tb_grupo_Permissao" ("grupoId", tela, cadastrar, editar, remover, exportar)
        SELECT DISTINCT g."grupoId", %L::int, true, true, true, true
          FROM %I."tb_grupo_Permissao" g
         WHERE g.tela = %L::int
           AND NOT EXISTS (SELECT 1 FROM %I."tb_grupo_Permissao" x WHERE x."grupoId" = g."grupoId" AND x.tela = %L::int)$f$,
        s, v_codigo, s, v_estoque, s, v_codigo);
    END IF;
  END LOOP;

  IF to_regclass('db_manaus.acs_acao') IS NOT NULL THEN
    INSERT INTO db_manaus.acs_acao (tela_path, tela_nome, modulo, chave, nome, tipo, descricao, ordem, existe_na_tela, nivel, sensivel)
    VALUES ('/estoque/transferencia-referencia', 'Transferência por Referência', 'Estoque', 'ver', 'Ver', 'PADRAO', NULL, 0, true, 1, false)
    ON CONFLICT (tela_path, chave) DO NOTHING;
    INSERT INTO db_manaus.acs_acao (tela_path, tela_nome, modulo, chave, nome, tipo, descricao, ordem, existe_na_tela, nivel, sensivel)
    VALUES ('/estoque/transferencia-referencia', 'Transferência por Referência', 'Estoque', 'desfazer', 'Desfazer transferência',
            'ESPECIFICA', 'Cancela as duas NF-e da transferência e estorna o estoque', 1, true, 3, true)
    ON CONFLICT (tela_path, chave) DO NOTHING;
    SELECT id INTO v_acao FROM db_manaus.acs_acao WHERE tela_path = '/estoque/transferencia-referencia' AND chave = 'ver';
    SELECT id INTO v_acao_desf FROM db_manaus.acs_acao WHERE tela_path = '/estoque/transferencia-referencia' AND chave = 'desfazer';
    -- Perfis que já têm a ação "Transferência de referência" da tela Estoque (planilha de acessos,
    -- 28/11) recebem a tela nova e o desfazer.
    INSERT INTO db_manaus.acs_perfil_acao (perfil_id, acao_id)
    SELECT DISTINCT pa.perfil_id, x.acao
      FROM db_manaus.acs_perfil_acao pa
      JOIN db_manaus.acs_acao a ON a.id = pa.acao_id AND a.tela_path = '/admin/estoque' AND a.chave = 'transferencia-de-referencia'
      CROSS JOIN (VALUES (v_acao), (v_acao_desf)) AS x(acao)
     WHERE NOT EXISTS (SELECT 1 FROM db_manaus.acs_perfil_acao y WHERE y.perfil_id = pa.perfil_id AND y.acao_id = x.acao);
  END IF;
END
$mig$;
