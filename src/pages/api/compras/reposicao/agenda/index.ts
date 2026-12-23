// Envio por e-mail da Reposição de Estoque (função RPPA para alterar).
// GET    /api/compras/reposicao/agenda            → { agendas, historico, ligado }  (quem vê a tela)
// POST   /api/compras/reposicao/agenda            { id?, nome, ativo, dias, horarios, destinatarios, copia, arquivos, recalcular, assunto }
// DELETE /api/compras/reposicao/agenda?id=
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPool } from '@/lib/pg';
import * as t from '@/lib/compras/reposicao/tela';
import * as env from '@/lib/compras/reposicao/envio';
import { erro } from '@/lib/compras/reposicao/rotas';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (!['GET', 'POST', 'DELETE'].includes(req.method || '')) {
    res.setHeader('Allow', 'GET, POST, DELETE');
    return res.status(405).json({ error: 'Método não permitido' });
  }
  try {
    const e = await t.escopo(req, '');
    if (!e) return res.status(403).json({ error: 'Sem acesso à Reposição de Estoque.' });
    const pool = getPgPool();
    if (req.method === 'GET') {
      const [agendas, historico] = await Promise.all([env.listarAgendas(pool), env.historico(pool, 30)]);
      return res.status(200).json({ agendas, historico, ligado: env.envioLigado(), podeAlterar: e.podeParametros });
    }
    if (!e.podeParametros) return res.status(403).json({ error: 'Sem permissão para alterar o envio (função RPPA).' });
    if (req.method === 'DELETE') {
      await env.excluirAgenda(pool, Number(req.query.id) || 0);
      return res.status(200).json({ ok: true });
    }
    return res.status(200).json({ agenda: await env.salvarAgenda(pool, e.login, req.body || {}) });
  } catch (x: any) {
    if (x instanceof env.ErroEnvio) return res.status(400).json({ error: x.message });
    return erro(res, x);
  }
}
