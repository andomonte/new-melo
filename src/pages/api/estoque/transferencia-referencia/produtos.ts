/**
 * GET /api/estoque/transferencia-referencia/produtos?busca=&armId=
 * Busca de produto (código, referência ou descrição) com preço de custo, situação e
 * disponível no armazém — para escolher a origem e o destino da transferência.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPoolFilial } from '@/lib/pg';
import { semAcao } from '@/lib/acessos/exigirAcao';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (await semAcao(req, res, '/estoque/transferencia-referencia', 'ver')) return;
  if (req.method !== 'GET') return res.status(405).json({ message: 'Método não permitido' });
  const busca = String(req.query.busca || '').trim().toUpperCase();
  const armId = Number(req.query.armId) || 1001;
  if (busca.length < 2) return res.status(200).json({ produtos: [] });
  const pool = await getPgPoolFilial(req);
  try {
    const produtos = (await pool.query(
      `SELECT p.codprod, TRIM(p.ref) AS ref, TRIM(p.descr) AS descr, TRIM(COALESCE(m.descr,'')) AS marca,
              COALESCE(p.prcompra,0)::float AS prcompra, COALESCE(ap.arp_bloqueado, 'N') = 'S' AS bloqueado,
              (COALESCE(ap.arp_qtest, 0) - COALESCE(ap.arp_qtest_reservada, 0) - COALESCE(ap.arp_qtest_reserva_venda, 0))::float AS disponivel
         FROM dbprod p
         LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
         LEFT JOIN cad_armazem_produto ap ON ap.arp_codprod = p.codprod AND ap.arp_arm_id = $2
        WHERE p.codprod = $1 OR UPPER(p.ref) LIKE $1 || '%' OR UPPER(p.descr) LIKE '%' || $1 || '%'
        ORDER BY (p.codprod = $1) DESC, (UPPER(p.ref) = $1) DESC, (UPPER(p.ref) LIKE $1 || '%') DESC, p.ref
        LIMIT 50`,
      [busca, armId],
    )).rows;
    return res.status(200).json({ produtos });
  } catch (e: any) {
    console.error('Erro na busca de produtos (transf. referência):', e);
    return res.status(500).json({ message: e?.message || 'Erro na busca' });
  }
}
