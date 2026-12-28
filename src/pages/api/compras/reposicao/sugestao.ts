// GET /api/compras/reposicao/sugestao?cods=123456,654321
// Sugestão da Reposição de Estoque por produto, para a tela de Requisições mostrar ao adicionar o item
// (a mesma que é gravada no item ao salvar). Só exige login.
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPool } from '@/lib/pg';
import { getUserFromRequest } from '@/lib/authHelper';
import { sugestoesReposicao } from '@/lib/compras/reposicao/discrepancia';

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
    const mapa = await sugestoesReposicao(getPgPool(), cods);
    return res.status(200).json({ sugestoes: Object.fromEntries(mapa) });
  } catch (e: any) {
    console.error('[reposicao/sugestao]', e);
    return res.status(500).json({ error: 'Erro ao consultar a sugestão da reposição.' });
  }
}
