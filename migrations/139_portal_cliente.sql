-- 139: Portal do Cliente (15/12/2026). Documento: docs/PORTAL-CLIENTE.md
--
-- 1) Tabelas do portal, sempre no schema central (db_manaus), com a coluna filial.
--    O login do portal é separado do SysMelo: nada aqui usa tb_login_user.
--    Senha em bcrypt; links, códigos, sessões e computadores confiáveis só como hash SHA-256.
-- 2) Telas internas "Portal Clientes": Pedidos do portal e Acessos e convites
--    (modelo atual: ADMINISTRAÇÃO, DIRETOR; modelo novo: ação "ver" e ações específicas).
-- Idempotente. Volta: DROP das tabelas portal_*, e apagar as duas telas de tb_telas,
-- tb_grupo_Permissao, acs_acao e acs_perfil_acao.

CREATE TABLE IF NOT EXISTS db_manaus.portal_usuario (
  id             serial PRIMARY KEY,
  filial         varchar(30)  NOT NULL,
  codcli         varchar(10)  NOT NULL,
  documento      varchar(14)  NOT NULL,              -- CPF/CNPJ só com números (login)
  nome           varchar(80)  NOT NULL,
  telefone       varchar(20),
  email          varchar(120) NOT NULL,
  senha_hash     varchar(100) NOT NULL,
  perfil         varchar(12)  NOT NULL DEFAULT 'COMPLETO',
  situacao       varchar(12)  NOT NULL DEFAULT 'AGUARDANDO',
  motivo         varchar(300),                       -- recusa, bloqueio ou informação pedida
  senha_erros    integer      NOT NULL DEFAULT 0,
  codigo_erros   integer      NOT NULL DEFAULT 0,
  bloqueado_ate  timestamptz,
  termos_em      timestamptz,
  criado_em      timestamptz  NOT NULL DEFAULT now(),
  aprovado_por   varchar(50),
  aprovado_em    timestamptz,
  ultimo_acesso  timestamptz,
  CONSTRAINT ck_portal_usuario_perfil   CHECK (perfil IN ('COMPLETO', 'COMPRADOR', 'FINANCEIRO')),
  CONSTRAINT ck_portal_usuario_situacao CHECK (situacao IN ('AGUARDANDO', 'APROVADO', 'RECUSADO', 'BLOQUEADO'))
);
-- um e-mail = um acesso (quem foi recusado pode ser convidado de novo)
CREATE UNIQUE INDEX IF NOT EXISTS ux_portal_usuario_email
  ON db_manaus.portal_usuario (lower(email)) WHERE situacao <> 'RECUSADO';
CREATE INDEX IF NOT EXISTS ix_portal_usuario_doc ON db_manaus.portal_usuario (documento);
CREATE INDEX IF NOT EXISTS ix_portal_usuario_cli ON db_manaus.portal_usuario (filial, codcli);

CREATE TABLE IF NOT EXISTS db_manaus.portal_convite (
  id           serial PRIMARY KEY,
  filial       varchar(30)  NOT NULL,
  codcli       varchar(10)  NOT NULL,
  email        varchar(120) NOT NULL,
  perfil       varchar(12)  NOT NULL DEFAULT 'COMPLETO',
  token_hash   char(64)     NOT NULL UNIQUE,
  url_base     varchar(200) NOT NULL,                -- endereço do portal usado nos links por e-mail
  criado_por   varchar(50)  NOT NULL,
  criado_em    timestamptz  NOT NULL DEFAULT now(),
  vence_em     timestamptz  NOT NULL,
  aberto_em    timestamptz,
  usado_em     timestamptz,
  cancelado_em timestamptz,
  email_erro   varchar(300),
  usuario_id   integer REFERENCES db_manaus.portal_usuario (id),
  CONSTRAINT ck_portal_convite_perfil CHECK (perfil IN ('COMPLETO', 'COMPRADOR', 'FINANCEIRO'))
);
CREATE INDEX IF NOT EXISTS ix_portal_convite_cli ON db_manaus.portal_convite (filial, codcli);

