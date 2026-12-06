import type { NextApiRequest, NextApiResponse } from 'next';
import { parseCookies } from 'nookies';
import { getPgPoolPorNomeFilial } from '@/lib/pg';
import { getUserFromRequest } from '@/lib/authHelper';
import { serializeBigInt } from '@/utils/serializeBigInt';
import { cancelarCredito, podeLiberarCredito } from '@/lib/vendas/creditoTemporario';

/**
 * Crédito Temporário - operações por registro (id). Exige CLI_FIN ou CLI_FIN_RES.
 * Alteração e cancelamento ficam em dbclien_creditotmpaud (como no Delphi).
 *
 * DELETE -> cancela o crédito (status='C', igual ao Delphi)
 * PATCH  -> altera limite e/ou data de vencimento
 */
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  const cookies = parseCookies({ req });
  const filial = cookies.filial_melo;

  if (!filial) {
    return res.status(400).json({ error: 'Filial não informada no cookie.' });
  }

  const { id } = req.query;
  const idNum = Number(Array.isArray(id) ? id[0] : id);
  if (!idNum) {
    return res.status(400).json({ error: 'ID inválido.' });
  }
  if (req.method !== 'DELETE' && req.method !== 'PATCH') {
    res.setHeader('Allow', ['DELETE', 'PATCH']);
    return res.status(405).json({ error: 'Método não permitido' });
  }
  if (!(await podeLiberarCredito(req))) {
    return res.status(403).json({ error: 'Sem permissão para alterar crédito temporário (função CLI_FIN ou CLI_FIN_RES).' });
  }
  const usuario = getUserFromRequest(req)?.login_user_login?.trim() || '';

  const pool = await getPgPoolPorNomeFilial(filial);
  const client = await pool.connect();

  try {
    // ---------- CANCELAR ----------
    if (req.method === 'DELETE') {
      await client.query('BEGIN');
      const ok = await cancelarCredito(client, idNum, usuario);
      await client.query(ok ? 'COMMIT' : 'ROLLBACK');
      if (!ok) {
        return res
          .status(404)
          .json({ error: 'Não existe crédito temporário ativo a ser removido.' });
      }
      return res.status(200).json({ ok: true, id: idNum });
    }

    // ---------- ALTERAR ----------
    const { limite, datavencimento } = req.body || {};
    const sets: string[] = [];
    const values: any[] = [];
    let i = 1;

    if (limite !== undefined && limite !== null && limite !== '') {
      const limiteNum = Number(limite);
      if (!limiteNum || limiteNum <= 0) {
        return res.status(400).json({ error: 'Limite inválido.' });
      }
      sets.push(`limite = $${i++}`);
      values.push(limiteNum);
    }

    if (datavencimento) {
      const venc = String(datavencimento).slice(0, 10);
      const dt = await client.query('SELECT $1::date >= CURRENT_DATE AS ok', [venc]).catch(() => null);
      if (!dt?.rows[0]?.ok) {
        return res.status(400).json({ error: 'Data de vencimento incorreta.' });
      }
      sets.push(`datavencimento = $${i++}::timestamp`);
      values.push(`${venc} 00:00:00`);
    }

    if (sets.length === 0) {
      return res.status(400).json({ error: 'Nada para alterar.' });
    }

    values.push(idNum);
    await client.query('BEGIN');
    const antes = await client.query(
      `SELECT id, codcli, datavencimento, limite, limite_usado, modo FROM dbclien_creditotmp WHERE id = $1 AND status = 'A' FOR UPDATE`,
      [idNum],
    );
    if (!antes.rows.length) {
      await client.query('ROLLBACK');
      return res
        .status(404)
        .json({ error: 'Crédito temporário ativo não encontrado.' });
    }
    const result = await client.query(
      `UPDATE dbclien_creditotmp SET ${sets.join(', ')}
        WHERE id = $${i} AND status = 'A'
        RETURNING id, codcli, data, datavencimento, limite, limite_usado, status, modo`,
      values,
    );
    const a = antes.rows[0];
    const d = result.rows[0];
    await client.query(
      `INSERT INTO dbclien_creditotmpaud
         (credito_id, codcli, usuario, acao, datavencimento, limite, modo, datavencimentoant, limiteant, limite_usadoant, modoant, status, origem)
       VALUES ($1, $2, $3, 'ALTERADO', $4, $5, $6, $7, $8, $9, $10, 'A', 'Tela Crédito Temporário')`,
      [a.id, a.codcli, usuario.slice(0, 30), d.datavencimento, d.limite, d.modo, a.datavencimento, a.limite, a.limite_usado, a.modo],
    );
    await client.query('COMMIT');
    return res.status(200).json(serializeBigInt(d));
  } catch (error: any) {
    await client.query('ROLLBACK').catch(() => undefined);
    console.error('Erro no crédito temporário:', error.message);
    return res
      .status(500)
      .json({ error: 'Erro no crédito temporário', detail: error.message });
  } finally {
    client.release();
  }
}
