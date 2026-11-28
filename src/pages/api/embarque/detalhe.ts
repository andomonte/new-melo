/**
 * GET /api/embarque/detalhe?embId=&melo=
 * Cabeçalho, notas e itens do embarque. Os itens vêm agrupados pelo produto de origem
 * (como CONS_EMBARQUE_ITM), com a quantidade somada e o produto local associado.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPoolFilial } from '@/lib/pg';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') return res.status(405).json({ success: false, message: 'Método não permitido' });
  const embId = Number(req.query.embId);
  const melo = Number(req.query.melo);
  if (!embId || !melo) return res.status(400).json({ success: false, message: 'Informe o embarque' });

  try {
    const pool = await getPgPoolFilial(req);
    const cab = await pool.query(
      `SELECT e.*, COALESCE(um.unm_nome, e.nome_origem) AS origem, um.unm_sigla AS sigla,
              p.codreq, p.status AS status_pedido,
              EXISTS (SELECT 1 FROM dbxml_embarque_entradas x WHERE x.emb_id = e.emb_id AND x.melo = e.melo) AS tem_entrada
         FROM dbxml_embarque e
         LEFT JOIN cad_unidade_melo um ON um.unm_id::numeric = e.melo
         LEFT JOIN dbxml_embarque_pedido p ON p.emb_id = e.emb_id AND p.melo = e.melo
        WHERE e.emb_id = $1 AND e.melo = $2`,
      [embId, melo],
    );
    if (!cab.rows.length) return res.status(404).json({ success: false, message: 'Embarque não encontrado' });

    const faturas = await pool.query(
      `SELECT f.*, (SELECT COUNT(*)::int FROM dbxml_embarque_itfatura i
                     WHERE i.emb_id = f.emb_id AND i.melo = f.melo AND i.codfat = f.codfat) AS itens,
              x.codent
         FROM dbxml_embarque_fatura f
         LEFT JOIN dbxml_embarque_entradas x ON x.emb_id = f.emb_id AND x.melo = f.melo AND x.nroform = f.nroform
        WHERE f.emb_id = $1 AND f.melo = $2
        ORDER BY f.codfat`,
      [embId, melo],
    );

    const itens = await pool.query(
      `SELECT i.codprod, MAX(i.ref) AS ref, MAX(i.descr) AS descr, MAX(i.marca) AS marca, i.codunico,
              SUM(i.qtde) AS qtde, MAX(i.prunit) AS prunit, SUM(i.prunit * i.qtde) AS total,
              COUNT(DISTINCT i.codfat)::int AS notas,
              MAX(i.codprod_destino) AS codprod_destino,
              p.ref AS ref_destino, p.descr AS descr_destino, m.descr AS marca_destino, p.codunico AS codunico_destino,
              EXISTS (SELECT 1 FROM dbxml_embarque_codunico_log l
                       WHERE l.emb_id = i.emb_id AND l.melo = i.melo AND l.codprod_origem = i.codprod
                         AND l.acao = 'ASSOCIAR' AND NOT l.revertido) AS associado_pela_tela
         FROM dbxml_embarque_itfatura i
         LEFT JOIN dbprod p ON p.codprod = i.codprod_destino
         LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
        WHERE i.emb_id = $1 AND i.melo = $2
        GROUP BY i.emb_id, i.melo, i.codprod, i.codunico, p.ref, p.descr, m.descr, p.codunico
        ORDER BY MAX(i.ref), i.codprod`,
      [embId, melo],
    );

    return res.status(200).json({ success: true, data: { ...cab.rows[0], faturas: faturas.rows, itens: itens.rows } });
  } catch (e: any) {
    console.error('Erro ao carregar embarque:', e);
    return res.status(500).json({ success: false, message: e?.message || 'Erro ao carregar o embarque' });
  }
}
