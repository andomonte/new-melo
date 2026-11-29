-- 107_acessos_novo.sql  (28/11/2026)
-- Modelo NOVO de acessos (perfis, ações por tela, exceções por usuário).
-- Plano: documentacao/PLANO_ACESSOS_NOVO.md.
--
-- Fica SEPARADO do modelo atual (tb_user_perfil, tb_login_perfil, tb_grupo_Permissao,
-- tb_login_access_*), que não é tocado. Um usuário só passa a usar este modelo quando
-- acs_usuario.usa_acesso_novo = true. Sem isso, nada muda para ninguém.
--
-- Só no schema db_manaus, onde ficam os dados de acesso (search_path central de lib/pg.ts).
-- Idempotente.

SET search_path TO db_manaus;

-- Catálogo de ações: as 6 padrão de cada tela (ver, incluir, editar, excluir, exportar,
-- imprimir) e as específicas (ex.: Central de Vendas › Liberar venda). A tela é identificada
-- pelo caminho (PATH_TELA), que é o que o menu usa.
CREATE TABLE IF NOT EXISTS acs_acao (
  id             serial PRIMARY KEY,
  tela_path      varchar(200) NOT NULL,
  tela_nome      varchar(200) NOT NULL,
  modulo         varchar(60)  NOT NULL,
  chave          varchar(80)  NOT NULL,
  nome           varchar(150) NOT NULL,
  tipo           varchar(10)  NOT NULL CHECK (tipo IN ('PADRAO', 'ESPECIFICA')),
  descricao      text,
  ordem          integer      NOT NULL DEFAULT 0,
  existe_na_tela boolean      NOT NULL DEFAULT true,   -- false = ação planejada (tela ainda não tem)
  ativo          boolean      NOT NULL DEFAULT true,
  criado_em      timestamptz  NOT NULL DEFAULT now(),
  atualizado_em  timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT acs_acao_tela_chave_uk UNIQUE (tela_path, chave)
);
CREATE INDEX IF NOT EXISTS acs_acao_modulo_idx ON acs_acao (modulo, ordem);

-- Compatibilidade com as funções de hoje (DBV, EVF, MPV...): o usuário do modelo novo
-- recebe a sigla se tiver QUALQUER uma das ações ligadas a ela. Assim as telas que já
-- conferem sigla continuam funcionando sem mudança.
CREATE TABLE IF NOT EXISTS acs_sigla_legada (
  sigla    varchar(40) NOT NULL,
  acao_id  integer     NOT NULL REFERENCES acs_acao (id) ON DELETE CASCADE,
  PRIMARY KEY (sigla, acao_id)
);

CREATE TABLE IF NOT EXISTS acs_perfil (
  id                serial PRIMARY KEY,
  nome              varchar(80) NOT NULL,
  setor             varchar(60),
  cod_perfil_delphi varchar(10),                 -- DBPERMISSOES.COD_PERFIL de origem
  ativo             boolean     NOT NULL DEFAULT true,
  criado_em         timestamptz NOT NULL DEFAULT now(),
  atualizado_em     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT acs_perfil_nome_uk UNIQUE (nome)
);

CREATE TABLE IF NOT EXISTS acs_perfil_acao (
  perfil_id  integer NOT NULL REFERENCES acs_perfil (id) ON DELETE CASCADE,
  acao_id    integer NOT NULL REFERENCES acs_acao (id) ON DELETE CASCADE,
  PRIMARY KEY (perfil_id, acao_id)
);
CREATE INDEX IF NOT EXISTS acs_perfil_acao_acao_idx ON acs_perfil_acao (acao_id);

-- Usuário no modelo novo. A chave usa_acesso_novo é o que liga/desliga o modelo para ele.
CREATE TABLE IF NOT EXISTS acs_usuario (
  login            varchar(100) PRIMARY KEY
                   REFERENCES tb_login_user (login_user_login) ON DELETE CASCADE ON UPDATE CASCADE,
  usa_acesso_novo  boolean     NOT NULL DEFAULT false,
  codusr_delphi    varchar(10),
  ativado_em       timestamptz,
  ativado_por      varchar(100),
  atualizado_em    timestamptz NOT NULL DEFAULT now()
);

