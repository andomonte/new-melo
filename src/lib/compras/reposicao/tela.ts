/**
 * Tela Compras › Reposição de Estoque (/compras/reposicao) — fase 2 do SAV 4223 no web.
 *
 * Lê a posição calculada (cmp_reposicao_posicao, ver posicao.ts) e monta o painel, as listas,
 * o detalhe do produto e a geração de requisições de compra (cmp_requisicao/cmp_it_requisicao).
 *
 * Escopo (como o Dashboard de Compras):
 *  - comprador = tb_user_perfil.codcomprador do login na filial; a tela abre nos grupos dele
 *    (dbgpprod.codcomprador), mas TODO comprador pode ver e comprar produto de qualquer grupo
 *    (decisão de 30/12/2026: compra cruzada só avisa; e-mail e "não comprou" seguem do dono do grupo);
 *  - função RPTD ("ver todos os compradores") → gera requisição em nome de outro comprador, vê a
 *    discrepância de todos e os anexos completos do e-mail;
 *  - função RPPA → altera parâmetros e recalcula a filial;
 *  - gerar requisição = ação nova-requisicao de Requisições de Compra.
 */
import type { NextApiRequest } from 'next';
import type { Pool, PoolClient } from 'pg';
import { parseCookies } from 'nookies';
import { getPgPool } from '@/lib/pg';
import { getUserFromRequest } from '@/lib/authHelper';
import { usuarioPossuiFuncao, usuarioPossuiTela } from '@/lib/permissoes';
import { podeAcao } from '@/lib/acessos/exigirAcao';
import { foraDaSugestao, justificativaValida, limparJustificativa } from './faixaSugestao';

export const TELA = '/compras/reposicao';
export const SITUACOES = ['Produto faltando', 'Reposição iminente', 'Comprar em breve', 'Produto sobrando'] as const;
export const SITUACOES_COMPRA = ['Produto faltando', 'Reposição iminente', 'Comprar em breve'];
export const BASE_INDICACAO: Record<string, string> = {
  'Produto faltando': 'REP FALTANDO',
  'Reposição iminente': 'REP IMINENTE',
  'Comprar em breve': 'REP BREVE',
};
/** A posição é calculada só para Manaus por enquanto (o SAV também). */
export const FILIAL_POSICAO = 'MANAUS';

// ───────────────────────────────────────────── escopo

export type Escopo = {
  login: string;
  verTodos: boolean;
  podeParametros: boolean;
  podeGerar: boolean;
  meuComprador: string | null;
  /** comprador do filtro: null = todos */
  comprador: string | null;
  semComprador: boolean;
};

/**
 * opcoes.livre = telas de consulta da reposição (painel, lista, perda, arquivos): qualquer comprador
 * escolhe o filtro — vazio = os grupos dele (todos, se o login não tem comprador), 'todos' ou um código.
 * Sem livre (discrepância, e-mail): sem RPTD fica preso ao próprio comprador, como antes.
 */
export async function escopo(req: NextApiRequest, pedido?: string, opcoes?: { livre?: boolean }): Promise<Escopo | null> {
  const login = getUserFromRequest(req)?.login_user_login?.trim() || '';
  if (!login) return null;
  if (!(await usuarioPossuiTela(req, TELA))) return null;
  const filialNome = parseCookies({ req }).filial_melo || '';
  const [verTodos, podeParametros, podeGerar, meu] = await Promise.all([
    usuarioPossuiFuncao(req, 'RPTD'),
    usuarioPossuiFuncao(req, 'RPPA'),
    podeAcao(req, '/compras/requisicoes-compra', 'nova-requisicao'),
    getPgPool()
      .query(
        `SELECT NULLIF(trim(codcomprador), '') AS c FROM db_manaus.tb_user_perfil
          WHERE user_login_id = $1 AND upper(trim(nome_filial)) = upper(trim($2)) LIMIT 1`,
        [login, filialNome],
      )
      .then((r) => (r.rows[0]?.c as string | undefined) ?? null),
  ]);
  const p = String(pedido || '').trim();
  if (opcoes?.livre) {
    const comprador = p === 'todos' ? null : p || meu || null;
    return { login, verTodos, podeParametros, podeGerar, meuComprador: meu, comprador, semComprador: false };
  }
  const comprador = verTodos ? (p && p !== 'todos' ? p : null) : meu;
  return { login, verTodos, podeParametros, podeGerar, meuComprador: meu, comprador, semComprador: !verTodos && !meu };
}

// ───────────────────────────────────────────── filtros

export type Filtro = { campo: string; tipo: string; valor: string };
export type FiltrosTela = {
  situacao?: string;
  /** situação do cartão escolhido: filtra só os quadros (segmento/marca/grupo), não os cartões */
  situacaoQuebras?: string;
  codseg?: string;
  codmarca?: string;
  codgpp?: string;
  busca?: string;
  /** esconde os produtos parados: sem estoque, pedido, venda nos 16 meses nem compra a fazer */
  soComAcao?: boolean;
  colunas?: Filtro[];
};

const CUSTO = `ROUND(COALESCE(p.prcompra, 0) * CASE WHEN p.dolar = 'S' THEN COALESCE(p.txdolarcompra, 1) ELSE 1 END, 2)`;
/** unidades da ação: o que comprar (faltando/iminente/breve) ou o que sobra (sobrando) */
const UNIDADES = `CASE WHEN rp.situacao = 'Produto sobrando' THEN rp.posicao - rp.necessidade
                       WHEN rp.situacao = 'Produto ok' THEN 0 ELSE rp.compra END`;
/**
 * Falta até a chegada de uma compra feita hoje (caso dos 300 fusíveis do HTML do 4223):
 * unidades que a demanda do prazo consome além do estoque físico e do que chega em 30 dias.
 * Dias em falta = essas unidades no ritmo médio do prazo; perda = unidades × preço de venda.
 */
