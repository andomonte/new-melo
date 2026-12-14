-- 138: Fotos do produto (até 4 por produto) na tabela que já existe, dbprod_imagem (13/12/2026).
--
-- A tabela veio do Oracle só com (codprod, codunico, path_folder) e tem 4 ou 5 linhas
-- repetidas do produto 049200. Agora:
--   1. tira as linhas repetidas (mesmo codprod + path_folder);
--   2. acrescenta ordem (1 a 4, a 1 é a principal), nome do arquivo, tamanho, dimensões,
--      quem enviou e quando;
--   3. no máximo uma foto por posição (índice único codprod + ordem).
-- O arquivo fica numa pasta do servidor (FOTOS_PRODUTO_DIR); no banco só o caminho.
-- O sistema web grava e lê as fotos só em db_manaus (a foto é do produto, vale para
-- todas as filiais); as outras filiais recebem a mesma estrutura para não divergir.
-- Idempotente.

DO $mig$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT table_schema AS s
      FROM information_schema.tables
     WHERE table_name = 'dbprod_imagem'
       AND table_schema LIKE 'db\_%'
  LOOP
    -- 1. repetidas
    EXECUTE format(
      'DELETE FROM %I.dbprod_imagem a
        USING %I.dbprod_imagem b
        WHERE a.codprod = b.codprod
          AND a.path_folder IS NOT DISTINCT FROM b.path_folder
          AND a.ctid > b.ctid', r.s, r.s);

    -- 2. colunas novas
    EXECUTE format('ALTER TABLE %I.dbprod_imagem
      ADD COLUMN IF NOT EXISTS ordem       smallint,
      ADD COLUMN IF NOT EXISTS arquivo     varchar(200),
      ADD COLUMN IF NOT EXISTS tamanho     integer,
      ADD COLUMN IF NOT EXISTS largura     integer,
      ADD COLUMN IF NOT EXISTS altura      integer,
      ADD COLUMN IF NOT EXISTS criado_por  varchar(60),
      ADD COLUMN IF NOT EXISTS criado_em   timestamp DEFAULT LOCALTIMESTAMP', r.s);

    -- ordem para as linhas antigas (por produto; acima de 4 não cabe — ficam as 4 primeiras)
    EXECUTE format(
      'UPDATE %I.dbprod_imagem t SET ordem = x.n
         FROM (SELECT ctid AS c, row_number() OVER (PARTITION BY codprod ORDER BY ctid) AS n
                 FROM %I.dbprod_imagem WHERE ordem IS NULL) x
        WHERE t.ctid = x.c', r.s, r.s);
    EXECUTE format('DELETE FROM %I.dbprod_imagem WHERE ordem > 4', r.s);

    EXECUTE format('ALTER TABLE %I.dbprod_imagem ALTER COLUMN ordem SET NOT NULL', r.s);

    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conname = 'ck_dbprod_imagem_ordem'
                      AND conrelid = format('%I.dbprod_imagem', r.s)::regclass) THEN
      EXECUTE format('ALTER TABLE %I.dbprod_imagem
        ADD CONSTRAINT ck_dbprod_imagem_ordem CHECK (ordem BETWEEN 1 AND 4)', r.s);
    END IF;

    -- 3. uma foto por posição
    EXECUTE format('CREATE UNIQUE INDEX IF NOT EXISTS ux_dbprod_imagem_ordem
                      ON %I.dbprod_imagem (codprod, ordem)', r.s);
  END LOOP;
END
$mig$;
