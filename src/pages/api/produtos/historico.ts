/**
 * Histórico do produto (migration 161): GET ?codprod=X → quem cadastrou, quando e cada alteração.
 * Lê do banco da filial logada (cada filial tem o seu dbprod e o seu histórico).
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPoolFilial } from '@/lib/pg';
import { historicoProduto } from '@/lib/produtos/historico';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método não permitido' });
  const codprod = String(req.query.codprod || '').trim();
  if (!codprod) return res.status(400).json({ error: 'Informe o código do produto.' });

  const pool = await getPgPoolFilial(req);
  const client = await pool.connect();
  try {
    const linhas = await historicoProduto(client, codprod);
    return res.status(200).json({ linhas });
  } catch (e: any) {
    if (e?.code === '42P01') {
      return res.status(200).json({ linhas: [], aviso: 'O histórico ainda não existe neste banco (falta a migration 161).' });
    }
    console.error('Erro ao ler histórico do produto:', e);
    return res.status(500).json({ error: e?.message || 'Erro ao ler o histórico.' });
  } finally {
    client.release();
  }
}