const FALTA_UN = `GREATEST(0, COALESCE(rp.demanda_prazo, 0) - (GREATEST(rp.estoque, 0) + COALESCE(rp.chegando30, 0)))`;
const DIAS_FALTA = `(CASE WHEN rp.demanda_prazo > 0 AND rp.prazo > 0
    THEN LEAST(rp.prazo, CEIL((${FALTA_UN}) * rp.prazo / rp.demanda_prazo)) ELSE 0 END)`;
const PERDA_CHEGADA = `ROUND((${FALTA_UN}) * COALESCE(rp.preco, 0), 2)`;
const DE = `FROM db_manaus.cmp_reposicao_posicao rp
            JOIN db_manaus.dbprod p ON p.codprod = rp.codprod
            LEFT JOIN db_manaus.dbgpprod g ON g.codgpp = rp.codgpp
            LEFT JOIN db_manaus.dbmarcas ma ON ma.codmarca = rp.codmarca
            LEFT JOIN db_manaus.dbsegmento sg ON sg.codseg = rp.codseg`;

/** Colunas da grade que aceitam filtro/ordenação → expressão SQL. */
const COLUNAS: Record<string, { sql: string; tipo: 'texto' | 'numero' }> = {
  codprod: { sql: 'rp.codprod', tipo: 'texto' },
  ref: { sql: 'p.ref', tipo: 'texto' },
  descr: { sql: 'p.descr', tipo: 'texto' },
  marca: { sql: 'ma.descr', tipo: 'texto' },
  grupo: { sql: 'g.descr', tipo: 'texto' },
  segmento: { sql: 'sg.descricao', tipo: 'texto' },
  situacao: { sql: 'rp.situacao', tipo: 'texto' },
  estoque: { sql: 'rp.estoque', tipo: 'numero' },
  pendente: { sql: 'rp.pendente', tipo: 'numero' },
  prazo: { sql: 'rp.prazo', tipo: 'numero' },
  media3: { sql: 'rp.media3', tipo: 'numero' },
  media12: { sql: 'rp.media12', tipo: 'numero' },
  necessidade: { sql: 'rp.necessidade', tipo: 'numero' },
  posicao: { sql: 'rp.posicao', tipo: 'numero' },
  compra: { sql: 'rp.compra', tipo: 'numero' },
  unidades: { sql: `(${UNIDADES})`, tipo: 'numero' },
  espera: { sql: 'rp.espera', tipo: 'numero' },
  cobertura: { sql: 'rp.cobertura', tipo: 'numero' },
  dias_falta: { sql: DIAS_FALTA, tipo: 'numero' },
  perda_chegada: { sql: PERDA_CHEGADA, tipo: 'numero' },
  preco: { sql: 'rp.preco', tipo: 'numero' },
  custo: { sql: CUSTO, tipo: 'numero' },
  valor_venda: { sql: `((${UNIDADES}) * rp.preco)`, tipo: 'numero' },
  valor_custo: { sql: `((${UNIDADES}) * ${CUSTO})`, tipo: 'numero' },
  exposicao: { sql: 'rp.exposicao', tipo: 'numero' },
  metodo: { sql: 'rp.metodo', tipo: 'texto' },
};

/** Sem acento e em maiúsculas (unaccent pode não estar instalado). */
const sa = (x: string) =>
  `translate(upper(COALESCE((${x})::text, '')), 'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ', 'AAAAAEEEEIIIIOOOOOUUUUC')`;

function numeroBR(s: string): number | null {
  const t = String(s || '').replace(/[R$\s%]/g, '');
  if (!t) return null;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : null;
}

function condicaoColuna(f: Filtro, args: unknown[]): string | null {
  const c = COLUNAS[f.campo];
  if (!c) return null;
  const tipo = f.tipo || 'contém';
  if (tipo === 'nulo') return `${c.sql} IS NULL`;
  if (tipo === 'nao_nulo') return `${c.sql} IS NOT NULL`;
  const valor = String(f.valor ?? '').trim();
  if (!valor) return null;
  const ph = () => `$${args.length}`;
  if (c.tipo === 'numero') {
    const n = numeroBR(valor);
    if (n === null) return null;
    args.push(n);
    const op = { igual: '=', diferente: '<>', maior: '>', maior_igual: '>=', menor: '<', menor_igual: '<=' }[tipo] || '=';
    return `${c.sql} ${op} ${ph()}`;
  }
  const t = sa(c.sql);
  const v = valor.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  switch (tipo) {
    case 'começa': args.push(`${v}%`); return `${t} LIKE ${ph()}`;
    case 'termina': args.push(`%${v}`); return `${t} LIKE ${ph()}`;
    case 'igual': args.push(v); return `${t} = ${ph()}`;
    case 'diferente': args.push(v); return `${t} <> ${ph()}`;
    default: args.push(`%${v}%`); return `${t} LIKE ${ph()}`;
  }
}

/** WHERE comum ao painel e às listas. args[0] = filial. */
function onde(e: Escopo, f: FiltrosTela, args: unknown[], comSituacao = true): string {
  const w: string[] = [`rp.filial = $1`];
  if (e.comprador) {
    args.push(e.comprador);
    w.push(`g.codcomprador = $${args.length}`);
  }
  if (comSituacao && f.situacao) {
    args.push(f.situacao);
    w.push(`rp.situacao = $${args.length}`);
  }
  for (const k of ['codseg', 'codmarca', 'codgpp'] as const) {
    if (f[k]) {
      args.push(f[k]);
      w.push(`rp.${k} = $${args.length}`);
    }
  }
  if (f.soComAcao !== false) {
    // como o SAV (conferido com o e-mail de 20/12/2026): só produto com estoque, pedido, venda nos 16 meses
    // ou compra a fazer; os ~300 mil parados ficam no "mostrar todos"
    w.push(`(rp.estoque <> 0 OR rp.pendente > 0 OR rp.compra > 0 OR 0 < ANY (rp.vendas))`);
  }
  const b = String(f.busca || '').trim();
  if (b) {
    args.push(`%${b.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()}%`);
    const i = args.length;
    args.push(b);
    w.push(`(rp.codprod = $${i + 1} OR ${sa('p.ref')} LIKE $${i} OR ${sa('p.descr')} LIKE $${i})`);
  }
  for (const fc of f.colunas || []) {
    const c = condicaoColuna(fc, args);
    if (c) w.push(c);
  }
  return w.join(' AND ');
}

