// GET /api/compras/reposicao/excecao-apoio — apoio ao formulário de exceções da Reposição:
//   ?buscar=PRODUTO|FORNECEDOR|GRUPO&q=texto  → até 20 { codigo, nome, extra }
//   ?grupo=codgpp                              → fornecedores atuais do grupo, com produtos e prazo real
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPool } from '@/lib/pg';
import * as t from '@/lib/compras/reposicao/tela';
import { buscarCodigo, fornecedoresDoGrupo } from '@/lib/compras/reposicao/excecoes';
import { erro } from '@/lib/compras/reposicao/rotas';

export const config = { maxDuration: 60 };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Método não permitido' });
  }
  try {
    const e = await t.escopo(req);
    if (!e) return res.status(403).json({ error: 'Sem acesso à Reposição de Estoque.' });
    const pool = getPgPool();
    if (req.query.grupo) {
      const inst = await pool.query(
        `SELECT instante::date::text d FROM db_manaus.cmp_reposicao_posicao WHERE filial = $1 GROUP BY 1 ORDER BY count(*) DESC LIMIT 1`,
        [t.FILIAL_POSICAO],
      );
      const ate = inst.rows[0]?.d || new Date().toISOString().slice(0, 10);
      return res.status(200).json(await fornecedoresDoGrupo(pool, String(req.query.grupo), ate));
    }
    const tipo = String(req.query.buscar || '').toUpperCase();
    if (!['PRODUTO', 'FORNECEDOR', 'GRUPO'].includes(tipo)) return res.status(400).json({ error: 'Tipo de busca inválido.' });
    return res.status(200).json({ itens: await buscarCodigo(pool, tipo, String(req.query.q || '')) });
  } catch (x) {
    return erro(res, x);
  }
}
