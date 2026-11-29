// /api/acessos/catalogo — catálogo de ações do modelo novo (tela /admin/acessos).
//   GET              lista (ver)            ?inativas=1 inclui desativadas
//   POST {acao}      inclui/altera (catalogo)
import type { NextApiRequest, NextApiResponse } from 'next';
import { exigirAdmin, listarCatalogo, responderErro, salvarAcao } from '@/lib/acessos/admin';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    if (req.method === 'GET') {
      await exigirAdmin(req, 'ver');
      return res.status(200).json({ data: await listarCatalogo(req.query.inativas === '1') });
    }
    if (req.method === 'POST') {
      const quem = await exigirAdmin(req, 'catalogo');
      return res.status(200).json({ data: await salvarAcao(quem, req.body?.acao || {}) });
    }
    return res.status(405).json({ error: 'Método não permitido' });
  } catch (e) {
    return responderErro(res, e);
  }
}
