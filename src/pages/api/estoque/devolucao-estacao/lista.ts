import type { NextApiRequest, NextApiResponse } from 'next';
import { parseCookies } from 'nookies';
import { poolDaFilial } from '@/lib/estacaoDb';
import { painelDevolucao } from '@/lib/estoque/devolucaoEstacao';

/** Estação de Devolução — painel ao vivo (aguardando, em devolução, devolvidos hoje). */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método não permitido' });
  const filial = String((req.query?.filial as string) || parseCookies({ req }).filial_melo || 'MANAUS');
  try {
    return res.status(200).json(await painelDevolucao(poolDaFilial(filial) as any));
  } catch (e) {
    console.error('Erro em devolucao-estacao/lista:', e);
    return res.status(500).json({ error: 'Erro interno do servidor', code: 'INTERNAL_ERROR' });
  }
}
