import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPool } from '@/lib/pg';
import { semAcao } from '@/lib/acessos/exigirAcao';
import { estornarBaixaTitulo } from '@/lib/financeiro/estornarBaixa';

/**
 * POST /api/conciliacao/estornar { lin_id, usuario }
 *
 * Estorna a conciliação de UMA linha: reverte a baixa dos títulos (mesma regra do
 * Retirar Baixa, lib/financeiro/estornarBaixa.ts), cancela o comprovante (aut_cancel=1) e volta a linha
 * para 'pendente' (ou 'a_identificar' se não havia cliente). Transação única.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  // Modelo novo de acessos: quem está no acesso novo precisa da ação (os demais: como hoje).
  if (req.method !== 'GET' && (await semAcao(req, res, '/admin/financeiro/contasAReceber', 'estornar-conciliacao'))) return;

  if (req.method !== 'POST') return res.status(405).json({ erro: 'Método não permitido. Use POST.' });
  const { lin_id, usuario } = req.body || {};
  if (!lin_id) return res.status(400).json({ erro: 'Informe lin_id.' });

  const pool = getPgPool();
  const client = await pool.connect();
  try {
    const linRes = await client.query(
      `SELECT lin_titulo, lin_aut_id, lin_status, lin_codcli FROM conc_linha WHERE lin_id = $1`,
      [lin_id],
    );
    if (linRes.rows.length === 0) return res.status(404).json({ erro: 'Linha não encontrada.' });
    const linha = linRes.rows[0];
    if (linha.lin_status !== 'conciliado') return res.status(400).json({ erro: 'Linha não está conciliada.' });
    const codRecebs: string[] = String(linha.lin_titulo || '').split(',').map((s) => s.trim()).filter(Boolean);

    await client.query('BEGIN');
    try {
      for (const codReceb of codRecebs) await estornarBaixaTitulo(client, codReceb, 'Estorno conciliação');

      if (linha.lin_aut_id) {
        await client.query(`UPDATE fin_autenticacao SET aut_cancel = 1 WHERE aut_id = $1::numeric`, [String(linha.lin_aut_id)]);
      }

      const novoStatus = linha.lin_codcli ? 'pendente' : 'a_identificar';
      await client.query(
        `UPDATE conc_linha SET lin_status = $2, lin_titulo = NULL, lin_aut_id = NULL WHERE lin_id = $1`,
        [lin_id, novoStatus],
      );

      await client
        .query(
          `INSERT INTO dbacao (codusr, acao, tabela, obs, data)
           VALUES ($1,'ESTORNO CONCILIACAO','CONC_LINHA',$2,now())`,
          [String(usuario ?? '').substring(0, 60) || 'DESCONHECIDO', `LIN:${lin_id} | TIT:${codRecebs.join(',')}`.substring(0, 255)],
        )
        .catch(() => {});

      await client.query('COMMIT');
      return res.status(200).json({ sucesso: true, estornados: codRecebs.length, novoStatus });
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    }
  } catch (error: any) {
    console.error('Erro ao estornar conciliação:', error);
    return res.status(500).json({ erro: 'Erro ao estornar', detalhes: error.message });
  } finally {
    client.release();
  }
}
