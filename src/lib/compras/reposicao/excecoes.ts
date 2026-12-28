/**
 * Exceções de parâmetros da Reposição de Estoque (migration 151).
 *
 * O parâmetro geral é a base. Cada exceção (PRODUTO, FORNECEDOR, GRUPO) preenche só os campos que mudam.
 * Para cada produto e cada campo, vale o primeiro preenchido nesta ordem:
 *   produto → fornecedor do produto → grupo do produto → geral.
 * Fornecedor do produto = o da última entrada (dbent não cancelada); sem entrada, o da última requisição
 * não cancelada/reprovada (mesma regra do fornecedor sugerido da tela).
 *
 * Sem exceção aplicável, o produto recebe exatamente o parâmetro geral: o cálculo fica igual ao de hoje.
 * Sem import de tela.ts: usado pelo cálculo (posicao.ts), que também roda por script fora do Next.
 */
import type { Pool, PoolClient } from 'pg';
import * as m from './motor';

type Q = Pool | PoolClient;

export type TipoExcecao = 'PRODUTO' | 'FORNECEDOR' | 'GRUPO';
export const TIPOS_EXCECAO: TipoExcecao[] = ['PRODUTO', 'FORNECEDOR', 'GRUPO'];
export const CAMPOS_EXCECAO = ['prazo', 'pct_sobra', 'pct_falta', 'valor_minimo', 'dias_iminente', 'dias_breve'] as const;
export type CampoExcecao = (typeof CAMPOS_EXCECAO)[number];

export type Excecao = {
  id?: number;
  tipo: TipoExcecao;
  codigo: string;
  prazo: number | null;
  pct_sobra: number | null;
  pct_falta: number | null;
  valor_minimo: number | null;
  dias_iminente: number | null;
  dias_breve: number | null;
  ativo: boolean;
  observacao?: string | null;
};

export type ConjuntoExcecoes = {
  produto: Map<string, Excecao>;
  fornecedor: Map<string, Excecao>;
  grupo: Map<string, Excecao>;
  total: number;
};

/** Valor usado e de onde veio, por campo (só para produtos com ao menos um campo de exceção). */
export type OrigemParametros = Record<CampoExcecao, { v: number; o: string }>;

const num = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v));

export function normalizarExcecao(x: any): Excecao {
  return {
    id: x.id ? Number(x.id) : undefined,
    tipo: String(x.tipo).toUpperCase() as TipoExcecao,
    codigo: String(x.codigo ?? '').trim(),
    prazo: num(x.prazo),
    pct_sobra: num(x.pct_sobra),
    pct_falta: num(x.pct_falta),
    valor_minimo: num(x.valor_minimo),
    dias_iminente: num(x.dias_iminente),
    dias_breve: num(x.dias_breve),
    ativo: x.ativo !== false,
    observacao: x.observacao ?? null,
  };
}

export async function carregarExcecoes(q: Q, filial: string, soAtivas = true): Promise<Excecao[]> {
  const r = await q.query(
    `SELECT * FROM db_manaus.cmp_reposicao_parametro_excecao
      WHERE filial = $1 ${soAtivas ? 'AND ativo' : ''} ORDER BY tipo, codigo`,
    [filial.toUpperCase()],
  );
  return r.rows.map(normalizarExcecao);
}

export function montarConjunto(lista: Excecao[]): ConjuntoExcecoes {
  const cx: ConjuntoExcecoes = { produto: new Map(), fornecedor: new Map(), grupo: new Map(), total: 0 };
  for (const e of lista) {
    if (!e.ativo || !e.codigo) continue;
    const alvo = e.tipo === 'PRODUTO' ? cx.produto : e.tipo === 'FORNECEDOR' ? cx.fornecedor : cx.grupo;
    alvo.set(e.codigo.trim(), e);
    cx.total++;
  }
  return cx;
}

