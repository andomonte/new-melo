-- 121: "Kickback Bosch" sai de Gerenciamento e vai para Cadastro › Produtos › Preços Kickback Bosch.
-- A tela passa a ser o porte do "Atualizar preço KICKBACK" do Delphi (dbprecokb).
-- Troca o endereço da tela no cadastro de telas e nas ações do acesso novo, mantendo
-- os perfis que já tinham acesso. Idempotente.

DO $mig$
DECLARE s text;
BEGIN
  FOR s IN SELECT table_schema FROM information_schema.tables WHERE table_name = 'tb_telas' AND table_schema LIKE 'db\_%'
  LOOP
    EXECUTE format('UPDATE %I.tb_telas SET "PATH_TELA" = %L, "NOME_TELA" = %L WHERE "PATH_TELA" = %L',
      s, '/admin/cadastros/precosKickback', 'Preços Kickback Bosch', '/gerenciamento/produtos/kickback');
  END LOOP;
  FOR s IN SELECT table_schema FROM information_schema.tables WHERE table_name = 'acs_acao' AND table_schema LIKE 'db\_%'
  LOOP
    EXECUTE format('UPDATE %I.acs_acao SET tela_path = %L, tela_nome = %L, modulo = %L, atualizado_em = now() WHERE tela_path = %L',
      s, '/admin/cadastros/precosKickback', 'Preços Kickback Bosch', 'Cadastro', '/gerenciamento/produtos/kickback');
  END LOOP;
END $mig$;
