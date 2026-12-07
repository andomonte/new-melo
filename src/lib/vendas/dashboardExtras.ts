// Blocos extras do Dashboard de Vendas (usados por /api/vendas/dashboard/resumo).
// Todos recebem a mesma "base" de itens de venda do resumo: $1 = início (data, inclusive),
// $2 = fim (data, exclusivo) e, quando há vendedor, $3 = codvend (vendedor do item).
// Datas sempre no fuso de Manaus.
import type { Pool } from 'pg';

type Exec = Pick<Pool, 'query'>;
const n = (v: unknown) => Number(v) || 0;
const TZ = `'America/Manaus'`;
/** Converte um parâmetro de data ('YYYY-MM-DD') no instante de meia-noite em Manaus. */
const ts = (i: number) => `($${i}::date::timestamp AT TIME ZONE ${TZ})`;

export interface CtxExtras {
  pool: Exec;
  base: string;
  codvend: string | null;
  ini: string;
  fim: string; // exclusivo
  hoje: string;
  verMargem: boolean;
}

const addDias = (d: string, k: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + k * 86400000).toISOString().slice(0, 10);
function addMeses(d: string, k: number): string {
  const [a, m] = d.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1 + k, 1)).toISOString().slice(0, 10);
}
const inicioMes = (d: string) => `${d.slice(0, 7)}-01`;

/** Parâmetros da base para um intervalo: [início, fim, codvend?]. */
function pb(ctx: CtxExtras, ini: string, fim: string): unknown[] {
  return [ini, fim, ...(ctx.codvend ? [ctx.codvend] : [])];
}

/** Margem bruta (%) sobre os itens que têm custo de compra registrado. */
export function margemPct(vendaComCusto: number, custo: number): number | null {
  return vendaComCusto > 0 ? ((vendaComCusto - custo) / vendaComCusto) * 100 : null;
}

// ---------------------------------------------------------------- ranking de vendedores
export async function rankingVendedores(ctx: CtxExtras) {
  if (ctx.codvend) return [];
  const r = await ctx.pool.query(
    `WITH b AS (${ctx.base})
     SELECT b.codvend, COALESCE(trim(ve.nome), b.codvend, 'SEM VENDEDOR') AS nome,
            SUM(b.valor) valor, COUNT(DISTINCT b.codvenda) vendas, COUNT(DISTINCT b.codcli) clientes,
            SUM(b.valor) FILTER (WHERE b.tem_custo) vc, SUM(b.custo) FILTER (WHERE b.tem_custo) custo
       FROM b LEFT JOIN dbvend ve ON ve.codvend = b.codvend
      GROUP BY 1, 2 ORDER BY SUM(b.valor) DESC LIMIT 15`,
    pb(ctx, ctx.ini, ctx.fim),
  );
  return r.rows.map((x) => ({
    codvend: x.codvend,
    nome: x.nome,
    valor: n(x.valor),
    vendas: n(x.vendas),
    clientes: n(x.clientes),
    margem: ctx.verMargem ? margemPct(n(x.vc), n(x.custo)) : null,
  }));
}

// ---------------------------------------------------------------- vendas por marca / grupo
async function agrupado(ctx: CtxExtras, join: string, nome: string) {
  const r = await ctx.pool.query(
    `WITH b AS (${ctx.base})
     SELECT ${nome} AS nome, SUM(b.valor) valor,
            SUM(b.valor) FILTER (WHERE b.tem_custo) vc, SUM(b.custo) FILTER (WHERE b.tem_custo) custo
       FROM b LEFT JOIN dbprod pr ON pr.codprod = b.codprod ${join}
      GROUP BY 1 ORDER BY 2 DESC`,
    pb(ctx, ctx.ini, ctx.fim),
  );
  const linhas = r.rows.map((x) => ({ nome: x.nome, valor: n(x.valor), vc: n(x.vc), custo: n(x.custo) }));
  const top = linhas.slice(0, 10);
  const resto = linhas.slice(10);
  if (resto.length) {
    top.push({
      nome: `OUTROS (${resto.length})`,
      valor: resto.reduce((t, x) => t + x.valor, 0),
      vc: resto.reduce((t, x) => t + x.vc, 0),
      custo: resto.reduce((t, x) => t + x.custo, 0),
    });
  }
  return top.map((x) => ({
    nome: x.nome,
    valor: x.valor,
    margem: ctx.verMargem ? margemPct(x.vc, x.custo) : null,
  }));
}
export const porMarca = (ctx: CtxExtras) =>
  agrupado(ctx, 'LEFT JOIN dbmarcas m ON m.codmarca = pr.codmarca', `COALESCE(trim(m.descr), 'SEM MARCA')`);
export const porGrupo = (ctx: CtxExtras) =>
  agrupado(ctx, 'LEFT JOIN dbgpprod g ON g.codgpp = pr.codgpp', `COALESCE(trim(g.descr), 'SEM GRUPO')`);

