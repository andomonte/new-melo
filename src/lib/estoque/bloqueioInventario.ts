// src/lib/estoque/bloqueioInventario.ts
//
// Bloqueio para venda durante o inventário (aprovado em 18/12/2026).
//
//   - vale por produto + armazém: cad_armazem_produto.arp_bloqueado = 'S';
//   - só o inventário do web liga e desliga (est_inventario_item.bloqueado). dbprod.sit = 'R', do
//     inventário rotativo do Delphi, NÃO bloqueia aqui;
//   - as buscas de venda mostram o produto com disponível 0 e o aviso "Em inventário"; ao salvar, a
//     venda é recusada (reservarItemVenda). Venda já salva continua valendo;
//   - garantia, transferência entre armazéns e por referência também são recusadas, porque mudam a
//     prateleira durante a contagem.

/** PoolClient, Pool ou qualquer conexão com query. */
type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number | null }> };

/** "INVENTÁRIO" na mensagem: portal e venda externa reconhecem por ela (ehBloqueioInventario). */
export const mensagemBloqueio = (ref: string) => `PRODUTO BLOQUEADO PARA INVENTÁRIO - REF: ${ref}`;
export const ehBloqueioInventario = (msg: string) => /BLOQUEADO PARA INVENT/i.test(msg);

/** SQL: o produto está bloqueado em algum armazém (ou só no informado, ex.: '$2'). */
export const sqlBloqueadoInventario = (p: string, arm?: string) =>
  `EXISTS (SELECT 1 FROM cad_armazem_produto bq WHERE bq.arp_bloqueado = 'S' AND bq.arp_codprod = ${p}.codprod${
    arm ? ` AND bq.arp_arm_id = ${arm}` : ''})`;

/** SQL: peças disponíveis que estão bloqueadas (para descontar do disponível do produto). */
export const sqlDisponivelBloqueado = (p: string) =>
  `COALESCE((SELECT SUM(bq.arp_disponivel) FROM cad_armazem_produto bq
              WHERE bq.arp_bloqueado = 'S' AND bq.arp_codprod = ${p}.codprod), 0)::float8`;

/** Recusa o movimento se algum produto estiver bloqueado no armazém. */
export async function conferirBloqueioInventario(db: Db, codprods: string[], armId: number | string): Promise<void> {
  if (!codprods.length) return;
  const { rows } = await db.query(
    `SELECT COALESCE(NULLIF(btrim(p.ref), ''), a.arp_codprod) AS ref
       FROM cad_armazem_produto a LEFT JOIN dbprod p ON p.codprod = a.arp_codprod
      WHERE a.arp_bloqueado = 'S' AND a.arp_codprod = ANY($1::text[]) AND a.arp_arm_id = $2
      ORDER BY 1`,
    [codprods, armId],
  );
  if (rows.length) throw new Error(mensagemBloqueio(rows.map((r) => r.ref).join(', ')));
}

/** Liga ou desliga o bloqueio dos itens em aberto informados. Devolve quantos mudaram. */
export async function definirBloqueio(db: Db, itemIds: Array<string | number>, bloquear: boolean): Promise<number> {
  if (!itemIds.length) return 0;
  const { rowCount } = await db.query(
    `WITH mud AS (
       UPDATE est_inventario_item
          SET bloqueado = $2, bloqueado_em = CASE WHEN $2 THEN now() END
        WHERE id = ANY($1::bigint[]) AND bloqueado <> $2
          AND (NOT $2 OR situacao IN ('PENDENTE', 'CONTANDO'))
        RETURNING codprod, arm_id)
     UPDATE cad_armazem_produto a SET arp_bloqueado = CASE WHEN $2 THEN 'S' ELSE 'N' END
       FROM mud WHERE a.arp_codprod = mud.codprod AND a.arp_arm_id = mud.arm_id`,
    [itemIds, bloquear],
  );
  return rowCount ?? 0;
}
