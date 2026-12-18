// Consultas do Dashboard de Compras (usadas por /api/compras/dashboard/resumo). Pool da filial.
//
// Definições:
//  - Compra = nota de entrada (dbent) de operação 0 (compra de fornecedor), não cancelada (status <> 'C').
//    Ficam fora transferências entre filiais (operação 10) e devoluções (2, 8) e outras operações.
//  - Comprador: da nota, dbent.codcomprador; do produto, o comprador do grupo (dbgpprod.codcomprador);
//    do pedido, cmp_requisicao.req_codcomprador.
//  - Estoque a custo = (prateleira dbprod.qtest + expedição) × dbprod.prcompra.
//  - Custo das vendas (CMV) = dbitvenda.qtd × dbitvenda.prcompra (custo gravado na venda), vendas não canceladas.
//  - Curva = dbprod.curva (a oficial, por grupo, a mesma do Delphi).
//  - Pedido em aberto = ordem de compra com status 'A'; pendente = quantidade pedida − atendida.
//  - Prazo de entrega = data da entrada − data da ordem de compra (dbitent.codreq = orc_id).
import type { Pool } from 'pg';
import { addDias, addMeses, baldes, inicioMes, rotulo } from '@/lib/dashboard/periodo';
import { joinSaldoVenda, sqlEstoqueEmpresa } from '@/lib/estoque/saldoVenda';

type Exec = Pick<Pool, 'query'>;
const n = (v: unknown) => Number(v) || 0;
const TZ = `'America/Manaus'`;

export interface CtxCompras {
  pool: Exec;
  hoje: string;
  ini: string;
  fim: string; // exclusivo
  antIni: string | null;
  antFim: string | null;
  comprador: string | null;
}

const COMPRA = `e.operacao = 0 AND COALESCE(e.status, '') <> 'C'`;

/** Filtro de comprador: devolve o trecho SQL e acrescenta o parâmetro. */
function fComprador(ctx: CtxCompras, params: unknown[], coluna: string): string {
  return ctx.comprador ? `AND ${coluna} = $${params.push(ctx.comprador)}` : '';
}
/** Filtro de comprador pelo grupo do produto (alias do produto informado). */
function fCompradorProduto(ctx: CtxCompras, params: unknown[], aliasProd: string): string {
  return ctx.comprador
    ? `AND EXISTS (SELECT 1 FROM dbgpprod g WHERE g.codgpp = ${aliasProd}.codgpp AND g.codcomprador = $${params.push(ctx.comprador)})`
    : '';
}

// ------------------------------------------------------------------ compras do período
export async function totaisCompras(ctx: CtxCompras) {
  const params: unknown[] = [ctx.ini, ctx.fim, ctx.antIni ?? ctx.ini, ctx.antFim ?? ctx.ini];
  const fc = fComprador(ctx, params, 'e.codcomprador');
  const r = await ctx.pool.query(
    `SELECT
       SUM(e.totalnf) FILTER (WHERE e.dtent >= $1::date AND e.dtent < $2::date) p_valor,
       COUNT(*) FILTER (WHERE e.dtent >= $1::date AND e.dtent < $2::date) p_notas,
       COUNT(DISTINCT e.cod_credor) FILTER (WHERE e.dtent >= $1::date AND e.dtent < $2::date) p_forn,
       SUM(e.totalnf) FILTER (WHERE e.dtent >= $3::date AND e.dtent < $4::date) a_valor,
       COUNT(*) FILTER (WHERE e.dtent >= $3::date AND e.dtent < $4::date) a_notas,
       COUNT(DISTINCT e.cod_credor) FILTER (WHERE e.dtent >= $3::date AND e.dtent < $4::date) a_forn
       FROM dbent e
      WHERE ${COMPRA} AND e.dtent >= LEAST($1::date, $3::date) AND e.dtent < GREATEST($2::date, $4::date) ${fc}`,
    params,
  );
  const x = r.rows[0];
  return {
    periodo: { valor: n(x.p_valor), notas: n(x.p_notas), fornecedores: n(x.p_forn) },
    anterior: ctx.antIni ? { valor: n(x.a_valor), notas: n(x.a_notas), fornecedores: n(x.a_forn) } : null,
  };
}

