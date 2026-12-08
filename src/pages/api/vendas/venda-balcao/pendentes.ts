/**
 * Vendas › Venda Balcão — pré-pedidos em aberto dos clientes autorizados.
 *
 * GET ?dias=90 (0 = todos) → pré-pedidos tipo 'P' dos clientes de dbvenda_clien_balcao que
 * ainda podem ser processados: sem cancelamento, não faturados/bloqueados e sem fatura ativa
 * (as mesmas regras de carregarVendaBalcao; as demais conferências ficam para a seleção).
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPoolFilial } from '@/lib/pg';
import { semAcao } from '@/lib/acessos/exigirAcao';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') return res.status(405).json({ message: 'Método não permitido' });
  if (await semAcao(req, res, '/vendas/venda-balcao', 'ver')) return;
  const dias = Math.max(0, Math.min(3650, Math.floor(Number(req.query.dias ?? 90)) || 0));
  try {
    const pool = await getPgPoolFilial(req);
    const { rows } = await pool.query(
      `SELECT v.codvenda, v.nrovenda, to_char(v.data, 'YYYY-MM-DD') AS data, v.codcli, TRIM(c.nome) AS nome,
              v.total::float AS total, v.status,
              (SELECT count(*) FROM dbitvenda i WHERE i.codvenda = v.codvenda)::int AS itens
         FROM dbvenda v
         JOIN dbvenda_clien_balcao b ON b.codcli_original = v.codcli
         LEFT JOIN dbclien c ON c.codcli = v.codcli
        WHERE v.tipo = 'P'
          AND COALESCE(v.estoque_virtual, 'N') = 'N'
          AND COALESCE(v.cancel, 'N') <> 'S'
          AND COALESCE(TRIM(v.status), '') NOT IN ('F', 'B', 'C')
          AND ($1::int = 0 OR v.data >= CURRENT_DATE - $1::int)
          AND NOT EXISTS (
                SELECT 1 FROM fatura_venda fv JOIN dbfatura f ON f.codfat = fv.codfat
                 WHERE fv.codvenda = v.codvenda AND fv.status = 'ativo' AND COALESCE(f.cancel, 'N') <> 'S')
        ORDER BY v.data DESC, v.nrovenda DESC
        LIMIT 500`,
      [dias],
    );
    return res.status(200).json({ pendentes: rows, dias });
  } catch (e: any) {
    console.error('Erro ao listar pré-pedidos da venda balcão:', e);
    return res.status(500).json({ message: e?.message || 'Erro ao listar os pré-pedidos' });
  }
}
