-- 120: preenche tipodoc / tipofat / tipodest / tiponf / cfop1 / cfop2 nas faturas já emitidas pelo web.
--
-- Até 06/12/2026 o /api/faturamento/salvar gravava tipodoc = 'N' (o "Tipo Documentação" da tela)
-- e deixava tipofat, tipodest, tiponf e cfop1 vazios. O Delphi grava tipodoc 'V', tipofat '1'/'3',
-- tipodest 'C'/'M', tiponf 'A'/'C' e os CFOPs dos itens, e as rotinas portadas filtram por esses
-- campos. A regra nova está em src/lib/faturamento/classificacaoFatura.ts.
--
-- Alcance: só faturas ligadas a vendas pelo web (fatura_venda) com tipofat nulo. A operação
-- não fica gravada; deduz-se pela natureza (descrcfop): 'VENDA DE MERCADORIAS' ou 'EXTRAVIO E AVARIA'
-- → cliente ('C'), qualquer outra → Melo ('M'). O web ainda não emite F.A.G. (opção travada em
-- nota fiscal), então todas viram tipofat '1'.
-- Faz o mesmo em todo schema que tiver dbfatura + fatura_venda + dbprodfat.

DO $$
DECLARE s text;
BEGIN
  FOR s IN
    SELECT t.table_schema FROM information_schema.tables t
     WHERE t.table_name = 'fatura_venda'
       AND EXISTS (SELECT 1 FROM information_schema.tables x WHERE x.table_schema = t.table_schema AND x.table_name = 'dbfatura')
       AND EXISTS (SELECT 1 FROM information_schema.tables x WHERE x.table_schema = t.table_schema AND x.table_name = 'dbprodfat')
  LOOP
    EXECUTE format($q$
      WITH alvo AS (
        SELECT f.codfat FROM %1$I.dbfatura f
         WHERE f.tipofat IS NULL
           AND EXISTS (SELECT 1 FROM %1$I.fatura_venda v WHERE v.codfat = f.codfat)),
      itens AS (
        SELECT pf.codfat, NULLIF(trim(pf.cfop), '') AS cfop,
               row_number() OVER (PARTITION BY pf.codfat
                 ORDER BY pf.codvenda, NULLIF(regexp_replace(pf.nritem::text, '\D', '', 'g'), '')::int NULLS LAST, pf.ctid) AS ord
          FROM %1$I.dbprodfat pf JOIN alvo a ON a.codfat = pf.codfat),
      c1 AS (SELECT DISTINCT ON (codfat) codfat, cfop FROM itens WHERE cfop IS NOT NULL ORDER BY codfat, ord),
      c2 AS (SELECT DISTINCT ON (i.codfat) i.codfat, i.cfop FROM itens i JOIN c1 ON c1.codfat = i.codfat
              WHERE i.cfop IS NOT NULL AND i.cfop <> c1.cfop ORDER BY i.codfat, i.ord)
      UPDATE %1$I.dbfatura f
         SET tipodoc  = 'V',
             tipofat  = '1',
             tiponf   = CASE WHEN f.serie = '3' THEN 'C' ELSE 'A' END,
             tipodest = CASE WHEN upper(coalesce(f.descrcfop, 'VENDA DE MERCADORIAS')) IN ('VENDA DE MERCADORIAS', 'EXTRAVIO E AVARIA')
                             THEN 'C' ELSE 'M' END,
             cfop1    = coalesce(f.cfop1, c1.cfop),
             cfop2    = coalesce(f.cfop2, c2.cfop)
        FROM alvo a
        LEFT JOIN c1 ON c1.codfat = a.codfat
        LEFT JOIN c2 ON c2.codfat = a.codfat
       WHERE f.codfat = a.codfat
    $q$, s);
  END LOOP;
END $$;

-- Devolução de compra (lib/compras/faturarDevolucao.ts) já gravava V/1/A/cfop1; falta o destino 'M'.
DO $$
DECLARE s text;
BEGIN
  FOR s IN SELECT table_schema FROM information_schema.columns WHERE table_name = 'dbfatura' AND column_name = 'dev_id'
  LOOP
    EXECUTE format('UPDATE %I.dbfatura SET tipodest = ''M'' WHERE dev_id IS NOT NULL AND tipodest IS NULL', s);
  END LOOP;
END $$;
