import { NextApiRequest, NextApiResponse } from 'next';
import { queryWithReleaseFilial } from '@/lib/pg';

/**
 * Extrato de Item (Delphi TFrmRelatorioGeral / aba Extrato de Item —
 * Oracle CONSULTAPRODUTO.EXTRATO_ITEM).
 *
 * POST /api/produtos/extrato
 * Body: { codprod, dataInicial: 'YYYY-MM-DD', dataFinal: 'YYYY-MM-DD', armazem?: arm_id (padrão GERAL) }
 *
 * Movimentos por armazém: garantia (S), venda (S), entrada (E), inventário (E/S)
 * e transferência entre armazéns (E/S). Sem saldo acumulado — rodapé com
 * (E), (S), saldo e preço médio de venda, como no Delphi.
 *
 * Adaptações ao PG: NF da venda também por fatura_venda/dbprodfat (dbfecharvendas
 * incompleto); entrada migrada sem romaneio por armazém conta no GERAL;
 * transferências filtradas pelo período. Acerto de estoque (dbacerto, parado
 * desde 2015) não existe no PG.
 */
const SQL_EXTRATO = `
WITH geral AS (SELECT min(arm_id) AS arm_id FROM cad_armazem WHERE arm_descricao = 'GERAL'),
mov AS (
  ---- GARANTIAS
  SELECT g.dt_gar::date AS data, 'G' || g.codgar AS coddoc, NULL::text AS notafiscal,
         g.codcli AS codcf, c.nome AS nomecf, 'S' AS sit, ig.qtde AS quant, ig.prunit AS preco, 'GARANTIA' AS operacao
    FROM dbitgarantiaprod ig JOIN dbgarantiaprod g ON g.codgar = ig.codgar
    JOIN dbclien c ON c.codcli = g.codcli
   WHERE ig.codprod = $1 AND g.cancel = 'N' AND ig.arm_id = $4::int
     AND g.dt_gar >= $2::date AND g.dt_gar < $3::date + 1
  UNION ALL
  ---- VENDAS (pedido; NF só quando status = 'F')
  SELECT v.data::date, COALESCE(v.tipo, '') || v.nrovenda,
         CASE WHEN v.status = 'F' THEN
           (SELECT min(CASE WHEN f.tipofat = '3' THEN 'F.' || f.codfat
                            WHEN f.nroform IS NOT NULL THEN f.nroform
                            WHEN x.status <> '1' THEN 'FECHADO' END)
              FROM (SELECT fh.codfat, fh.status FROM dbfecharvendas fh WHERE fh.codvenda = v.codvenda
                    UNION SELECT fw.codfat, '1' FROM fatura_venda fw WHERE fw.codvenda = v.codvenda AND fw.status <> 'cancelado'
                    UNION SELECT pf.codfat, '1' FROM dbprodfat pf WHERE pf.codvenda = v.codvenda AND pf.codprod = iv.codprod) x
              LEFT JOIN dbfatura f ON f.codfat = x.codfat AND f.cancel = 'N') END,
         v.codcli, c.nome, 'S', iv.qtd, iv.prunit, 'VENDA'
    FROM dbitvenda iv JOIN dbvenda v ON v.codvenda = iv.codvenda
    JOIN dbclien c ON c.codcli = v.codcli
   WHERE iv.codprod = $1 AND v.cancel = 'N' AND v.estoque_virtual = 'N' AND iv.arm_id = $4::int
     AND v.data >= $2::date AND v.data < $3::date + 1
  UNION ALL
  ---- ENTRADAS (romaneio por armazém; sem romaneio no PG -> conta no GERAL)  + quant_filial no GERAL
  SELECT data, coddoc, nf, codcf, nomecf, 'E', sum(q), preco, 'ENTRADA'
    FROM (
      SELECT e.dtent::date AS data, e.codent AS coddoc, e.nroform AS nf, e.cod_credor AS codcf, cr.nome AS nomecf,
             COALESCE((SELECT sum(a.qtd) FROM dbitent_armazem a
                        WHERE a.codent = ie.codent AND a.codprod = ie.codprod
                          AND a.codreq IS NOT DISTINCT FROM ie.codreq AND a.arm_id = $4::int),
                      CASE WHEN $4::int = (SELECT arm_id FROM geral)
                            AND NOT EXISTS (SELECT 1 FROM dbitent_armazem a WHERE a.codent = ie.codent AND a.codprod = ie.codprod)
                           THEN ie.quant END) AS q,
             ie.prunit AS preco
        FROM dbitent ie JOIN dbent e ON e.codent = ie.codent
        JOIN dbcredor cr ON cr.cod_credor = e.cod_credor
       WHERE ie.codprod = $1 AND e.status <> 'C'
         AND e.dtent >= $2::date AND e.dtent < $3::date + 1
      UNION ALL
      SELECT e.dtent::date, e.codent, ' ', e.cod_credor, cr.nome, ie.quant_filial, ie.prunit
        FROM dbitent ie JOIN dbent e ON e.codent = ie.codent
        JOIN dbcredor cr ON cr.cod_credor = e.cod_credor
       WHERE ie.codprod = $1 AND e.status <> 'C' AND ie.quant_filial > 0
         AND $4::int = (SELECT arm_id FROM geral)
         AND e.dtent >= $2::date AND e.dtent < $3::date + 1
    ) x
   WHERE q IS NOT NULL
   GROUP BY data, coddoc, nf, codcf, nomecf, preco
  UNION ALL
  ---- ACERTO DE INVENTÁRIO
  SELECT iv.data::date, 'A' || lpad((row_number() OVER ())::text, 9, '0'), NULL, NULL, 'MELO DISTRIBUIDORA',
         CASE WHEN iv.operacao = 'SUBTRAIU' THEN 'S' ELSE 'E' END,
         abs(iv.qtd_ant - iv.qtd_cont), 0, 'INVENTÁRIO'
    FROM dbinventario_melo iv
   WHERE lpad(iv.codprod, 6, '0') = $1 AND iv.ajuste <> 0 AND iv.arm_id = $4::int
     AND iv.data >= $2::date AND iv.data < $3::date + 1
  UNION ALL
  ---- TRANSFERÊNCIA ENTRE ARMAZÉNS - saída da origem (enviada ou recebida)
  SELECT t.tra_data, t.tra_id::text, NULL, d.arm_id::text, d.arm_descricao, 'S', it.itt_qtd, 0, 'TRANSFERÊNCIA'
    FROM arm_transferencia t JOIN arm_it_transferencia it ON it.itt_tra_id = t.tra_id
    JOIN cad_armazem d ON d.arm_id = t.tra_arm_id_destino
   WHERE it.itt_codprod = $1 AND t.tra_arm_id_origem = $4::int
     AND t.tra_status IN ('N', 'E', 'A') AND t.tra_cancel = 'N'
     AND t.tra_data BETWEEN $2::date AND $3::date  -- o Oracle não filtra período aqui (erro dele)
  UNION ALL
  ---- TRANSFERÊNCIA ENTRE ARMAZÉNS - entrada no destino (só recebida)
  SELECT t.tra_data, t.tra_id::text, NULL, o.arm_id::text, o.arm_descricao, 'E', it.itt_qtd, 0, 'TRANSFERÊNCIA'
    FROM arm_transferencia t JOIN arm_it_transferencia it ON it.itt_tra_id = t.tra_id
    JOIN cad_armazem o ON o.arm_id = t.tra_arm_id_origem
   WHERE it.itt_codprod = $1 AND t.tra_arm_id_destino = $4::int
     AND t.tra_status = 'A' AND t.tra_cancel = 'N'
     AND t.tra_data BETWEEN $2::date AND $3::date
)
SELECT to_char(m.data, 'YYYY-MM-DD')               AS data,
       m.coddoc                                    AS nro_documento,
       NULLIF(trim(m.notafiscal), '')              AS nota_fiscal,
       trim(COALESCE(m.codcf || ' - ', '') || COALESCE(m.nomecf, '')) AS cliente_fornecedor,
       m.operacao,
       m.sit,
       COALESCE(m.preco, 0)::numeric(14,2)         AS preco_unitario,
       (CASE WHEN m.sit = 'E' THEN 1 ELSE -1 END * m.quant)::numeric AS quantidade,
       (SELECT arm_descricao FROM cad_armazem WHERE arm_id = $4::int) AS armazem
  FROM mov m
 ORDER BY m.data, m.sit, m.coddoc`;