// ───────────────────────────────────────────── painel

export async function ultimaExecucao(pool: Pool) {
  const r = await pool.query(
    `SELECT id, instante, iniciado_em, finalizado_em, status, produtos, duracao_ms, usuario, mensagem
       FROM db_manaus.cmp_reposicao_execucao
      WHERE filial = $1 AND codprod IS NULL ORDER BY id DESC LIMIT 1`,
    [FILIAL_POSICAO],
  );
  return r.rows[0] ?? null;
}

export async function parametros(pool: Pool) {
  const r = await pool.query(`SELECT * FROM db_manaus.cmp_reposicao_parametro WHERE filial = $1`, [FILIAL_POSICAO]);
  return r.rows[0] ?? null;
}

export async function painel(pool: Pool, e: Escopo, f: FiltrosTela) {
  const args: unknown[] = [FILIAL_POSICAO];
  const w = onde(e, f, args, false);
  const porSituacao = pool.query(
    `SELECT rp.situacao, count(*)::int itens, COALESCE(sum(rp.estoque), 0)::bigint estoque,
            COALESCE(sum(${UNIDADES}), 0)::bigint unidades,
            COALESCE(sum((${UNIDADES}) * rp.preco), 0)::numeric(16,2) valor_venda,
            COALESCE(sum((${UNIDADES}) * ${CUSTO}), 0)::numeric(16,2) valor_custo,
            COALESCE(sum(rp.exposicao), 0)::numeric(16,2) exposicao
       ${DE} WHERE ${w} GROUP BY 1`,
    args,
  );
  // quebras: só das situações com ação (a selecionada, ou as quatro)
  const args2: unknown[] = [FILIAL_POSICAO];
  const fq = { ...f, situacao: f.situacao || f.situacaoQuebras };
  const w2 = onde(e, fq, args2, true) + (fq.situacao ? '' : ` AND rp.situacao <> 'Produto ok'`);
  const quebra = (cod: string, nome: string) =>
    pool.query(
      `SELECT ${cod} codigo, COALESCE(trim(${nome}), '(sem)') nome, count(*)::int itens,
              COALESCE(sum((${UNIDADES}) * rp.preco), 0)::numeric(16,2) valor_venda,
              COALESCE(sum((${UNIDADES}) * ${CUSTO}), 0)::numeric(16,2) valor_custo,
              count(*) FILTER (WHERE rp.situacao = 'Produto faltando')::int faltando,
              count(*) FILTER (WHERE rp.situacao = 'Produto sobrando')::int sobrando
         ${DE} WHERE ${w2} GROUP BY 1, 2 ORDER BY 4 DESC NULLS LAST LIMIT 12`,
      args2,
    );
  const [s, seg, mar, gru] = await Promise.all([
    porSituacao,
    quebra('rp.codseg', 'sg.descricao'),
    quebra('rp.codmarca', 'ma.descr'),
    quebra('rp.codgpp', 'g.descr'),
  ]);
  return { situacoes: s.rows, segmentos: seg.rows, marcas: mar.rows, grupos: gru.rows };
}

// ───────────────────────────────────────────── listas

export type Ordem = { col: string; dir: 'asc' | 'desc' } | null;

const CAMPOS_LISTA = `rp.codprod, trim(p.ref) ref, trim(p.descr) descr, trim(ma.descr) marca, trim(g.descr) grupo,
  trim(sg.descricao) segmento, rp.codgpp, rp.codmarca, rp.codseg, rp.situacao, rp.estoque, rp.pendente, rp.chegando30,
  rp.prazo, rp.media3, rp.media12, rp.necessidade, rp.posicao, rp.compra, rp.espera, rp.cobertura, rp.consumo_ciclo,
  rp.preco, ${CUSTO} custo, (${UNIDADES}) unidades, ((${UNIDADES}) * rp.preco)::numeric(16,2) valor_venda,
  ((${UNIDADES}) * ${CUSTO})::numeric(16,2) valor_custo, rp.impacto, rp.exposicao, rp.vendas, rp.metodo, rp.variacao,
  rp.internacional, rp.instante, COALESCE(NULLIF(p.multiplocompra, 0), NULLIF(p.multiplo, 0), 1) multiplo,
  upper(trim(COALESCE(p.inf, ''))) inf, COALESCE(p.excluido, 0) excluido, trim(p.unimed) unimed,
  ${DIAS_FALTA}::int dias_falta, (${FALTA_UN})::int falta_chegada, ${PERDA_CHEGADA}::numeric(16,2) perda_chegada,
  NULLIF(trim(g.codcomprador), '') grupo_comprador`;

