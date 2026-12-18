-- 143: Estação de Devolução (/devolucao-estacao/<filial>) — decisão do usuário em 18/12/2026.
--      Devolver à prateleira segue o padrão da Separação e da Conferência: tela solta, com
--      matrícula + código de acesso (dbfunc_estoque), iniciar e finalizar por pedido.
--
-- 1) est_devolucao: cada devolução (quem, qual venda, início e fim).
--      status A = em andamento | F = finalizada | C = encerrada sem devolver nenhuma peça.
--    Uma em andamento por venda e uma por funcionário.
-- 2) est_expedicao.devolucao_id: peças devolvidas em cada devolução.
-- 3) Tira a ação "devolver" criada na 142: quem devolve agora é identificado pela matrícula.
--    A ação "ver" continua (mostra o item no menu).
-- Idempotente. Volta: DROP da tabela e da coluna.

DO $mig$
DECLARE
  s text;
BEGIN
  FOR s IN
    SELECT table_schema FROM information_schema.tables
     WHERE table_name = 'est_expedicao' AND table_schema LIKE 'db\_%' ORDER BY 1
  LOOP
    EXECUTE format($q$
      CREATE TABLE IF NOT EXISTS %1$I.est_devolucao (
        id              bigserial   PRIMARY KEY,
        codvenda_origem varchar(9)  NOT NULL,
        matricula       varchar(20) NOT NULL,
        inicio          timestamptz NOT NULL DEFAULT now(),
        fim             timestamptz,
        status          varchar(1)  NOT NULL DEFAULT 'A' CHECK (status IN ('A', 'F', 'C')),
        pecas           numeric     NOT NULL DEFAULT 0
      )
    $q$, s);
    EXECUTE format('CREATE UNIQUE INDEX IF NOT EXISTS ux_est_devolucao_venda ON %I.est_devolucao (codvenda_origem) WHERE status = ''A''', s);
    EXECUTE format('CREATE UNIQUE INDEX IF NOT EXISTS ux_est_devolucao_func ON %I.est_devolucao (matricula) WHERE status = ''A''', s);
    EXECUTE format('CREATE INDEX IF NOT EXISTS ix_est_devolucao_fim ON %I.est_devolucao (fim DESC) WHERE status = ''F''', s);
    EXECUTE format('ALTER TABLE %I.est_expedicao ADD COLUMN IF NOT EXISTS devolucao_id bigint', s);
  END LOOP;

  IF to_regclass('db_manaus.acs_acao') IS NOT NULL THEN
    DELETE FROM db_manaus.acs_perfil_acao
     WHERE acao_id IN (SELECT id FROM db_manaus.acs_acao WHERE tela_path = '/estoque/devolver-prateleira' AND chave = 'devolver');
    DELETE FROM db_manaus.acs_acao WHERE tela_path = '/estoque/devolver-prateleira' AND chave = 'devolver';
  END IF;
END
$mig$;
