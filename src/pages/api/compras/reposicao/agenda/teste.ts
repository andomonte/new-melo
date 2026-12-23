// POST /api/compras/reposicao/agenda/teste { agendaId, email } — gera os arquivos da agenda com a posição
// atual e manda só para o e-mail informado (função RPPA). Não recalcula.
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPool } from '@/lib/pg';
import * as t from '@/lib/compras/reposicao/tela';
import * as env from '@/lib/compras/reposicao/envio';
import { erro } from '@/lib/compras/reposicao/rotas';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Método não permitido' });
  }
  try {
    const e = await t.escopo(req, '');
    if (!e) return res.status(403).json({ error: 'Sem acesso à Reposição de Estoque.' });
    if (!e.podeParametros) return res.status(403).json({ error: 'Sem permissão para testar o envio (função RPPA).' });
    const b = req.body || {};
    return res.status(200).json(await env.enviarTeste(getPgPool(), Number(b.agendaId) || 0, String(b.email || ''), e.login));
  } catch (x: any) {
    if (x instanceof env.ErroEnvio) return res.status(400).json({ error: x.message });
    return erro(res, x);
  }
}