export async function lista(
  pool: Pool,
  e: Escopo,
  f: FiltrosTela,
  pagina: number,
  porPagina: number,
  ordem: Ordem,
) {
  const args: unknown[] = [FILIAL_POSICAO];
  const w = onde(e, f, args, true);
  const col = ordem && COLUNAS[ordem.col] ? COLUNAS[ordem.col].sql : 'rp.exposicao';
  const dir = ordem ? (ordem.dir === 'asc' ? 'ASC' : 'DESC') : 'DESC';
  const lim = Math.min(Math.max(porPagina, 1), 500);
  const off = (Math.max(pagina, 1) - 1) * lim;
  const [total, linhas] = await Promise.all([
    pool.query(`SELECT count(*)::int n ${DE} WHERE ${w}`, args),
    pool.query(
      `SELECT ${CAMPOS_LISTA} ${DE} WHERE ${w}
        ORDER BY ${col} ${dir} NULLS LAST, rp.codprod LIMIT ${lim} OFFSET ${off}`,
      args,
    ),
  ]);
  const rows = await complementar(pool, linhas.rows);
  return { total: total.rows[0].n as number, rows };
}

/** Todas as linhas compráveis do filtro (para "marcar todos"), no formato curto. */
export async function selecao(pool: Pool, e: Escopo, f: FiltrosTela, limite = 3000) {
  const args: unknown[] = [FILIAL_POSICAO];
  const w = onde(e, f, args, true);
  const r = await pool.query(
    `SELECT ${CAMPOS_LISTA} ${DE} WHERE ${w} AND rp.situacao IN ('Produto faltando', 'Reposição iminente', 'Comprar em breve')
       AND rp.compra > 0 ORDER BY rp.exposicao DESC NULLS LAST, rp.codprod LIMIT ${limite + 1}`,
    args,
  );
  const limitado = r.rows.length > limite;
  const rows = await complementar(pool, r.rows.slice(0, limite), false);
  return { rows, limitado };
}

/**
 * Equivalentes (mesmo dbprod.codgpe, o grupo que a venda usa no F9): soma de estoque e venda dos
 * OUTROS produtos do grupo, quantos estão parados (estoque sem venda nos 3 meses) e o que mais vende.
 * Só informa: não entra no cálculo da reposição.
 */
async function equivalentesResumo(pool: Pool, cods: string[]) {
  const m = new Map<string, any>();
  if (!cods.length) return m;
  const r = await pool.query(
    `WITH alvo AS (SELECT codprod, codgpe FROM db_manaus.dbprod WHERE codprod = ANY($2) AND codgpe IS NOT NULL AND trim(codgpe) <> ''),
          eq AS (SELECT a.codprod alvo, o.codprod, trim(o.ref) ref, trim(ma.descr) marca,
                        GREATEST(COALESCE(rp.estoque, o.qtest, 0), 0) estoque, COALESCE(rp.media3, 0) media3
                   FROM alvo a
                   JOIN db_manaus.dbprod o ON o.codgpe = a.codgpe AND o.codprod <> a.codprod AND COALESCE(o.excluido, 0) <> 1
                   LEFT JOIN db_manaus.dbmarcas ma ON ma.codmarca = o.codmarca
                   LEFT JOIN db_manaus.cmp_reposicao_posicao rp ON rp.codprod = o.codprod AND rp.filial = $1)
     SELECT alvo codprod, count(*)::int n, sum(estoque)::int estoque, sum(media3)::int media3,
            count(*) FILTER (WHERE estoque > 0 AND media3 = 0)::int parados,
            COALESCE(sum(estoque) FILTER (WHERE estoque > 0 AND media3 = 0), 0)::int estoque_parado,
            (array_agg(COALESCE(ref, codprod) || COALESCE(' · ' || marca, '') ORDER BY media3 DESC, estoque DESC))[1] top,
            max(media3)::int top_media3
       FROM eq GROUP BY alvo`,
    [FILIAL_POSICAO, cods],
  );
  for (const x of r.rows) m.set(String(x.codprod).trim(), x);
  return m;
}

/** Lista dos equivalentes de um produto, para o detalhe. */
async function equivalentesDetalhe(pool: Pool, codprod: string) {
  const r = await pool.query(
    `SELECT o.codprod, trim(o.ref) ref, trim(o.descr) descr, trim(ma.descr) marca,
            GREATEST(COALESCE(rp.estoque, o.qtest, 0), 0)::int estoque, COALESCE(rp.pendente, 0)::int pendente,
            COALESCE(rp.media3, 0)::int media3, COALESCE(rp.media12, 0)::int media12, rp.cobertura, rp.preco,
            rp.situacao, upper(trim(COALESCE(o.inf, ''))) inf
       FROM db_manaus.dbprod a
       JOIN db_manaus.dbprod o ON o.codgpe = a.codgpe AND o.codprod <> a.codprod AND COALESCE(o.excluido, 0) <> 1
       LEFT JOIN db_manaus.dbmarcas ma ON ma.codmarca = o.codmarca
       LEFT JOIN db_manaus.cmp_reposicao_posicao rp ON rp.codprod = o.codprod AND rp.filial = $1
      WHERE a.codprod = $2 AND a.codgpe IS NOT NULL AND trim(a.codgpe) <> ''
      ORDER BY COALESCE(rp.media3, 0) DESC, estoque DESC
      LIMIT 50`,
    [FILIAL_POSICAO, codprod],
  );
  return r.rows;
}

/** Fornecedor sugerido, requisições/ordens em aberto, bloqueio, mensagem de ação e equivalentes. */
async function complementar(pool: Pool, rows: any[], comEquivalentes = true) {
  if (!rows.length) return rows;
  const cods = rows.map((r) => String(r.codprod).trim());
  const [forn, abertos, equiv] = await Promise.all([
    fornecedoresSugeridos(pool, cods),
    emAberto(pool, cods),
    comEquivalentes ? equivalentesResumo(pool, cods) : Promise.resolve(new Map<string, any>()),
  ]);
  return rows.map((r) => {
    const c = String(r.codprod).trim();
    const fs = forn.get(c);
    const bloqueio = motivoBloqueio(r);
    return {
      ...r,
      codprod: c,
      fornecedor: fs?.cod ?? null,
      fornecedor_nome: fs?.nome ?? null,
      fornecedor_origem: fs?.origem ?? null,
      em_aberto: abertos.get(c) ?? null,
      bloqueio,
      sugerido: quantidadeSugerida(Number(r.compra), Number(r.multiplo)),
      mensagem: mensagem(r),
      equiv: equiv.get(c) ?? null,
    };
  });
}