/** Compras × custo das vendas, mês a mês, nos últimos 12 meses. */
export async function serieComprasVendas(ctx: CtxCompras) {
  const ini = addMeses(inicioMes(ctx.hoje), -11);
  const fim = addMeses(inicioMes(ctx.hoje), 1);
  const pc: unknown[] = [ini, fim];
  const fc = fComprador(ctx, pc, 'e.codcomprador');
  const pv: unknown[] = [ini, fim];
  const fp = fCompradorProduto(ctx, pv, 'p');
  const [c, v] = await Promise.all([
    ctx.pool.query(
      `SELECT to_char(e.dtent, 'YYYY-MM') k, SUM(e.totalnf) v FROM dbent e
        WHERE ${COMPRA} AND e.dtent >= $1::date AND e.dtent < $2::date ${fc} GROUP BY 1`,
      pc,
    ),
    ctx.pool.query(
      `SELECT to_char(v.data AT TIME ZONE ${TZ}, 'YYYY-MM') k, SUM(i.qtd * COALESCE(i.prcompra, 0)) cmv,
              SUM(i.qtd * i.prunit) venda
         FROM dbvenda v JOIN dbitvenda i ON i.codvenda = v.codvenda
         ${ctx.comprador ? 'JOIN dbprod p ON p.codprod = i.codprod' : ''}
        WHERE COALESCE(v.cancel, 'N') <> 'S'
          AND v.data >= ($1::date::timestamp AT TIME ZONE ${TZ}) AND v.data < ($2::date::timestamp AT TIME ZONE ${TZ})
          ${fp}
        GROUP BY 1`,
      pv,
    ),
  ]);
  const mc = new Map(c.rows.map((r) => [r.k, n(r.v)]));
  const mv = new Map(v.rows.map((r) => [r.k, { cmv: n(r.cmv), venda: n(r.venda) }]));
  return baldes(ini, fim, 'month').map((k) => ({
    label: rotulo(k, 'month'),
    compras: mc.get(k.slice(0, 7)) ?? 0,
    cmv: mv.get(k.slice(0, 7))?.cmv ?? 0,
    vendas: mv.get(k.slice(0, 7))?.venda ?? 0,
  }));
}

export async function topFornecedores(ctx: CtxCompras) {
  const params: unknown[] = [ctx.ini, ctx.fim];
  const fc = fComprador(ctx, params, 'e.codcomprador');
  const r = await ctx.pool.query(
    `WITH e AS (
       SELECT e.codent, e.cod_credor, e.totalnf, e.dtent FROM dbent e
        WHERE ${COMPRA} AND e.dtent >= $1::date AND e.dtent < $2::date ${fc}
     ),
     prazo AS (
       SELECT x.cod_credor, percentile_cont(0.5) WITHIN GROUP (ORDER BY x.dias) mediana
         FROM (SELECT DISTINCT e.codent, e.cod_credor, (e.dtent::date - o.orc_data::date) dias
                 FROM e JOIN dbitent i ON i.codent = e.codent
                 JOIN cmp_ordem_compra o ON o.orc_id::text = i.codreq
                WHERE e.dtent::date >= o.orc_data::date) x
        GROUP BY 1
     )
     SELECT e.cod_credor, COALESCE(trim(c.nome), e.cod_credor) nome, SUM(e.totalnf) valor, COUNT(*) notas,
            MAX(e.dtent)::date::text ultima, MAX(pz.mediana) prazo
       FROM e LEFT JOIN dbcredor c ON c.cod_credor = e.cod_credor
       LEFT JOIN prazo pz ON pz.cod_credor = e.cod_credor
      GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 12`,
    params,
  );
  return r.rows.map((x) => ({
    codigo: x.cod_credor,
    nome: x.nome,
    valor: n(x.valor),
    notas: n(x.notas),
    ultima: x.ultima,
    prazoMediano: x.prazo == null ? null : Math.round(n(x.prazo)),
  }));
}

export async function porComprador(ctx: CtxCompras) {
  const r = await ctx.pool.query(
    `SELECT COALESCE(NULLIF(trim(e.codcomprador), ''), '-') cod, COALESCE(trim(c.nome), 'SEM COMPRADOR') nome,
            SUM(e.totalnf) valor, COUNT(*) notas, COUNT(DISTINCT e.cod_credor) fornecedores
       FROM dbent e LEFT JOIN dbcompradores c ON c.codcomprador = e.codcomprador
      WHERE ${COMPRA} AND e.dtent >= $1::date AND e.dtent < $2::date
      GROUP BY 1, 2 ORDER BY 3 DESC`,
    [ctx.ini, ctx.fim],
  );
  return r.rows.map((x) => ({
    codigo: x.cod,
    nome: x.nome,
    valor: n(x.valor),
    notas: n(x.notas),
    fornecedores: n(x.fornecedores),
  }));
}

