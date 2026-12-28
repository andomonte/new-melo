// GET /api/compras/reposicao/discrepancia?de=AAAA-MM-DD&ate=AAAA-MM-DD&comprador=[&formato=xlsx]
// Relatório de discrepância (comprou a mais, a menos, não comprou) do período — o mesmo do e-mail.
// Quem não tem RPTD vê só o seu comprador. Sem de/ate: últimos 7 dias até ontem.
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPool } from '@/lib/pg';
import * as t from '@/lib/compras/reposicao/tela';
import { hojeManaus, periodoDaFrequencia, planilhaDiscrepancia, relatorioDiscrepancia } from '@/lib/compras/reposicao/discrepancia';
import { erro } from '@/lib/compras/reposicao/rotas';

export const config = { api: { responseLimit: false } };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Método não permitido' });
  }
  try {
    const e = await t.escopo(req, String(req.query.comprador || ''));
    if (!e) return res.status(403).json({ error: 'Sem acesso à Reposição de Estoque.' });
    if (e.semComprador) return res.status(403).json({ error: 'Seu login não tem comprador nesta filial.' });
    const padrao = periodoDaFrequencia('SEMANAL', hojeManaus());
    const de = String(req.query.de || padrao.de);
    const ate = String(req.query.ate || padrao.ate);
    const rel = await relatorioDiscrepancia(getPgPool(), { de, ate, comprador: e.comprador });
    if (req.query.formato === 'xlsx') {
      const buf = await planilhaDiscrepancia(rel);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="Discrepancia_${rel.de}_a_${rel.ate}.xlsx"`);
      res.setHeader('Content-Length', String(buf.length));
      return res.status(200).send(buf);
    }
    return res.status(200).json(rel);
  } catch (x) {
    return erro(res, x);
  }
}
