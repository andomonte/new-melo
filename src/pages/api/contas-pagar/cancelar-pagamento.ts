import { getPgPool } from '@/lib/pg';
import type { NextApiRequest, NextApiResponse } from 'next';
import { parseCookies } from 'nookies';
import { CreditoUsadoError, LETRA_ABATIMENTO, devolverUsosDoLancamento, sincronizarCreditoTitulo } from '@/lib/compras/creditoFornecedor';
import { semAcao } from '@/lib/acessos/exigirAcao';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  // Modelo novo de acessos: quem está no acesso novo precisa da ação (os demais: como hoje).
  if (req.method !== 'GET' && (await semAcao(req, res, '/admin/financeiro/contasAPagar', 'cancelar-pagamento'))) return;

  if (req.method !== 'POST') {
    return res.status(405).json({ erro: 'Método não permitido' });
  }

  const { cod_pgto, fpg_cof_id } = req.body;
  const usuario = String(req.body?.username || parseCookies({ req }).userName || 'Sistema').slice(0, 100);

  if (!cod_pgto || !fpg_cof_id) {
    return res.status(400).json({ erro: 'Código do título e identificador do pagamento são obrigatórios' });
  }

  const pool = getPgPool();
  // Transação: o estorno e o ajuste do crédito de fornecedor andam juntos (roteiro fase 3)
  const db = await pool.connect();

  try {
    await db.query('BEGIN');
    console.log(`🔍 [API Cancelar Pagamento] cod_pgto: ${cod_pgto}, fpg_cof_id: ${fpg_cof_id}`);

    // 1. Verificar se o pagamento existe e não está cancelado
    const checkPagamento = await db.query(`
      SELECT 
        cod_pgto,
        fpg_cof_id,
        valor_pgto,
        cancel,
        dt_pgto,
        cod_fpgto
      FROM dbfpgto
      WHERE cod_pgto = $1 AND fpg_cof_id = $2
    `, [cod_pgto, fpg_cof_id]);

    if (checkPagamento.rows.length === 0) {
      await db.query('ROLLBACK');
      return res.status(404).json({ erro: 'Pagamento não encontrado' });
    }

    const pagamento = checkPagamento.rows[0];

    if (pagamento.cancel === 'S') {
      await db.query('ROLLBACK');
      return res.status(400).json({ erro: 'Este pagamento já está cancelado' });
    }

    // 2. Cancelar o pagamento (marcar cancel = 'S')
    await db.query(`
      UPDATE dbfpgto
      SET cancel = 'S', cancel_username = $3, dt_cancel = now(), updatedat = now()
      WHERE cod_pgto = $1 AND fpg_cof_id = $2
    `, [cod_pgto, fpg_cof_id, usuario]);

    console.log(`✅ [API] Pagamento ${fpg_cof_id} do título ${cod_pgto} cancelado com sucesso`);

    // 3. Recalcular o total pago do título (soma apenas pagamentos não cancelados)
    const totalPagoResult = await db.query(`
      SELECT COALESCE(SUM(valor_pgto), 0) as total_pago
      FROM dbfpgto
      WHERE cod_pgto = $1 
        AND (cancel IS NULL OR cancel != 'S')
    `, [cod_pgto]);

    const totalPago = parseFloat(totalPagoResult.rows[0].total_pago || 0);

    // 4. Buscar valor original do título
    const tituloResult = await db.query(`
      SELECT valor_pgto
      FROM dbpgto
      WHERE cod_pgto = $1
    `, [cod_pgto]);

    if (tituloResult.rows.length === 0) {
      await db.query('ROLLBACK');
      return res.status(404).json({ erro: 'Título não encontrado' });
    }

    const valorOriginal = parseFloat(tituloResult.rows[0].valor_pgto);

    // 5. Atualizar o status do título baseado no novo total pago
    let novoPaga = 'N';
    if (totalPago >= valorOriginal) {
      novoPaga = 'S'; // Pago completamente
    } else if (totalPago > 0) {
      novoPaga = 'P'; // Pago parcialmente
    }

    await db.query(`
      UPDATE dbpgto
      SET paga = $1, valor_pago = $3
      WHERE cod_pgto = $2
    `, [novoPaga, cod_pgto, totalPago]);

    // Baixa feita com crédito de fornecedor (forma Z): o valor volta para o crédito.
    if (String(pagamento.cod_fpgto || '').trim() === LETRA_ABATIMENTO) {
      await devolverUsosDoLancamento(db, String(cod_pgto), fpg_cof_id,
        'Estorno do pagamento no Contas a Pagar', usuario);
    }

    // Crédito de fornecedor gerado por este título: baixa junto. Se já foi usado, bloqueia.
    await sincronizarCreditoTitulo(db, String(cod_pgto), usuario);

    await db.query('COMMIT');

    console.log(`✅ [API] Status do título atualizado: paga=${novoPaga}, total_pago=${totalPago}`);

    return res.status(200).json({
      sucesso: true,
      mensagem: 'Pagamento cancelado com sucesso',
      dados: {
        cod_pgto,
        fpg_cof_id,
        valor_cancelado: parseFloat(pagamento.valor_pgto),
        total_pago_atual: totalPago,
        saldo_restante: valorOriginal - totalPago,
        novo_status: novoPaga === 'S' ? 'pago' : novoPaga === 'P' ? 'pago_parcial' : 'pendente'
      }
    });

  } catch (error: any) {
    await db.query('ROLLBACK').catch(() => undefined);
    if (error instanceof CreditoUsadoError) {
      return res.status(409).json({ erro: error.message });
    }
    console.error('❌ [API] Erro ao cancelar pagamento:', error);
    return res.status(500).json({
      erro: 'Erro ao cancelar pagamento',
      detalhes: error.message
    });
  } finally {
    db.release();
  }
}
