import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPoolFilial } from '@/lib/pg';
import { semAcao } from '@/lib/acessos/exigirAcao';
import { estornarBaixaTitulo } from '@/lib/financeiro/estornarBaixa';

/**
 * POST /api/contas-receber/comprovantes/cancelar  { aut_id, usuario, motivo? }
 *
 * Espelha spComprovante_Cancelar do Delphi: cancela o comprovante (aut_cancel=1) e ESTORNA
 * os títulos dele com a mesma regra do "Retirar Baixa" (lib/financeiro/estornarBaixa.ts).
 * Bloqueia se já cancelado.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  // Modelo novo de acessos: quem está no acesso novo precisa da ação (os demais: como hoje).
  if (req.method !== 'GET' && (await semAcao(req, res, '/admin/financeiro/contasAReceber', 'cancelar-comprovante-estornar'))) return;

  if (req.method !== 'POST') return res.status(405).json({ erro: 'Método não permitido. Use POST.' });

  const { aut_id, usuario, motivo } = req.body || {};
  if (!aut_id) return res.status(400).json({ erro: 'Informe o aut_id.' });

  const pool = await getPgPoolFilial(req);
  const client = await pool.connect();
  try {
    const cab = await client.query(
      `SELECT COALESCE(aut_cancel,0) AS aut_cancel FROM fin_autenticacao WHERE aut_id = $1::numeric`,
      [String(aut_id)],
    );
    if (cab.rows.length === 0) return res.status(404).json({ erro: 'Comprovante não encontrado.' });
    if (Number(cab.rows[0].aut_cancel) === 1) return res.status(400).json({ erro: 'Comprovante já cancelado.' });

    const itens = await client.query(
      `SELECT ita_cod_receb FROM fin_item_autenticacao WHERE ita_id = $1::numeric`,
      [String(aut_id)],
    );
    const codRecebs: string[] = itens.rows.map((r) => String(r.ita_cod_receb)).filter(Boolean);

    await client.query('BEGIN');
    try {
      let estornados = 0;
      for (const codReceb of codRecebs) {
        // Título cancelado ou já sem baixa é pulado.
        const r = await estornarBaixaTitulo(client, codReceb, `Estorno comprovante ${aut_id}${motivo ? ' — ' + motivo : ''}`);
        if (r.estornado) estornados++;
      }

      await client.query(`UPDATE fin_autenticacao SET aut_cancel = 1 WHERE aut_id = $1::numeric`, [String(aut_id)]);

      // Log da ação (dbacao) — quem cancelou e por quê.
      await client
        .query(
          `INSERT INTO dbacao (codusr, acao, tabela, obs, data)
           VALUES ($1, 'CANCELAR COMPROVANTE', 'FIN_AUTENTICACAO', $2, now())`,
          [
            String(usuario ?? '').substring(0, 60) || 'DESCONHECIDO',
            `AUT:${aut_id} | ESTORNADOS:${estornados}${motivo ? ' | MOTIVO:' + motivo : ''}`.substring(0, 255),
          ],
        )
        .catch(() => {});

      await client.query('COMMIT');
      return res.status(200).json({ sucesso: true, aut_id, estornados });
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    }
  } catch (error: any) {
    console.error('Erro ao cancelar comprovante:', error);
    return res.status(500).json({ erro: 'Erro ao cancelar comprovante', detalhes: error.message });
  } finally {
    client.release();
  }
}
