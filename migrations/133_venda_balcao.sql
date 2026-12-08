-- 133: Vendas › Venda Balcão (/vendas/venda-balcao).
--      Porte do Delphi frmVendaBalcao (procedure Oracle PROCESSO_VENDA_TO_BALCAO).
--
-- O pré-pedido de um cliente autorizado vira:
--   - uma fatura FAG (sem nota) para o cliente original, com os prazos digitados;
--   - documentos internos e NFC-e de venda para o cliente final (99999 BALCAO), pelo custo,
--     quebradas para nenhuma nota passar de R$ 10.000 (decisão de 08/12/2026: acima disso a
--     SEFAZ exige identificar o consumidor na NFC-e).
--
-- 1) dbvenda_clien_balcao: clientes autorizados (mesma tabela do Oracle, com os 13 de hoje).
-- 2) dbvenda_clien_balcao_pro / _det: processos e faturas geradas (mesmas do Oracle, com as
--    colunas do web para acompanhar e retomar a emissão das notas).
-- 3) Tela. Modelo atual: grupos que já veem "Perfis" (administradores — no Delphi só os
--    usuários 0101 e 0007). Modelo novo: ações "ver" e "processar" para DIRETORIA,
--    DESENVOLVIMENTO e GERENTE DE TI.
-- Idempotente. Volta: DROP das 3 tabelas; apagar a tela de tb_telas/tb_grupo_Permissao e as
-- ações de acs_acao/acs_perfil_acao com tela_path '/vendas/venda-balcao'.

CREATE TABLE IF NOT EXISTS db_manaus.dbvenda_clien_balcao (
  codcli_original varchar(5) NOT NULL PRIMARY KEY,
  codcli_final    varchar(5) NOT NULL
);

INSERT INTO db_manaus.dbvenda_clien_balcao (codcli_original, codcli_final) VALUES
  ('35314','99999'), ('09888','99999'), ('00190','99999'), ('10004','99999'), ('13998','99999'),
  ('02493','99999'), ('32213','99999'), ('33444','99999'), ('34390','99999'), ('35197','99999'),
  ('33521','99999'), ('02288','99999'), ('35170','99999')
ON CONFLICT (codcli_original) DO NOTHING;

CREATE TABLE IF NOT EXISTS db_manaus.dbvenda_clien_balcao_pro (
  id            bigserial PRIMARY KEY,
  codvenda      varchar(9) NOT NULL,
  data          timestamp NOT NULL DEFAULT now(),
  -- colunas do web
  usuario       varchar(30),
  codusr        varchar(4),
  codfat_fag    varchar(9),
  limite        numeric(12,2),
  prazos        varchar(100),
  status        varchar(20),          -- PROCESSADO | CONCLUIDO (todas as notas autorizadas)
  mensagem      text,
  atualizado_em timestamp DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_dbvenda_clien_balcao_pro_venda ON db_manaus.dbvenda_clien_balcao_pro (codvenda);
CREATE INDEX IF NOT EXISTS ix_dbvenda_clien_balcao_pro_data ON db_manaus.dbvenda_clien_balcao_pro (data DESC);

CREATE TABLE IF NOT EXISTS db_manaus.dbvenda_clien_balcao_det (
  id_processo bigint NOT NULL,
  codfat      varchar(9) NOT NULL,
  -- colunas do web
  codint      varchar(9),            -- documento interno da nota (NULL na FAG)
  tipo        varchar(3),            -- FAG | NF
  PRIMARY KEY (id_processo, codfat)
);

DO $mig$
DECLARE
  s text;
  v_codigo integer;
  v_perfis integer;
  v_ver bigint;
  v_proc bigint;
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
    EXECUTE format('SELECT "CODIGO_TELA" FROM %I.tb_telas WHERE "PATH_TELA" = %L LIMIT 1', s, '/vendas/venda-balcao') INTO v_codigo;
    IF v_codigo IS NULL THEN
      EXECUTE format('SELECT COALESCE(MAX("CODIGO_TELA"),0) + 1 FROM %I.tb_telas', s) INTO v_codigo;
      EXECUTE format('INSERT INTO %I.tb_telas ("CODIGO_TELA","NOME_TELA","PATH_TELA") VALUES (%L,%L,%L)',
        s, v_codigo, 'Venda Balcão', '/vendas/venda-balcao');
    END IF;
    EXECUTE format($f$
      INSERT INTO %I."tb_grupo_Permissao" ("grupoId", tela, cadastrar, editar, remover, exportar)
      SELECT DISTINCT g."grupoId", %L::int, true, true, true, true
        FROM %I."tb_grupo_Permissao" g
        JOIN %I.tb_telas t ON t."CODIGO_TELA" = g.tela AND t."PATH_TELA" = '/admin/controleAcesso/perfis'
       WHERE NOT EXISTS (SELECT 1 FROM %I."tb_grupo_Permissao" x WHERE x."grupoId" = g."grupoId" AND x.tela = %L::int)$f$,
      s, v_codigo, s, s, s, v_codigo);
  END LOOP;

  IF to_regclass('db_manaus.acs_acao') IS NOT NULL THEN
    INSERT INTO db_manaus.acs_acao (tela_path, tela_nome, modulo, chave, nome, tipo, descricao, ordem, existe_na_tela, nivel, sensivel)
    VALUES ('/vendas/venda-balcao', 'Venda Balcão', 'Vendas', 'ver', 'Ver', 'PADRAO', NULL, 0, true, 1, false)
    ON CONFLICT (tela_path, chave) DO NOTHING;
    INSERT INTO db_manaus.acs_acao (tela_path, tela_nome, modulo, chave, nome, tipo, descricao, ordem, existe_na_tela, nivel, sensivel)
    VALUES ('/vendas/venda-balcao', 'Venda Balcão', 'Vendas', 'processar', 'Processar venda balcão', 'ESPECIFICA',
            'Fatura o pré-pedido como FAG e emite as NFC-e do cliente 99999 (BALCAO)', 1, true, 3, true)
    ON CONFLICT (tela_path, chave) DO NOTHING;
    SELECT id INTO v_ver FROM db_manaus.acs_acao WHERE tela_path = '/vendas/venda-balcao' AND chave = 'ver';
    SELECT id INTO v_proc FROM db_manaus.acs_acao WHERE tela_path = '/vendas/venda-balcao' AND chave = 'processar';
    INSERT INTO db_manaus.acs_perfil_acao (perfil_id, acao_id)
    SELECT p.id, x.acao
      FROM db_manaus.acs_perfil p
      CROSS JOIN (VALUES (v_ver), (v_proc)) AS x(acao)
     WHERE p.nome IN ('DIRETORIA', 'DESENVOLVIMENTO', 'GERENTE DE TI')
       AND NOT EXISTS (SELECT 1 FROM db_manaus.acs_perfil_acao y WHERE y.perfil_id = p.id AND y.acao_id = x.acao);
    GET DIAGNOSTICS v_perfis = ROW_COUNT;
    RAISE NOTICE 'acs_perfil_acao: % linha(s)', v_perfis;
  END IF;
END
$mig$;