-- Um perfil por filial (decisão de 28/11: por filial, sem dois perfis na mesma filial).
CREATE TABLE IF NOT EXISTS acs_usuario_perfil (
  login          varchar(100) NOT NULL REFERENCES acs_usuario (login) ON DELETE CASCADE ON UPDATE CASCADE,
  codigo_filial  integer      NOT NULL,
  perfil_id      integer      NOT NULL REFERENCES acs_perfil (id),
  PRIMARY KEY (login, codigo_filial)
);
CREATE INDEX IF NOT EXISTS acs_usuario_perfil_perfil_idx ON acs_usuario_perfil (perfil_id);

-- Exceção por usuário: PERMITIR acrescenta, NEGAR tira (negar sempre vence).
-- codigo_filial NULL = todas as filiais. valido_ate opcional (decisão de 28/11), inclusive.
CREATE TABLE IF NOT EXISTS acs_usuario_excecao (
  id             serial PRIMARY KEY,
  login          varchar(100) NOT NULL REFERENCES acs_usuario (login) ON DELETE CASCADE ON UPDATE CASCADE,
  acao_id        integer      NOT NULL REFERENCES acs_acao (id) ON DELETE CASCADE,
  codigo_filial  integer,
  efeito         varchar(8)   NOT NULL CHECK (efeito IN ('PERMITIR', 'NEGAR')),
  motivo         text         NOT NULL,
  valido_ate     date,
  criado_por     varchar(100),
  criado_em      timestamptz  NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS acs_usuario_excecao_uk
  ON acs_usuario_excecao (login, acao_id, COALESCE(codigo_filial, -1));

CREATE TABLE IF NOT EXISTS acs_auditoria (
  id           bigserial PRIMARY KEY,
  quando       timestamptz  NOT NULL DEFAULT now(),
  usuario      varchar(100),                 -- quem fez
  entidade     varchar(30)  NOT NULL,        -- PERFIL, PERFIL_ACAO, USUARIO, USUARIO_PERFIL, EXCECAO, ACAO
  entidade_id  varchar(100),
  operacao     varchar(20)  NOT NULL,        -- INCLUIR, ALTERAR, EXCLUIR, ATIVAR, DESATIVAR, IMPORTAR
  antes        jsonb,
  depois       jsonb
);
CREATE INDEX IF NOT EXISTS acs_auditoria_quando_idx ON acs_auditoria (quando DESC);
CREATE INDEX IF NOT EXISTS acs_auditoria_entidade_idx ON acs_auditoria (entidade, entidade_id);

-- Acesso efetivo do usuário numa filial:
--   ações do perfil da filial + exceções PERMITIR − exceções NEGAR, ignorando vencidas e
--   ações/perfis inativos.
CREATE OR REPLACE FUNCTION acs_acesso_efetivo(p_login varchar, p_filial integer)
RETURNS TABLE (acao_id integer)
LANGUAGE sql STABLE AS $f$
  WITH exc AS (
    SELECT e.acao_id, e.efeito
      FROM db_manaus.acs_usuario_excecao e
     WHERE e.login = p_login
       AND (e.codigo_filial IS NULL OR e.codigo_filial = p_filial)
       AND (e.valido_ate IS NULL OR e.valido_ate >= (now() AT TIME ZONE 'America/Manaus')::date)
  ), base AS (
    SELECT pa.acao_id
      FROM db_manaus.acs_usuario_perfil up
      JOIN db_manaus.acs_perfil p       ON p.id = up.perfil_id AND p.ativo
      JOIN db_manaus.acs_perfil_acao pa ON pa.perfil_id = p.id
     WHERE up.login = p_login AND up.codigo_filial = p_filial
    UNION
    SELECT acao_id FROM exc WHERE efeito = 'PERMITIR'
  )
  SELECT b.acao_id
    FROM base b
    JOIN db_manaus.acs_acao a ON a.id = b.acao_id AND a.ativo
   WHERE NOT EXISTS (SELECT 1 FROM exc n WHERE n.efeito = 'NEGAR' AND n.acao_id = b.acao_id);
$f$;
