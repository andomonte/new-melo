// GET /api/vendas/dashboard/resumo?range=ultimos_30_dias[&codvend=00065]
//
// Tudo do Dashboard de Vendas numa chamada, com o ESCOPO decidido no servidor:
//  - vendedor = quem vendeu o item (dbitvenda.codvend), ligado ao login por tb_user_perfil.codvend
//    da filial (mesmo vínculo da Central de Vendas);
//  - função VTDV (ou DBV, como na Central) → vê todos e pode escolher o vendedor (?codvend=);
//    sem ela → só os próprios números, o ?codvend= é ignorado;
//  - função VCOM → recebe a comissão (a própria; com VTDV, a do vendedor escolhido ou de todos);
//  - função VMRG → recebe a margem bruta (venda × custo de compra do item);
//  - função VMET → pode cadastrar metas (/api/vendas/dashboard/metas).
// Valores = itens das vendas não canceladas (qtd × preço), data no fuso de Manaus.
import type { NextApiRequest, NextApiResponse } from 'next';
import { parseCookies } from 'nookies';
import { getPgPool, getPgPoolFilial } from '@/lib/pg';
import { getUserFromRequest } from '@/lib/authHelper';
import { usuarioPossuiFuncao } from '@/lib/permissoes';
import { SQL_COMISSAO_ITENS } from '@/lib/comissao/calcularComissao';
import * as extras from '@/lib/vendas/dashboardExtras';

type Range = 'hoje' | 'ultima_semana' | 'ultimos_30_dias' | 'ultimo_trimestre' | 'ultimo_ano' | 'todo_periodo';

const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const DIA = 86400000;

/** Data "de hoje" em Manaus, como 'YYYY-MM-DD'. */
function hojeManaus(): string {
  return new Date(Date.now() - 4 * 3600000).toISOString().slice(0, 10);
}
const addDias = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DIA).toISOString().slice(0, 10);
function addMeses(d: string, n: number): string {
  const [a, m] = d.split('-').map(Number);
  const t = new Date(Date.UTC(a, m - 1 + n, 1));
  return t.toISOString().slice(0, 10);
}
const inicioMes = (d: string) => `${d.slice(0, 7)}-01`;

/** Período atual [ini, fim) e o anterior de mesmo tamanho; grão da série. */
function periodo(range: Range, hoje: string) {
  const amanha = addDias(hoje, 1);
  switch (range) {
    case 'hoje': return { ini: hoje, fim: amanha, antIni: addDias(hoje, -1), antFim: hoje, grao: 'day' as const };
    case 'ultima_semana': return { ini: addDias(hoje, -6), fim: amanha, antIni: addDias(hoje, -13), antFim: addDias(hoje, -6), grao: 'day' as const };
    case 'ultimo_trimestre': {
      const ini = addMeses(inicioMes(hoje), -2);
      return { ini, fim: amanha, antIni: addMeses(ini, -3), antFim: ini, grao: 'month' as const };
    }
    case 'ultimo_ano': {
      const ini = addMeses(inicioMes(hoje), -11);
      return { ini, fim: amanha, antIni: addMeses(ini, -12), antFim: ini, grao: 'month' as const };
    }
    case 'todo_periodo': return { ini: '1990-01-01', fim: amanha, antIni: null, antFim: null, grao: 'year' as const };
    default: return { ini: addDias(hoje, -29), fim: amanha, antIni: addDias(hoje, -59), antFim: addDias(hoje, -29), grao: 'day' as const };
  }
}

function rotulo(chave: string, grao: 'day' | 'month' | 'year'): string {
  if (grao === 'year') return chave.slice(0, 4);
  if (grao === 'month') return `${MESES[Number(chave.slice(5, 7)) - 1]}/${chave.slice(2, 4)}`;
  return `${chave.slice(8, 10)}/${chave.slice(5, 7)}`;
}

/** Baldes da série, do início ao fim do período (inclusive os vazios). */
function baldes(ini: string, fim: string, grao: 'day' | 'month'): string[] {
  const out: string[] = [];
  let d = grao === 'month' ? inicioMes(ini) : ini;
  while (d < fim) { out.push(d); d = grao === 'month' ? addMeses(d, 1) : addDias(d, 1); }
  return out;
}

const n = (v: unknown) => Number(v) || 0;

/**
 * Comissão do dashboard (só com VCOM). O cálculo de comissão (lib/comissao) é só de Manaus (db_manaus).
 * 12 meses até o mês atual; ranking dos vendedores no mês atual ou, se ele ainda não tem
 * faturamento, no último mês com comissão (só quando não há vendedor escolhido).
 */
