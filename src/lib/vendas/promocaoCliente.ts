import type { PoolClient } from 'pg';
import { foraDoLimite, maximoPromocao, type LimitePromocao } from '@/lib/vendas/limitePromocao';

/**
 * Promoção na venda: para quais clientes vale e quanto ainda pode sair.
 * Usado na Nova Venda, ao salvar a venda, na edição de venda e no Portal do Cliente.
 */

/**
 * Condição SQL do vínculo (dbpromocao.clientes_vinculados): sem vínculo vale para todos.
 * `alias` = dbpromocao; `param` = "$n" com o código do cliente ('' = só promoções sem vínculo).
 */
export const sqlPromocaoDoCliente = (alias: string, param: string) =>
  `(${alias}.clientes_vinculados IS NULL OR ${alias}.clientes_vinculados::text IN ('[]', 'null')
    OR ${alias}.clientes_vinculados @> jsonb_build_array(jsonb_build_object('cod', ${param}::text))
    OR ${alias}.clientes_vinculados @> jsonb_build_array(${param}::text))`;

/**
 * CTE "limite" (id_promocao_item, minimo, max_item, restante) das promoções vigentes.
 * "Qtd Tot" e "Qtd/Cli" valem para a promoção inteira (a tela Promoções marca "Esgotada" pela soma
 * dos itens); os do item, só para ele. Já desconta o vendido e o que o cliente comprou.
 */
export const cteLimitePromocao = (param: string) => `
  vigente AS (
    SELECT * FROM dbpromocao WHERE ativa = TRUE AND LOCALTIMESTAMP BETWEEN data_inicio AND data_fim
  ), comprado AS (
    SELECT it.id_promocao_item, SUM(it.qtd) AS q
      FROM dbvenda v JOIN dbitvenda it ON it.codvenda = v.codvenda
     WHERE v.codcli = ${param}::text AND it.id_promocao_item IS NOT NULL
       AND COALESCE(v.cancel, 'N') <> 'S' AND COALESCE(v.status, '') <> 'C'
       AND v.data >= (SELECT MIN(data_inicio)::date FROM vigente)
     GROUP BY 1
  ), uso AS (
    SELECT x.id_promocao, SUM(COALESCE(x.qtdvendido, 0)) AS total, SUM(COALESCE(c.q, 0)) AS cliente
      FROM dbpromocao_item x JOIN vigente g ON g.id_promocao = x.id_promocao
      LEFT JOIN comprado c ON c.id_promocao_item = x.id_promocao_item
     GROUP BY 1
  ), limite AS (
    SELECT i.id_promocao_item,
           GREATEST(COALESCE(i.qtde_minima_item, 1), COALESCE(p.qtde_minima_ativacao, 1), 1)::int AS minimo,
           LEAST(NULLIF(i.qtde_maxima_item, 0) - COALESCE(c.q, 0),
                 NULLIF(i.qtd_total_item, 0) - COALESCE(i.qtdvendido, 0))::int AS max_item,
           LEAST(NULLIF(p.qtde_maxima_por_cliente, 0) - u.cliente,
                 NULLIF(p.qtde_maxima_total, 0) - u.total)::int AS restante
      FROM dbpromocao_item i
      JOIN vigente p ON p.id_promocao = i.id_promocao
      JOIN uso u ON u.id_promocao = p.id_promocao
      LEFT JOIN comprado c ON c.id_promocao_item = i.id_promocao_item
  )`;

/** Linha da CTE "limite" → limites. */
export const lerLimite = (x: any): LimitePromocao => ({
  minimo: Number(x.minimo) || 1,
  maxItem: x.max_item === null ? null : Number(x.max_item),
  restante: x.restante === null ? null : Number(x.restante),
});

/** Sem saldo nem para a quantidade mínima: a promoção acabou para este cliente. */
export const promocaoEsgotada = (l: LimitePromocao) => {
  const m = maximoPromocao(l);
  return m !== null && m < l.minimo;
};