/** Prazo de entrega (ordem de compra → entrada) das notas do período. */
export async function prazoEntrega(ctx: CtxCompras) {
  const params: unknown[] = [ctx.ini, ctx.fim];
  const fc = fComprador(ctx, params, 'e.codcomprador');
  const r = await ctx.pool.query(
    `SELECT COUNT(*) n, AVG(dias) media, percentile_cont(0.5) WITHIN GROUP (ORDER BY dias) mediana
       FROM (SELECT DISTINCT e.codent, o.orc_id, (e.dtent::date - o.orc_data::date) dias
               FROM dbent e JOIN dbitent i ON i.codent = e.codent
               JOIN cmp_ordem_compra o ON o.orc_id::text = i.codreq
              WHERE ${COMPRA} AND e.dtent >= $1::date AND e.dtent < $2::date ${fc}
                AND e.dtent::date >= o.orc_data::date) x`,
    params,
  );
  const x = r.rows[0];
  return { entregas: n(x.n), media: x.media == null ? null : n(x.media), mediana: x.mediana == null ? null : n(x.mediana) };
}

// ------------------------------------------------------------------ pedidos em aberto
export async function pedidosAbertos(ctx: CtxCompras) {
  const params: unknown[] = [ctx.hoje];
  const fc = fComprador(ctx, params, 'r.req_codcomprador');
  const r = await ctx.pool.query(
    `WITH oc AS (
       SELECT o.orc_id, o.orc_data::date data, COALESCE(o.orc_previsao_chegada, r.req_previsao_chegada::date) previsao,
              r.req_cod_credor credor,
              (SELECT SUM(GREATEST(COALESCE(it.itr_quantidade, 0) - COALESCE(it.itr_quantidade_atendida, 0), 0) * COALESCE(it.itr_pr_unitario, 0))
                 FROM cmp_it_requisicao it
                WHERE it.itr_req_id = o.orc_req_id AND it.itr_req_versao = o.orc_req_versao) pendente
         FROM cmp_ordem_compra o
         LEFT JOIN cmp_requisicao r ON r.req_id = o.orc_req_id AND r.req_versao = o.orc_req_versao
        WHERE o.orc_status = 'A' ${fc}
     )
     SELECT oc.*, trim(c.nome) fornecedor, ($1::date - oc.data) idade, ($1::date - oc.previsao) atraso
       FROM oc LEFT JOIN dbcredor c ON c.cod_credor = oc.credor
      WHERE COALESCE(oc.pendente, 0) > 0`,
    params,
  );
  const linhas = r.rows.map((x) => ({
    ordem: String(x.orc_id),
    fornecedor: x.fornecedor ?? x.credor,
    data: x.data instanceof Date ? x.data.toISOString().slice(0, 10) : String(x.data).slice(0, 10),
    previsao: x.previsao == null ? null : x.previsao instanceof Date ? x.previsao.toISOString().slice(0, 10) : String(x.previsao).slice(0, 10),
    idade: n(x.idade),
    atraso: x.atraso == null ? null : n(x.atraso),
    pendente: n(x.pendente),
  }));
  const faixa = (f: (l: (typeof linhas)[number]) => boolean) => {
    const l = linhas.filter(f);
    return { qtd: l.length, valor: l.reduce((t, x) => t + x.pendente, 0) };
  };
  return {
    total: faixa(() => true),
    noPrazo: faixa((l) => l.atraso != null && l.atraso <= 0),
    semPrevisao: faixa((l) => l.atraso == null),
    atrasados: faixa((l) => l.atraso != null && l.atraso > 0),
    porIdade: {
      ate30: faixa((l) => l.idade <= 30),
      de31a90: faixa((l) => l.idade > 30 && l.idade <= 90),
      mais90: faixa((l) => l.idade > 90),
    },
    // atrasados mais recentes primeiro: os de mais de 90 dias tendem a ser pedido esquecido aberto
    atrasadosLista: linhas
      .filter((l) => l.atraso != null && l.atraso > 0 && l.idade <= 90)
      .sort((a, b) => b.pendente - a.pendente)
      .slice(0, 10),
  };
}

