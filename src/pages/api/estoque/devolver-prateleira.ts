/**
 * GET → { pecas, vendas, atrasadas, diasAlerta, codigo_filial } — peças livres na expedição, para o contador da
 * tela Estoque. A devolução é feita na Estação de Devolução (/devolucao-estacao).
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { filialDaRequisicao, getPgPoolFilial } from '@/lib/pg';
import { semAcao } from '@/lib/acessos/exigirAcao';
import { DIAS_ALERTA } from '@/lib/estoque/devolucaoEstacao';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') return res.status(405).json({ message: 'Método não permitido' });
  if (await semAcao(req, res, '/admin/estoque', 'ver')) return;
  try {
    const pool = await getPgPoolFilial(req);
    const r = (await pool.query(
      `SELECT COALESCE(SUM(qtd), 0)::float8 AS pecas, COUNT(DISTINCT codvenda_origem)::int AS vendas,
              COALESCE(SUM(qtd) FILTER (WHERE livre_em < now() - make_interval(days => $1)), 0)::float8 AS atrasadas,
              (SELECT MIN(codigo_filial)::int FROM db_manaus.tb_login_filiais WHERE UPPER(nome_filial) = UPPER($2)) AS codigo_filial
         FROM est_expedicao WHERE situacao = 'LIVRE'`,
      [DIAS_ALERTA, filialDaRequisicao(req)],
    )).rows[0];
    return res.status(200).json({ ...r, diasAlerta: DIAS_ALERTA });
  } catch (e) {
    console.error('Erro no resumo das peças livres:', e);
    return res.status(500).json({ message: 'Erro ao contar as peças livres.' });
  }
}