// ---------------------------------------------------------------- pedidos (situação)
const SITUACAO = `CASE WHEN COALESCE(v.cancel, 'N') = 'S' THEN 'cancelada'
                       WHEN v.status = 'F' THEN 'faturada'
                       WHEN v.status = 'B' OR v.bloqueada IN ('1', 'S') THEN 'bloqueada'
                       ELSE 'aberta' END`;

export async function pedidos(ctx: CtxExtras) {
  const params = pb(ctx, ctx.ini, ctx.fim);
  const fv = ctx.codvend ? 'AND i.codvend = $3' : '';
  // situação das vendas do período (inclui canceladas, que a base não traz)
  const sit = ctx.pool.query(
    `SELECT ${SITUACAO} AS situacao, COUNT(DISTINCT v.codvenda) qtd, SUM(i.qtd * i.prunit) valor
       FROM dbvenda v JOIN dbitvenda i ON i.codvenda = v.codvenda
      WHERE v.data >= ${ts(1)} AND v.data < ${ts(2)} ${fv}
      GROUP BY 1`,
    params,
  );
  // não faturadas dos últimos 90 dias, mais antigas primeiro (independe do período escolhido)
  const p90 = pb(ctx, addDias(ctx.hoje, -90), addDias(ctx.hoje, 1));
  const abertas = ctx.pool.query(
    `SELECT v.codvenda, trim(c.nome) cliente, to_char(v.data AT TIME ZONE ${TZ}, 'YYYY-MM-DD') dia,
            ${SITUACAO} AS situacao, SUM(i.qtd * i.prunit) valor,
            COUNT(*) OVER () total, SUM(SUM(i.qtd * i.prunit)) OVER () total_valor
       FROM dbvenda v JOIN dbitvenda i ON i.codvenda = v.codvenda
       LEFT JOIN dbclien c ON c.codcli = v.codcli
      WHERE v.data >= ${ts(1)} AND v.data < ${ts(2)} ${fv}
        AND COALESCE(v.cancel, 'N') <> 'S' AND COALESCE(v.status, '') <> 'F'
      GROUP BY v.codvenda, c.nome, v.data, v.status, v.bloqueada, v.cancel
      ORDER BY v.data LIMIT 8`,
    p90,
  );
  const [rs, ra] = await Promise.all([sit, abertas]);
  const porSit: Record<string, { qtd: number; valor: number }> = {};
  for (const x of rs.rows) porSit[x.situacao] = { qtd: n(x.qtd), valor: n(x.valor) };
  const z = { qtd: 0, valor: 0 };
  return {
    faturada: porSit.faturada ?? z,
    aberta: porSit.aberta ?? z,
    bloqueada: porSit.bloqueada ?? z,
    cancelada: porSit.cancelada ?? z,
    naoFaturadas90: {
      total: n(ra.rows[0]?.total),
      valor: n(ra.rows[0]?.total_valor),
      maisAntigas: ra.rows.map((x) => ({
        codvenda: x.codvenda,
        cliente: x.cliente,
        dia: x.dia,
        situacao: x.situacao,
        valor: n(x.valor),
      })),
    },
  };
}

// ---------------------------------------------------------------- clientes sem compra
/**
 * Clientes que compraram (do vendedor, se houver) nos últimos 12 meses e cuja última compra na
 * empresa (com qualquer vendedor) foi há mais de `dias` dias. Ordenados pelo valor comprado em 12 meses.
 */
export async function clientesSemCompra(ctx: CtxExtras, dias = 60) {
  const params = pb(ctx, addDias(ctx.hoje, -365), addDias(ctx.hoje, 1));
  const iLim = params.push(addDias(ctx.hoje, -dias));
  const r = await ctx.pool.query(
    `WITH b AS (${ctx.base}),
     h AS (SELECT codcli, SUM(valor) v12, COUNT(DISTINCT codvenda) vendas FROM b GROUP BY codcli),
     u AS (SELECT h.*, (SELECT MAX(v.data) FROM dbvenda v
                         WHERE v.codcli = h.codcli AND COALESCE(v.cancel, 'N') <> 'S') ult
             FROM h)
     SELECT u.codcli, trim(c.nome) nome, u.v12, u.vendas,
            to_char(u.ult AT TIME ZONE ${TZ}, 'YYYY-MM-DD') ultima,
            COUNT(*) OVER () total, SUM(u.v12) OVER () total_valor
       FROM u LEFT JOIN dbclien c ON c.codcli = u.codcli
      WHERE u.ult < ${ts(iLim)}
      ORDER BY u.v12 DESC LIMIT 15`,
    params,
  );
  const hojeMs = Date.parse(`${ctx.hoje}T00:00:00Z`);
  return {
    dias,
    total: n(r.rows[0]?.total),
    valor12m: n(r.rows[0]?.total_valor),
    clientes: r.rows.map((x) => ({
      codcli: x.codcli,
      nome: x.nome,
      valor12m: n(x.v12),
      vendas12m: n(x.vendas),
      ultima: x.ultima,
      diasSemComprar: Math.round((hojeMs - Date.parse(`${x.ultima}T00:00:00Z`)) / 86400000),
    })),
  };
}