// ------------------------------------------------------------------ estoque
/** Estoque a custo por curva, cobertura e giro (base: custo das vendas dos últimos 90 dias). */
export async function estoque(ctx: CtxCompras) {
  const pe: unknown[] = [];
  const fe = fCompradorProduto(ctx, pe, 'p');
  const pv: unknown[] = [addDias(ctx.hoje, -89), addDias(ctx.hoje, 1)];
  const fv = fCompradorProduto(ctx, pv, 'p');
  const [e, v] = await Promise.all([
    ctx.pool.query(
      `SELECT COALESCE(NULLIF(trim(p.curva), ''), '-') curva, COUNT(*) skus, SUM(${sqlEstoqueEmpresa('p')} * COALESCE(p.prcompra, 0)) valor
         FROM dbprod p ${joinSaldoVenda('p')}
        WHERE ${sqlEstoqueEmpresa('p')} > 0 ${fe} GROUP BY 1 ORDER BY 1`,
      pe,
    ),
    ctx.pool.query(
      `SELECT COALESCE(NULLIF(trim(p.curva), ''), '-') curva, SUM(i.qtd * COALESCE(i.prcompra, 0)) cmv
         FROM dbvenda v JOIN dbitvenda i ON i.codvenda = v.codvenda JOIN dbprod p ON p.codprod = i.codprod
        WHERE COALESCE(v.cancel, 'N') <> 'S'
          AND v.data >= ($1::date::timestamp AT TIME ZONE ${TZ}) AND v.data < ($2::date::timestamp AT TIME ZONE ${TZ})
          ${fv}
        GROUP BY 1`,
      pv,
    ),
  ]);
  const cmv = new Map(v.rows.map((r) => [r.curva, n(r.cmv)]));
  const cobertura = (valor: number, c90: number) => (c90 > 0 ? valor / (c90 / 90) : null);
  const porCurva = e.rows.map((r) => ({
    curva: r.curva,
    skus: n(r.skus),
    valor: n(r.valor),
    cmv90: cmv.get(r.curva) ?? 0,
    coberturaDias: cobertura(n(r.valor), cmv.get(r.curva) ?? 0),
  }));
  const valor = porCurva.reduce((t, x) => t + x.valor, 0);
  const cmv90 = [...cmv.values()].reduce((t, x) => t + x, 0);
  const cob = cobertura(valor, cmv90);
  return {
    valor,
    skus: porCurva.reduce((t, x) => t + x.skus, 0),
    cmv90,
    coberturaDias: cob,
    giroAno: cob ? 365 / cob : null,
    porCurva,
  };
}

/** Venda (qtd e valor) dos últimos 90 dias por produto: CTE reaproveitada. */
const VENDA90 = (iIni: number, iFim: number) => `
  v90 AS (
    SELECT i.codprod, SUM(i.qtd) qtd, SUM(i.qtd * i.prunit) valor
      FROM dbvenda v JOIN dbitvenda i ON i.codvenda = v.codvenda
     WHERE COALESCE(v.cancel, 'N') <> 'S'
       AND v.data >= ($${iIni}::date::timestamp AT TIME ZONE ${TZ}) AND v.data < ($${iFim}::date::timestamp AT TIME ZONE ${TZ})
     GROUP BY 1
  )`;
/** Quantidade pendente por produto em ordens de compra abertas. */
const PENDENTE = `
  pend AS (
    SELECT it.itr_codprod codprod, SUM(GREATEST(COALESCE(it.itr_quantidade, 0) - COALESCE(it.itr_quantidade_atendida, 0), 0)) qtd
      FROM cmp_it_requisicao it
      JOIN cmp_ordem_compra o ON o.orc_req_id = it.itr_req_id AND o.orc_req_versao = it.itr_req_versao
     WHERE o.orc_status = 'A'
     GROUP BY 1
  )`;

function mapProduto(x: any) {
  return {
    codprod: x.codprod,
    descricao: x.descr,
    ref: x.ref,
    marca: x.marca,
    curva: x.curva,
    estoque: n(x.qtest),
    minimo: n(x.qtestmin),
    maximo: n(x.qtestmax),
    venda90qtd: n(x.vqtd),
    venda90valor: n(x.vvalor),
    pendente: n(x.pend),
    ultimaCompra: x.dtcompra ?? null,
    custo: n(x.prcompra),
  };
}

