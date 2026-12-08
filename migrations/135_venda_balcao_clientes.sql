-- 135: Venda Balcão — manutenção dos clientes autorizados pela tela (08/12/2026).
--
-- A lista de clientes (dbvenda_clien_balcao, 13 clientes vindos do Oracle) passa a ser
-- mantida na própria tela: incluir e tirar cliente. Ação 'clientes' (nível 3, sensível)
-- para os mesmos perfis da ação 'processar' (DIRETORIA, DESENVOLVIMENTO, GERENTE DE TI).
-- Idempotente. Volta: DELETE da ação (acs_perfil_acao + acs_acao).

DO $mig$
DECLARE
  v_acao bigint;
  v_n integer;
BEGIN
  IF to_regclass('db_manaus.acs_acao') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO db_manaus.acs_acao (tela_path, tela_nome, modulo, chave, nome, tipo, descricao, ordem, existe_na_tela, nivel, sensivel)
  VALUES ('/vendas/venda-balcao', 'Venda Balcão', 'Vendas', 'clientes', 'Manter clientes autorizados', 'ESPECIFICA',
          'Inclui ou tira clientes da lista que pode usar a Venda Balcão (dbvenda_clien_balcao)', 3, true, 3, true)
  ON CONFLICT (tela_path, chave) DO NOTHING;
  SELECT id INTO v_acao FROM db_manaus.acs_acao WHERE tela_path = '/vendas/venda-balcao' AND chave = 'clientes';
  INSERT INTO db_manaus.acs_perfil_acao (perfil_id, acao_id)
  SELECT p.id, v_acao
    FROM db_manaus.acs_perfil p
   WHERE p.nome IN ('DIRETORIA', 'DESENVOLVIMENTO', 'GERENTE DE TI')
     AND NOT EXISTS (SELECT 1 FROM db_manaus.acs_perfil_acao y WHERE y.perfil_id = p.id AND y.acao_id = v_acao);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE 'acs_perfil_acao: % linha(s)', v_n;
END
$mig$;
