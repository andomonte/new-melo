// GET|POST /api/compras/reposicao/agenda/executar — o relógio do envio por e-mail.
// Chamar a cada 15 minutos com o cabeçalho "Authorization: Bearer <CRON_SECRET>" (é o que a Vercel Cron
// manda) ou "x-cron-secret: <CRON_SECRET>" (cron do servidor). Sem CRON_SECRET no ambiente, recusa.
// Sem REPOSICAO_EMAIL_ENVIO=S os envios ficam SIMULADOS (arquivos gerados, e-mail não sai).
import type { NextApiRequest, NextApiResponse } from 'next';
import { timingSafeEqual } from 'crypto';
import { getPgPool } from '@/lib/pg';
import { executarAgendados } from '@/lib/compras/reposicao/envio';

export const config = { maxDuration: 300 };

function autorizado(req: NextApiRequest) {
  const segredo = String(process.env.CRON_SECRET || '');
  if (segredo.length < 16) return false;
  const auth = String(req.headers.authorization || '');
  const recebido = auth.startsWith('Bearer ') ? auth.slice(7) : String(req.headers['x-cron-secret'] || '');
  const a = Buffer.from(recebido);
  const b = Buffer.from(segredo);
  return a.length === b.length && timingSafeEqual(a, b);
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Método não permitido' });
  }
  if (!autorizado(req)) return res.status(401).json({ error: 'Não autorizado.' });
  try {
    return res.status(200).json(await executarAgendados(getPgPool(), 240000));
  } catch (x: any) {
    console.error('[reposicao/agenda/executar]', x);
    return res.status(500).json({ error: x?.message || 'Erro ao executar os envios.' });
  }
}
