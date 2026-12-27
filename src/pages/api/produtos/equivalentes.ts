import { NextApiRequest, NextApiResponse } from 'next';
import { getPgPoolFilial } from '@/lib/pg';

/**
 * API para consultar produtos equivalentes
 *
 * Retorna lista de produtos que podem substituir o produto informado
 *
 * POST /api/produtos/equivalentes
 * Body: {
 *   codprod: string
 * }
 */
export default async function handle(
  req: NextApiRequest,
  res: NextApiResponse,
): Promise<void> {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido' });
  }

  const { codprod } = req.body;

  if (!codprod) {
    return res.status(400).json({ error: 'Código do produto é obrigatório' });
  }

  const pool = await getPgPoolFilial(req);

  try {
    // Grupo de equivalência = dbprod.codgpe (o mesmo que a venda usa no F9)
    const resultGrupo = await pool.query(
      `SELECT NULLIF(trim(codgpe), '') AS codgpe FROM dbprod WHERE codprod = $1 LIMIT 1`,
      [codprod],
    );
    const codgpe = resultGrupo.rows[0]?.codgpe;
    if (!codgpe) {
      return res.status(200).json({
        equivalentes: [],
        message: 'Produto sem grupo de equivalência no cadastro',
      });
    }

    // Todos os outros produtos do mesmo grupo de equivalência
    const resultEquivalentes = await pool.query(
      `SELECT p.codprod, p.ref, p.descr, m.descr AS marca, p.qtest AS qtd,
              p.prvenda, p.prcompra, p.prcustoatual, p.prfabr
         FROM dbprod p
         LEFT JOIN dbmarcas m ON p.codmarca = m.codmarca
        WHERE trim(p.codgpe) = $1
          AND p.codprod <> $2
          AND COALESCE(p.excluido, 0) <> 1
        ORDER BY p.ref`,
      [codgpe, codprod],
    );

    const equivalentes = resultEquivalentes.rows.map((row) => ({
      codprod: row.codprod,
      referencia: row.ref,
      descricao: row.descr,
      marca: row.marca || '-',
      qtd: parseFloat(row.qtd || 0),
      prVenda: parseFloat(row.prvenda || 0),
      prCompra: parseFloat(row.prcompra || 0),
      prCustoAtual: parseFloat(row.prcustoatual || 0),
      prFabr: parseFloat(row.prfabr || 0),
    }));

    return res.status(200).json({
      equivalentes,
      codgpe,
      total: equivalentes.length,
    });
  } catch (error: any) {
    console.error('Erro ao buscar produtos equivalentes:', error);

    return res.status(500).json({
      error: 'Erro ao buscar produtos equivalentes',
      message: error.message,
    });
  }
}
