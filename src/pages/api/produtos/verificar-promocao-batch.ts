import { NextApiRequest, NextApiResponse } from 'next';
import { getPgPoolFilial } from '@/lib/pg';
import { cteLimitePromocao, lerLimite, promocaoEsgotada, sqlPromocaoDoCliente } from '@/lib/vendas/promocaoCliente';
import { serializeBigInt } from '@/utils/serializeBigInt';

/**
 * POST /api/produtos/verificar-promocao-batch
 * Body: { codprods: string[], codcli?: string }
 *   codcli informado (venda): só promoções que valem para o cliente; '' = sem cliente, só as sem vínculo.
 *   codcli ausente (cadastro de promoção): todas.
 * Retorna: { [codprod]: { id_promocao_item, id_promocao, nome_promocao, ativa, valor_desconto_item, tipo_desconto_item,
 *            qtde_minima_item, qtde_maxima_item, qtd_total_item, qtdvendido, valor_desconto_promocao_geral,
 *            tipo_desconto_promocao_geral, permite_balcao, minimo, max_item, restante (lib/vendas/limitePromocao) } }
 */
export default async function handle(
  req: NextApiRequest,
  res: NextApiResponse,
): Promise<void> {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido' });
  }

  const { codprods, codcli } = req.body || {};
  if (!Array.isArray(codprods) || codprods.length === 0) {
    return res.status(200).json({});
  }

  const pool = await getPgPoolFilial(req);
  const client = await pool.connect();

  try {
    const result = await client.query(
      `WITH ${cteLimitePromocao('$2')}
       SELECT
          l.minimo, l.max_item, l.restante,
          dpi.id_promocao_item,
          dpi.codprod,
          dpi.valor_desconto_item,
          dpi.tipo_desconto_item,
          dpi.qtde_minima_item,
          dpi.qtde_maxima_item,
          dpi.qtd_total_item,
          dpi.qtdvendido,
          dp.id_promocao,
          dp.nome_promocao,
          dp.ativa,
          dp.valor_desconto AS valor_desconto_promocao_geral,
          dp.tipo_desconto AS tipo_desconto_promocao_geral,
          COALESCE(dp.permite_balcao, false) AS permite_balcao
       FROM dbpromocao_item dpi
       JOIN dbpromocao dp ON dpi.id_promocao = dp.id_promocao
       JOIN limite l ON l.id_promocao_item = dpi.id_promocao_item
       WHERE dp.ativa = TRUE
         -- datas gravadas no horário local (timestamp sem fuso): comparar com a hora local do banco,
         -- não com toISOString() (UTC), que deslocava o período em 4 horas
         AND LOCALTIMESTAMP BETWEEN dp.data_inicio AND dp.data_fim
         AND dpi.codprod = ANY($1::text[])
         AND ($2::text IS NULL OR ${sqlPromocaoDoCliente('dp', '$2')})
       ORDER BY dp.id_promocao DESC`,
      [codprods.map(String), codcli === undefined || codcli === null ? null : String(codcli).trim()],
    );

    // Agrupar por codprod (fica a promoção mais recente de cada, como no Portal do Cliente)
    const map: Record<string, any> = {};
    for (const row of result.rows) {
      // na venda, promoção sem saldo para a quantidade mínima não é oferecida
      if (typeof codcli === 'string' && promocaoEsgotada(lerLimite(row))) continue;
      const cod = String(row.codprod);
      if (!map[cod]) {
        map[cod] = serializeBigInt(row);
      }
    }

    res.status(200).json(map);
  } catch (error: any) {
    console.error('Erro ao verificar promoções batch:', error);
    res.status(200).json({});
  } finally {
    client.release();
  }
}
