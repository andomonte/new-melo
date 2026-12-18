-- 142: Estoque › Devolver à Prateleira (/estoque/devolver-prateleira).
--      Continuação da 141: peças LIVRES na expedição (venda cancelada ou reduzida depois da
--      separação, nota cancelada com a peça na loja) voltam para a prateleira.
--
-- 1) est_expedicao.livre_em       quando a peça ficou livre (conta os dias parada);
--    est_expedicao.local_destino  localização informada na devolução.
-- 2) índice parcial das linhas com movimento de venda (lib/estoque/saldoVenda.ts).
-- 3) Tela em tb_telas, para os grupos que já têm Estoque, Separação ou Pedidos Conferidos;
--    no modelo novo, ações "ver" e "devolver" para os perfis com "ver" numa dessas telas.
-- Idempotente. Volta: apagar as 2 colunas e o índice, a tela de tb_telas/tb_grupo_Permissao e
-- as ações de acs_acao/acs_perfil_acao com tela_path '/estoque/devolver-prateleira'.

DO $mig$
DECLARE
  s text;
  v_codigo integer;
  v_tela constant text := '/estoque/devolver-prateleira';
BEGIN
  FOR s IN
    SELECT table_schema FROM information_schema.tables
     WHERE table_name = 'est_expedicao' AND table_schema LIKE 'db\_%' ORDER BY 1
  LOOP
    EXECUTE format('ALTER TABLE %I.est_expedicao ADD COLUMN IF NOT EXISTS livre_em timestamptz, ADD COLUMN IF NOT EXISTS local_destino varchar(15)', s);
    EXECUTE format('UPDATE %I.est_expedicao SET livre_em = atualizado_em WHERE situacao = ''LIVRE'' AND livre_em IS NULL', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS ix_cad_arm_prod_mov_venda ON %I.cad_armazem_produto (arp_codprod)
                     WHERE arp_qtest_reserva_venda <> 0 OR arp_qtest_livre <> 0 OR arp_qtest_expedicao <> 0', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS ix_est_expedicao_devolvida ON %I.est_expedicao (atualizado_em DESC) WHERE situacao = ''DEVOLVIDA''', s);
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
        s, v_codigo, 'Devolver à Prateleira', v_tela);
    END IF;
    EXECUTE format($f$
      INSERT INTO %1$I."tb_grupo_Permissao" ("grupoId", tela, cadastrar, editar, remover, exportar)
      SELECT DISTINCT g."grupoId", %2$L::int, true, true, true, true
        FROM %1$I."tb_grupo_Permissao" g
        JOIN %1$I.tb_telas t ON t."CODIGO_TELA" = g.tela
       WHERE t."PATH_TELA" IN ('/admin/estoque', '/vendas/separacao', '/vendas/conferidos')
         AND NOT EXISTS (SELECT 1 FROM %1$I."tb_grupo_Permissao" x WHERE x."grupoId" = g."grupoId" AND x.tela = %2$L::int)$f$,
      s, v_codigo);
  END LOOP;

  IF to_regclass('db_manaus.acs_acao') IS NOT NULL THEN
    INSERT INTO db_manaus.acs_acao (tela_path, tela_nome, modulo, chave, nome, tipo, descricao, ordem, existe_na_tela, nivel, sensivel)
    VALUES (v_tela, 'Devolver à Prateleira', 'Estoque', 'ver', 'Ver', 'PADRAO', NULL, 0, true, 1, false),
           (v_tela, 'Devolver à Prateleira', 'Estoque', 'devolver', 'Devolver à prateleira', 'ESPECIFICA',
            'Tira a peça livre da expedição e soma no armazém', 1, true, 2, false)
    ON CONFLICT (tela_path, chave) DO NOTHING;
    INSERT INTO db_manaus.acs_perfil_acao (perfil_id, acao_id)
    SELECT DISTINCT pa.perfil_id, n.id
      FROM db_manaus.acs_perfil_acao pa
      JOIN db_manaus.acs_acao a ON a.id = pa.acao_id AND a.chave = 'ver'
       AND a.tela_path IN ('/admin/estoque', '/vendas/separacao', '/vendas/conferidos')
      CROSS JOIN (SELECT id FROM db_manaus.acs_acao WHERE tela_path = v_tela) n
     WHERE NOT EXISTS (SELECT 1 FROM db_manaus.acs_perfil_acao y WHERE y.perfil_id = pa.perfil_id AND y.acao_id = n.id);
  END IF;
END
$mig$;