export function quantidadeSugerida(compra: number, multiplo: number) {
  if (!(compra > 0)) return 0;
  const m = multiplo > 1 ? Math.trunc(multiplo) : 1;
  return Math.ceil(compra / m) * m;
}

export function motivoBloqueio(r: { inf?: string | null; excluido?: number | null }): string | null {
  const inf = String(r.inf || '').trim().toUpperCase();
  if (Number(r.excluido || 0) !== 0) return 'Produto excluído do cadastro';
  if (inf === 'D') return 'Produto descontinuado (inf D)';
  if (inf === 'S') return 'Produto substituído (inf S)';
  if (inf === 'N') return 'Produto não comprável (inf N)';
  return null;
}

const fmtInt = (n: unknown) => Math.trunc(Number(n || 0)).toLocaleString('pt-BR');
const fmtMoeda = (n: unknown) =>
  Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

/** Mensagem de ação por produto (o "o que fazer" do SAV). */
export function mensagem(r: any): string {
  const E = Number(r.estoque), P = Number(r.pendente), H = Number(r.posicao), N = Number(r.necessidade);
  const Q = Number(r.compra), W = Number(r.espera), L = Number(r.prazo), V = Number(r.consumo_ciclo);
  const preco = Number(r.preco || 0);
  const pct = N > 0 ? Math.round((Math.abs(H - N) * 100) / N) : null;
  switch (r.situacao) {
    case 'Produto faltando': {
      const zerado = P <= 0 && H === 0;
      return `${zerado ? 'Estoque zerado e sem pedido. ' : ''}Solicitar ${fmtInt(N - H)} un` +
        (pct !== null ? ` (${pct}% abaixo do necessário` : ' (') +
        `${preco > 0 ? `, ${fmtMoeda(r.impacto)} em venda` : ''})` +
        (P > 0 ? `; já há ${fmtInt(P)} un em pedido` : '') +
        `. A compra cobre ${L} dias.`;
    }
    case 'Produto sobrando': {
      const sobra = H - N;
      const cancelar = Math.min(sobra, Math.max(0, P));
      const partes: string[] = [];
      if (cancelar > 0) partes.push(`cancelar ${fmtInt(cancelar)} un do pedido em aberto`);
      if (sobra - cancelar > 0) partes.push(`promover ${fmtInt(sobra - cancelar)} un`);
      return `Sobra de ${fmtInt(sobra)} un` + (pct !== null ? ` (${pct}% acima do necessário` : ' (sem venda prevista') +
        `${preco > 0 ? `, ${fmtMoeda(r.impacto)}` : ''}): ${partes.join(' e ') || 'rever o estoque'}.` +
        (P > 0 && preco === 0 ? ' Possível produto novo (sem venda, com pedido).' : '');
    }
    case 'Reposição iminente':
    case 'Comprar em breve':
      return `Comprar ${fmtInt(Q)} un ${W <= 0 ? 'agora' : `em ${W} dia${W === 1 ? '' : 's'}`}: ` +
        `consumo de ${fmtInt(V)} un no ciclo de ${L} dias${P > 0 ? `, menos ${fmtInt(P)} un já em pedido` : ''}` +
        ` (estoque ${fmtInt(E)}).`;
    default:
      return 'Nada a fazer.';
  }
}

// ───────────────────────────────────────────── fornecedor sugerido e em aberto

/** Fornecedor da última entrada do produto (dbent não cancelada); sem entrada, o da última requisição. */
export async function fornecedoresSugeridos(pool: Pool | PoolClient, cods: string[]) {
  const mapa = new Map<string, { cod: string; nome: string | null; origem: 'entrada' | 'requisição' }>();
  if (!cods.length) return mapa;
  const ent = await pool.query(
    `SELECT DISTINCT ON (i.codprod) i.codprod, trim(e.cod_credor) cod, trim(c.nome) nome
       FROM db_manaus.dbitent i
       JOIN db_manaus.dbent e ON e.codent = i.codent
       LEFT JOIN db_manaus.dbcredor c ON c.cod_credor = e.cod_credor
      WHERE i.codprod = ANY($1) AND COALESCE(e.status, '') <> 'C' AND NULLIF(trim(e.cod_credor), '') IS NOT NULL
      ORDER BY i.codprod, e.dtent DESC NULLS LAST, e.codent DESC`,
    [cods],
  );
  for (const r of ent.rows) mapa.set(String(r.codprod).trim(), { cod: r.cod, nome: r.nome, origem: 'entrada' });
  const faltam = cods.filter((c) => !mapa.has(c));
  if (faltam.length) {
    const req = await pool.query(
      `SELECT DISTINCT ON (it.itr_codprod) it.itr_codprod codprod, trim(r.req_cod_credor) cod, trim(c.nome) nome
         FROM db_manaus.cmp_it_requisicao it
         JOIN db_manaus.cmp_requisicao r ON r.req_id = it.itr_req_id AND r.req_versao = it.itr_req_versao
         LEFT JOIN db_manaus.dbcredor c ON c.cod_credor = r.req_cod_credor
        WHERE it.itr_codprod = ANY($1) AND r.req_status NOT IN ('C', 'R') AND NULLIF(trim(r.req_cod_credor), '') IS NOT NULL
        ORDER BY it.itr_codprod, r.req_data DESC NULLS LAST, r.req_id DESC`,
      [faltam],
    );
    for (const r of req.rows) mapa.set(String(r.codprod).trim(), { cod: r.cod, nome: r.nome, origem: 'requisição' });
  }
  return mapa;
}

