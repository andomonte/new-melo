// GET /api/compras/reposicao/lista?situacao=...&pagina=1&porPagina=50&ordem=col&dir=desc&colunas=[json]
//     &modo=selecao  → todas as linhas compráveis do filtro (até 3.000), para "marcar todos"
// Linhas da posição com fornecedor sugerido, pedido em aberto, bloqueio e mensagem de ação.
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
    const e = await t.escopo(req, String(req.query.comprador || ''), { livre: true });
    if (!e) return res.status(403).json({ error: 'Sem acesso à Reposição de Estoque.' });
    if (e.semComprador) return res.status(200).json({ total: 0, rows: [] });
    const pool = getPgPool();
    const f = filtrosDaQuery(req.query);
    if (req.query.modo === 'selecao') {
      return res.status(200).json(await t.selecao(pool, e, f));
    }
    const pagina = Number(req.query.pagina) || 1;
    const porPagina = Number(req.query.porPagina) || 50;
    const col = String(req.query.ordem || '');
    const ordem = col ? { col, dir: req.query.dir === 'asc' ? ('asc' as const) : ('desc' as const) } : null;
    return res.status(200).json(await t.lista(pool, e, f, pagina, porPagina, ordem));
  } catch (x) {
    return erro(res, x);
  }
}