export interface ItemPromocaoVenda {
  codprod: string;
  ref?: string;
  qtd: number;
  qtdPromo?: number | null; // a Nova Venda antiga separa a parte promocional da linha
  idItem: number;
}

/**
 * Confere as promoções de uma venda antes de gravar: cliente vinculado, mínimo e limites.
 * Chamar DENTRO da transação: trava as promoções para duas vendas ao mesmo tempo não passarem
 * juntas do limite. Devolve a mensagem de erro ou null.
 */
export async function conferirPromocoesDaVenda(db: PoolClient, codcli: string, itens: ItemPromocaoVenda[]): Promise<string | null> {
  if (!itens.length) return null;
  const ids = itens.map((i) => i.idItem);
  const cli = String(codcli ?? '').trim();
  await db.query(
    `SELECT id_promocao FROM dbpromocao
      WHERE id_promocao IN (SELECT id_promocao FROM dbpromocao_item WHERE id_promocao_item = ANY($1::bigint[]))
      ORDER BY id_promocao FOR UPDATE`,
    [ids],
  );
  const r = await db.query(
    `WITH ${cteLimitePromocao('$2')}
     SELECT i.id_promocao_item, i.id_promocao, p.nome_promocao AS nome, ${sqlPromocaoDoCliente('p', '$2')} AS do_cliente,
            l.id_promocao_item IS NOT NULL AS vigente, l.minimo, l.max_item, l.restante
       FROM dbpromocao_item i JOIN dbpromocao p ON p.id_promocao = i.id_promocao
       LEFT JOIN limite l ON l.id_promocao_item = i.id_promocao_item
      WHERE i.id_promocao_item = ANY($1::bigint[])`,
    [ids, cli],
  );
  const promos = new Map<number, any>(r.rows.map((x: any) => [Number(x.id_promocao_item), x]));
  const usado = (i: ItemPromocaoVenda) => Number(i.qtdPromo) || Number(i.qtd) || 0;
  const erros: string[] = [];
  itens.forEach((it, n) => {
    const p = promos.get(it.idItem);
    if (!p) return;
    const item = String(it.ref || it.codprod).trim();
    if (!p.do_cliente) {
      erros.push(`${item}: a promoção ${p.nome} não vale para este cliente.`);
      return;
    }
    if (!p.vigente) return; // fora do prazo: a conferência de preço já trata
    const l = lerLimite(p);
    const outros = itens.reduce((a, o, m) => (m !== n && promos.get(o.idItem)?.id_promocao === p.id_promocao ? a + usado(o) : a), 0);
    const fora = Number(it.qtd) < l.minimo ? foraDoLimite(l, Number(it.qtd)) : foraDoLimite({ ...l, minimo: 0 }, usado(it), outros);
    if (fora) erros.push(`${item}: ${fora.texto.replace(/\.$/, '')}.`);
  });
  return erros.length ? `${erros.join('\n')}\nAjuste a quantidade ou desative a promoção do item.` : null;
}

/** Devolve quantidade à promoção (item reduzido ou retirado da venda). */
export async function devolverPromocaoDoItem(db: PoolClient, idItem: number | null | undefined, qtd: number) {
  if (!idItem || !(qtd > 0)) return;
  await db.query(
    `UPDATE dbpromocao_item SET qtdvendido = GREATEST(COALESCE(qtdvendido, 0) - $2, 0) WHERE id_promocao_item = $1`,
    [idItem, qtd],
  );
}

/** Venda cancelada ou recusada: devolve à promoção a quantidade que a venda tinha usado. */
export async function devolverPromocaoDaVenda(db: PoolClient, codvenda: string) {
  const r = await db.query(
    `SELECT id_promocao_item AS id, SUM(qtd) AS q FROM dbitvenda
      WHERE codvenda = $1 AND id_promocao_item IS NOT NULL GROUP BY 1 ORDER BY 1`,
    [codvenda],
  );
  for (const x of r.rows) await devolverPromocaoDoItem(db, Number(x.id), Number(x.q));
}