/**
 * Pedido em aberto do produto: requisição ainda sem ordem (P, S, A, L) ou ordem aberta (A) com saldo.
 * Devolve o texto para o aviso, ex.: "REQ 12002010324 (P), OC 615 (aberta)".
 */
export async function emAberto(pool: Pool | PoolClient, cods: string[]) {
  const mapa = new Map<string, string>();
  if (!cods.length) return mapa;
  const r = await pool.query(
    `SELECT it.itr_codprod codprod,
            string_agg(DISTINCT CASE WHEN o.orc_id IS NOT NULL THEN 'OC ' || o.orc_id || ' (aberta)'
                                     ELSE 'REQ ' || r.req_id || ' (' || r.req_status || ')' END, ', ') txt
       FROM db_manaus.cmp_it_requisicao it
       JOIN db_manaus.cmp_requisicao r ON r.req_id = it.itr_req_id AND r.req_versao = it.itr_req_versao
       LEFT JOIN db_manaus.cmp_ordem_compra o ON o.orc_req_id = r.req_id AND o.orc_req_versao = r.req_versao
      WHERE it.itr_codprod = ANY($1)
        AND ((o.orc_id IS NULL AND r.req_status IN ('P', 'S', 'A', 'L'))
          OR (o.orc_status = 'A' AND COALESCE(it.itr_quantidade, 0) > COALESCE(it.itr_quantidade_atendida, 0)))
      GROUP BY 1`,
    [cods],
  );
  for (const x of r.rows) {
    const docs = String(x.txt).split(', ');
    mapa.set(String(x.codprod).trim(), docs.length > 3 ? `${docs.slice(0, 3).join(', ')} e mais ${docs.length - 3}` : x.txt);
  }
  return mapa;
}

// ───────────────────────────────────────────── detalhe do produto

export async function detalhe(pool: Pool, e: Escopo, codprod: string) {
  const args: unknown[] = [FILIAL_POSICAO, codprod];
  const r = await pool.query(
    `SELECT ${CAMPOS_LISTA}, rp.d30, rp.d60, rp.d90, rp.d120, rp.d150, rp.d180, rp.demanda_prazo, rp.execucao_id,
            rp.compra_valor, rp.consumo_valor, rp.vendas_valor, rp.perdas_valor, rp.param_origem, g.codcomprador, trim(cp.nome) comprador_nome
       ${DE} LEFT JOIN db_manaus.dbcompradores cp ON cp.codcomprador = g.codcomprador
      WHERE rp.filial = $1 AND rp.codprod = $2`,
    args,
  );
  if (!r.rows.length) return null;
  const row = r.rows[0];
  // Qualquer comprador abre o detalhe de qualquer produto (compra cruzada liberada em 30/12/2026).
  const [comp] = await complementar(pool, [row]);
  const pedidos = await pool.query(
    `SELECT 'OC' tipo, o.orc_id doc, r.req_id, trim(r.req_cod_credor) credor, trim(c.nome) fornecedor,
            to_char(o.orc_data, 'YYYY-MM-DD') data,
            to_char(COALESCE(o.orc_previsao_chegada::timestamp, r.req_previsao_chegada), 'YYYY-MM-DD') prevista,
            it.itr_quantidade::float pedida, COALESCE(it.itr_quantidade_atendida, 0)::float entregue,
            (it.itr_quantidade - COALESCE(it.itr_quantidade_atendida, 0))::float saldo, 'aberta' status
       FROM db_manaus.cmp_ordem_compra o
       JOIN db_manaus.cmp_it_requisicao it ON it.itr_req_id = o.orc_req_id AND it.itr_req_versao = o.orc_req_versao
       LEFT JOIN db_manaus.cmp_requisicao r ON r.req_id = o.orc_req_id AND r.req_versao = o.orc_req_versao
       LEFT JOIN db_manaus.dbcredor c ON c.cod_credor = r.req_cod_credor
      WHERE o.orc_status = 'A' AND it.itr_codprod = $1
     UNION ALL
     SELECT 'REQ', NULL, r.req_id, trim(r.req_cod_credor), trim(c.nome), to_char(r.req_data, 'YYYY-MM-DD'),
            to_char(r.req_previsao_chegada, 'YYYY-MM-DD'), it.itr_quantidade::float, 0, it.itr_quantidade::float, r.req_status
       FROM db_manaus.cmp_requisicao r
       JOIN db_manaus.cmp_it_requisicao it ON it.itr_req_id = r.req_id AND it.itr_req_versao = r.req_versao
       LEFT JOIN db_manaus.dbcredor c ON c.cod_credor = r.req_cod_credor
      WHERE it.itr_codprod = $1 AND r.req_status IN ('P', 'S', 'A', 'L')
        AND NOT EXISTS (SELECT 1 FROM db_manaus.cmp_ordem_compra o WHERE o.orc_req_id = r.req_id AND o.orc_req_versao = r.req_versao)
      ORDER BY 7 NULLS LAST`,
    [codprod],
  );
  const equivalentes = await equivalentesDetalhe(pool, codprod);
  return { produto: comp, pedidos: pedidos.rows, equivalentes };
}

// ───────────────────────────────────────────── gerar requisição

/** j = justificativa do comprador (obrigatória quando a quantidade sai da faixa da sugestão, migration 159) */
export type ItemGerar = { c: string; q: number; j?: string | null };
export type Recusado = { codprod: string; motivo: string };

/**
 * Cria (ou continua, quando reqId vem de um lote anterior) UMA requisição de reposição para o
 * fornecedor. Itens bloqueados, em pedido aberto, fora da posição ou sem preço de compra são
 * recusados com o motivo. Tudo numa transação, com trava para o número da requisição.
 */
