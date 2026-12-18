import { NextApiRequest, NextApiResponse } from 'next';
import { getPgPoolFilial } from '@/lib/pg';
import { getUserFromRequest } from '@/lib/authHelper';
import { usuarioPossuiFuncao } from '@/lib/permissoes';
import { avisoPecasLivres, reduzirEstoqueItemVenda } from '@/lib/vendas/estoqueVenda';
import { devolverPromocaoDoItem } from '@/lib/vendas/promocaoCliente';
import { enfileirarPrePedido } from '@/lib/vendas/filaPrePedido';
import { clienteDoImposto } from '@/lib/vendas/localEntrega';

/**
 * API para editar vendas finalizadas (não faturadas).
 *
 * PATCH /api/vendas/editar-finalizada
 * Body: { codvenda, itens: [{ codprod, qtd }], itensRemovidos: [codprod], usuario }
 *
 * Regras:
 * - Só vendas com status 'N' (não faturada)
 * - Quantidade só pode diminuir (nunca aumentar)
 * - Quantidade zero não é permitida
 * - Itens podem ser removidos
 * - Item em promoção não fica abaixo da quantidade mínima dela; o que sai volta para o saldo da promoção
 * - Recalcula total da venda + impostos
 * - Registra auditoria em dbanalise_liberacao + dbanalise_liberacao_itens
 */

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'PATCH') {
    return res.status(405).json({ error: 'Método não permitido' });
  }

  const { codvenda, itens, itensRemovidos } = req.body;
  // Segurança: editar venda finalizada exige a função EVF; o usuário gravado é o da sessão.
  const usuario = getUserFromRequest(req)?.login_user_login?.trim() || '';
  if (!usuario) return res.status(401).json({ error: 'Usuário não identificado.' });
  if (!(await usuarioPossuiFuncao(req, 'EVF'))) {
    return res.status(403).json({ error: 'Sem permissão para editar venda finalizada (função EVF).' });
  }

  if (!codvenda) {
    return res.status(400).json({ error: 'codvenda é obrigatório' });
  }

  const pool = await getPgPoolFilial(req);
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 1. Verificar status da venda
    const vendaResult = await client.query(
      'SELECT status, codcli, total, localentregacliente FROM dbvenda WHERE codvenda = $1',
      [codvenda],
    );
    if (vendaResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Venda não encontrada' });
    }

    const { status, codcli, total: totalAnterior, localentregacliente: localEntrega } = vendaResult.rows[0];
    if (status === 'F') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Venda já faturada — não pode ser editada' });
    }
    if (status === 'C') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Venda cancelada — não pode ser editada' });
    }

    const user = usuario || 'SISTEMA';

    // 2. Criar registro de auditoria
    const analiseResult = await client.query(
      `INSERT INTO dbanalise_liberacao (codvenda, resultado, usuario)
       VALUES ($1, 'EDITADA', $2) RETURNING id`,
      [codvenda, user],
    );
    const idAnalise = analiseResult.rows[0].id;

    // Snapshot dos itens originais
    const itensOriginais = await client.query(
      'SELECT codprod, qtd, prunit, prcompra FROM dbitvenda WHERE codvenda = $1',
      [codvenda],
    );
    for (const item of itensOriginais.rows) {
      await client.query(
        `INSERT INTO dbanalise_liberacao_itens (id_analise, codprod, acao, valor_anterior)
         VALUES ($1, $2, 'ORIGINAL', $3)`,
        [idAnalise, item.codprod, `qtd:${item.qtd} pr:${Number(item.prunit).toFixed(2)}`],
      );
    }

    // 3. Processar alterações de quantidade
    let pecasLivres = 0; // peças já separadas que ficaram livres na expedição (modelo R)
    if (itens && Array.isArray(itens)) {
      for (const item of itens) {
        if (!item.codprod || !item.qtd) continue;

        const novaQtd = Number(item.qtd);
        if (novaQtd <= 0) continue; // Qtd zero não permitida

        // Buscar qtd original e arm_id
        const original = await client.query(
          `SELECT i.qtd, i.prunit, i.arm_id, i.ref, i.id_promocao_item,
                  GREATEST(COALESCE(pi.qtde_minima_item, 1), COALESCE(p.qtde_minima_ativacao, 1)) AS minimo_promo
             FROM dbitvenda i
             LEFT JOIN dbpromocao_item pi ON pi.id_promocao_item = i.id_promocao_item
             LEFT JOIN dbpromocao p ON p.id_promocao = pi.id_promocao
            WHERE i.codvenda = $1 AND i.codprod = $2`,
          [codvenda, item.codprod],
        );
        if (original.rows.length === 0) continue;

        const qtdOriginal = Number(original.rows[0].qtd);
        const prunit = Number(original.rows[0].prunit);
        const armId = original.rows[0].arm_id;

        // Só permite diminuir
        if (novaQtd >= qtdOriginal) continue;

        const idPromoItem = original.rows[0].id_promocao_item;
        const minimoPromo = Number(original.rows[0].minimo_promo) || 1;
        if (idPromoItem && novaQtd < minimoPromo) {
          await client.query('ROLLBACK');
          return res.status(409).json({
            error: `${original.rows[0].ref || item.codprod}: a promoção vale a partir de ${minimoPromo} un. Mantenha ${minimoPromo} ou retire o item.`,
          });
        }

        // Atualizar quantidade
        await client.query(
          'UPDATE dbitvenda SET qtd = $3 WHERE codvenda = $1 AND codprod = $2',
          [codvenda, item.codprod, novaQtd],
        );

        // Recalcular impostos via função PostgreSQL
        try {
          const { rows } = await client.query(
            `SELECT * FROM calcular_imposto_item($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
            [
              String(item.codprod).trim().padStart(6, '0'),
              clienteDoImposto(codcli, localEntrega),
              novaQtd,
              prunit,
              'SAIDA',
              'VENDA',
              'NOTA_FISCAL',
              '04',
              'N',
              0,
            ],
          );
          const r = rows[0];
          if (r) {
            const num = (v: any) => Number(v ?? 0);
            await client.query(
              `UPDATE dbitvenda SET
                aliquota_icms = $3, baseicms = $4, totalicms = $5,
                aliquota_ipi = $6, baseipi = $7, totalipi = $8,
                pis = $9, basepis = $10, valorpis = $11,
                cofins = $12, basecofins = $13, valorcofins = $14,
                totalsubst_trib = $15, basesubst_trib = $16,
                totalproduto = $17
               WHERE codvenda = $1 AND codprod = $2`,
              [
                codvenda, item.codprod,
                num(r.icms), num(r.baseicms), num(r.totalicms),
                num(r.ipi), num(r.baseipi), num(r.totalipi),
                num(r.pis), num(r.basepis), num(r.valorpis),
                num(r.cofins), num(r.basecofins), num(r.valorcofins),
                num(r.totalsubst_trib), num(r.basesubst_trib),
                num(r.totalproduto),
              ],
            );
          }
        } catch (taxErr: any) {
          console.error(`Erro ao recalcular impostos para ${item.codprod}:`, taxErr.message);
        }

        // Registrar auditoria
        await client.query(
          `INSERT INTO dbanalise_liberacao_itens (id_analise, codprod, acao, campo, valor_anterior, valor_novo)
           VALUES ($1, $2, 'ALTERAR', 'qtd', $3, $4)`,
          [idAnalise, item.codprod, String(qtdOriginal), String(novaQtd)],
        );

        // Estoque da diferença: libera a reserva ou, se já separada, a sobra fica livre na
        // expedição (modelo R); modelo antigo devolve à prateleira.
        const diff = qtdOriginal - novaQtd;
        if (diff > 0) {
          pecasLivres += await reduzirEstoqueItemVenda(client, codvenda, { codprod: item.codprod, qtd: diff, arm_id: armId });
          await devolverPromocaoDoItem(client, idPromoItem, diff);
        }
      }
    }

    // 4. Processar remoções
    if (itensRemovidos && Array.isArray(itensRemovidos)) {
      for (const codprod of itensRemovidos) {
        // Buscar dados antes de deletar
        const itemRef = await client.query(
          'SELECT qtd, prunit, arm_id, id_promocao_item FROM dbitvenda WHERE codvenda = $1 AND codprod = $2',
          [codvenda, codprod],
        );
        if (itemRef.rows.length === 0) continue;

        const qtdDel = Number(itemRef.rows[0].qtd);
        const prDel = Number(itemRef.rows[0].prunit);
        const armIdDel = itemRef.rows[0].arm_id;

        // Deletar item
        await client.query(
          'DELETE FROM dbitvenda WHERE codvenda = $1 AND codprod = $2',
          [codvenda, codprod],
        );

        // Estoque do item removido (mesma regra da redução)
        if (qtdDel > 0) {
          pecasLivres += await reduzirEstoqueItemVenda(client, codvenda, { codprod, qtd: qtdDel, arm_id: armIdDel });
          await devolverPromocaoDoItem(client, itemRef.rows[0].id_promocao_item, qtdDel);
        }

        // Registrar auditoria
        await client.query(
          `INSERT INTO dbanalise_liberacao_itens (id_analise, codprod, acao, valor_anterior)
           VALUES ($1, $2, 'REMOVER', $3)`,
          [idAnalise, codprod, `qtd:${qtdDel} pr:${prDel.toFixed(2)}`],
        );
      }
    }

    // 5. Recalcular total da venda
    const totalResult = await client.query(
      'SELECT COALESCE(SUM(qtd * prunit), 0) as total FROM dbitvenda WHERE codvenda = $1',
      [codvenda],
    );
    await client.query(
      'UPDATE dbvenda SET total = $2 WHERE codvenda = $1',
      [codvenda, totalResult.rows[0].total],
    );

    // 6. Atualizar débito do cliente (reduzir pela diferença)
    const novoTotal = Number(totalResult.rows[0].total);
    const diffDebito = Number(totalAnterior) - novoTotal;
    if (diffDebito > 0 && codcli) {
      await client.query(
        `UPDATE dbclien SET debito = GREATEST(COALESCE(debito, 0) - $1, 0) WHERE codcli = $2`,
        [diffDebito, codcli],
      );
    }

    // 7. Marcar conclusão da auditoria
    await client.query(
      `UPDATE dbanalise_liberacao
       SET resultado = 'EDITADA', dt_conclusao = NOW()
       WHERE id = $1`,
      [idAnalise],
    );

    // Reimprime com os dados atualizados (venda ainda bloqueada só entra na fila ao ser liberada)
    await enfileirarPrePedido(client, codvenda, usuario);

    await client.query('COMMIT');

    return res.status(200).json({
      ok: true,
      total: Number(totalResult.rows[0].total),
      idAnalise,
      pecasLivres,
      aviso: avisoPecasLivres(pecasLivres),
    });
  } catch (error: any) {
    await client.query('ROLLBACK');
    console.error('Erro ao editar venda finalizada:', error);
    return res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
}