// ---------------------------------------------------------------- positivação
/**
 * Com vendedor: carteira = clientes com dbclien.codvend do vendedor.
 * Sem vendedor (todos): clientes ativos = compraram nos últimos 12 meses.
 * Positivado = comprou na empresa no mês (qualquer vendedor).
 */
export async function positivacao(ctx: CtxExtras) {
  const iniMes = inicioMes(ctx.hoje);
  const iniAnt = addMeses(iniMes, -1);
  const amanha = addDias(ctx.hoje, 1);
  let r;
  if (ctx.codvend) {
    r = await ctx.pool.query(
      `SELECT COUNT(*) total,
              COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM dbvenda v WHERE v.codcli = c.codcli
                 AND COALESCE(v.cancel, 'N') <> 'S' AND v.data >= ${ts(2)} AND v.data < ${ts(3)})) mes,
              COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM dbvenda v WHERE v.codcli = c.codcli
                 AND COALESCE(v.cancel, 'N') <> 'S' AND v.data >= ${ts(4)} AND v.data < ${ts(2)})) anterior
         FROM dbclien c WHERE c.codvend = $1`,
      [ctx.codvend, iniMes, amanha, iniAnt],
    );
  } else {
    r = await ctx.pool.query(
      `SELECT COUNT(*) total, COUNT(*) FILTER (WHERE m) mes, COUNT(*) FILTER (WHERE a) anterior
         FROM (SELECT v.codcli,
                      bool_or(v.data >= ${ts(2)}) m,
                      bool_or(v.data >= ${ts(3)} AND v.data < ${ts(2)}) a
                 FROM dbvenda v
                WHERE COALESCE(v.cancel, 'N') <> 'S' AND v.data >= ${ts(1)} AND v.data < ${ts(4)}
                GROUP BY v.codcli) x`,
      [addDias(ctx.hoje, -365), iniMes, iniAnt, amanha],
    );
  }
  const x = r.rows[0];
  return {
    base: ctx.codvend ? ('carteira' as const) : ('ativos' as const),
    total: n(x.total),
    mes: n(x.mes),
    anterior: n(x.anterior),
  };
}

// ---------------------------------------------------------------- meta x realizado
/** Meta do mês atual e do anterior (soma das metas cadastradas; realizado só dos vendedores com meta). */
export async function metas(ctx: CtxExtras) {
  const iniMes = inicioMes(ctx.hoje);
  const iniAnt = addMeses(iniMes, -1);
  const params: unknown[] = [iniMes, iniAnt];
  const fv = ctx.codvend ? `AND m.codvend = $${params.push(ctx.codvend)}` : '';
  const r = await ctx.pool.query(
    `SELECT m.codvend, COALESCE(trim(ve.nome), m.codvend) nome, to_char(m.mes, 'YYYY-MM-DD') mes, m.valor meta,
            (SELECT COALESCE(SUM(i.qtd * i.prunit), 0)
               FROM dbvenda v JOIN dbitvenda i ON i.codvenda = v.codvenda
              WHERE i.codvend = m.codvend AND COALESCE(v.cancel, 'N') <> 'S'
                AND v.data >= (m.mes::timestamp AT TIME ZONE ${TZ})
                AND v.data < ((m.mes + interval '1 month')::timestamp AT TIME ZONE ${TZ})) realizado
       FROM vnd_meta_vendedor m LEFT JOIN dbvend ve ON ve.codvend = m.codvend
      WHERE m.mes IN ($1::date, $2::date) ${fv}`,
    params,
  );
  const doMes = (mes: string) => {
    const l = r.rows.filter((x) => x.mes === mes);
    const meta = l.reduce((t, x) => t + n(x.meta), 0);
    const realizado = l.reduce((t, x) => t + n(x.realizado), 0);
    return {
      meta,
      realizado,
      pct: meta > 0 ? (realizado / meta) * 100 : null,
      porVendedor: l
        .map((x) => ({
          codvend: x.codvend,
          nome: x.nome,
          meta: n(x.meta),
          realizado: n(x.realizado),
          pct: n(x.meta) > 0 ? (n(x.realizado) / n(x.meta)) * 100 : null,
        }))
        .sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0)),
    };
  };
  const atual = doMes(iniMes);
  const diasMes = Number(addDias(addMeses(iniMes, 1), -1).slice(8, 10));
  const diasDecorridos = Number(ctx.hoje.slice(8, 10));
  return {
    mes: iniMes,
    atual: {
      ...atual,
      diasMes,
      diasDecorridos,
      // ritmo linear: o que foi vendido até hoje, estendido para o mês inteiro
      projecao: diasDecorridos ? (atual.realizado / diasDecorridos) * diasMes : 0,
    },
    anterior: doMes(iniAnt),
  };
}