export async function gerarRequisicao(
  pool: Pool,
  e: Escopo,
  dados: { credor: string; comprador: string; itens: ItemGerar[]; reqId?: string | number | null; nomeUsuario?: string },
) {
  const credor = String(dados.credor || '').trim();
  const comprador = String(dados.comprador || '').trim();
  const itens = (dados.itens || [])
    .map((i) => ({ c: String(i.c || '').trim(), q: Math.trunc(Number(i.q)), j: limparJustificativa(i.j) }))
    .filter((i) => i.c);
  if (!credor) throw new ErroTela('Informe o fornecedor.');
  if (!comprador) throw new ErroTela('Informe o comprador.');
  if (!e.verTodos && comprador !== e.meuComprador) throw new ErroTela('Só é possível gerar requisições para o seu comprador.');
  if (!itens.length) throw new ErroTela('Nenhum item.');
  if (itens.length > 300) throw new ErroTela('Envie no máximo 300 itens por vez.');
  const cods = [...new Set(itens.map((i) => i.c))];
  if (cods.length !== itens.length) throw new ErroTela('Produto repetido na lista.');

  const cli = await pool.connect();
  try {
    await cli.query('BEGIN');
    // um gerador por vez (número da requisição = MAX + 1, como na Nova Requisição)
    await cli.query(`SELECT pg_advisory_xact_lock(hashtext('cmp_requisicao_reposicao'))`);
    const [cr, cp] = await Promise.all([
      cli.query(`SELECT trim(cod_credor) cod, trim(nome) nome FROM db_manaus.dbcredor WHERE cod_credor = $1`, [credor]),
      cli.query(`SELECT codcomprador FROM db_manaus.dbcompradores WHERE codcomprador = $1`, [comprador]),
    ]);
    if (!cr.rows.length) throw new ErroTela(`Fornecedor não encontrado: ${credor}`);
    if (!cp.rows.length) throw new ErroTela(`Comprador não encontrado: ${comprador}`);

    const prod = await cli.query(
      `SELECT rp.codprod, rp.situacao, rp.compra, rp.prazo, g.codcomprador,
              upper(trim(COALESCE(p.inf, ''))) inf, COALESCE(p.excluido, 0) excluido,
              COALESCE(NULLIF(p.multiplocompra, 0), NULLIF(p.multiplo, 0), 1)::float8 multiplo,
              ${CUSTO} custo
         FROM db_manaus.cmp_reposicao_posicao rp
         JOIN db_manaus.dbprod p ON p.codprod = rp.codprod
         LEFT JOIN db_manaus.dbgpprod g ON g.codgpp = rp.codgpp
        WHERE rp.filial = $1 AND rp.codprod = ANY($2)`,
      [FILIAL_POSICAO, cods],
    );
    const porCod = new Map(prod.rows.map((r) => [String(r.codprod).trim(), r]));
    const abertos = await emAberto(cli, cods);
    const par = await cli.query(`SELECT pct_discrepancia FROM db_manaus.cmp_reposicao_parametro WHERE filial = $1`, [FILIAL_POSICAO]);
    const pct = Number(par.rows[0]?.pct_discrepancia ?? 10);

    let reqId: string | null = dados.reqId ? String(dados.reqId) : null;
    let jaNaReq = new Set<string>();
    if (reqId) {
      const rq = await cli.query(
        `SELECT req_id, req_versao, req_status, req_tipo, trim(req_cod_credor) credor FROM db_manaus.cmp_requisicao
          WHERE req_id = $1 ORDER BY req_versao DESC LIMIT 1`,
        [reqId],
      );
      const x = rq.rows[0];
      if (!x || x.req_status !== 'P' || x.req_tipo !== 'RP' || x.credor !== credor) {
        throw new ErroTela('A requisição do lote anterior não pode mais receber itens.');
      }
      const it = await cli.query(
        `SELECT trim(itr_codprod) c FROM db_manaus.cmp_it_requisicao WHERE itr_req_id = $1 AND itr_req_versao = $2`,
        [x.req_id, x.req_versao],
      );
      jaNaReq = new Set(it.rows.map((r) => r.c));
    }

    const recusados: Recusado[] = [];
    const aceitos: { c: string; q: number; sugerida: number; base: string; preco: number; prazo: number; sit: string; j: string | null }[] = [];
    for (const i of itens) {
      const r = porCod.get(i.c);
      if (!r) { recusados.push({ codprod: i.c, motivo: 'Fora da posição de reposição' }); continue; }
      // Produto de grupo de outro comprador: liberado (a tela avisa antes de gravar); a requisição
      // fica no comprador informado e a discrepância mostra o responsável do grupo ao lado.
      const bl = motivoBloqueio(r);
      if (bl) { recusados.push({ codprod: i.c, motivo: bl }); continue; }
      if (jaNaReq.has(i.c)) { recusados.push({ codprod: i.c, motivo: 'Já está nesta requisição' }); continue; }
      const ab = abertos.get(i.c);
      if (ab) { recusados.push({ codprod: i.c, motivo: `Já em pedido aberto: ${ab}` }); continue; }
      if (!(i.q > 0)) { recusados.push({ codprod: i.c, motivo: 'Quantidade deve ser maior que zero' }); continue; }
      const preco = Number(r.custo || 0);
      if (!(preco > 0)) { recusados.push({ codprod: i.c, motivo: 'Produto sem preço de compra no cadastro' }); continue; }
      // mesma regra da tela de Requisições (discrepancia.ts): só Faltando/Iminente/Breve têm compra sugerida
      const sugerida = SITUACOES_COMPRA.includes(r.situacao) ? Math.max(0, Math.trunc(Number(r.compra || 0))) : 0;
      if (foraDaSugestao(i.q, sugerida, Number(r.multiplo), pct) && !justificativaValida(i.j)) {
        recusados.push({ codprod: i.c, motivo: 'Quantidade fora da faixa da sugestão: informe a justificativa' });
        continue;
      }
      aceitos.push({
        c: i.c,
        q: i.q,
        sugerida,
        base: BASE_INDICACAO[r.situacao] || 'REPOSICAO',
        preco,
        prazo: Number(r.prazo || 0),
        sit: String(r.situacao || ''),
        j: foraDaSugestao(i.q, sugerida, Number(r.multiplo), pct) ? i.j : null,
      });
    }

    if (!aceitos.length) {
      await cli.query('ROLLBACK');
      return { reqId, composto: reqId ? `REQ-${String(reqId).padStart(6, '0')}` : null, inseridos: 0, recusados };
    }

    let versao = 1;
    if (!reqId) {
      const prazo = Math.max(...aceitos.map((a) => a.prazo));
      const n = await cli.query(`SELECT COALESCE(MAX(req_id), 0) + 1 AS id FROM db_manaus.cmp_requisicao`);
      reqId = String(n.rows[0].id);
      await cli.query(
        `INSERT INTO db_manaus.cmp_requisicao
           (req_id, req_versao, req_id_composto, req_data, req_status, req_cond_pagto, req_observacao, req_tipo,
            req_cod_credor, req_codcomprador, req_unm_id_entrega, req_unm_id_destino, req_previsao_chegada, req_codusr)
         VALUES ($1, 1, $2, CURRENT_TIMESTAMP, 'P', '', $3, 'RP', $4, $5, 1, 1,
                 (CURRENT_TIMESTAMP AT TIME ZONE 'America/Manaus')::date + $6::int, 'S')`,
        [reqId, reqId.slice(-2).padStart(2, '0'), 'Gerada pela Reposição de Estoque', credor, comprador, prazo],
      );
      await cli.query(
        `INSERT INTO db_manaus.cmp_requisicao_historico
           (req_id, req_versao, previous_status, new_status, user_id, user_name, reason, comments)
         VALUES ($1, 1, '', 'P', $2, $3, 'CRIACAO', $4)`,
        [reqId, e.login, (dados.nomeUsuario || e.login).slice(0, 200), 'Requisição gerada pela Reposição de Estoque'],
      );
    } else {
      const v = await cli.query(`SELECT MAX(req_versao) v FROM db_manaus.cmp_requisicao WHERE req_id = $1`, [reqId]);
      versao = Number(v.rows[0].v);
    }
    await cli.query(
      `INSERT INTO db_manaus.cmp_it_requisicao
         (itr_req_id, itr_req_versao, itr_codprod, itr_pr_unitario, itr_quantidade, itr_base_indicacao,
          itr_quantidade_atendida, itr_quantidade_sugerida, itr_data_sugestao, itr_status,
          itr_sugestao_origem, itr_sugestao_situacao, itr_justificativa)
       SELECT $1, $2, x.c, x.preco, x.q, x.base, 0, x.sugerida, (now() AT TIME ZONE 'America/Manaus'), 'P',
              'REPOSICAO', x.sit, x.j
         FROM json_to_recordset($3::json) AS x(c text, preco numeric, q numeric, base text, sugerida numeric, sit text, j text)`,
      [reqId, versao, JSON.stringify(aceitos)],
    );
    await cli.query('COMMIT');
    return { reqId, composto: `REQ-${reqId.padStart(6, '0')}`, inseridos: aceitos.length, recusados };
  } catch (err) {
    await cli.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    cli.release();
  }
}

