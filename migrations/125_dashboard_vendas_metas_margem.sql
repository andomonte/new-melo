-- 125: Dashboard de Vendas — metas por vendedor, permissões de margem e de metas, índices em dbvenda.
--
-- 1) Tabela vnd_meta_vendedor em cada schema de filial (db_*): meta de venda (R$) por vendedor e mês.
--    Comparada com o realizado do mês no dashboard (mesma base: itens das vendas não canceladas).
-- 2) Funções novas (ACL central, db_manaus), concedidas ao perfil ADMINISTRAÇÃO:
--      VMRG  Dashboard de Vendas: ver margem   (preço de venda × custo de compra do item; dado sensível)
--      VMET  Dashboard de Vendas: cadastrar metas
--    No modelo novo de acessos viram as ações ver-margem / cadastrar-metas da tela /vendas/dashboard.
-- 3) Índices em dbvenda (data) e (codcli, data): o dashboard filtra por período e por cliente;
--    dbvenda não tinha índice em nenhuma das duas colunas.
-- Idempotente. Volta: DROP TABLE <schema>.vnd_meta_vendedor; DROP INDEX ix_dbvenda_data, ix_dbvenda_codcli_data;
-- apagar VMRG/VMET de tb_login_functions, tb_login_access_perfil, tb_login_access_user, acs_sigla_legada e acs_acao.

DO $mig$
DECLARE
  s text;
BEGIN
  FOR s IN SELECT table_schema FROM information_schema.tables
            WHERE table_name = 'dbvenda' AND table_schema LIKE 'db\_%'
  LOOP
    EXECUTE format($f$
      CREATE TABLE IF NOT EXISTS %I.vnd_meta_vendedor (
        codvend        varchar(10)   NOT NULL,
        mes            date          NOT NULL,  -- sempre o dia 1 do mês
        valor          numeric(14,2) NOT NULL CHECK (valor >= 0),
        atualizado_por varchar(60),
        atualizado_em  timestamptz   NOT NULL DEFAULT now(),
        PRIMARY KEY (codvend, mes),
        CHECK (mes = date_trunc('month', mes)::date)
      )$f$, s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS ix_dbvenda_data ON %I.dbvenda (data)', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS ix_dbvenda_codcli_data ON %I.dbvenda (codcli, data)', s);
  END LOOP;
END
$mig$;

DO $mig$
DECLARE
  f record;
  v_fid bigint;
BEGIN
  FOR f IN SELECT * FROM (VALUES
      ('VMRG', 'Dashboard de Vendas: ver margem', 'ver-margem', 'Ver margem',
       'Mostra a margem bruta (venda × custo de compra) no dashboard', 3),
      ('VMET', 'Dashboard de Vendas: cadastrar metas', 'cadastrar-metas', 'Cadastrar metas',
       'Cadastra a meta mensal de venda de cada vendedor', 4)
    ) AS t(sigla, descricao, chave, nome, texto, ordem)
  LOOP
    SELECT id_functions INTO v_fid FROM db_manaus.tb_login_functions WHERE sigla = f.sigla;
    IF v_fid IS NULL THEN
      -- id explícito: a sequence de tb_login_functions está dessincronizada (ver migration 073)
      SELECT COALESCE(MAX(id_functions), 0) + 1 INTO v_fid FROM db_manaus.tb_login_functions;
      INSERT INTO db_manaus.tb_login_functions (id_functions, descricao, sigla, "usadoEm")
      VALUES (v_fid, f.descricao, f.sigla, 'Vendas');
    END IF;
    INSERT INTO db_manaus.tb_login_access_perfil (login_perfil_name, id_functions)
    SELECT 'ADMINISTRAÇÃO', v_fid
     WHERE NOT EXISTS (SELECT 1 FROM db_manaus.tb_login_access_perfil x
                        WHERE x.login_perfil_name = 'ADMINISTRAÇÃO' AND x.id_functions = v_fid);

    IF to_regclass('db_manaus.acs_acao') IS NOT NULL THEN
      INSERT INTO db_manaus.acs_acao (tela_path, tela_nome, modulo, chave, nome, tipo, descricao, ordem, existe_na_tela)
      VALUES ('/vendas/dashboard', 'Dashboard', 'Vendas', f.chave, f.nome, 'ESPECIFICA', f.texto, f.ordem, true)
      ON CONFLICT (tela_path, chave) DO NOTHING;
      INSERT INTO db_manaus.acs_sigla_legada (sigla, acao_id)
      SELECT f.sigla, a.id FROM db_manaus.acs_acao a
       WHERE a.tela_path = '/vendas/dashboard' AND a.chave = f.chave
         AND NOT EXISTS (SELECT 1 FROM db_manaus.acs_sigla_legada x WHERE x.sigla = f.sigla);
    END IF;
  END LOOP;
END
$mig$;