/** Fornecedor de cada produto: última entrada; sem entrada, última requisição. Em blocos de 5.000. */
export async function fornecedorDosProdutos(q: Q, cods: string[]): Promise<Map<string, string>> {
  const mapa = new Map<string, string>();
  const lista = [...new Set(cods.map((c) => String(c).trim()).filter(Boolean))];
  for (let i = 0; i < lista.length; i += 5000) {
    const bloco = lista.slice(i, i + 5000);
    const ent = await q.query(
      `SELECT DISTINCT ON (i.codprod) trim(i.codprod) codprod, trim(e.cod_credor) cod
         FROM db_manaus.dbitent i
         JOIN db_manaus.dbent e ON e.codent = i.codent
        WHERE i.codprod = ANY($1) AND COALESCE(e.status, '') <> 'C' AND NULLIF(trim(e.cod_credor), '') IS NOT NULL
        ORDER BY i.codprod, e.dtent DESC NULLS LAST, e.codent DESC`,
      [bloco],
    );
    for (const r of ent.rows) mapa.set(r.codprod, r.cod);
    const faltam = bloco.filter((c) => !mapa.has(c));
    if (!faltam.length) continue;
    const req = await q.query(
      `SELECT DISTINCT ON (it.itr_codprod) trim(it.itr_codprod) codprod, trim(r.req_cod_credor) cod
         FROM db_manaus.cmp_it_requisicao it
         JOIN db_manaus.cmp_requisicao r ON r.req_id = it.itr_req_id AND r.req_versao = it.itr_req_versao
        WHERE it.itr_codprod = ANY($1) AND COALESCE(r.req_status, '') NOT IN ('C', 'R')
          AND NULLIF(trim(r.req_cod_credor), '') IS NOT NULL
        ORDER BY it.itr_codprod, r.req_data DESC NULLS LAST, r.req_id DESC`,
      [faltam],
    );
    for (const r of req.rows) mapa.set(r.codprod, r.cod);
  }
  return mapa;
}

export type Contexto = { codprod: string; codgpp: string | null; fornecedor: string | null; internacional: boolean };

/**
 * Parâmetros do produto pela cascata. Sem nenhum campo de exceção devolve o próprio `base` e origem null
 * (mesmo objeto do geral: o cálculo fica idêntico ao de hoje).
 */
export function resolver(base: m.Parametros, cx: ConjuntoExcecoes | null, ctx: Contexto): { par: m.Parametros; origem: OrigemParametros | null } {
  if (!cx || !cx.total) return { par: base, origem: null };
  const camadas: [string, Excecao | undefined][] = [
    [`PRODUTO ${ctx.codprod}`, cx.produto.get(ctx.codprod)],
    [`FORNECEDOR ${ctx.fornecedor ?? ''}`, ctx.fornecedor ? cx.fornecedor.get(ctx.fornecedor) : undefined],
    [`GRUPO ${ctx.codgpp ?? ''}`, ctx.codgpp ? cx.grupo.get(String(ctx.codgpp).trim()) : undefined],
  ];
  if (!camadas.some(([, e]) => e)) return { par: base, origem: null };

  const geral: Record<CampoExcecao, number> = {
    prazo: ctx.internacional ? base.prazoInternacional : base.prazoNacional,
    pct_sobra: base.pctSobra,
    pct_falta: base.pctFalta,
    valor_minimo: m.decNum(base.valorMinimo),
    dias_iminente: base.diasIminente,
    dias_breve: base.diasBreve,
  };
  const origem = {} as OrigemParametros;
  let algum = false;
  for (const c of CAMPOS_EXCECAO) {
    const achou = camadas.find(([, e]) => e && e[c] !== null && e[c] !== undefined);
    if (achou) {
      origem[c] = { v: Number(achou[1]![c]), o: achou[0] };
      algum = true;
    } else {
      origem[c] = { v: geral[c], o: 'GERAL' };
    }
  }
  if (!algum) return { par: base, origem: null };
  const prazo = origem.prazo.o === 'GERAL' ? null : origem.prazo.v;
  const par: m.Parametros = {
    prazoNacional: prazo ?? base.prazoNacional,
    prazoInternacional: prazo ?? base.prazoInternacional,
    pctSobra: origem.pct_sobra.v,
    pctFalta: origem.pct_falta.v,
    valorMinimo: origem.valor_minimo.o === 'GERAL' ? base.valorMinimo : m.valor(String(origem.valor_minimo.v)),
    diasIminente: origem.dias_iminente.v,
    diasBreve: origem.dias_breve.v,
  };
  return { par, origem };
}

// ───────────────────────────────────────────── prazo real do fornecedor

export type PrazoReal = {
  credor: string;
  nome: string | null;
  itens: number; // itens de ordem nos 12 meses
  ordens: number;
  comEntrada: number; // itens com entrada achada até 365 dias depois da ordem
  mesmoDia: number; // entrada no mesmo dia da ordem (ordem lançada junto com a nota): fora das medidas
  media: number | null;
  mediana: number | null;
  p80: number | null; // 80% das entregas chegaram em até N dias
};

