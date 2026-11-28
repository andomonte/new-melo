/**
 * GET /api/embarque/list
 * Embarques recebidos (dbxml_embarque). status: PENDENTE (exec 'N', padrão) | GERADO (exec 'S') | ALL.
 * busca: nº do embarque, origem, transportadora, NF ou chave.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPoolFilial } from '@/lib/pg';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') return res.status(405).json({ success: false, message: 'Método não permitido' });

  const status = String(req.query.status || 'PENDENTE');
  const busca = String(req.query.busca || '').trim();
  const page = Math.max(1, parseInt(String(req.query.page)) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit)) || 25));

  const conds: string[] = [];
  const params: any[] = [];
  if (status === 'PENDENTE') conds.push(`COALESCE(e.exec, 'N') <> 'S'`);
  else if (status === 'GERADO') conds.push(`e.exec = 'S'`);
  if (busca) {
    params.push(`%${busca}%`);
    const p = `$${params.length}`;
    conds.push(`(e.codemb::text ILIKE ${p} OR e.emb_id::text ILIKE ${p} OR e.nome_origem ILIKE ${p} OR e.nome_transp ILIKE ${p}
                 OR um.unm_nome ILIKE ${p}
                 OR EXISTS (SELECT 1 FROM dbxml_embarque_fatura f WHERE f.emb_id = e.emb_id AND f.melo = e.melo
                             AND (f.nroform ILIKE ${p} OR f.codfat ILIKE ${p} OR f.chave ILIKE ${p})))`);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

  try {
    const pool = await getPgPoolFilial(req);
    const total = await pool.query(
      `SELECT COUNT(*)::int AS n FROM dbxml_embarque e LEFT JOIN cad_unidade_melo um ON um.unm_id::numeric = e.melo ${where}`,
      params,
    );
    params.push(limit, (page - 1) * limit);
    const r = await pool.query(
      `SELECT e.emb_id, e.melo, e.codemb, e.data, e.exec, e.nome_origem, e.cnpj_origem, e.uf_origem,
              e.nome_transp, e.cnpj_transp, COALESCE(um.unm_nome, e.nome_origem) AS origem, um.unm_sigla AS sigla,
              p.codreq, p.status AS status_pedido,
              (SELECT COUNT(*)::int FROM dbxml_embarque_fatura f WHERE f.emb_id = e.emb_id AND f.melo = e.melo) AS faturas,
              (SELECT COALESCE(SUM(f.totalnf), 0) FROM dbxml_embarque_fatura f WHERE f.emb_id = e.emb_id AND f.melo = e.melo) AS total_nf,
              (SELECT COUNT(DISTINCT i.codprod)::int FROM dbxml_embarque_itfatura i WHERE i.emb_id = e.emb_id AND i.melo = e.melo) AS produtos,
              (SELECT COUNT(DISTINCT i.codprod)::int FROM dbxml_embarque_itfatura i
                WHERE i.emb_id = e.emb_id AND i.melo = e.melo AND i.codprod_destino IS NOT NULL) AS associados,
              (SELECT COUNT(*)::int FROM dbxml_embarque_entradas x WHERE x.emb_id = e.emb_id AND x.melo = e.melo) AS entradas
         FROM dbxml_embarque e
         LEFT JOIN cad_unidade_melo um ON um.unm_id::numeric = e.melo
         LEFT JOIN dbxml_embarque_pedido p ON p.emb_id = e.emb_id AND p.melo = e.melo
         ${where}
        ORDER BY e.data DESC NULLS LAST, e.emb_id DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return res.status(200).json({
      success: true,
      data: r.rows,
      pagination: { page, limit, total: total.rows[0].n, totalPages: Math.ceil(total.rows[0].n / limit) },
    });
  } catch (e: any) {
    console.error('Erro ao listar embarques:', e);
    return res.status(500).json({ success: false, message: e?.message || 'Erro ao listar embarques' });
  }
}
