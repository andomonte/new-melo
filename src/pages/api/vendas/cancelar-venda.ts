import { NextApiRequest, NextApiResponse } from 'next';
import { getPgPoolFilial } from '@/lib/pg';
import { semAcao } from '@/lib/acessos/exigirAcao';
import { devolverEstoqueDaVenda } from '@/lib/vendas/estoqueVenda';
import { devolverPromocaoDaVenda } from '@/lib/vendas/promocaoCliente';
import { avisoSeparacaoIniciada, tirarDaFila } from '@/lib/vendas/filaPrePedido';

/**
 * API para cancelar vendas não faturadas.
 *
 * PATCH /api/vendas/cancelar-venda
 * Body: { codvenda, usuario }
 *
 * Regras:
 * - Só vendas com status 'N' (não faturada) ou 'B' (bloqueada)
 * - Faturadas (F) e já canceladas (C) não podem ser canceladas
 * - Devolve o estoque (arp_qtest e dbprod.qtest), baixado quando a venda foi salva
 * - Muda status para 'C' (cancelada)
 * - Tira da fila de impressão o pré-pedido ainda não impresso
 * - Registra auditoria em dbanalise_liberacao
 */

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  // Modelo novo de acessos: quem está no acesso novo precisa da ação (os demais: como hoje).
  if (req.method !== 'GET' && (await semAcao(req, res, '/vendas/centralVendasV2', 'cancelar-venda'))) return;

  if (req.method !== 'PATCH') {
    return res.status(405).json({ error: 'Método não permitido' });
  }

  const { codvenda, usuario } = req.body;

  if (!codvenda) {
    return res.status(400).json({ error: 'codvenda é obrigatório' });
  }

  const pool = await getPgPoolFilial(req);
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 1. Verificar status da venda
    const vendaResult = await client.query(
      'SELECT status, codcli, total, cancel, statuspedido FROM dbvenda WHERE codvenda = $1 FOR UPDATE',
      [codvenda],
    );
    if (vendaResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Venda não encontrada' });
    }

    const { status, codcli, total, cancel, statuspedido } = vendaResult.rows[0];
    if (status === 'F') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Venda já faturada — não pode ser cancelada' });
    }
    if (status === 'C' || cancel === 'S') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Venda já está cancelada' });
    }

    const user = usuario || 'SISTEMA';

    // 2-3. Devolve o estoque que a venda baixou ao ser salva (como VENDAS.Canc_Venda).
    const qtdItens = await devolverEstoqueDaVenda(client, codvenda);
    await devolverPromocaoDaVenda(client, codvenda);
    await tirarDaFila(client, codvenda);

    // 4. Mudar status para cancelada
    await client.query(
      "UPDATE dbvenda SET status = 'C' WHERE codvenda = $1",
      [codvenda],
    );

    // 5. Reduzir débito do cliente
    if (codcli && Number(total) > 0) {
      await client.query(
        `UPDATE dbclien SET debito = GREATEST(COALESCE(debito, 0) - $1, 0) WHERE codcli = $2`,
        [Number(total), codcli],
      );
    }

    // 6. Registrar auditoria
    await client.query(
      `INSERT INTO dbanalise_liberacao (codvenda, resultado, usuario, dt_conclusao)
       VALUES ($1, 'CANCELADA', $2, NOW())`,
      [codvenda, user],
    );

    await client.query('COMMIT');

    return res.status(200).json({
      ok: true,
      message: `Venda ${codvenda} cancelada. Estoque devolvido (${qtdItens} itens).`,
      aviso: avisoSeparacaoIniciada(statuspedido),
    });
  } catch (error: any) {
    await client.query('ROLLBACK');
    console.error('Erro ao cancelar venda:', error);
    return res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
}
