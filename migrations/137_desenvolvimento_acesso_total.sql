-- 137: Perfil DESENVOLVIMENTO com acesso total (09/12/2026).
--
-- O usuário criou um login de teste como DESENVOLVIMENTO e esperava acesso total, mas o
-- perfil estava sem as 13 ações criadas depois da importação (dashboards de Vendas,
-- Compras e Financeiro e Reposição de Estoque). Então:
--   1. DESENVOLVIMENTO recebe todas as ações do catálogo;
--   2. o trigger da 136 passa a pôr toda ação nova também no DESENVOLVIMENTO.
-- Idempotente.

DO $mig$
DECLARE
  v_perfil integer;
  v_n      integer;
BEGIN
  SELECT id INTO v_perfil FROM db_manaus.acs_perfil WHERE nome = 'DESENVOLVIMENTO';
  IF v_perfil IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO db_manaus.acs_perfil_acao (perfil_id, acao_id)
  SELECT v_perfil, a.id FROM db_manaus.acs_acao a
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n > 0 THEN
    INSERT INTO db_manaus.acs_auditoria (usuario, entidade, entidade_id, operacao, antes, depois)
    VALUES ('REGINALDO', 'PERFIL_ACAO', v_perfil::text, 'INCLUIR', NULL,
            jsonb_build_object('perfil', 'DESENVOLVIMENTO', 'acoes_incluidas', v_n, 'migration', '137'));
  END IF;
END
$mig$;

-- Ação nova no catálogo entra sozinha nos perfis de acesso total.
CREATE OR REPLACE FUNCTION db_manaus.acs_acao_no_acesso_total()
RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN
  INSERT INTO db_manaus.acs_perfil_acao (perfil_id, acao_id)
  SELECT p.id, NEW.id FROM db_manaus.acs_perfil p WHERE p.nome IN ('ACESSO TOTAL', 'DESENVOLVIMENTO')
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END
$f$;