async function comissaoDoDashboard(verComissao: boolean, filialNome: string, hoje: string, codvend: string | null) {
  const filialManaus = !filialNome || filialNome.trim().toUpperCase() === 'MANAUS';
  if (!verComissao || !filialManaus) return null;
  const ini12 = addMeses(inicioMes(hoje), -11);
  const fimMes = addMeses(inicioMes(hoje), 1);
  const pc: unknown[] = [ini12, fimMes];
  const fc = codvend ? `WHERE c.codvend = $${pc.push(codvend)}` : '';
  const db = getPgPool();
  const rankingDe = async (k: string) => (await db.query(
    `SELECT c.codvend, trim(ve.nome) nome, SUM(c.comissao) comissao, SUM(c.valor_base) base
       FROM (${SQL_COMISSAO_ITENS}) c LEFT JOIN db_manaus.dbvend ve ON ve.codvend = c.codvend
      GROUP BY 1, 2 HAVING SUM(c.comissao) > 0 ORDER BY 3 DESC LIMIT 10`,
    [k, addMeses(k, 1)],
  )).rows.map((r) => ({ codvend: r.codvend, nome: r.nome, comissao: n(r.comissao), base: n(r.base) }));
  const [meses, rankAtual] = await Promise.all([
    db.query(
      `SELECT to_char(c.data_fat, 'YYYY-MM') k, SUM(c.comissao) v, SUM(c.valor_base) base
         FROM (${SQL_COMISSAO_ITENS}) c ${fc} GROUP BY 1`,
      pc,
    ),
    codvend ? Promise.resolve([]) : rankingDe(inicioMes(hoje)),
  ]);
  const mm = new Map(meses.rows.map((r) => [r.k, r]));
  const chaves = baldes(ini12, fimMes, 'month');
  const porMes = chaves.map((k) => ({
    month: rotulo(k, 'month'),
    comissao: n(mm.get(k.slice(0, 7))?.v),
    base: n(mm.get(k.slice(0, 7))?.base),
  }));
  let ranking = rankAtual;
  let rankingMes = rotulo(inicioMes(hoje), 'month');
  if (!codvend && ranking.length === 0) {
    const ultimo = [...chaves].reverse().find((k) => n(mm.get(k.slice(0, 7))?.v) > 0);
    if (ultimo) {
      ranking = await rankingDe(ultimo);
      rankingMes = rotulo(ultimo, 'month');
    }
  }
  return {
    porMes,
    mesAtual: porMes[porMes.length - 1]?.comissao ?? 0,
    mesAnterior: porMes[porMes.length - 2]?.comissao ?? 0,
    ranking,
    rankingMes,
    observacao: 'Comissão sobre o faturado (itens das notas), como no relatório de Comissão de Vendedor.',
  };
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Método não permitido' });
  }
  const login = getUserFromRequest(req)?.login_user_login?.trim() || '';
  if (!login) return res.status(401).json({ error: 'Sessão expirada. Entre novamente.' });

  const range = (String(req.query.range || 'ultimos_30_dias') as Range);
  const filialNome = parseCookies({ req }).filial_melo || '';

  try {
    // ---------- escopo do usuário ----------
    const [verTodos, verDbv, verComissao, verMargem, podeMetas] = await Promise.all([
      usuarioPossuiFuncao(req, 'VTDV'), usuarioPossuiFuncao(req, 'DBV'), usuarioPossuiFuncao(req, 'VCOM'),
      usuarioPossuiFuncao(req, 'VMRG'), usuarioPossuiFuncao(req, 'VMET'),
    ]);
    const podeTodos = verTodos || verDbv;
    const meu = (await getPgPool().query(
      `SELECT NULLIF(trim(codvend), '') AS codvend FROM db_manaus.tb_user_perfil
        WHERE user_login_id = $1 AND upper(trim(nome_filial)) = upper(trim($2)) LIMIT 1`,
      [login, filialNome],
    )).rows[0]?.codvend ?? null;

    const pedido = String(req.query.codvend || '').trim();
    // sem "ver todos": sempre o próprio vendedor; com: o escolhido ou todos (null)
    const codvend: string | null = podeTodos ? (pedido && pedido !== 'todos' ? pedido : null) : meu;

    const pool = await getPgPoolFilial(req);
    const nomeVend = codvend
      ? (await pool.query(`SELECT trim(nome) nome FROM dbvend WHERE codvend = $1`, [codvend])).rows[0]?.nome ?? codvend
      : null;
    const escopo = {
      codvend, nome: nomeVend, verTodos: podeTodos, verComissao, verMargem, podeMetas,
      semVendedor: !podeTodos && !meu,
      vendedores: podeTodos
        ? (await pool.query(
            `SELECT codvend, trim(nome) nome FROM dbvend
              WHERE codvend IN (SELECT DISTINCT i.codvend FROM dbitvenda i JOIN dbvenda v ON v.codvenda = i.codvenda
                                 WHERE v.data >= now() - interval '12 months')
              ORDER BY trim(nome)`,
          )).rows
        : [],
    };
    if (escopo.semVendedor) {
      return res.status(200).json({ escopo, cards: null, serie: [], topProdutos: [], topClientes: [], comissao: null });
    }

    // ---------- vendas ----------
    const hoje = hojeManaus();
    const p = periodo(range, hoje);
    const iniAno = `${hoje.slice(0, 4)}-01-01`;
    const iniMesAnt = addMeses(inicioMes(hoje), -1);
    const menorIni = [p.ini, p.antIni ?? p.ini, iniAno, iniMesAnt].sort()[0];
    const params: unknown[] = [menorIni, p.fim];
    const filtroVend = codvend ? `AND i.codvend = $${params.push(codvend)}` : '';
    const base = `
      SELECT v.codvenda, v.codcli, i.codprod, i.codvend, i.qtd, (i.qtd * i.prunit) AS valor,
             (i.qtd * COALESCE(i.prcompra, 0)) AS custo, (COALESCE(i.prcompra, 0) > 0) AS tem_custo,
             (v.data AT TIME ZONE 'America/Manaus')::date AS dia
        FROM dbvenda v JOIN dbitvenda i ON i.codvenda = v.codvenda
       WHERE COALESCE(v.cancel, 'N') <> 'S'
         AND v.data >= ($1::date::timestamp AT TIME ZONE 'America/Manaus')
         AND v.data <  ($2::date::timestamp AT TIME ZONE 'America/Manaus')
         ${filtroVend}`;

    const iP = params.push(p.ini, p.fim);
    const iA = params.push(p.antIni ?? p.ini, p.antFim ?? p.ini);
    const iH = params.push(hoje, inicioMes(hoje), iniAno);
    const iMA = params.push(iniMesAnt);
    const qKpi = pool.query(
      `WITH b AS (${base})
       SELECT
         SUM(valor) FILTER (WHERE dia = $${iH - 2}::date) AS hoje,
         SUM(valor) FILTER (WHERE dia >= $${iH - 1}::date) AS mes,
         SUM(valor) FILTER (WHERE dia >= $${iH}::date) AS ano,
         SUM(valor) FILTER (WHERE dia >= $${iMA}::date AND dia < $${iH - 1}::date) AS mes_ant,
         SUM(valor) FILTER (WHERE tem_custo AND dia >= $${iP - 1}::date AND dia < $${iP}::date) AS p_vc,
         SUM(custo) FILTER (WHERE tem_custo AND dia >= $${iP - 1}::date AND dia < $${iP}::date) AS p_custo,
         SUM(valor) FILTER (WHERE tem_custo AND dia >= $${iA - 1}::date AND dia < $${iA}::date) AS a_vc,
         SUM(custo) FILTER (WHERE tem_custo AND dia >= $${iA - 1}::date AND dia < $${iA}::date) AS a_custo,
         SUM(valor) FILTER (WHERE dia >= $${iP - 1}::date AND dia < $${iP}::date) AS p_valor,
         COUNT(DISTINCT codvenda) FILTER (WHERE dia >= $${iP - 1}::date AND dia < $${iP}::date) AS p_vendas,
         COUNT(DISTINCT codcli) FILTER (WHERE dia >= $${iP - 1}::date AND dia < $${iP}::date) AS p_clientes,
         SUM(valor) FILTER (WHERE dia >= $${iA - 1}::date AND dia < $${iA}::date) AS a_valor,
         COUNT(DISTINCT codvenda) FILTER (WHERE dia >= $${iA - 1}::date AND dia < $${iA}::date) AS a_vendas,
         COUNT(DISTINCT codcli) FILTER (WHERE dia >= $${iA - 1}::date AND dia < $${iA}::date) AS a_clientes
       FROM b`,
      params,
    );

    // série, top produtos, top clientes e comissão rodam junto com os cards
    const grao = p.grao;
    const trunc = grao === 'day' ? 'dia' : `date_trunc('${grao}', dia)::date`;
    const qSerie = pool.query(
      `WITH b AS (${base}) SELECT to_char(${trunc}, 'YYYY-MM-DD') k, SUM(valor) v FROM b GROUP BY 1`,
      params.slice(0, codvend ? 3 : 2),
    );
    const pTop = [p.ini, p.fim, ...(codvend ? [codvend] : [])];
    const qProd = pool.query(
      `WITH b AS (${base})
       SELECT b.codprod, trim(pr.descr) AS "productName", pr.ref,
              SUM(b.qtd) AS "quantitySold", SUM(b.valor) AS "totalRevenue"
         FROM b LEFT JOIN dbprod pr ON pr.codprod = b.codprod
        GROUP BY b.codprod, pr.descr, pr.ref ORDER BY SUM(b.valor) DESC LIMIT 10`,
      pTop,
    );
    const qCli = pool.query(
      `WITH b AS (${base})
       SELECT b.codcli, trim(c.nome) AS "nomeCliente", SUM(b.valor) AS "totalVendas", COUNT(DISTINCT b.codvenda) AS "totalPedidos"
         FROM b LEFT JOIN dbclien c ON c.codcli = b.codcli
        GROUP BY b.codcli, c.nome ORDER BY SUM(b.valor) DESC LIMIT 10`,
      pTop,
    );
    const qComissao = comissaoDoDashboard(verComissao, filialNome, hoje, codvend);

    // blocos extras (lib/vendas/dashboardExtras): mesma base, período escolhido
    const ctx: extras.CtxExtras = { pool, base, codvend, ini: p.ini, fim: p.fim, hoje, verMargem };
    const qExtras = Promise.all([
      extras.rankingVendedores(ctx),
      extras.porMarca(ctx),
      extras.porGrupo(ctx),
      extras.pedidos(ctx),
      extras.clientesSemCompra(ctx),
      extras.positivacao(ctx),
      extras.metas(ctx),
    ]);

    const [rKpi, rSerie, rProd, rCli, comissao, ex] = await Promise.all([qKpi, qSerie, qProd, qCli, qComissao, qExtras]);
    const [rankingVendedores, porMarca, porGrupo, pedidos, semCompra, positivacao, metas] = ex;
    const kpi = rKpi.rows[0];
    const temAnterior = !!p.antIni;
    const ticket = (v: number, q: number) => (q ? v / q : 0);
    const cards = {
      hoje: n(kpi.hoje), mes: n(kpi.mes), mesAnterior: n(kpi.mes_ant), ano: n(kpi.ano),
      periodo: { valor: n(kpi.p_valor), vendas: n(kpi.p_vendas), clientes: n(kpi.p_clientes), ticket: ticket(n(kpi.p_valor), n(kpi.p_vendas)) },
      anterior: temAnterior
        ? { valor: n(kpi.a_valor), vendas: n(kpi.a_vendas), clientes: n(kpi.a_clientes), ticket: ticket(n(kpi.a_valor), n(kpi.a_vendas)) }
        : null,
      dataReferencia: hoje,
    };
    // margem bruta: só sobre itens com custo de compra registrado (dbitvenda.prcompra)
    const margem = verMargem
      ? {
          periodo: { venda: n(kpi.p_vc), custo: n(kpi.p_custo), pct: extras.margemPct(n(kpi.p_vc), n(kpi.p_custo)) },
          anterior: temAnterior
            ? { venda: n(kpi.a_vc), custo: n(kpi.a_custo), pct: extras.margemPct(n(kpi.a_vc), n(kpi.a_custo)) }
            : null,
          cobertura: n(kpi.p_valor) ? n(kpi.p_vc) / n(kpi.p_valor) : 0,
        }
      : null;

    // série: período atual e anterior alinhados balde a balde
    const linhas = rSerie.rows;
    const mapa = new Map(linhas.map((r) => [r.k, n(r.v)]));
    let serie: { label: string; totalVendas: number; totalVendasAnterior?: number }[];
    if (grao === 'year') {
      serie = [...mapa.entries()].sort().filter(([k]) => k >= p.ini).map(([k, v]) => ({ label: rotulo(k, 'year'), totalVendas: v }));
    } else {
      const atual = baldes(p.ini, p.fim, grao);
      const ant = baldes(p.antIni!, p.antFim!, grao);
      const desloc = ant.length - atual.length; // alinha pelo fim
      serie = atual.map((k, i) => ({
        label: rotulo(k, grao),
        totalVendas: mapa.get(k) ?? 0,
        totalVendasAnterior: mapa.get(ant[i + desloc] ?? '') ?? 0,
      }));
    }

    const topProdutos = rProd.rows.map((r) => ({ ...r, quantitySold: n(r.quantitySold), totalRevenue: n(r.totalRevenue) }));

    const topClientes = rCli.rows.map((r) => ({ ...r, totalVendas: n(r.totalVendas), totalPedidos: n(r.totalPedidos) }));

    return res.status(200).json({ escopo, periodo: { range, ini: p.ini, fim: addDias(p.fim, -1) }, cards, serie, topProdutos, topClientes, comissao,
      margem, rankingVendedores, porMarca, porGrupo, pedidos, semCompra, positivacao, metas,
    });
  } catch (e: any) {
    console.error('[dashboard vendas] erro:', e);
    return res.status(500).json({ error: 'Erro ao carregar o dashboard.', detalhes: e.message });
  }
}