export class ErroTela extends Error {}

// ───────────────────────────────────────────── parâmetros

export async function salvarParametros(pool: Pool, login: string, p: Record<string, unknown>) {
  const int = (k: string, min: number, max: number) => {
    const n = Math.trunc(Number(p[k]));
    if (!Number.isFinite(n) || n < min || n > max) throw new ErroTela(`Valor inválido em ${k} (de ${min} a ${max}).`);
    return n;
  };
  const v = {
    prazo_nacional: int('prazo_nacional', 1, 720),
    prazo_internacional: int('prazo_internacional', 1, 720),
    pct_sobra: int('pct_sobra', 100, 1000),
    pct_falta: int('pct_falta', 1, 100),
    valor_minimo: int('valor_minimo', 0, 1000000),
    dias_iminente: int('dias_iminente', 0, 90),
    dias_breve: int('dias_breve', 0, 180),
    meses_preco: int('meses_preco', 1, 36),
    pct_discrepancia: int('pct_discrepancia', 1, 500),
    valor_discrepancia: int('valor_discrepancia', 0, 1000000),
  };
  if (v.dias_breve < v.dias_iminente) throw new ErroTela('"Comprar em breve" deve ser maior ou igual a "iminente".');
  await pool.query(
    `UPDATE db_manaus.cmp_reposicao_parametro
        SET prazo_nacional = $2, prazo_internacional = $3, pct_sobra = $4, pct_falta = $5, valor_minimo = $6,
            dias_iminente = $7, dias_breve = $8, meses_preco = $9, atualizado_por = $10, atualizado_em = now(),
            pct_discrepancia = $11, valor_discrepancia = $12,
            usar_excecoes = COALESCE($13, usar_excecoes)
      WHERE filial = $1`,
    [FILIAL_POSICAO, v.prazo_nacional, v.prazo_internacional, v.pct_sobra, v.pct_falta, v.valor_minimo,
      v.dias_iminente, v.dias_breve, v.meses_preco, login.slice(0, 60), v.pct_discrepancia, v.valor_discrepancia,
      typeof p.usar_excecoes === 'boolean' ? p.usar_excecoes : null],
  );
  return v;
}
