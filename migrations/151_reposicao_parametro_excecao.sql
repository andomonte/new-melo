-- 151: Reposição de Estoque — exceções de parâmetros por fornecedor, grupo de produto e produto.
--
-- O parâmetro geral (cmp_reposicao_parametro) continua sendo a base e é obrigatório. Cada exceção preenche
-- só os campos que mudam (NULL = segue a cascata). Cascata por campo, do mais específico ao geral:
--   PRODUTO (codprod) → FORNECEDOR (cod_credor da última entrada; sem entrada, da última requisição)
--   → GRUPO (codgpp) → geral.
-- prazo substitui o prazo nacional/importado do geral para os produtos atingidos.
--
-- usar_excecoes (no parâmetro geral) nasce DESLIGADO: sem ligar, o cálculo é exatamente o de hoje, mesmo
-- com exceções cadastradas. A simulação da tela funciona com a chave desligada.
-- param_origem (posição e lote): por produto atingido, o valor usado de cada campo e de onde veio;
-- NULL = tudo do geral.
--
-- Idempotente. Volta: DROP TABLE db_manaus.cmp_reposicao_parametro_excecao;
--   ALTER TABLE db_manaus.cmp_reposicao_parametro DROP COLUMN usar_excecoes;
--   ALTER TABLE db_manaus.cmp_reposicao_posicao DROP COLUMN param_origem; (idem _lote)

ALTER TABLE db_manaus.cmp_reposicao_parametro
  ADD COLUMN IF NOT EXISTS usar_excecoes boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS db_manaus.cmp_reposicao_parametro_excecao (
  id             serial PRIMARY KEY,
  filial         varchar(30)  NOT NULL DEFAULT 'MANAUS',
  tipo           varchar(10)  NOT NULL CHECK (tipo IN ('PRODUTO', 'FORNECEDOR', 'GRUPO')),
  codigo         varchar(20)  NOT NULL,          -- codprod, cod_credor ou codgpp
  prazo          int,                            -- dias do pedido à chegada
  pct_sobra      int,
  pct_falta      int,
  valor_minimo   numeric(14,2),
  dias_iminente  int,
  dias_breve     int,
  ativo          boolean      NOT NULL DEFAULT true,
  observacao     varchar(200),
  criado_por     varchar(60),
  criado_em      timestamptz  NOT NULL DEFAULT now(),
  alterado_por   varchar(60),
  alterado_em    timestamptz,
  UNIQUE (filial, tipo, codigo)
);

-- mesma coluna, mesma posição nas duas tabelas (o cálculo em partes copia o lote com SELECT *)
ALTER TABLE db_manaus.cmp_reposicao_posicao      ADD COLUMN IF NOT EXISTS param_origem jsonb;
ALTER TABLE db_manaus.cmp_reposicao_posicao_lote ADD COLUMN IF NOT EXISTS param_origem jsonb;
