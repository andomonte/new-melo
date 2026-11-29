/**
 * POST /api/embarque/importar
 * Recebe o arquivo XML do embarque (bytes no corpo; com o cabeçalho X-Compressao: gzip, os bytes
 * vêm compactados pelo navegador) e grava o lote, como o serviço XMLEntradaService do Delphi.
 * O corpo vai compactado porque um embarque grande passa de 1 MB em texto.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { gunzipSync } from 'zlib';
import { getPgPoolFilial } from '@/lib/pg';
import { decodificarXml, EmbarqueErro, importarEmbarque, lerEmbarqueXml } from '@/lib/compras/embarque';
import { semAcao } from '@/lib/acessos/exigirAcao';

export const config = { api: { bodyParser: false } };

const LIMITE = 20 * 1024 * 1024;

async function lerCorpo(req: NextApiRequest): Promise<Buffer> {
  const partes: Buffer[] = [];
  let total = 0;
  for await (const c of req) {
    const b = Buffer.isBuffer(c) ? c : Buffer.from(c);
    total += b.length;
    if (total > LIMITE) throw new EmbarqueErro('Arquivo grande demais.', 413);
    partes.push(b);
  }
  return Buffer.concat(partes);
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  // Modelo novo de acessos: quem está no acesso novo precisa da ação (os demais: como hoje).
  if (req.method !== 'GET' && (await semAcao(req, res, '/compras/entrada-xml/embarque', 'importar-xml'))) return;

  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).json({ success: false, message: 'Método não permitido' });
  }

  let client;
  try {
    let bytes = await lerCorpo(req);
    if (!bytes.length) throw new EmbarqueErro('Nenhum arquivo enviado.');
    if (String(req.headers['x-compressao'] || '').toLowerCase() === 'gzip') {
      try {
        bytes = gunzipSync(bytes, { maxOutputLength: 200 * 1024 * 1024 });
      } catch {
        throw new EmbarqueErro('Não foi possível descompactar o arquivo enviado.');
      }
    }
    const emb = await lerEmbarqueXml(decodificarXml(bytes));

    const pool = await getPgPoolFilial(req);
    client = await pool.connect();
    await client.query('BEGIN');
    const r = await importarEmbarque(client, emb);
    await client.query('COMMIT');
    return res.status(200).json({
      success: true,
      data: r,
      message:
        `Embarque ${r.codemb} importado: ${r.faturas} nota(s), ${r.itens} item(ns)` +
        (r.associados ? `, ${r.associados} associado(s) automaticamente pelo código único.` : '.'),
    });
  } catch (e: any) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    if (e instanceof EmbarqueErro) {
      return res.status(e.status).json({ success: false, message: e.message, codigo: e.codigo });
    }
    console.error('Erro ao importar embarque:', e);
    return res.status(500).json({ success: false, message: e?.message || 'Erro ao importar o embarque' });
  } finally {
    client?.release();
  }
}
