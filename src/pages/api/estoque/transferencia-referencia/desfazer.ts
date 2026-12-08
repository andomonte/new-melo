/**
 * POST /api/estoque/transferencia-referencia/desfazer  { id, motivo, username? }
 * Cancela na SEFAZ as NF-e autorizadas (entrada, depois saída — prazo de 24 h) e estorna
 * venda, documento interno, faturas, entrada e estoque. Ação "desfazer" da tela.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { parseCookies } from 'nookies';
import { getPgPoolFilial } from '@/lib/pg';
import { desfazerTransferencia } from '@/lib/estoque/transferenciaReferenciaFluxo';
import { resolverCodusrDelphi, MSG_SEM_CODIGO_DELPHI } from '@/lib/usuario/codusrDelphi';
import { semAcao } from '@/lib/acessos/exigirAcao';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (await semAcao(req, res, '/estoque/transferencia-referencia', 'desfazer')) return;
  if (req.method !== 'POST') return res.status(405).json({ message: 'Método não permitido' });
  const id = Number(req.body?.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ message: 'Transferência inválida' });
  const cookies = parseCookies({ req });
  const pool = await getPgPoolFilial(req);
  const client = await pool.connect();
  try {
    const usr = await resolverCodusrDelphi(req, client, String(req.body?.username || cookies.userName || ''));
    if (!usr.codusr) return res.status(400).json({ message: MSG_SEM_CODIGO_DELPHI });
    const r = await desfazerTransferencia(client, id, {
      usuario: usr.login, codusr: usr.codusr, motivo: String(req.body?.motivo || ''),
    });
    return res.status(200).json({ success: true, ...r });
  } catch (e: any) {
    console.error('Erro ao desfazer transferência por referência:', e);
    return res.status(400).json({ message: e?.message || 'Erro ao desfazer' });
  } finally {
    client.release();
  }
}
