import type { PoolClient } from 'pg';

/**
 * Histórico de descontos de um VENDEDOR ou de um CLIENTE nos últimos meses, para a
 * análise de liberação.
 *
 * O item vendido não guarda o preço de tabela da época, então o desconto das vendas
 * antigas é ESTIMADO contra o preço ATUAL da tabela do cliente (dbformacaoprvenda).
 * Desde a etapa 2 do preço de venda, toda redução fica gravada com o preço de tabela
 * do momento em vda_preco_excecao ("registradas").
 */

export interface VendaComDesconto {
  codvenda: string;
  data: string | null;
  nome: string; // cliente (no histórico do vendedor) ou vendedor (no do cliente)
  total: number;
  desconto: number;
  percentual: number;
}

export interface HistoricoDescontos {
  vendas: number;
  vendas_com_desconto: number;
  percentual_vendas_com_desconto: number;
  desconto_total: number;
  desconto_medio: number; // % sobre o preço de tabela dos itens com desconto
  maior_desconto: number; // maior % de uma venda
  bloqueadas: number;
  liberadas: number;
  nao_autorizadas: number;
  reducoes_registradas: number;
  ultimas: VendaComDesconto[];
}

const vazio = (): HistoricoDescontos => ({
  vendas: 0, vendas_com_desconto: 0, percentual_vendas_com_desconto: 0, desconto_total: 0,
  desconto_medio: 0, maior_desconto: 0, bloqueadas: 0, liberadas: 0, nao_autorizadas: 0,
  reducoes_registradas: 0, ultimas: [],
});

const r2 = (n: any) => Math.round((Number(n) || 0) * 100) / 100;

export async function historicoDescontos(
  client: PoolClient,
  tipo: 'vendedor' | 'cliente',
  codigo: string,
  codvendaAtual: string,
  meses = 12,
): Promise<HistoricoDescontos> {
  const cod = String(codigo || '').trim();
  if (!cod) return vazio();

  // Vendas importadas do Oracle só têm o vendedor em dbvvend (dbvenda.codvend vazio).
  const filtro = tipo === 'vendedor'
    ? `(v.codvend = $1 OR v.codvenda IN (SELECT codvenda FROM dbvvend WHERE codvend = $1 AND COALESCE(operador,'N') = 'N'))`
    : `v.codcli = $1`;
  const nome = tipo === 'vendedor'
    ? `COALESCE(NULLIF(btrim(cl.nomefant),''), cl.nome, vs.codcli)`
    : `COALESCE((SELECT d.nome FROM dbvvend vv JOIN dbvend d ON d.codvend = vv.codvend
                  WHERE vv.codvenda = vs.codvenda AND COALESCE(vv.operador,'N') = 'N' LIMIT 1), vs.codvend, '')`;

  const sql = `
    WITH vs AS (
      SELECT v.codvenda, v.data, v.total, v.codcli, v.codvend, v.status FROM dbvenda v
       WHERE ${filtro} AND v.codvenda <> $2
         AND COALESCE(v.status,'') <> 'C' AND COALESCE(v.cancel,'N') <> 'S'
         AND v.data >= now() - make_interval(months => $3::int)),
    it AS (
      SELECT vs.codvenda, i.qtd::float AS qtd, i.prunit::float AS prunit, f."PRECOVENDA"::float AS tab
        FROM vs JOIN dbitvenda i ON i.codvenda = vs.codvenda
        JOIN dbclien c ON c.codcli = vs.codcli
        LEFT JOIN dbformacaoprvenda f ON f."CODPROD" = i.codprod AND f."PRECOVENDA" > 0
         AND f."TIPOPRECO" = CASE WHEN btrim(c.prvenda) ~ '^[0-9]+$' THEN btrim(c.prvenda)::int END),
    pv AS (
      SELECT codvenda,
             SUM(CASE WHEN tab > 0 AND prunit < tab * 0.995 THEN (tab - prunit) * qtd ELSE 0 END) AS desc_rs,
             SUM(CASE WHEN tab > 0 AND prunit < tab * 0.995 THEN tab * qtd ELSE 0 END) AS base_desc
        FROM it GROUP BY codvenda)
    SELECT vs.codvenda, vs.data, vs.total::float AS total, vs.status,
           COALESCE(pv.desc_rs,0) AS desc_rs, COALESCE(pv.base_desc,0) AS base_desc,
           ${nome} AS nome
      FROM vs LEFT JOIN pv ON pv.codvenda = vs.codvenda
      LEFT JOIN dbclien cl ON cl.codcli = vs.codcli
     ORDER BY vs.data DESC`;
  const r = await client.query(sql, [cod, codvendaAtual, meses]);

  const h = vazio();
  let descTotal = 0;
  let baseTotal = 0;
  for (const x of r.rows) {
    h.vendas++;
    const d = Number(x.desc_rs) || 0;
    const b = Number(x.base_desc) || 0;
    if (x.status === 'B') h.bloqueadas++;
    if (d <= 0) continue;
    h.vendas_com_desconto++;
    descTotal += d;
    baseTotal += b;
    const pct = b > 0 ? (d / b) * 100 : 0;
    if (pct > h.maior_desconto) h.maior_desconto = pct;
    if (h.ultimas.length < 10) {
      h.ultimas.push({
        codvenda: x.codvenda,
        data: x.data ? new Date(x.data).toISOString() : null,
        nome: String(x.nome ?? '').trim(),
        total: r2(x.total),
        desconto: r2(d),
        percentual: r2(pct),
      });
    }
  }
  h.desconto_total = r2(descTotal);
  h.desconto_medio = baseTotal > 0 ? r2((descTotal / baseTotal) * 100) : 0;
  h.maior_desconto = r2(h.maior_desconto);
  h.percentual_vendas_com_desconto = h.vendas > 0 ? r2((h.vendas_com_desconto / h.vendas) * 100) : 0;

  // Decisões de liberação no período (dbanalise_liberacao)
  const lib = await client.query(
    `SELECT a.resultado, count(DISTINCT a.codvenda)::int AS n
       FROM dbanalise_liberacao a JOIN dbvenda v ON v.codvenda = a.codvenda
      WHERE ${filtro} AND a.codvenda <> $2 AND a.resultado IN ('LIBERADA','NAO_AUTORIZADA')
        AND COALESCE(a.dt_conclusao, a.dt_inicio) >= now() - make_interval(months => $3::int)
      GROUP BY a.resultado`,
    [cod, codvendaAtual, meses],
  ).catch(() => ({ rows: [] as any[] }));
  for (const x of lib.rows) {
    if (x.resultado === 'LIBERADA') h.liberadas = Number(x.n) || 0;
    else h.nao_autorizadas = Number(x.n) || 0;
  }

  // Reduções gravadas com o preço de tabela do momento (desde a etapa 2)
  const ok = await client.query(`SELECT to_regclass('vda_preco_excecao') IS NOT NULL AS ok`);
  if (ok.rows[0]?.ok) {
    const e = await client.query(
      `SELECT count(DISTINCT e.codvenda)::int AS n
         FROM vda_preco_excecao e JOIN dbvenda v ON v.codvenda = e.codvenda
        WHERE ${filtro} AND e.codvenda <> $2 AND e.data >= now() - make_interval(months => $3::int)`,
      [cod, codvendaAtual, meses],
    );
    h.reducoes_registradas = Number(e.rows[0]?.n) || 0;
  }
  return h;
}
