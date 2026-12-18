// src/lib/estoque/saldoVenda.ts
//
// Pedaços de SQL para consultas no nível do PRODUTO (dbprod) que precisam considerar a venda no
// modelo reserva → separação → expedição (migration 141, lib/vendas/estoqueVenda.ts).
//
// dbprod.qtest é só a PRATELEIRA. A reserva das vendas, a expedição e as peças livres ficam em
// cad_armazem_produto; aqui elas são somadas por produto (só as linhas com movimento).
//
// Uso:  FROM dbprod pd ${joinSaldoVenda('pd')}   e então   ${sqlDisponivel('pd')}

/** LEFT JOIN do saldo das vendas por produto. Alias fixo: sv (reserva, livre, expedicao). */
export const joinSaldoVenda = (p: string) => `LEFT JOIN (
        SELECT arp_codprod, SUM(arp_qtest_reserva_venda) AS reserva, SUM(arp_qtest_livre) AS livre,
               SUM(arp_qtest_expedicao) AS expedicao
          FROM cad_armazem_produto
         WHERE arp_qtest_reserva_venda <> 0 OR arp_qtest_livre <> 0 OR arp_qtest_expedicao <> 0
         GROUP BY arp_codprod
      ) sv ON sv.arp_codprod = ${p}.codprod`;

/** Disponível para vender: prateleira − entrada não confirmada − reserva das vendas + livres (número no JSON). */
export const sqlDisponivel = (p: string) =>
  `(COALESCE(${p}.qtest, 0) - COALESCE(${p}.qtdreservada, 0) - COALESCE(sv.reserva, 0) + COALESCE(sv.livre, 0))::float8`;

/**
 * Saldo como se toda venda salva já tivesse saído (o que o qtest guardava antes da 141). É a
 * âncora dos relatórios que voltam no tempo descontando a venda na data em que foi feita.
 */
export const sqlSaldoAposVendas = (p: string) =>
  `(COALESCE(${p}.qtest, 0) - COALESCE(sv.reserva, 0) + COALESCE(sv.livre, 0))`;

/** Estoque da empresa: prateleira + expedição (a peça só deixa de ser da empresa na nota). */
export const sqlEstoqueEmpresa = (p: string) => `(COALESCE(${p}.qtest, 0) + COALESCE(sv.expedicao, 0))`;
