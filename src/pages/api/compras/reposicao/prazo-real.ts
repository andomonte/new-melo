// GET /api/compras/reposicao/prazo-real?credor=  (sem credor: os 50 fornecedores com mais itens)
// Prazo real dos fornecedores nos 12 meses até a posição atual (dias da ordem de compra até a entrada).
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPool } from '@/lib/pg';
import * as t from '@/lib/compras/reposicao/tela';
import { prazoReal } from '@/lib/compras/reposicao/excecoes';
import { erro } from '@/lib/compras/reposicao/rotas';

export const config = { maxDuration: 120 };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Método não permitido' });
  }
  try {
    const e = await t.escopo(req);
    if (!e) return res.status(403).json({ error: 'Sem acesso à Reposição de Estoque.' });
    const pool = getPgPool();
    const inst = await pool.query(
      `SELECT instante::date::text d FROM db_manaus.cmp_reposicao_posicao WHERE filial = $1 GROUP BY 1 ORDER BY count(*) DESC LIMIT 1`,
      [t.FILIAL_POSICAO],
    );
    const ate = inst.rows[0]?.d || new Date().toISOString().slice(0, 10);
    const credor = String(req.query.credor || '').trim() || null;
    const fornecedores = await prazoReal(pool, { credor, ate, limite: credor ? 1 : 50 });
    return res.status(200).json({ ate, fornecedores });
  } catch (x) {
    return erro(res, x);
  }
}
