-- 127: permissões do Dashboard Financeiro por setor.
--
-- Cada setor vê só a sua parte do dashboard; a gerência vê tudo e o consolidado (fluxo de caixa,
-- capital de giro, ciclo financeiro). Funções novas, por perfil ou usuário:
--   FDGE  Dashboard Financeiro: ver tudo (gerência; inclui todos os setores e o consolidado)
--   FDCR  Dashboard Financeiro: contas a receber
--   FDCP  Dashboard Financeiro: contas a pagar
--   FDCX  Dashboard Financeiro: caixa
--   FDFT  Dashboard Financeiro: faturamento
-- No modelo novo de acessos viram ações da tela /admin/financeiro/dashboard.
--
-- Concessões iniciais (ajustáveis em Controle de Acesso):
--   modelo antigo: ADMINISTRAÇÃO e DIRETOR → FDGE; financeiro → FDCR + FDCP; CONTASAPAGAR → FDCP;
--                  caixa → FDCX; FATURAMENTO → FDFT.
--   modelo novo:   GERENTE FINANCEIRO, DIRETORIA e GERENTE → ver-tudo; CONTAS A RECEBER 2 e
--                  ANALISE DE CREDITO → contas-receber; CAIXA e CAIXA FERRAMENTAS → caixa;
--                  FATURAR, FATURAR2 e SETOR FISCAL → faturamento.
--
-- ACL é central (db_manaus). Idempotente. Volta: apagar as 5 siglas de tb_login_access_perfil,
-- tb_login_access_user, acs_sigla_legada, acs_usuario_excecao/acs_perfil_acao (pelas ações) e as ações
-- de acs_acao, e depois de tb_login_functions.

DO $mig$
DECLARE
  f record;
  v_fid bigint;
  v_acao bigint;
  p text;
BEGIN
  FOR f IN
    SELECT * FROM (VALUES
      ('FDGE', 'Dashboard Financeiro: ver tudo (gerência)', 'ver-tudo', 'Ver tudo (gerência)',
       'Vê todos os setores do dashboard e o consolidado: fluxo de caixa projetado, capital de giro e ciclo financeiro', 1,
       ARRAY['ADMINISTRAÇÃO', 'DIRETOR'], ARRAY['GERENTE FINANCEIRO', 'DIRETORIA', 'GERENTE']),
      ('FDCR', 'Dashboard Financeiro: contas a receber', 'contas-receber', 'Ver contas a receber',
       'Carteira a receber, vencidos por faixa, inadimplência, maiores devedores e recebimentos', 2,
       ARRAY['financeiro'], ARRAY['CONTAS A RECEBER 2', 'ANALISE DE CREDITO']),
      ('FDCP', 'Dashboard Financeiro: contas a pagar', 'contas-pagar', 'Ver contas a pagar',
       'Títulos a pagar, vencidos, próximos vencimentos, maiores credores e pagamentos', 3,
       ARRAY['financeiro', 'CONTASAPAGAR'], ARRAY[]::text[]),
      ('FDCX', 'Dashboard Financeiro: caixa', 'caixa', 'Ver caixa',
       'Caixas abertos, recebimentos por forma, sangrias, suprimentos e quebras', 4,
       ARRAY['caixa'], ARRAY['CAIXA', 'CAIXA FERRAMENTAS']),
      ('FDFT', 'Dashboard Financeiro: faturamento', 'faturamento', 'Ver faturamento',
       'Faturamento de vendas, notas, canceladas, impostos e evolução mensal', 5,
       ARRAY['FATURAMENTO'], ARRAY['FATURAR', 'FATURAR2', 'SETOR FISCAL'])
    ) AS t(sigla, descricao, chave, nome, texto, ordem, perfis_antigos, perfis_novos)
  LOOP
    SELECT id_functions INTO v_fid FROM db_manaus.tb_login_functions WHERE sigla = f.sigla;
    IF v_fid IS NULL THEN
      -- id explícito: a sequence de tb_login_functions está dessincronizada (ver migration 073).
      -- Acima também dos ids das tabelas de acesso: há linhas órfãs de funções apagadas (ex.: 34–42
      -- para COMPRAS/DIRETOR) que dariam a função nova a perfis errados se o id fosse reaproveitado.
      SELECT GREATEST(
               (SELECT COALESCE(MAX(id_functions::bigint), 0) FROM db_manaus.tb_login_functions),
               (SELECT COALESCE(MAX(id_functions::bigint), 0) FROM db_manaus.tb_login_access_perfil),
               (SELECT COALESCE(MAX(id_functions::bigint), 0) FROM db_manaus.tb_login_access_user)) + 1
        INTO v_fid;
      INSERT INTO db_manaus.tb_login_functions (id_functions, descricao, sigla, "usadoEm")
      VALUES (v_fid, f.descricao, f.sigla, 'Financeiro');
    END IF;
    FOREACH p IN ARRAY f.perfis_antigos LOOP
      INSERT INTO db_manaus.tb_login_access_perfil (login_perfil_name, id_functions)
      SELECT p, v_fid
       WHERE EXISTS (SELECT 1 FROM db_manaus.tb_login_perfil x WHERE x.login_perfil_name = p)
         AND NOT EXISTS (SELECT 1 FROM db_manaus.tb_login_access_perfil x
                          WHERE x.login_perfil_name = p AND x.id_functions = v_fid);
    END LOOP;

    IF to_regclass('db_manaus.acs_acao') IS NOT NULL THEN
      INSERT INTO db_manaus.acs_acao (tela_path, tela_nome, modulo, chave, nome, tipo, descricao, ordem, existe_na_tela)
      VALUES ('/admin/financeiro/dashboard', 'Dashboard', 'Financeiro', f.chave, f.nome, 'ESPECIFICA', f.texto, f.ordem, true)
      ON CONFLICT (tela_path, chave) DO NOTHING;
      SELECT a.id INTO v_acao FROM db_manaus.acs_acao a
       WHERE a.tela_path = '/admin/financeiro/dashboard' AND a.chave = f.chave;
      INSERT INTO db_manaus.acs_sigla_legada (sigla, acao_id)
      SELECT f.sigla, v_acao
       WHERE NOT EXISTS (SELECT 1 FROM db_manaus.acs_sigla_legada x WHERE x.sigla = f.sigla);
      FOREACH p IN ARRAY f.perfis_novos LOOP
        INSERT INTO db_manaus.acs_perfil_acao (perfil_id, acao_id)
        SELECT pf.id, v_acao FROM db_manaus.acs_perfil pf
         WHERE pf.nome = p
           AND NOT EXISTS (SELECT 1 FROM db_manaus.acs_perfil_acao x WHERE x.perfil_id = pf.id AND x.acao_id = v_acao);
      END LOOP;
    END IF;
  END LOOP;
END
$mig$;
