/**
 * POST /api/estoque/transferencia-referencia/continuar  { id, username? }
 * Retoma uma transferência parada (NF-e não transmitida/rejeitada): segue da etapa em que está.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { parseCookies } from 'nookies';
import { getPgPoolFilial } from '@/lib/pg';
import { continuarTransferencia } from '@/lib/estoque/transferenciaReferenciaFluxo';
import { resolverCodusrDelphi } from '@/lib/usuario/codusrDelphi';
import { semAcao } from '@/lib/acessos/exigirAcao';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (await semAcao(req, res, '/estoque/transferencia-referencia', 'ver')) return;
  if (req.method !== 'POST') return res.status(405).json({ message: 'Método não permitido' });
  const id = Number(req.body?.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ message: 'Transferência inválida' });
  const cookies = parseCookies({ req });
  const pool = await getPgPoolFilial(req);
  const client = await pool.connect();
  try {
    const schema = (await client.query(`SELECT current_schema() AS s`)).rows[0]?.s || 'db_manaus';
    const usr = await resolverCodusrDelphi(req, client, String(req.body?.username || cookies.userName || ''));
    const r = await continuarTransferencia(client, id, { schema, usuario: usr.login, codusr: usr.codusr });
    return res.status(200).json({ success: true, ...r });
  } catch (e: any) {
    console.error('Erro ao continuar transferência por referência:', e);
    return res.status(400).json({ message: e?.message || 'Erro ao continuar' });
  } finally {
    client.release();
  }
}
