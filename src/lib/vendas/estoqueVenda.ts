// src/lib/vendas/estoqueVenda.ts
//
// Estoque da venda — modelo do Delphi (decisão do usuário em 08/12/2026).
//
// No Oracle, VENDAS.SALVAR_VENDA confere o disponível (arp_qtest - arp_qtest_reservada) e já
// BAIXA o estoque ao salvar o pré-pedido: dbprod.qtest e cad_armazem_produto.arp_qtest.
// O faturamento (FATURAMENTOS) e o documento interno (DOCINTERNO) não mexem no estoque.
// Cancelar a venda (Canc_Venda) devolve as quantidades.
//
// arp_qtest_reservada NÃO é usada pela venda: no Oracle ela guarda a mercadoria de entrada
// ainda não confirmada (ARMAZEM.ABRIR_ENTRADA_ARMAZEM / CONFIRMAR_ESTOQUE_ARMAZEM).
//
// Quem chama é dono da transação.

import type { PoolClient } from 'pg';

type Db = Pick<PoolClient, 'query'>;

export interface ItemEstoqueVenda {
  codprod: string;
  arm_id: number | string | null;
  qtd: number | string;
  ref?: string | null;
}

/** Baixa o item ao salvar a venda. Falha se o armazém não tiver disponível. */
export async function baixarEstoqueVenda(db: Db, it: ItemEstoqueVenda): Promise<void> {
  const qtd = Number(it.qtd) || 0;
  if (qtd <= 0) return;
  const upd = await db.query(
    `UPDATE cad_armazem_produto
        SET arp_qtest = COALESCE(arp_qtest, 0) - $1
      WHERE arp_codprod = $2 AND arp_arm_id = $3
        AND COALESCE(arp_qtest, 0) - COALESCE(arp_qtest_reservada, 0) >= $1`,
    [qtd, it.codprod, it.arm_id],
  );
  if (upd.rowCount !== 1) {
    throw new Error(`ESTOQUE INSUFICIENTE - REF: ${it.ref ?? it.codprod} | ARMAZEM: ${it.arm_id}`);
  }
  await db.query(`UPDATE dbprod SET qtest = COALESCE(qtest, 0) - $1 WHERE codprod = $2`, [qtd, it.codprod]);
}

/** Devolve o item (cancelamento da venda, item removido ou quantidade reduzida). */
export async function devolverEstoqueVenda(db: Db, it: ItemEstoqueVenda): Promise<void> {
  const qtd = Number(it.qtd) || 0;
  if (qtd <= 0 || !it.codprod) return;
  if (it.arm_id != null && it.arm_id !== '') {
    await db.query(
      `UPDATE cad_armazem_produto SET arp_qtest = COALESCE(arp_qtest, 0) + $1
        WHERE arp_codprod = $2 AND arp_arm_id = $3`,
      [qtd, it.codprod, it.arm_id],
    );
  }
  await db.query(`UPDATE dbprod SET qtest = COALESCE(qtest, 0) + $1 WHERE codprod = $2`, [qtd, it.codprod]);
}

/** Devolve todos os itens de uma venda (cancelamento). */
export async function devolverEstoqueDaVenda(db: Db, codvenda: string): Promise<number> {
  const { rows } = await db.query(`SELECT codprod, qtd, arm_id FROM dbitvenda WHERE codvenda = $1`, [codvenda]);
  for (const it of rows) await devolverEstoqueVenda(db, it);
  return rows.length;
}
