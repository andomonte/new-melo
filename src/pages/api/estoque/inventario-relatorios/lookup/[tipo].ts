/** Marcas e grupos da filial para os filtros dos relatórios do inventário. GET ?search= */
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPoolFilial } from '@/lib/pg';
import { getUserFromRequest } from '@/lib/authHelper';
import { buscarCadastro } from '@/lib/relatorios/servidor';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') return res.status(405).json({ erro: 'Método não permitido' });
  if (!getUserFromRequest(req)?.login_user_login?.trim()) return res.status(401).json({ erro: 'Entre no sistema.' });
  const tipo = String(req.query.tipo || '');
  if (tipo !== 'marca' && tipo !== 'grupo') return res.status(400).json({ erro: 'Tipo de busca inválido.' });
  try {
    return res.status(200).json({ itens: await buscarCadastro(await getPgPoolFilial(req), tipo, req.query.q || req.query.search) });
  } catch (e) {
    console.error('Erro na busca do relatório do inventário:', e);
    return res.status(500).json({ erro: 'Erro na busca' });
  }
}
