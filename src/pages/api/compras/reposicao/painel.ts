// GET /api/compras/reposicao/painel?comprador=&situacao=&codseg=&codmarca=&codgpp=&busca=&todos=1
// Painel da Reposição de Estoque: totais por situação (unidades, valor de venda e de custo),
// quebras por segmento/marca/grupo, última execução do cálculo, parâmetros e escopo do login.
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPool } from '@/lib/pg';
import * as t from '@/lib/compras/reposicao/tela';
import { erro, filtrosDaQuery } from '@/lib/compras/reposicao/rotas';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Método não permitido' });
  }
  try {
    const e = await t.escopo(req, String(req.query.comprador || ''));
    if (!e) return res.status(403).json({ error: 'Sem acesso à Reposição de Estoque.' });
    const pool = getPgPool();
    const escopo = {
      verTodos: e.verTodos,
      podeParametros: e.podeParametros,
      podeGerar: e.podeGerar,
      meuComprador: e.meuComprador,
      comprador: e.comprador,
      semComprador: e.semComprador,
    };
    if (e.semComprador) return res.status(200).json({ escopo, compradores: [] });
    const [painel, execucao, parametros, compradores] = await Promise.all([
      t.painel(pool, e, filtrosDaQuery(req.query)),
      t.ultimaExecucao(pool),
      t.parametros(pool),
      pool.query(
        `SELECT c.codcomprador, trim(c.nome) nome FROM db_manaus.dbcompradores c
          WHERE ${e.verTodos ? 'EXISTS (SELECT 1 FROM db_manaus.dbgpprod g WHERE g.codcomprador = c.codcomprador)' : 'c.codcomprador = $1'}
          ORDER BY 2`,
        e.verTodos ? [] : [e.meuComprador],
      ),
    ]);
    return res.status(200).json({ escopo, compradores: compradores.rows, execucao, parametros, ...painel });
  } catch (x) {
    return erro(res, x);
  }
}
