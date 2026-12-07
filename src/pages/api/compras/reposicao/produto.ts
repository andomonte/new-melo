// GET  /api/compras/reposicao/produto?codprod=X  → detalhe (posição, histórico, previsão, pedidos)
// POST /api/compras/reposicao/produto {codprod}   → recalcula só este produto e devolve o detalhe
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPool } from '@/lib/pg';
import * as t from '@/lib/compras/reposicao/tela';
import { calcularPosicao } from '@/lib/compras/reposicao/posicao';
import { erro } from '@/lib/compras/reposicao/rotas';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Método não permitido' });
  }
  try {
    const e = await t.escopo(req, '');
    if (!e) return res.status(403).json({ error: 'Sem acesso à Reposição de Estoque.' });
    const codprod = String((req.method === 'GET' ? req.query.codprod : req.body?.codprod) || '').trim();
    if (!/^\w{1,20}$/.test(codprod)) return res.status(400).json({ error: 'Informe o produto.' });
    const pool = getPgPool();
    if (req.method === 'POST') {
      // só recalcula o que o usuário pode ver
      const antes = await t.detalhe(pool, e, codprod);
      if (!antes) return res.status(404).json({ error: 'Produto fora da sua reposição.' });
      await calcularPosicao(pool, { filial: t.FILIAL_POSICAO, codprod, usuario: e.login });
    }
    const d = await t.detalhe(pool, e, codprod);
    if (!d) return res.status(404).json({ error: 'Produto fora da sua reposição.' });
    return res.status(200).json(d);
  } catch (x) {
    return erro(res, x);
  }
}
