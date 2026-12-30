// POST /api/compras/reposicao/gerar
//   { credor, comprador, itens: [{ c: codprod, q: quantidade, j?: justificativa }], reqId? }
// Cria UMA requisição de reposição (tipo RP, status P) para o fornecedor. A tela envia um
// fornecedor por vez, em lotes de até 250 itens (corpo pequeno: o nginx corta POST grande);
// do 2º lote em diante manda o reqId devolvido pelo 1º.
// Permissão: ação nova-requisicao de Requisições de Compra (como a Nova Requisição).
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPool } from '@/lib/pg';
import * as t from '@/lib/compras/reposicao/tela';
import { semAcao } from '@/lib/acessos/exigirAcao';
import { erro } from '@/lib/compras/reposicao/rotas';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Método não permitido' });
  }
  if (await semAcao(req, res, '/compras/requisicoes-compra', 'nova-requisicao')) return;
  try {
    const e = await t.escopo(req, '');
    if (!e) return res.status(403).json({ error: 'Sem acesso à Reposição de Estoque.' });
    const b = req.body || {};
    const r = await t.gerarRequisicao(getPgPool(), e, {
      credor: b.credor,
      comprador: b.comprador,
      itens: Array.isArray(b.itens) ? b.itens : [], // [{ c, q, j? }] — j = justificativa
      reqId: b.reqId ?? null,
    });
    return res.status(200).json(r);
  } catch (x) {
    return erro(res, x);
  }
}
