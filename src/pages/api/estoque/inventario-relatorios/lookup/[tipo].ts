/** Opções dos filtros dos relatórios do inventário; com ?inventario=, só o que existe nele. GET ?search= */
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPoolFilial } from '@/lib/pg';
import { getUserFromRequest } from '@/lib/authHelper';
import { buscarCadastro } from '@/lib/relatorios/servidor';
import { opcoesDoFiltro } from '@/lib/estoque/inventarioRelatorios';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') return res.status(405).json({ erro: 'Método não permitido' });
  if (!getUserFromRequest(req)?.login_user_login?.trim()) return res.status(401).json({ erro: 'Entre no sistema.' });
  const tipo = String(req.query.tipo || '');
  if (!['marca', 'grupo', 'local', 'usuario'].includes(tipo)) return res.status(400).json({ erro: 'Tipo de busca inválido.' });
  const inventario = String(req.query.inventario || '') || null;
  if (inventario && !/^\d{1,18}$/.test(inventario)) return res.status(400).json({ erro: 'Inventário inválido.' });
  const texto = req.query.q || req.query.search;
  try {
    const db = await getPgPoolFilial(req);
    return res.status(200).json({ itens: (await opcoesDoFiltro(db, tipo, inventario, texto)) ?? (await buscarCadastro(db, tipo, texto)) });
  } catch (e) {
    console.error('Erro na busca do relatório do inventário:', e);
    return res.status(500).json({ erro: 'Erro na busca' });
  }
}
