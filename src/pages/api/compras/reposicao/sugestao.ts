// GET /api/compras/reposicao/sugestao?cods=123456,654321
// Sugestão da Reposição de Estoque por produto, para a tela de Requisições mostrar ao adicionar o item
// (a mesma que é gravada no item ao salvar). Só exige login.
// Também devolve o percentual da faixa (justificativa por item, migration 159) e, com equiv=1, os
// equivalentes em "Produto sobrando" (alerta ao incluir o item).
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPool } from '@/lib/pg';
import { getUserFromRequest } from '@/lib/authHelper';
import { equivalentesSobrando, pctDiscrepancia, sugestoesReposicao } from '@/lib/compras/reposicao/discrepancia';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Método não permitido' });
  }
  if (!getUserFromRequest(req)?.login_user_login) return res.status(401).json({ error: 'Não autenticado.' });
  try {
    const cods = String(req.query.cods || '')
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean)
      .slice(0, 300);
    const pool = getPgPool();
    const [mapa, pct, equiv] = await Promise.all([
      sugestoesReposicao(pool, cods),
      pctDiscrepancia(pool),
      String(req.query.equiv || '') === '1' ? equivalentesSobrando(pool, cods) : Promise.resolve(new Map()),
    ]);
    return res.status(200).json({ sugestoes: Object.fromEntries(mapa), pct, equivalentes: Object.fromEntries(equiv) });
  } catch (e: any) {
    console.error('[reposicao/sugestao]', e);
    return res.status(500).json({ error: 'Erro ao consultar a sugestão da reposição.' });
  }
}
