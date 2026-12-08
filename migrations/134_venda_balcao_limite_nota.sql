-- 134: Venda Balcão — limite por nota como parâmetro (decisão do usuário em 08/12/2026).
--
-- O Delphi (PROCESSO_VENDA_TO_BALCAO) fecha cada NFC-e quando o custo acumulado passa de
-- R$ 1.200. O web mantém os R$ 1.200, mas como parâmetro que pode ser alterado na tela,
-- de R$ 100 a R$ 10.000 (acima disso a SEFAZ exige identificar o consumidor na NFC-e).
--
-- 1) tb_parametros.venda_balcao_limite_nota = 1200 (db_manaus, onde estão as tabelas da 133).
-- 2) Ação 'alterar-limite' (nível 3, sensível) na tela /vendas/venda-balcao, para os mesmos
--    perfis da ação 'processar' (DIRETORIA, DESENVOLVIMENTO, GERENTE DE TI).
-- Idempotente. Volta: DELETE do parâmetro e da ação (acs_perfil_acao + acs_acao).

INSERT INTO db_manaus.tb_parametros (chave, valor, tipo, descricao)
VALUES ('venda_balcao_limite_nota', '1200', 'DECIMAL', 'Venda Balcão: valor máximo (pelo custo) de cada NFC-e')
ON CONFLICT (chave) DO NOTHING;

DO $mig$
DECLARE
  v_acao bigint;
  v_n integer;
BEGIN
  IF to_regclass('db_manaus.acs_acao') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO db_manaus.acs_acao (tela_path, tela_nome, modulo, chave, nome, tipo, descricao, ordem, existe_na_tela, nivel, sensivel)
  VALUES ('/vendas/venda-balcao', 'Venda Balcão', 'Vendas', 'alterar-limite', 'Alterar limite por nota', 'ESPECIFICA',
          'Altera o valor máximo (pelo custo) de cada NFC-e da Venda Balcão (R$ 100 a R$ 10.000)', 2, true, 3, true)
  ON CONFLICT (tela_path, chave) DO NOTHING;
  SELECT id INTO v_acao FROM db_manaus.acs_acao WHERE tela_path = '/vendas/venda-balcao' AND chave = 'alterar-limite';
  INSERT INTO db_manaus.acs_perfil_acao (perfil_id, acao_id)
  SELECT p.id, v_acao
    FROM db_manaus.acs_perfil p
   WHERE p.nome IN ('DIRETORIA', 'DESENVOLVIMENTO', 'GERENTE DE TI')
     AND NOT EXISTS (SELECT 1 FROM db_manaus.acs_perfil_acao y WHERE y.perfil_id = p.id AND y.acao_id = v_acao);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE 'acs_perfil_acao: % linha(s)', v_n;
END
$mig$;
