import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPool } from '@/lib/pg';
import { buscarCadastro } from '@/lib/relatorios/servidor';

/**
 * Busca de cadastros para os filtros dos relatórios. GET /api/relatorios/lookup/<vendedor|marca|grupo|cliente|fornecedor|comprador|produto|segmento|grupofunc>?search=
 * Devolve { itens: [{ value, label }] } (formato do Autocomplete).
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') return res.status(405).json({ erro: 'Método não permitido' });
  try {
    const itens = await buscarCadastro(getPgPool(), String(req.query.tipo || ''), req.query.q || req.query.search);
    return itens ? res.status(200).json({ itens }) : res.status(400).json({ erro: 'Tipo de busca inválido.' });
  } catch (e: any) {
    console.error('Erro na busca do relatório:', e);
    return res.status(500).json({ erro: 'Erro na busca' });
  }
}
