-- 128: Reposição de Estoque (módulo 4223 do SAV) — fase 1, motor igual ao SAV.
--
-- O cálculo roda em src/lib/compras/reposicao/motor.ts (porte linha a linha da referência Python da
-- especificação do SAV) e src/lib/compras/reposicao/posicao.ts (carga dos dados e gravação). Aqui ficam:
--   dbcfop_saida              CFOPs de venda usados pelo SAV para contar vendas (cópia da DBCFOP_SAIDA do Oracle,
--                             lida em 06/12/2026; usada em SAV_MELO_GERA_SAIDAS).
--   cmp_reposicao_parametro   parâmetros por filial; os valores padrão reproduzem o SAV.
--   cmp_reposicao_posicao     a posição atual, uma linha por produto (substituída a cada cálculo da filial).
--   cmp_reposicao_execucao    log de cada cálculo.
-- Tabelas no schema db_manaus (o SAV só calcula Manaus). Idempotente.
-- Volta: DROP das tabelas cmp_reposicao_posicao, cmp_reposicao_execucao, cmp_reposicao_parametro e dbcfop_saida.

CREATE TABLE IF NOT EXISTS db_manaus.dbcfop_saida (
  cfop varchar(4) PRIMARY KEY
);
INSERT INTO db_manaus.dbcfop_saida (cfop)
VALUES ('0'), ('5102'), ('5110'), ('5403'), ('5405'), ('5551'), ('5922'), ('6102'), ('6108'), ('6110'),
       ('6117'), ('6403'), ('6404'), ('7102')
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS db_manaus.cmp_reposicao_parametro (
  filial               varchar(30) PRIMARY KEY,
  prazo_nacional       int NOT NULL DEFAULT 45,     -- dias entre pedir e liberar para venda
  prazo_internacional  int NOT NULL DEFAULT 150,    -- dbprod.dolar = 'S'
  pct_sobra            int NOT NULL DEFAULT 120,    -- posição > 120% da necessidade
  pct_falta            int NOT NULL DEFAULT 80,     -- posição < 80% da necessidade
  valor_minimo         numeric(14,2) NOT NULL DEFAULT 400, -- desvio em R$ precisa ser maior que isto
  dias_iminente        int NOT NULL DEFAULT 3,
  dias_breve           int NOT NULL DEFAULT 10,
  meses_preco          int NOT NULL DEFAULT 16,     -- meses de venda que entram no preço histórico
  atualizado_por       varchar(60),
  atualizado_em        timestamptz NOT NULL DEFAULT now()
);
INSERT INTO db_manaus.cmp_reposicao_parametro (filial) VALUES ('MANAUS') ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS db_manaus.cmp_reposicao_execucao (
  id             bigserial PRIMARY KEY,
  filial         varchar(30) NOT NULL,
  codprod        varchar(20),                 -- preenchido quando recalcula um produto só
  instante       timestamp NOT NULL,          -- "agora" do cálculo (hora local de Manaus)
  iniciado_em    timestamptz NOT NULL DEFAULT now(),
  finalizado_em  timestamptz,
  status         varchar(12) NOT NULL DEFAULT 'EXECUTANDO', -- EXECUTANDO, OK, ERRO
  produtos       int,
  duracao_ms     int,
  usuario        varchar(60),
  mensagem       text,
  resumo         jsonb                        -- itens e valores por situação
);
CREATE INDEX IF NOT EXISTS ix_cmp_reposicao_execucao_filial ON db_manaus.cmp_reposicao_execucao (filial, iniciado_em DESC);

CREATE TABLE IF NOT EXISTS db_manaus.cmp_reposicao_posicao (
  filial         varchar(30) NOT NULL,
  codprod        varchar(20) NOT NULL,
  instante       timestamp NOT NULL,          -- "agora" do cálculo (hora local de Manaus)
  execucao_id    bigint,
  -- entradas
  estoque        int NOT NULL,                -- E: físico, com reservado
  pendente       int NOT NULL,                -- P: pedido − entregue nas ordens em aberto
  chegando30     int NOT NULL,                -- R30
  prazo          int NOT NULL,                -- L: 45 ou 150
  preco          numeric(14,2) NOT NULL,      -- p: preço histórico de venda
  vendas         int[] NOT NULL,              -- M0..M15 (M0 = mês atual parcial)
  -- previsão e plano
  metodo         varchar(8) NOT NULL,         -- RECENTE ou SAZONAL
  variacao       double precision,            -- variação contra o ano anterior (antes do limite de ±30%)
  d30            int, d60 int, d90 int, d120 int, d150 int, d180 int, -- demanda acumulada prevista
  cobertura      double precision NOT NULL,   -- C (dias)
  espera         double precision NOT NULL,   -- W gravado (dias para pedir)
  consumo_ciclo  int NOT NULL,                -- V
  compra         int NOT NULL,                -- Q: compra sugerida
  demanda_prazo  int NOT NULL,                -- DL
  posicao        int NOT NULL,                -- H = E + P
  necessidade    int NOT NULL,                -- N
  -- decisão e valores (a preço de venda, como no SAV)
  situacao       varchar(20) NOT NULL,
  impacto        numeric(14,2) NOT NULL,
  exposicao      numeric(14,2),               -- nulo quando não há preço
  compra_valor   numeric(16,2) NOT NULL,
  consumo_valor  numeric(16,2) NOT NULL,
  vendas_valor   numeric(16,4) NOT NULL,
  perdas_valor   numeric(16,4) NOT NULL,
  media3         int NOT NULL,
  media12        int NOT NULL,
  -- dimensões para filtro e totais
  codseg         varchar(10),
  codmarca       varchar(10),
  codgpp         varchar(10),
  internacional  boolean NOT NULL,
  PRIMARY KEY (filial, codprod)
);
CREATE INDEX IF NOT EXISTS ix_cmp_reposicao_posicao_situacao ON db_manaus.cmp_reposicao_posicao (filial, situacao);
