import { NextApiRequest, NextApiResponse } from 'next';
import { getPgPoolFilial } from '@/lib/pg';
import { semAcao } from '@/lib/acessos/exigirAcao';
import { getUserFromRequest } from '@/lib/authHelper';
import { estornarBaixaTitulo } from '@/lib/financeiro/estornarBaixa';

/**
 * POST /api/contas-receber/retirar-baixa  { cod_receb, motivo? }
 *
 * Desfaz a baixa (total ou parcial) do título: volta a em aberto, cancela os lançamentos no
 * histórico e devolve o valor ao débito do cliente. Regra em lib/financeiro/estornarBaixa.ts.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ erro: 'Método não permitido. Use POST.' });
  }
  // Modelo novo de acessos: quem está no acesso novo precisa da ação (os demais: como hoje).
  if (await semAcao(req, res, '/admin/financeiro/contasAReceber', 'retirar-baixa')) return;

  const codReceb = String(req.body?.cod_receb ?? '').trim();
  const motivo = String(req.body?.motivo ?? '').trim() || 'Reversão de baixa via sistema';
  if (!codReceb) return res.status(400).json({ erro: 'cod_receb é obrigatório' });
  const login = getUserFromRequest(req)?.login_user_login?.trim() || 'DESCONHECIDO';

  const pool = await getPgPoolFilial(req);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await estornarBaixaTitulo(client, codReceb, motivo);
    if (!r.estornado) {
      await client.query('ROLLBACK');
      return res.status(r.motivo === 'Título não encontrado' ? 404 : 400).json({ erro: r.motivo });
    }

    await client.query('SAVEPOINT log_acao');
    await client
      .query(
        `INSERT INTO dbacao (codusr, acao, tabela, obs, data) VALUES ($1, 'RETIRAR BAIXA', 'DBRECEB', $2, now())`,
        [login.slice(0, 60), `COD:${codReceb} | VALOR:${r.valorDevolvido.toFixed(2)} | MOTIVO:${motivo}`.slice(0, 255)],
      )
      .catch(() => client.query('ROLLBACK TO SAVEPOINT log_acao'));

    await client.query('COMMIT');
    return res.status(200).json({
      sucesso: true,
      mensagem: 'Baixa retirada com sucesso',
      valorDevolvido: r.valorDevolvido,
      aviso: r.temCartao
        ? 'O recebimento foi em cartão: as parcelas da operadora continuam em aberto no Contas a Receber e precisam ser canceladas.'
        : undefined,
    });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Erro ao retirar baixa:', error);
    return res.status(500).json({
      erro: 'Erro interno do servidor',
      detalhes: error instanceof Error ? error.message : 'Erro desconhecido',
    });
  } finally {
    client.release();
  }
}
