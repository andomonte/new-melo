import { NextApiRequest, NextApiResponse } from 'next';
import { queryWithReleaseFilial } from '@/lib/pg';

/**
 * Demanda do produto (Delphi TfrmConsultaDemanda — Oracle DEMANDA_PRODUTO_FAST
 * sobre a view MVW_DEMANDA, reconstruída aqui com cálculo ao vivo).
 *
 * POST /api/produtos/demanda
 * Body: { codprod: string, dataReferencia?: 'YYYY-MM-DD' (padrão: hoje) }
 *
 * 13 linhas: mês corrente + 12 anteriores (YYYY/MM).
 *  - demanda:    notas de venda (tipodoc V, não canceladas) para consumidor com CFOP
 *                de saída, ou para a filial Boa Vista (36585) com CFOP 6152/6409
 *  - pendencia:  dbpend de vendas não canceladas, pela data da venda
 *  - mao_gar:    garantias (dbgarantiaprod) não canceladas
 *  - pph/rec/fl2/dp5_transf: pedidos para os clientes-filial PVH 03341, REC 04487,
 *                FLZ 05634 e JPS 20626 (este último inferido), pela data do pedido
 *  - total:      demanda + transferências + garantia + pendência — SEM o JPS, como no Oracle
 * Médias (Delphi "DEMANDA 12 MESES" e "3 ULT. MESES"): média da demanda nos
 * 12/3 meses ANTERIORES ao corrente.
 */
const SQL_DEMANDA = `
WITH refdata AS (SELECT COALESCE($2::date, CURRENT_DATE) AS ref),
meses AS (
  SELECT to_char(m, 'YYYY/MM') AS periodo
    FROM generate_series(date_trunc('month', (SELECT ref FROM refdata)) - interval '12 months',
                         date_trunc('month', (SELECT ref FROM refdata)), interval '1 month') m
), lim AS (
  SELECT (date_trunc('month', (SELECT ref FROM refdata)) - interval '12 months')::date AS de,
         (date_trunc('month', (SELECT ref FROM refdata)) + interval '1 month')::date  AS ate
), fat AS (            -- VENDA: notas de venda ao consumidor + transferências para Boa Vista
  SELECT to_char(f.data, 'YYYY/MM') AS periodo, sum(pf.qtde) AS qtd
    FROM dbprodfat pf JOIN dbfatura f ON f.codfat = pf.codfat, lim
   WHERE pf.codprod = $1
     AND f.data >= lim.de AND f.data < lim.ate
     AND f.cancel = 'N' AND f.tipodoc = 'V'
     AND ( (f.tipodest = 'C' AND COALESCE(pf.cfop, '0') IN (SELECT cfop FROM dbcfop_saida))
        OR (f.codcli = '36585' AND COALESCE(pf.cfop, '0') IN ('6152', '6409')) )
   GROUP BY 1
), ven AS (            -- transferências (pedido de venda para o cliente-filial) e pendências
  SELECT to_char(v.data, 'YYYY/MM') AS periodo,
         sum(iv.qtd) FILTER (WHERE v.codcli = '03341') AS pvh,
         sum(iv.qtd) FILTER (WHERE v.codcli = '04487') AS rec,
         sum(iv.qtd) FILTER (WHERE v.codcli = '05634') AS flz,
         sum(iv.qtd) FILTER (WHERE v.codcli = '20626') AS jps
    FROM dbitvenda iv JOIN dbvenda v ON v.codvenda = iv.codvenda, lim
   WHERE iv.codprod = $1 AND v.cancel = 'N'
     AND v.codcli IN ('03341', '04487', '05634', '20626')
     AND v.data >= lim.de AND v.data < lim.ate
   GROUP BY 1
), pend AS (
  SELECT to_char(v.data, 'YYYY/MM') AS periodo, sum(p.qtd) AS qtd
    FROM dbpend p JOIN dbvenda v ON v.codvenda = p.codvenda, lim
   WHERE p.codprod = $1 AND v.cancel = 'N'
     AND v.data >= lim.de AND v.data < lim.ate
   GROUP BY 1
), gar AS (
  SELECT to_char(g.dt_gar, 'YYYY/MM') AS periodo, sum(ig.qtde) AS qtd
    FROM dbitgarantiaprod ig JOIN dbgarantiaprod g ON g.codgar = ig.codgar, lim
   WHERE ig.codprod = $1 AND g.cancel = 'N'
     AND g.dt_gar >= lim.de AND g.dt_gar < lim.ate
   GROUP BY 1
), lin AS (
  SELECT m.periodo,
         COALESCE(fat.qtd, 0)::int  AS demanda,
         COALESCE(pend.qtd, 0)::int AS pendencia,
         COALESCE(gar.qtd, 0)::int  AS mao_gar,
         COALESCE(ven.pvh, 0)::int  AS pph_transf,
         COALESCE(ven.rec, 0)::int  AS rec_transf,
         COALESCE(ven.flz, 0)::int  AS fl2_transf,
         COALESCE(ven.jps, 0)::int  AS dp5_transf
    FROM meses m
    LEFT JOIN fat  ON fat.periodo  = m.periodo
    LEFT JOIN ven  ON ven.periodo  = m.periodo
    LEFT JOIN pend ON pend.periodo = m.periodo
    LEFT JOIN gar  ON gar.periodo  = m.periodo
)
SELECT lin.*,
       demanda + pph_transf + rec_transf + fl2_transf + mao_gar + pendencia AS total,  -- JPS fora, como no Oracle
       round(avg(demanda) OVER (ORDER BY periodo ROWS BETWEEN 3  PRECEDING AND 1 PRECEDING), 2) AS media_3,
       round(avg(demanda) OVER (ORDER BY periodo ROWS BETWEEN 12 PRECEDING AND 1 PRECEDING), 2) AS media_12
  FROM lin
 ORDER BY periodo`;

const dataValida = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

export default async function handle(req: NextApiRequest, res: NextApiResponse): Promise<void> {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido' });
  }

  const { codprod, dataReferencia } = req.body || {};
  if (!codprod) {
    return res.status(400).json({ error: 'Código do produto é obrigatório' });
  }

  try {
    const { rows } = await queryWithReleaseFilial(req, SQL_DEMANDA, [
      String(codprod),
      dataValida(dataReferencia) ? dataReferencia : null,
    ]);

    const demanda = rows.map((r: any) => ({
      periodo: r.periodo,
      demanda: Number(r.demanda) || 0,
      pendencia: Number(r.pendencia) || 0,
      mao_gar: Number(r.mao_gar) || 0,
      pph_transf: Number(r.pph_transf) || 0,
      rec_transf: Number(r.rec_transf) || 0,
      fl2_transf: Number(r.fl2_transf) || 0,
      dp5_transf: Number(r.dp5_transf) || 0,
      total: Number(r.total) || 0,
    }));
    const ultima = rows[rows.length - 1];

    return res.status(200).json({
      demanda,
      stats: {
        media12Meses: Number(ultima?.media_12) || 0,
        media3Meses: Number(ultima?.media_3) || 0,
        atualizadoEm: new Date().toISOString(),
      },
    });
  } catch (error: any) {
    console.error('Erro ao buscar demanda:', error);
    return res.status(500).json({ error: error?.message || 'Erro ao buscar demanda' });
  }
}