/** Ruptura: produtos curva A/B que venderam nos últimos 90 dias e estão sem estoque. */
export async function ruptura(ctx: CtxCompras) {
  const params: unknown[] = [addDias(ctx.hoje, -89), addDias(ctx.hoje, 1)];
  const fp = fCompradorProduto(ctx, params, 'p');
  const r = await ctx.pool.query(
    `WITH ${VENDA90(1, 2)}, ${PENDENTE},
     base AS (
       SELECT p.codprod, trim(p.descr) descr, trim(p.ref) ref, trim(m.descr) marca, trim(p.curva) curva,
              COALESCE(p.qtest, 0) qtest, p.qtestmin, p.qtestmax, p.prcompra, to_char(p.dtcompra, 'YYYY-MM-DD') dtcompra,
              v90.qtd vqtd, v90.valor vvalor, COALESCE(pend.qtd, 0) pend
         FROM v90 JOIN dbprod p ON p.codprod = v90.codprod
         LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
         LEFT JOIN pend ON pend.codprod = p.codprod
        WHERE trim(p.curva) IN ('A', 'B') ${fp}
     )
     SELECT *, COUNT(*) FILTER (WHERE qtest <= 0) OVER () zerados, COUNT(*) OVER () ativos,
            SUM(vvalor) FILTER (WHERE qtest <= 0) OVER () venda_zerados,
            COUNT(*) FILTER (WHERE qtest <= 0 AND pend = 0) OVER () sem_pedido
       FROM base ORDER BY (qtest <= 0) DESC, vvalor DESC LIMIT 15`,
    params,
  );
  const x = r.rows[0];
  return {
    ativosAB: n(x?.ativos),
    zerados: n(x?.zerados),
    semPedido: n(x?.sem_pedido),
    venda90Zerados: n(x?.venda_zerados),
    lista: r.rows.filter((y) => n(y.qtest) <= 0).map(mapProduto),
  };
}

/**
 * Sugestão de compra: produtos (curva A, B ou C) abaixo do estoque mínimo, com venda nos últimos
 * 90 dias. Quantidade sugerida = (máximo ou 2× mínimo) − estoque − pendente em pedido aberto.
 */
export async function abaixoMinimo(ctx: CtxCompras) {
  const params: unknown[] = [addDias(ctx.hoje, -89), addDias(ctx.hoje, 1)];
  const fp = fCompradorProduto(ctx, params, 'p');
  const r = await ctx.pool.query(
    `WITH ${VENDA90(1, 2)}, ${PENDENTE},
     base AS (
       SELECT p.codprod, trim(p.descr) descr, trim(p.ref) ref, trim(m.descr) marca, trim(p.curva) curva,
              COALESCE(p.qtest, 0) qtest, p.qtestmin, p.qtestmax, p.prcompra, to_char(p.dtcompra, 'YYYY-MM-DD') dtcompra,
              v90.qtd vqtd, v90.valor vvalor, COALESCE(pend.qtd, 0) pend,
              GREATEST(CASE WHEN COALESCE(p.qtestmax, 0) > p.qtestmin THEN p.qtestmax ELSE 2 * p.qtestmin END
                       - COALESCE(p.qtest, 0) - COALESCE(pend.qtd, 0), 0) sugerido
         FROM v90 JOIN dbprod p ON p.codprod = v90.codprod
         LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
         LEFT JOIN pend ON pend.codprod = p.codprod
        WHERE trim(p.curva) IN ('A', 'B', 'C') AND p.qtestmin > 0 AND COALESCE(p.qtest, 0) < p.qtestmin ${fp}
     )
     SELECT *, COUNT(*) OVER () total, COUNT(*) FILTER (WHERE sugerido > 0) OVER () a_comprar,
            SUM(sugerido * COALESCE(prcompra, 0)) OVER () valor_sugerido
       FROM base WHERE sugerido > 0
      ORDER BY curva, vvalor DESC LIMIT 15`,
    params,
  );
  const x = r.rows[0];
  return {
    total: n(x?.total),
    aComprar: n(x?.a_comprar),
    valorSugerido: n(x?.valor_sugerido),
    lista: r.rows.map((y) => ({ ...mapProduto(y), sugerido: n(y.sugerido) })),
  };
}

