import { NextApiRequest, NextApiResponse } from 'next';
import { PoolClient } from 'pg';
import { getPgPool } from '@/lib/pgClient';
import { autorDaRequisicao } from '@/lib/compras/autorDaRequisicao';
import { semAcao } from '@/lib/acessos/exigirAcao';

interface CancelRequestBody {
  requisitionId: string;
  version: number;
  userId?: string;
  userName?: string;
  comments?: string;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  // Modelo novo de acessos: quem está no acesso novo precisa da ação (os demais: como hoje).
  if (req.method !== 'GET' && (await semAcao(req, res as NextApiResponse, '/compras/requisicoes-compra', 'cancelar'))) return;

  if (req.method !== 'PUT') {
    return res.status(405).json({
      success: false,
      message: 'Method not allowed'
    });
  }

  const pool = getPgPool('manaus');
  let client: PoolClient | null = null;

  try {
    const { requisitionId, version, userId, userName, comments }: CancelRequestBody = req.body;

    // Quem fez sai da sessão; o corpo só completa o código do mesmo usuário.
    const autor = autorDaRequisicao(req, userId, userName);
    const finalUserId = autor.userId;
    const finalUserName = autor.userName;

    // Validate required fields
    if (!requisitionId || !version) {
      return res.status(400).json({
        success: false,
        message: 'requisitionId and version are required'
      });
    }

    client = await pool.connect();

    // Check if requisition exists and get current status
    // Busca por req_id (formato completo ex: 12002010068) que é o que o frontend envia
    const checkQuery = `
      SELECT req_id, req_status, req_versao
      FROM cmp_requisicao
      WHERE req_id = $1 AND req_versao = $2
    `;

    const existingResult = await client.query(checkQuery, [requisitionId.toString(), version]);

    if (existingResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Requisição não encontrada'
      });
    }

    const currentRecord = existingResult.rows[0];
    const currentStatus = currentRecord.req_status;

    // Validate that requisition can be cancelled
    if (!['P', 'S'].includes(currentStatus)) {
      return res.status(400).json({
        success: false,
        message: 'Apenas requisições Pendentes ou Submetidas podem ser canceladas'
      });
    }

    // Iniciar transação
    await client.query('BEGIN');

    // Update requisition status to cancelled
    const updateQuery = `
      UPDATE cmp_requisicao
      SET req_status = 'C'
      WHERE req_id = $1 AND req_versao = $2
      RETURNING req_id, req_versao, req_status
    `;

    await client.query(updateQuery, [requisitionId.toString(), version]);

    // Registrar histórico da mudança
    try {
      const cancelComment = comments || 'Cancelamento via interface';
      await client.query(
        `INSERT INTO cmp_requisicao_historico
         (req_id, req_versao, previous_status, new_status, user_id, user_name, reason, comments)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          currentRecord.req_id,
          version,
          currentStatus,
          'C',
          finalUserId,
          finalUserName,
          `Requisição cancelada`,
          cancelComment
        ]
      );
    } catch (historyError) {
      console.warn('Erro ao registrar histórico:', historyError);
      // Não falha a transação principal
    }

    // Commit da transação
    await client.query('COMMIT');

    res.status(200).json({
      success: true,
      message: 'Requisição cancelada com sucesso'
    });

  } catch (error) {
    if (client) {
      await client.query('ROLLBACK');
    }
    console.error('Error cancelling requisition:', error);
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