/**
 * Prazo real (dias da ordem até a entrada) nos 12 meses até `ate`, por fornecedor. Não há ligação direta
 * entre ordem e nota nos dados antigos: para cada item da ordem vale a primeira entrada do mesmo fornecedor
 * com o mesmo produto, até 365 dias depois. Entradas no mesmo dia da ordem ficam fora das medidas.
 */
export async function prazoReal(q: Q, opcoes: { credor?: string | null; ate: string; limite?: number }): Promise<PrazoReal[]> {
  const r = await q.query(
    `WITH it AS (
       SELECT o.orc_id, o.orc_data::date d0, trim(r.req_cod_credor) credor, it.itr_codprod codprod
         FROM db_manaus.cmp_ordem_compra o
         JOIN db_manaus.cmp_requisicao r ON r.req_id = o.orc_req_id AND r.req_versao = o.orc_req_versao
         JOIN db_manaus.cmp_it_requisicao it ON it.itr_req_id = o.orc_req_id AND it.itr_req_versao = o.orc_req_versao
        WHERE COALESCE(o.orc_status, '') <> 'C' AND o.orc_data >= $2::date - 365 AND o.orc_data < $2::date + 1
          AND NULLIF(trim(r.req_cod_credor), '') IS NOT NULL
          AND ($1::text IS NULL OR trim(r.req_cod_credor) = $1)
     ), x AS (
       SELECT it.credor, it.orc_id,
              (SELECT min(e.dtent::date) FROM db_manaus.dbitent i JOIN db_manaus.dbent e ON e.codent = i.codent
                WHERE i.codprod = it.codprod AND trim(e.cod_credor) = it.credor AND COALESCE(e.status, '') <> 'C'
                  AND e.dtent::date >= it.d0 AND e.dtent::date <= it.d0 + 365) - it.d0 dias
         FROM it
     )
     SELECT x.credor, trim(c.nome) nome, count(*)::int itens, count(DISTINCT x.orc_id)::int ordens,
            count(x.dias)::int com_entrada, count(*) FILTER (WHERE x.dias = 0)::int mesmo_dia,
            round(avg(x.dias) FILTER (WHERE x.dias > 0))::int media,
            (percentile_cont(0.5) WITHIN GROUP (ORDER BY x.dias) FILTER (WHERE x.dias > 0))::int mediana,
            (percentile_cont(0.8) WITHIN GROUP (ORDER BY x.dias) FILTER (WHERE x.dias > 0))::int p80
       FROM x LEFT JOIN db_manaus.dbcredor c ON c.cod_credor = x.credor
      GROUP BY 1, 2 ORDER BY count(*) DESC LIMIT $3`,
    [opcoes.credor ? String(opcoes.credor).trim() : null, opcoes.ate, Math.min(Math.max(opcoes.limite ?? 50, 1), 500)],
  );
  return r.rows.map((x) => ({
    credor: x.credor, nome: x.nome, itens: x.itens, ordens: x.ordens, comEntrada: x.com_entrada, mesmoDia: x.mesmo_dia,
    media: x.media, mediana: x.mediana, p80: x.p80,
  }));
}

// ───────────────────────────────────────────── cadastro

export class ErroExcecao extends Error {}

export type ExcecaoComNome = Excecao & { nome: string | null; alterado_por: string | null; alterado_em: string | null };

export async function listarExcecoes(q: Q, filial: string): Promise<ExcecaoComNome[]> {
  const r = await q.query(
    `SELECT x.*, to_char(COALESCE(x.alterado_em, x.criado_em) AT TIME ZONE 'America/Manaus', 'DD/MM/YYYY HH24:MI') quando,
            COALESCE(x.alterado_por, x.criado_por) quem,
            CASE x.tipo
              WHEN 'PRODUTO' THEN (SELECT trim(p.ref) || ' · ' || trim(p.descr) FROM db_manaus.dbprod p WHERE p.codprod = x.codigo)
              WHEN 'FORNECEDOR' THEN (SELECT trim(c.nome) FROM db_manaus.dbcredor c WHERE c.cod_credor = x.codigo)
              ELSE (SELECT trim(g.descr) FROM db_manaus.dbgpprod g WHERE g.codgpp = x.codigo)
            END nome
       FROM db_manaus.cmp_reposicao_parametro_excecao x
      WHERE x.filial = $1
      ORDER BY CASE x.tipo WHEN 'PRODUTO' THEN 1 WHEN 'FORNECEDOR' THEN 2 ELSE 3 END, x.codigo`,
    [filial.toUpperCase()],
  );
  return r.rows.map((x) => ({ ...normalizarExcecao(x), nome: x.nome, alterado_por: x.quem, alterado_em: x.quando }));
}