/** Estoque parado: produtos com estoque e sem venda há mais de `dias` dias (dbprod.dtvenda). */
export async function estoqueParado(ctx: CtxCompras, dias = 180) {
  const params: unknown[] = [addDias(ctx.hoje, -dias)];
  const fp = fCompradorProduto(ctx, params, 'p');
  const r = await ctx.pool.query(
    `SELECT p.codprod, trim(p.descr) descr, trim(p.ref) ref, trim(m.descr) marca, trim(p.curva) curva,
            ${sqlEstoqueEmpresa('p')} AS qtest, p.prcompra, (${sqlEstoqueEmpresa('p')} * COALESCE(p.prcompra, 0)) valor,
            to_char(p.dtvenda, 'YYYY-MM-DD') dtvenda, to_char(p.dtcompra, 'YYYY-MM-DD') dtcompra,
            COUNT(*) OVER () total, SUM(${sqlEstoqueEmpresa('p')} * COALESCE(p.prcompra, 0)) OVER () valor_total
       FROM dbprod p ${joinSaldoVenda('p')}
       LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
      WHERE ${sqlEstoqueEmpresa('p')} > 0 AND (p.dtvenda IS NULL OR p.dtvenda < $1::date) ${fp}
      ORDER BY 8 DESC NULLS LAST LIMIT 10`,
    params,
  );
  const x = r.rows[0];
  return {
    dias,
    total: n(x?.total),
    valor: n(x?.valor_total),
    lista: r.rows.map((y) => ({
      codprod: y.codprod,
      descricao: y.descr,
      ref: y.ref,
      marca: y.marca,
      curva: y.curva,
      estoque: n(y.qtest),
      valor: n(y.valor),
      ultimaVenda: y.dtvenda,
      ultimaCompra: y.dtcompra,
    })),
  };
}

/**
 * Variação de custo nas compras do período: custo da entrada com impostos (dbitent.prcusto) × custo
 * anterior do produto (dbitent.prcompraant), que estão na mesma base (prunit é o preço sem impostos).
 * Média ponderada pelo valor e os itens que mais subiram (pelo impacto em R$).
 */
export async function variacaoCusto(ctx: CtxCompras) {
  const params: unknown[] = [ctx.ini, ctx.fim];
  const fc = fComprador(ctx, params, 'e.codcomprador');
  const r = await ctx.pool.query(
    `WITH it AS (
       SELECT i.codprod, i.quant, i.prcusto AS prunit, i.prcompraant, (i.prcusto - i.prcompraant) * i.quant impacto
         FROM dbent e JOIN dbitent i ON i.codent = e.codent
        WHERE ${COMPRA} AND e.dtent >= $1::date AND e.dtent < $2::date ${fc}
          AND i.prcusto > 0 AND i.prcompraant > 0 AND i.quant > 0
          AND i.prcusto / i.prcompraant BETWEEN 0.2 AND 5   -- descarta erro de unidade/digitação
     ),
     tot AS (SELECT SUM(prunit * quant) atual, SUM(prcompraant * quant) antes, COUNT(*) itens,
                    COUNT(*) FILTER (WHERE prunit > prcompraant * 1.001) subiram,
                    COUNT(*) FILTER (WHERE prunit < prcompraant * 0.999) cairam FROM it),
     prod AS (SELECT codprod, SUM(impacto) impacto, SUM(quant) quant,
                     SUM(prunit * quant) / SUM(quant) preco, SUM(prcompraant * quant) / SUM(quant) antes
                FROM it GROUP BY 1)
     SELECT (SELECT row_to_json(tot) FROM tot) tot,
            (SELECT json_agg(x) FROM (
               SELECT pr.codprod, trim(p.descr) descricao, trim(p.ref) ref, trim(m.descr) marca,
                      pr.antes, pr.preco, pr.quant, pr.impacto
                 FROM prod pr JOIN dbprod p ON p.codprod = pr.codprod
                 LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
                WHERE pr.impacto > 0
                ORDER BY pr.impacto DESC LIMIT 10) x) altas`,
    params,
  );
  const t = r.rows[0]?.tot ?? {};
  const altas = (r.rows[0]?.altas ?? []) as any[];
  return {
    itens: n(t.itens),
    subiram: n(t.subiram),
    cairam: n(t.cairam),
    variacaoPct: n(t.antes) > 0 ? ((n(t.atual) - n(t.antes)) / n(t.antes)) * 100 : null,
    impacto: n(t.atual) - n(t.antes),
    altas: altas.map((a) => ({
      codprod: a.codprod,
      descricao: a.descricao,
      ref: a.ref,
      marca: a.marca,
      antes: n(a.antes),
      agora: n(a.preco),
      pct: n(a.antes) > 0 ? ((n(a.preco) - n(a.antes)) / n(a.antes)) * 100 : null,
      quant: n(a.quant),
      impacto: n(a.impacto),
    })),
  };
}
