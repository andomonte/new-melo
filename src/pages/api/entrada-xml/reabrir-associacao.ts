import type { NextApiRequest, NextApiResponse } from 'next';
import { pool } from '@/lib/db';
import { registrarHistoricoNfe } from '@/lib/nfe/historicoNfeHelper';
import { semAcao } from '@/lib/acessos/exigirAcao';

/**
 * Reabre a associação de uma NFe já concluída (exec 'C' → 'A'), para corrigir item, produto
 * ou ordem antes de gerar a entrada. "Concluir" só grava as associações e o status: estoque e
 * ordem de compra só mudam na geração da entrada. As associações ficam como estão e o usuário
 * corrige pelo "Continuar".
 *
 * Bloqueia quando:
 *  - a entrada já foi gerada (exec 'S' ou dbent com a chave da NF);
 *  - a cobrança já foi configurada (títulos ligados às ordens associadas);
 *  - outro usuário está com a NFe.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  // Modelo novo de acessos: quem está no acesso novo precisa da ação (os demais: como hoje).
  if (req.method !== 'GET' && (await semAcao(req, res, '/compras/entrada-xml/importar-nfe', 'reabrir-associacao'))) return;

  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).json({ success: false, message: 'Método não permitido' });
  }

  const { nfeId, userId, userName } = req.body || {};
  if (!nfeId) return res.status(400).json({ success: false, message: 'NFe é obrigatória' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const r = await client.query(
      `SELECT codnfe_ent, nnf, chave, exec, COALESCE(pagamento_configurado, false) AS pagamento_configurado,
              processando_por, processando_nome
         FROM dbnfe_ent WHERE codnfe_ent = $1 FOR UPDATE`,
      [nfeId],
    );
    const nfe = r.rows[0];
    if (!nfe) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'NFe não encontrada' });
    }

    const recusar = async (status: number, message: string) => {
      await client.query('ROLLBACK');
      return res.status(status).json({ success: false, message });
    };

    if (nfe.processando_por && userId && String(nfe.processando_por) !== String(userId)) {
      return recusar(409, `A NFe está sendo processada por ${nfe.processando_nome || nfe.processando_por}.`);
    }

    const entrada = nfe.chave
      ? await client.query(`SELECT codent FROM dbent WHERE chave = $1 LIMIT 1`, [nfe.chave])
      : { rows: [] as any[] };
    if (nfe.exec === 'S' || entrada.rows.length > 0) {
      return recusar(400, 'A entrada desta NF já foi gerada: a associação não pode mais ser reaberta.');
    }
    if (nfe.exec !== 'C') {
      return recusar(400, 'Só é possível reabrir uma NFe com a associação concluída.');
    }
    if (nfe.pagamento_configurado) {
      return recusar(
        400,
        'A cobrança desta NF já foi configurada com as ordens associadas. Reabrir agora deixaria os títulos ' +
          'presos à ordem errada: a associação só pode ser reaberta antes de gerar a cobrança.',
      );
    }

    await client.query(
      `UPDATE dbnfe_ent
          SET exec = 'A',
              processando_por = COALESCE($2, processando_por),
              processando_nome = COALESCE($3, processando_nome),
              processando_desde = CASE WHEN $2::text IS NULL THEN processando_desde ELSE NOW() END
        WHERE codnfe_ent = $1`,
      [nfeId, userId ?? null, userName ?? null],
    );

    await registrarHistoricoNfe(client, {
      codNfeEnt: parseInt(String(nfeId), 10),
      tipoAcao: 'ALTERACAO_STATUS',
      previousStatus: 'C',
      newStatus: 'A',
      userId,
      userName,
      comments: { acao: 'Associação reaberta para correção antes de gerar a entrada' },
    });

    await client.query('COMMIT');
    return res.status(200).json({
      success: true,
      message: `Associação da NF ${nfe.nnf} reaberta. Corrija os itens e conclua de novo.`,
    });
  } catch (e: any) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Erro ao reabrir associação:', e);
    return res.status(500).json({ success: false, message: e?.message || 'Erro ao reabrir associação' });
  } finally {
    client.release();
  }
}