-- Código de 6 dígitos da verificação em duas etapas (um desafio por login)
CREATE TABLE IF NOT EXISTS db_manaus.portal_codigo (
  id            serial PRIMARY KEY,
  usuario_id    integer     NOT NULL REFERENCES db_manaus.portal_usuario (id) ON DELETE CASCADE,
  desafio_hash  char(64)    NOT NULL UNIQUE,
  codigo_hash   char(64)    NOT NULL,
  manter        boolean     NOT NULL DEFAULT false,
  enviado_em    timestamptz NOT NULL DEFAULT now(),
  vence_em      timestamptz NOT NULL,
  usado_em      timestamptz
);
CREATE INDEX IF NOT EXISTS ix_portal_codigo_usuario ON db_manaus.portal_codigo (usuario_id);

CREATE TABLE IF NOT EXISTS db_manaus.portal_dispositivo (
  id          serial PRIMARY KEY,
  usuario_id  integer     NOT NULL REFERENCES db_manaus.portal_usuario (id) ON DELETE CASCADE,
  token_hash  char(64)    NOT NULL UNIQUE,
  descricao   varchar(200),
  criado_em   timestamptz NOT NULL DEFAULT now(),
  vence_em    timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS db_manaus.portal_sessao (
  id          serial PRIMARY KEY,
  usuario_id  integer     NOT NULL REFERENCES db_manaus.portal_usuario (id) ON DELETE CASCADE,
  token_hash  char(64)    NOT NULL UNIQUE,
  ip          varchar(60),
  criado_em   timestamptz NOT NULL DEFAULT now(),
  vence_em    timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_portal_sessao_usuario ON db_manaus.portal_sessao (usuario_id);

-- "Esqueci a senha"
CREATE TABLE IF NOT EXISTS db_manaus.portal_senha_link (
  id          serial PRIMARY KEY,
  usuario_id  integer     NOT NULL REFERENCES db_manaus.portal_usuario (id) ON DELETE CASCADE,
  token_hash  char(64)    NOT NULL UNIQUE,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  vence_em    timestamptz NOT NULL,
  usado_em    timestamptz
);

-- O que o cliente pode fazer no portal (definido na aprovação)
CREATE TABLE IF NOT EXISTS db_manaus.portal_cliente_config (
  filial             varchar(30)   NOT NULL,
  codcli             varchar(10)   NOT NULL,
  pedido_minimo      numeric(12,2) NOT NULL DEFAULT 150,
  permite_boleto     boolean       NOT NULL DEFAULT true,
  permite_pix        boolean       NOT NULL DEFAULT true,
  horario_comercial  boolean       NOT NULL DEFAULT false,
  alterado_por       varchar(50),
  alterado_em        timestamptz   NOT NULL DEFAULT now(),
  PRIMARY KEY (filial, codcli)
);

-- Pedido do portal (P-000001…): cada um vira uma venda normal
CREATE TABLE IF NOT EXISTS db_manaus.portal_pedido (
  id                    serial PRIMARY KEY,
  uuid                  uuid          NOT NULL UNIQUE, -- enviar duas vezes não duplica
  filial                varchar(30)   NOT NULL,
  codcli                varchar(10)   NOT NULL,
  usuario_id            integer       NOT NULL REFERENCES db_manaus.portal_usuario (id),
  itens                 jsonb         NOT NULL,        -- o que o cliente pediu
  pagamento             varchar(60),
  entrega               varchar(20),
  observacao            varchar(300),
  total                 numeric(14,2) NOT NULL DEFAULT 0,
  status                varchar(12)   NOT NULL DEFAULT 'PROCESSANDO',
  mensagem              text,
  codvenda              varchar(9),
  nrovenda              varchar(9),
  motivo_bloqueio       varchar(200),
  cancelamento_pedido   timestamptz,
  criado_em             timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT ck_portal_pedido_status CHECK (status IN ('PROCESSANDO', 'ENVIADO', 'RECUSADO', 'ERRO'))
);
CREATE INDEX IF NOT EXISTS ix_portal_pedido_cli   ON db_manaus.portal_pedido (filial, codcli);
CREATE INDEX IF NOT EXISTS ix_portal_pedido_venda ON db_manaus.portal_pedido (filial, codvenda);

CREATE TABLE IF NOT EXISTS db_manaus.portal_auditoria (
  id          bigserial PRIMARY KEY,
  filial      varchar(30),
  codcli      varchar(10),
  usuario_id  integer,
  evento      varchar(40)  NOT NULL,
  detalhe     varchar(500),
  autor       varchar(120),                         -- login do SysMelo ou e-mail do portal
  ip          varchar(60),
  criado_em   timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_portal_auditoria_cli ON db_manaus.portal_auditoria (filial, codcli, criado_em DESC);

DO $mig$
DECLARE
  s text;
  t record;
  v_codigo integer;
BEGIN
  FOR s IN
    SELECT table_schema FROM information_schema.tables
     WHERE table_name = 'tb_telas' AND table_schema LIKE 'db\_%' ORDER BY 1
  LOOP
    IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = s AND table_name = 'tb_grupo_Permissao')
       OR NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = s AND table_name = 'tb_login_perfil') THEN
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
    FOR t IN
      SELECT * FROM (VALUES
        ('Pedidos do Portal', '/portal-clientes/pedidos'),
        ('Acessos e Convites do Portal', '/portal-clientes/acessos')
      ) AS x(nome, caminho)
    LOOP
      EXECUTE format('SELECT "CODIGO_TELA" FROM %I.tb_telas WHERE "PATH_TELA" = %L LIMIT 1', s, t.caminho) INTO v_codigo;
      IF v_codigo IS NULL THEN
        EXECUTE format('SELECT COALESCE(MAX("CODIGO_TELA"),0) + 1 FROM %I.tb_telas', s) INTO v_codigo;
        EXECUTE format('INSERT INTO %I.tb_telas ("CODIGO_TELA","NOME_TELA","PATH_TELA") VALUES (%L,%L,%L)',
          s, v_codigo, t.nome, t.caminho);
      END IF;
      EXECUTE format($f$
        INSERT INTO %I."tb_grupo_Permissao" ("grupoId", tela, cadastrar, editar, remover, exportar)
        SELECT p, %L, true, true, true, true
          FROM unnest(ARRAY['ADMINISTRAÇÃO', 'DIRETOR']) AS p
         WHERE EXISTS (SELECT 1 FROM %I.tb_login_perfil lp WHERE lp.login_perfil_name = p)
           AND NOT EXISTS (SELECT 1 FROM %I."tb_grupo_Permissao" x WHERE x."grupoId" = p AND x.tela = %L)$f$,
        s, v_codigo, s, s, v_codigo);
    END LOOP;
  END LOOP;

  IF to_regclass('db_manaus.acs_acao') IS NOT NULL THEN
    INSERT INTO db_manaus.acs_acao (tela_path, tela_nome, modulo, chave, nome, tipo, descricao, ordem, existe_na_tela, nivel)
    VALUES
      ('/portal-clientes/pedidos', 'Pedidos do Portal', 'Portal Clientes', 'ver', 'Ver', 'PADRAO', NULL, 0, true, 1),
      ('/portal-clientes/acessos', 'Acessos e Convites do Portal', 'Portal Clientes', 'ver', 'Ver', 'PADRAO', NULL, 0, true, 1),
      ('/portal-clientes/acessos', 'Acessos e Convites do Portal', 'Portal Clientes', 'convidar', 'Convidar cliente', 'ESPECIFICA',
       'Gera e envia o convite por e-mail', 1, true, 2),
      ('/portal-clientes/acessos', 'Acessos e Convites do Portal', 'Portal Clientes', 'aprovar', 'Aprovar e bloquear acesso', 'ESPECIFICA',
       'Aprova, recusa, bloqueia e muda as permissões do cliente no portal', 2, true, 3)
    ON CONFLICT (tela_path, chave) DO NOTHING;

    -- DESENVOLVIMENTO e ACESSO TOTAL recebem toda ação nova pelo trigger da migration 137
    INSERT INTO db_manaus.acs_perfil_acao (perfil_id, acao_id)
    SELECT pf.id, a.id
      FROM db_manaus.acs_perfil pf
      JOIN db_manaus.acs_acao a ON a.tela_path IN ('/portal-clientes/pedidos', '/portal-clientes/acessos')
     WHERE (pf.nome IN ('DIRETORIA', 'GERENTE COMERCIAL')
            OR (pf.nome = 'SUPERVISOR VENDAS' AND a.chave IN ('ver', 'convidar')))
       AND NOT EXISTS (SELECT 1 FROM db_manaus.acs_perfil_acao x WHERE x.perfil_id = pf.id AND x.acao_id = a.id);
  END IF;
END
$mig$;
