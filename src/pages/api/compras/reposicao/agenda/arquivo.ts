// GET /api/compras/reposicao/agenda/arquivo?id= — baixa um anexo guardado no histórico de envios.
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPool } from '@/lib/pg';
import * as t from '@/lib/compras/reposicao/tela';
import { arquivoDoEnvio } from '@/lib/compras/reposicao/envio';
import { erro } from '@/lib/compras/reposicao/rotas';

export const config = { api: { responseLimit: false } };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Método não permitido' });
  }
  try {
    const e = await t.escopo(req, '');
    if (!e) return res.status(403).json({ error: 'Sem acesso à Reposição de Estoque.' });
    // o anexo é o da empresa inteira, como foi no e-mail: só para quem vê todos os compradores
    if (!e.verTodos) return res.status(403).json({ error: 'Os anexos completos são só para quem vê todos os compradores (RPTD).' });
    const a = await arquivoDoEnvio(getPgPool(), Number(req.query.id) || 0);
    if (!a) return res.status(404).json({ error: 'Arquivo não encontrado (os anexos ficam guardados 90 dias).' });
    res.setHeader('Content-Type', a.content_type);
    res.setHeader('Content-Disposition', `attachment; filename="${a.nome}"`);
    res.setHeader('Content-Length', String(a.conteudo.length));
    return res.status(200).send(a.conteudo);
  } catch (x) {
    return erro(res, x);
  }
}
