-- 150: Reposição de Estoque — relatório de discrepância (comprador comprou mais ou menos que o sugerido).
--
-- 1) cmp_it_requisicao ganha a origem e a situação da sugestão gravada no item:
--      itr_sugestao_origem   REPOSICAO  = gerado pela tela Reposição de Estoque
--                            REQUISICAO = adicionado na tela de Requisições, com a sugestão consultada
--                            NULL       = sem sugestão da reposição (Delphi, Importar Sugestões, embarque…)
--      itr_sugestao_situacao situação do produto na posição do dia (Produto faltando, Produto ok…)
--    O relatório só compara os itens com origem preenchida. itr_quantidade_sugerida/itr_data_sugestao já existiam.
-- 2) cmp_reposicao_foto: foto diária leve dos produtos com sugestão de compra (Faltando, Iminente, Breve),
--    gravada depois de cada cálculo completo da filial. Serve para o caso "não comprou". Guarda 13 meses.
--    Não muda o cálculo: só copia o resultado.
-- 3) Parâmetros da discrepância (percentual e valor mínimo) em cmp_reposicao_parametro.
-- 4) Frequência do envio por e-mail (SEMANAL | QUINZENAL | MENSAL) em cmp_reposicao_agenda.
--
-- Idempotente. Volta: DROP TABLE db_manaus.cmp_reposicao_foto; ALTER TABLE … DROP COLUMN das colunas abaixo.

ALTER TABLE db_manaus.cmp_it_requisicao
  ADD COLUMN IF NOT EXISTS itr_sugestao_origem   varchar(12),
  ADD COLUMN IF NOT EXISTS itr_sugestao_situacao varchar(30);

-- itens já gerados pela Reposição antes desta migration
UPDATE db_manaus.cmp_it_requisicao
   SET itr_sugestao_origem = 'REPOSICAO'
 WHERE itr_sugestao_origem IS NULL
   AND itr_base_indicacao LIKE 'REP %'
   AND itr_data_sugestao IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_cmp_it_requisicao_sugestao
  ON db_manaus.cmp_it_requisicao (itr_data_sugestao)
  WHERE itr_sugestao_origem IS NOT NULL;

CREATE TABLE IF NOT EXISTS db_manaus.cmp_reposicao_foto (
  filial        varchar(30)   NOT NULL,
  dia           date          NOT NULL,      -- data do instante do cálculo (hora de Manaus)
  codprod       varchar(20)   NOT NULL,
  execucao_id   bigint,
  situacao      varchar(20)   NOT NULL,
  compra        integer       NOT NULL,      -- quantidade sugerida
  estoque       integer       NOT NULL,
  pendente      integer       NOT NULL,
  custo         numeric(14,2),               -- custo de compra do cadastro no dia
  codgpp        varchar(10),
  codcomprador  varchar(3),                  -- comprador do grupo no dia
  PRIMARY KEY (filial, dia, codprod)
);
CREATE INDEX IF NOT EXISTS ix_cmp_reposicao_foto_comprador ON db_manaus.cmp_reposicao_foto (filial, codcomprador, dia);

ALTER TABLE db_manaus.cmp_reposicao_parametro
  ADD COLUMN IF NOT EXISTS pct_discrepancia   int           NOT NULL DEFAULT 20,
  ADD COLUMN IF NOT EXISTS valor_discrepancia numeric(14,2) NOT NULL DEFAULT 400;

ALTER TABLE db_manaus.cmp_reposicao_agenda
  ADD COLUMN IF NOT EXISTS frequencia varchar(10) NOT NULL DEFAULT 'SEMANAL';

-- anexo novo "discrepancia" (12 letras) não cabia no tipo varchar(10)
ALTER TABLE db_manaus.cmp_reposicao_envio_arquivo ALTER COLUMN tipo TYPE varchar(20);
