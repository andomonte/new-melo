import { NextApiRequest, NextApiResponse } from 'next';
import { PoolClient } from 'pg';
import { getPgPool } from '@/lib/pgClient';
import { serializeBigInt } from '@/utils/serializeBigInt';

interface HistoricoResumo {
  req_id: number;
  req_versao: number;
  req_numero: string;
  fornecedor_nome: string;
  comprador_nome: string;
  status_atual: string;
  status_label: string;
  total_mudancas: number;
  ultima_mudanca: string | null;
  data_criacao: string | null;
}

interface HistoricoResumoResponse {
  success: boolean;
  data?: HistoricoResumo[];
  total?: number;
  message?: string;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse<HistoricoResumoResponse>) {
  if (req.method !== 'GET') {
    return res.status(405).json({ 
      success: false, 
      message: 'Method not allowed' 
    });
  }

  const { limit = '50', page = '1' } = req.query;
  const pageSize = Math.min(Math.max(parseInt(limit as string) || 50, 1), 200);
  const pageNumber = Math.max(parseInt(page as string) || 1, 1);
  const offset = (pageNumber - 1) * pageSize;

  const pool = getPgPool('manaus');
  let client: PoolClient | null = null;

  try {
    client = await pool.connect();

    // Busca no servidor: são milhares de requisições e a tela mostra uma página por vez.
    const termo = String(req.query.busca ?? '').trim();
    const params: unknown[] = [];
    let filtro = '';
    if (termo) {
      params.push(`%${termo}%`);
      filtro = `WHERE r.req_id::text ILIKE $1 OR r.req_id_composto ILIKE $1 OR f.nome ILIKE $1 OR c.nome ILIKE $1`;
    }
    params.push(pageSize, offset);

    const query = `
      WITH h AS (
        SELECT req_id, req_versao, COUNT(*) AS total_mudancas, MAX(created_at) AS ultima_mudanca
          FROM cmp_requisicao_historico
         GROUP BY req_id, req_versao
      )
      SELECT r.req_id, r.req_versao,
             COALESCE(NULLIF(btrim(r.req_id_composto), ''), r.req_id::text) AS req_numero,
             COALESCE(f.nome, 'Fornecedor não informado') AS fornecedor_nome,
             COALESCE(c.nome, 'Comprador não informado') AS comprador_nome,
             r.req_status AS status_atual,
             CASE r.req_status
               WHEN 'P' THEN 'Pendente'
               WHEN 'S' THEN 'Submetida'
               WHEN 'A' THEN 'Aprovada'
               WHEN 'R' THEN 'Reprovada'
               WHEN 'C' THEN 'Cancelada'
               WHEN 'L' THEN 'Liberada'
               ELSE COALESCE(r.req_status, 'Desconhecido')
             END AS status_label,
             COALESCE(h.total_mudancas, 0) AS total_mudancas,
             COALESCE(h.ultima_mudanca, r.req_data) AS ultima_mudanca,
             r.req_data AS data_criacao,
             COUNT(*) OVER () AS total_geral
        FROM cmp_requisicao r
        LEFT JOIN h ON h.req_id = r.req_id AND h.req_versao = r.req_versao
        LEFT JOIN dbcredor f ON f.cod_credor = r.req_cod_credor
        LEFT JOIN dbcompradores c ON c.codcomprador = r.req_codcomprador
        ${filtro}
       ORDER BY COALESCE(h.ultima_mudanca, r.req_data) DESC NULLS LAST, r.req_id DESC, r.req_versao DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}
    `;

    const result = await client.query(query, params);


    const historicos: HistoricoResumo[] = result.rows.map(row => ({
      req_id: row.req_id,
      req_versao: row.req_versao,
      req_numero: row.req_numero,
      fornecedor_nome: row.fornecedor_nome,
      comprador_nome: row.comprador_nome,
      status_atual: row.status_atual,
      status_label: row.status_label,
      total_mudancas: parseInt(row.total_mudancas || '0'),
      ultima_mudanca: row.ultima_mudanca,
      data_criacao: row.data_criacao
    }));

    res.status(200).json(serializeBigInt({
      success: true,
      data: historicos,
      total: Number(result.rows[0]?.total_geral ?? 0)
    }));

  } catch (error) {
    console.error('❌ Erro ao buscar histórico resumo:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor'
    });
  } finally {
    if (client) {
      client.release();
    }
  }
}