// GET /api/ajuda/manual?m=vendas            → texto do manual em blocos
// GET /api/ajuda/manual?m=vendas&img=final  → imagem
// GET /api/ajuda/manual?m=vendas&pdf=1      → PDF para baixar
// Só para quem está logado. Os arquivos ficam em src/lib/ajuda (outputFileTracingIncludes).
import fs from 'fs';
import path from 'path';
import type { NextApiRequest, NextApiResponse } from 'next';
import { getUserFromRequest } from '@/lib/authHelper';
import { arquivoPdf, existeManual, lerManual, pastaManual } from '@/lib/ajuda/manuais';

export const config = { api: { responseLimit: false } };

export default function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método não permitido' });
  if (!getUserFromRequest(req)) return res.status(401).json({ error: 'Faça login para ver a ajuda.' });
  const m = String(req.query.m ?? '');
  if (!existeManual(m)) return res.status(404).json({ error: 'Manual não encontrado.' });
  try {
    if (req.query.pdf) {
      const nome = arquivoPdf(m);
      const b = fs.readFileSync(path.join(pastaManual(m), nome));
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${nome}"`);
      return res.status(200).send(b);
    }
    if (req.query.img) {
      const img = String(req.query.img);
      const arq = path.join(pastaManual(m), 'img', `${img}.png`);
      if (!/^[a-z0-9-]+$/.test(img) || !fs.existsSync(arq)) return res.status(404).json({ error: 'Imagem não encontrada.' });
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      return res.status(200).send(fs.readFileSync(arq));
    }
    return res.status(200).json(lerManual(m));
  } catch (e: any) {
    console.error('[ajuda]', m, e?.message);
    return res.status(500).json({ error: 'Não foi possível abrir o manual.' });
  }
}
