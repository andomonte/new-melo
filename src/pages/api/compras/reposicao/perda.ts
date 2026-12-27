// GET /api/compras/reposicao/perda?comprador= — Perda prevista dos próximos 30 dias por grupo
// (demanda, vendas e perdas por falta de estoque, em R$), a mesma do PDF do e-mail.
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPool } from '@/lib/pg';
import * as t from '@/lib/compras/reposicao/tela';
import { perdaPrevista } from '@/lib/compras/reposicao/relatorios';
import { erro } from '@/lib/compras/reposicao/rotas';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Método não permitido' });
  }
  try {
    const e = await t.escopo(req, String(req.query.comprador || ''));
    if (!e) return res.status(403).json({ error: 'Sem acesso à Reposição de Estoque.' });
    if (e.semComprador) return res.status(200).json({ grupos: [] });
    // ?situacao= recorta pela situação do cartão escolhido na tela (só as quatro com ação)
    const sit = String(req.query.situacao || '');
    const situacao = ['Produto faltando', 'Reposição iminente', 'Comprar em breve', 'Produto sobrando'].includes(sit) ? sit : null;
    return res.status(200).json({ grupos: await perdaPrevista(getPgPool(), { comprador: e.comprador, situacao }) });
  } catch (x) {
    return erro(res, x);
  }
}