const SQL_ESTOQUE = `
SELECT COALESCE(arp_qtest, 0) AS fisico,
       COALESCE(arp_qtest, 0) - COALESCE(arp_qtest_reservada, 0) AS disponivel
  FROM cad_armazem_produto
 WHERE arp_codprod = $1 AND arp_arm_id = $2::int`;

const SQL_ARMAZENS = `
SELECT arm_id, arm_descricao FROM cad_armazem
 WHERE COALESCE(arm_status, 'A') <> 'I'
 ORDER BY arm_id`;

const dataValida = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

export default async function handle(req: NextApiRequest, res: NextApiResponse): Promise<void> {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido' });
  }

  const { codprod, dataInicial, dataFinal, armazem } = req.body || {};
  if (!codprod) {
    return res.status(400).json({ error: 'Código do produto é obrigatório' });
  }
  if (!dataValida(dataInicial) || !dataValida(dataFinal)) {
    return res.status(400).json({ error: 'Informe o período' });
  }

  try {
    const armazens = (await queryWithReleaseFilial(req, SQL_ARMAZENS)).rows;
    const geral = armazens.find((a: any) => String(a.arm_descricao).trim() === 'GERAL');
    const armId = Number(armazem) || Number(geral?.arm_id) || 1001;

    const [mov, est] = await Promise.all([
      queryWithReleaseFilial(req, SQL_EXTRATO, [String(codprod), dataInicial, dataFinal, armId]),
      queryWithReleaseFilial(req, SQL_ESTOQUE, [String(codprod), armId]),
    ]);

    const movimentacoes = mov.rows.map((r: any) => ({
      ...r,
      preco_unitario: Number(r.preco_unitario) || 0,
      quantidade: Number(r.quantidade) || 0,
    }));

    let totalEntradas = 0;
    let totalSaidas = 0;
    // Preço médio de venda: média ponderada das saídas que não são inventário (A) nem garantia (G).
    let qtdVenda = 0;
    let valorVenda = 0;
    for (const m of movimentacoes) {
      const q = Math.abs(m.quantidade);
      if (m.sit === 'E') totalEntradas += q;
      else {
        totalSaidas += q;
        const doc = String(m.nro_documento || '');
        if (!doc.startsWith('A') && !doc.startsWith('G')) {
          qtdVenda += q;
          valorVenda += q * m.preco_unitario;
        }
      }
    }

    return res.status(200).json({
      armazem: armId,
      armazens: armazens.map((a: any) => ({ id: Number(a.arm_id), nome: String(a.arm_descricao).trim() })),
      movimentacoes,
      stats: {
        estoqueFisico: Number(est.rows[0]?.fisico) || 0,
        estoqueDisponivel: Number(est.rows[0]?.disponivel) || 0,
        totalEntradas,
        totalSaidas,
        saldo: totalEntradas - totalSaidas,
        precoMedio: qtdVenda > 0 ? valorVenda / qtdVenda : 0,
      },
    });
  } catch (error: any) {
    console.error('Erro ao buscar extrato do item:', error);
    return res.status(500).json({ error: error?.message || 'Erro ao buscar extrato' });
  }
}
