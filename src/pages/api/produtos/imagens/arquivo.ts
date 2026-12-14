/**
 * Entrega o arquivo de uma foto de produto gravada na pasta do servidor.
 *   GET /api/produtos/imagens/arquivo?f=<codprod>/<arquivo>.<webp|jpg|png>
 * O nome do arquivo muda a cada envio, então pode ficar em cache por um ano.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import fs from 'fs';
import { TIPOS_POR_EXT, caminhoSeguro, extensaoDe } from '@/lib/produtos/imagens';

export const config = { api: { responseLimit: false } };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).end();
  }
  const rel = String(req.query.f || '');
  const abs = caminhoSeguro(rel);
  if (!abs) return res.status(400).end();

  let tamanho: number;
  try {
    const st = await fs.promises.stat(abs);
    if (!st.isFile()) return res.status(404).end();
    tamanho = st.size;
  } catch {
    return res.status(404).end();
  }

  res.setHeader('Content-Type', TIPOS_POR_EXT[extensaoDe(rel)] || 'application/octet-stream');
  res.setHeader('Content-Length', String(tamanho));
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method === 'HEAD') return res.status(200).end();

  await new Promise<void>((resolve) => {
    const s = fs.createReadStream(abs);
    s.on('error', () => {
      if (!res.headersSent) res.status(500);
      res.end();
      resolve();
    });
    s.on('end', () => resolve());
    s.pipe(res);
  });
}
