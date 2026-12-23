-- 148: Reposição de Estoque — envio agendado por e-mail (o "[SAV] Produtos Faltando e Sobrando" no web).
--
-- cmp_reposicao_agenda          agendamentos por filial: dias da semana, horários, destinatários e arquivos.
--                               Nasce DESLIGADO (ativo = false). Além disso, o envio agendado só sai de fato
--                               com REPOSICAO_EMAIL_ENVIO=S no ambiente; sem isso o envio fica SIMULADO
--                               (gera e guarda os arquivos, não manda e-mail). Homologação: deixar sem.
-- cmp_reposicao_envio           histórico: cada envio (agendado, teste ou manual), status e andamento do
--                               recálculo feito antes de enviar.
-- cmp_reposicao_envio_arquivo   os anexos de cada envio, para baixar de novo pela tela (guardados 90 dias).
--
-- Quem altera agenda e envia teste: função RPPA (a mesma dos parâmetros). Nada de permissão nova.
-- Idempotente. Volta: DROP TABLE db_manaus.cmp_reposicao_envio_arquivo, db_manaus.cmp_reposicao_envio,
-- db_manaus.cmp_reposicao_agenda.

CREATE TABLE IF NOT EXISTS db_manaus.cmp_reposicao_agenda (
  id             serial PRIMARY KEY,
  filial         varchar(20)  NOT NULL DEFAULT 'MANAUS',
  nome           varchar(80)  NOT NULL,
  ativo          boolean      NOT NULL DEFAULT false,
  dias           smallint[]   NOT NULL DEFAULT '{0}',            -- 0 = domingo … 6 = sábado
  horarios       text[]       NOT NULL DEFAULT '{19:00}',        -- HH:MI, hora de Manaus
  destinatarios  text[]       NOT NULL DEFAULT '{}',
  copia          text[]       NOT NULL DEFAULT '{}',
  arquivos       text[]       NOT NULL DEFAULT '{faltando,sobrando,perda}', -- faltando|sobrando|breve|iminente|perda
  recalcular     boolean      NOT NULL DEFAULT true,             -- recalcula a filial antes de gerar os arquivos
  assunto        varchar(200),
  criado_por     varchar(60),
  criado_em      timestamptz  NOT NULL DEFAULT now(),
  alterado_por   varchar(60),
  alterado_em    timestamptz
);

CREATE TABLE IF NOT EXISTS db_manaus.cmp_reposicao_envio (
  id               serial PRIMARY KEY,
  agenda_id        integer REFERENCES db_manaus.cmp_reposicao_agenda(id) ON DELETE SET NULL,
  filial           varchar(20)  NOT NULL,
  tipo             varchar(10)  NOT NULL,                          -- AGENDADO | TESTE | MANUAL
  previsto_para    timestamp,                                      -- horário da agenda (Manaus) que gerou o envio
  status           varchar(12)  NOT NULL DEFAULT 'GERANDO',       -- GERANDO | ENVIADO | SIMULADO | ERRO
  destinatarios    text[]       NOT NULL DEFAULT '{}',
  copia            text[]       NOT NULL DEFAULT '{}',
  assunto          varchar(200),
  arquivos         text[]       NOT NULL DEFAULT '{}',
  execucao_id      integer,                                        -- cálculo feito para este envio
  progresso        jsonb,                                          -- { faixas: [...], proxima: n } do recálculo
  instante_calculo timestamp,                                      -- instante da posição usada nos arquivos
  mensagem         text,
  usuario          varchar(60),
  criado_em        timestamptz  NOT NULL DEFAULT now(),
  finalizado_em    timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_cmp_reposicao_envio_slot
  ON db_manaus.cmp_reposicao_envio (agenda_id, previsto_para) WHERE tipo = 'AGENDADO';
CREATE INDEX IF NOT EXISTS ix_cmp_reposicao_envio_criado ON db_manaus.cmp_reposicao_envio (criado_em DESC);

CREATE TABLE IF NOT EXISTS db_manaus.cmp_reposicao_envio_arquivo (
  id            serial PRIMARY KEY,
  envio_id      integer NOT NULL REFERENCES db_manaus.cmp_reposicao_envio(id) ON DELETE CASCADE,
  tipo          varchar(10)  NOT NULL,
  nome          varchar(120) NOT NULL,
  content_type  varchar(120) NOT NULL,
  linhas        integer      NOT NULL DEFAULT 0,
  tamanho       integer      NOT NULL,
  conteudo      bytea        NOT NULL,
  criado_em     timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_cmp_reposicao_envio_arquivo_envio ON db_manaus.cmp_reposicao_envio_arquivo (envio_id);