const LIMITES: Record<CampoExcecao, [number, number]> = {
  prazo: [1, 720],
  pct_sobra: [100, 1000],
  pct_falta: [1, 100],
  valor_minimo: [0, 1000000],
  dias_iminente: [0, 90],
  dias_breve: [0, 180],
};

/** Confere uma exceção vinda da tela (tipo, código existente, ao menos um campo, faixas). */
export async function validarExcecao(q: Q, b: any): Promise<Excecao> {
  const e = normalizarExcecao(b);
  if (!TIPOS_EXCECAO.includes(e.tipo)) throw new ErroExcecao('Tipo inválido: use produto, fornecedor ou grupo.');
  if (!e.codigo) throw new ErroExcecao('Informe o código.');
  const existe = await q.query(
    e.tipo === 'PRODUTO'
      ? `SELECT 1 FROM db_manaus.dbprod WHERE codprod = $1`
      : e.tipo === 'FORNECEDOR'
        ? `SELECT 1 FROM db_manaus.dbcredor WHERE cod_credor = $1`
        : `SELECT 1 FROM db_manaus.dbgpprod WHERE codgpp = $1`,
    [e.codigo],
  );
  if (!existe.rows.length) throw new ErroExcecao(`${e.tipo === 'PRODUTO' ? 'Produto' : e.tipo === 'FORNECEDOR' ? 'Fornecedor' : 'Grupo'} ${e.codigo} não encontrado.`);
  let algum = false;
  for (const c of CAMPOS_EXCECAO) {
    const v = e[c];
    if (v === null) continue;
    const [min, max] = LIMITES[c];
    if (!Number.isFinite(v) || v < min || v > max) throw new ErroExcecao(`Valor inválido em ${c} (de ${min} a ${max}).`);
    if (c !== 'valor_minimo') e[c] = Math.trunc(v);
    algum = true;
  }
  if (!algum) throw new ErroExcecao('Preencha ao menos um parâmetro (os vazios seguem o grupo, o fornecedor ou o geral).');
  if (e.dias_iminente !== null && e.dias_breve !== null && e.dias_breve < e.dias_iminente) {
    throw new ErroExcecao('"Comprar em breve" deve ser maior ou igual a "iminente".');
  }
  e.observacao = e.observacao ? String(e.observacao).trim().slice(0, 200) || null : null;
  return e;
}

export async function salvarExcecao(q: Q, filial: string, login: string, b: any): Promise<number> {
  const e = await validarExcecao(q, b);
  const vals = [e.prazo, e.pct_sobra, e.pct_falta, e.valor_minimo, e.dias_iminente, e.dias_breve, e.ativo, e.observacao, login.slice(0, 60)];
  try {
    if (e.id) {
      const r = await q.query(
        `UPDATE db_manaus.cmp_reposicao_parametro_excecao
            SET prazo = $1, pct_sobra = $2, pct_falta = $3, valor_minimo = $4, dias_iminente = $5, dias_breve = $6,
                ativo = $7, observacao = $8, alterado_por = $9, alterado_em = now(), tipo = $10, codigo = $11
          WHERE id = $12 AND filial = $13 RETURNING id`,
        [...vals, e.tipo, e.codigo, e.id, filial.toUpperCase()],
      );
      if (!r.rows[0]) throw new ErroExcecao('Exceção não encontrada.');
      return Number(r.rows[0].id);
    }
    const r = await q.query(
      `INSERT INTO db_manaus.cmp_reposicao_parametro_excecao
         (prazo, pct_sobra, pct_falta, valor_minimo, dias_iminente, dias_breve, ativo, observacao, criado_por, tipo, codigo, filial)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
      [...vals, e.tipo, e.codigo, filial.toUpperCase()],
    );
    return Number(r.rows[0].id);
  } catch (x: any) {
    if (x?.code === '23505') throw new ErroExcecao(`Já existe exceção para ${e.tipo.toLowerCase()} ${e.codigo}. Edite a existente.`);
    throw x;
  }
}

export async function excluirExcecao(q: Q, filial: string, id: number) {
  const r = await q.query(`DELETE FROM db_manaus.cmp_reposicao_parametro_excecao WHERE id = $1 AND filial = $2`, [id, filial.toUpperCase()]);
  if (!r.rowCount) throw new ErroExcecao('Exceção não encontrada.');
}
