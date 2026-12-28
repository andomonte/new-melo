/**
 * Exceções de parâmetros da Reposição de Estoque (migration 151).
 *
 * O parâmetro geral é a base. Cada exceção (PRODUTO, GRUPO_FORN, FORNECEDOR, GRUPO) preenche só os campos
 * que mudam. Para cada produto e cada campo, vale o primeiro preenchido nesta ordem:
 *   produto → grupo + fornecedor do produto → fornecedor do produto → grupo do produto → geral.
 * GRUPO_FORN (migration 153): codigo = 'codgpp/cod_credor'.
 * Fornecedor do produto = o da última entrada (dbent não cancelada); sem entrada, o da última requisição
 * não cancelada/reprovada (mesma regra do fornecedor sugerido da tela).
 *
 * Sem exceção aplicável, o produto recebe exatamente o parâmetro geral: o cálculo fica igual ao de hoje.
 * Sem import de tela.ts: usado pelo cálculo (posicao.ts), que também roda por script fora do Next.
 */
import type { Pool, PoolClient } from 'pg';
import * as m from './motor';

type Q = Pool | PoolClient;

export type TipoExcecao = 'PRODUTO' | 'GRUPO_FORN' | 'FORNECEDOR' | 'GRUPO';
export const TIPOS_EXCECAO: TipoExcecao[] = ['PRODUTO', 'GRUPO_FORN', 'FORNECEDOR', 'GRUPO'];

/** 'codgpp/cod_credor' → partes (GRUPO_FORN). */
export function partesGrupoForn(codigo: string): { codgpp: string; credor: string } {
  const [g, c] = String(codigo || '').split('/');
  return { codgpp: (g || '').trim(), credor: (c || '').trim() };
}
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
  grupoForn: Map<string, Excecao>; // chave 'codgpp/cod_credor'
  total: number;
};

/** Valor usado e de onde veio, por campo (só para produtos com ao menos um campo de exceção). */
export type OrigemParametros = Record<CampoExcecao, { v: number; o: string }>;

const num = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v));

export function normalizarExcecao(x: any): Excecao {
  return {
    id: x.id ? Number(x.id) : undefined,
    tipo: String(x.tipo).toUpperCase() as TipoExcecao,
    codigo: String(x.codigo ?? '').trim().replace(/\s*\/\s*/, '/'),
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
  const cx: ConjuntoExcecoes = { produto: new Map(), fornecedor: new Map(), grupo: new Map(), grupoForn: new Map(), total: 0 };
  for (const e of lista) {
    if (!e.ativo || !e.codigo) continue;
    const alvo =
      e.tipo === 'PRODUTO' ? cx.produto : e.tipo === 'FORNECEDOR' ? cx.fornecedor : e.tipo === 'GRUPO_FORN' ? cx.grupoForn : cx.grupo;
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
    [
      `GRUPO_FORN ${String(ctx.codgpp ?? '').trim()}/${ctx.fornecedor ?? ''}`,
      ctx.codgpp && ctx.fornecedor ? cx.grupoForn.get(`${String(ctx.codgpp).trim()}/${ctx.fornecedor}`) : undefined,
    ],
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
  internacional: boolean; // a maioria dos itens é de produto importado na posição: compara com o prazo importado
  grupo: boolean; // mesma raiz de CNPJ de uma empresa do sistema (dadosempresa): transferência, não compra
};

/**
 * Prazo real (dias da ordem até a entrada) nos 12 meses até `ate`, por fornecedor. Não há ligação direta
 * entre ordem e nota nos dados antigos: para cada item da ordem vale a primeira entrada do mesmo fornecedor
 * com o mesmo produto, até 365 dias depois. Entradas no mesmo dia da ordem ficam fora das medidas.
 */
export async function prazoReal(q: Q, opcoes: { credor?: string | null; ate: string; limite?: number }): Promise<PrazoReal[]> {
  const r = await q.query(
    `WITH it AS (
       SELECT o.orc_id, o.orc_data::date d0, trim(r.req_cod_credor) credor, it.itr_codprod codprod, rp.internacional importado
         FROM db_manaus.cmp_ordem_compra o
         JOIN db_manaus.cmp_requisicao r ON r.req_id = o.orc_req_id AND r.req_versao = o.orc_req_versao
         JOIN db_manaus.cmp_it_requisicao it ON it.itr_req_id = o.orc_req_id AND it.itr_req_versao = o.orc_req_versao
         LEFT JOIN db_manaus.cmp_reposicao_posicao rp ON rp.filial = 'MANAUS' AND rp.codprod = it.itr_codprod
        WHERE COALESCE(o.orc_status, '') <> 'C' AND o.orc_data >= $2::date - 365 AND o.orc_data < $2::date + 1
          AND NULLIF(trim(r.req_cod_credor), '') IS NOT NULL
          AND ($1::text IS NULL OR trim(r.req_cod_credor) = $1)
     ), x AS (
       SELECT it.credor, it.orc_id, it.importado,
              (SELECT min(e.dtent::date) FROM db_manaus.dbitent i JOIN db_manaus.dbent e ON e.codent = i.codent
                WHERE i.codprod = it.codprod AND trim(e.cod_credor) = it.credor AND COALESCE(e.status, '') <> 'C'
                  AND e.dtent::date >= it.d0 AND e.dtent::date <= it.d0 + 365) - it.d0 dias
         FROM it
     )
     SELECT x.credor, trim(c.nome) nome, count(*)::int itens, count(DISTINCT x.orc_id)::int ordens,
            count(x.dias)::int com_entrada, count(*) FILTER (WHERE x.dias = 0)::int mesmo_dia,
            round(avg(x.dias) FILTER (WHERE x.dias > 0))::int media,
            (percentile_cont(0.5) WITHIN GROUP (ORDER BY x.dias) FILTER (WHERE x.dias > 0))::int mediana,
            (percentile_cont(0.8) WITHIN GROUP (ORDER BY x.dias) FILTER (WHERE x.dias > 0))::int p80,
            count(*) FILTER (WHERE x.importado) * 2 > count(*) internacional,
            bool_or(left(regexp_replace(COALESCE(c.cpf_cgc, ''), '\\D', '', 'g'), 8) IN (SELECT left(regexp_replace(d.cgc, '\\D', '', 'g'), 8) FROM db_manaus.dadosempresa d WHERE COALESCE(d.cgc, '') <> '')) grupo
       FROM x LEFT JOIN db_manaus.dbcredor c ON c.cod_credor = x.credor
      GROUP BY 1, 2 ORDER BY count(*) DESC LIMIT $3`,
    [opcoes.credor ? String(opcoes.credor).trim() : null, opcoes.ate, Math.min(Math.max(opcoes.limite ?? 50, 1), 500)],
  );
  return r.rows.map((x) => ({
    credor: x.credor, nome: x.nome, itens: x.itens, ordens: x.ordens, comEntrada: x.com_entrada, mesmoDia: x.mesmo_dia,
    media: x.media, mediana: x.mediana, p80: x.p80, internacional: x.internacional === true, grupo: x.grupo === true,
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
              WHEN 'GRUPO_FORN' THEN
                (SELECT trim(g.descr) FROM db_manaus.dbgpprod g WHERE trim(g.codgpp) = split_part(x.codigo, '/', 1)) || ' · ' ||
                (SELECT trim(c.nome) FROM db_manaus.dbcredor c WHERE c.cod_credor = split_part(x.codigo, '/', 2))
              ELSE (SELECT trim(g.descr) FROM db_manaus.dbgpprod g WHERE g.codgpp = x.codigo)
            END nome
       FROM db_manaus.cmp_reposicao_parametro_excecao x
      WHERE x.filial = $1
      ORDER BY CASE x.tipo WHEN 'PRODUTO' THEN 1 WHEN 'GRUPO_FORN' THEN 2 WHEN 'FORNECEDOR' THEN 3 ELSE 4 END, x.codigo`,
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
  if (!TIPOS_EXCECAO.includes(e.tipo)) throw new ErroExcecao('Tipo inválido: use produto, grupo + fornecedor, fornecedor ou grupo.');
  if (!e.codigo) throw new ErroExcecao('Informe o código.');
  const confere = async (sql: string, cod: string, nome: string) => {
    if (!cod || !(await q.query(sql, [cod])).rows.length) throw new ErroExcecao(`${nome} ${cod || '(vazio)'} não encontrado.`);
  };
  const SQL_PROD = `SELECT 1 FROM db_manaus.dbprod WHERE codprod = $1`;
  const SQL_FORN = `SELECT 1 FROM db_manaus.dbcredor WHERE cod_credor = $1`;
  const SQL_GRUPO = `SELECT 1 FROM db_manaus.dbgpprod WHERE trim(codgpp) = $1`;
  if (e.tipo === 'PRODUTO') await confere(SQL_PROD, e.codigo, 'Produto');
  else if (e.tipo === 'FORNECEDOR') await confere(SQL_FORN, e.codigo, 'Fornecedor');
  else if (e.tipo === 'GRUPO') await confere(SQL_GRUPO, e.codigo, 'Grupo');
  else {
    const { codgpp, credor } = partesGrupoForn(e.codigo);
    if (!codgpp || !credor) throw new ErroExcecao('Informe o grupo e o fornecedor.');
    await confere(SQL_GRUPO, codgpp, 'Grupo');
    await confere(SQL_FORN, credor, 'Fornecedor');
    e.codigo = `${codgpp}/${credor}`;
  }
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
    if (x?.code === '23505') {
      throw new ErroExcecao(`Já existe exceção para ${e.tipo === 'GRUPO_FORN' ? 'grupo + fornecedor' : e.tipo.toLowerCase()} ${e.codigo}. Edite a existente.`);
    }
    throw x;
  }
}

export async function excluirExcecao(q: Q, filial: string, id: number) {
  const r = await q.query(`DELETE FROM db_manaus.cmp_reposicao_parametro_excecao WHERE id = $1 AND filial = $2`, [id, filial.toUpperCase()]);
  if (!r.rowCount) throw new ErroExcecao('Exceção não encontrada.');
}

// ───────────────────────────────────────────── apoio ao formulário

export type ItemBusca = { codigo: string; nome: string; extra: string | null };

/** Busca por código ou nome para o formulário de exceção (até 20). */
export async function buscarCodigo(q: Q, tipo: string, texto: string): Promise<ItemBusca[]> {
  const t = String(texto || '').trim();
  if (t.length < 2) return [];
  const like = `%${t.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  const sql =
    tipo === 'PRODUTO'
      ? `SELECT trim(p.codprod) codigo, trim(p.descr) nome, NULLIF(concat_ws(' · ', trim(p.ref), trim(ma.descr)), '') extra
           FROM db_manaus.dbprod p LEFT JOIN db_manaus.dbmarcas ma ON ma.codmarca = p.codmarca
          WHERE trim(p.codprod) = $1 OR p.ref ILIKE $2 OR p.descr ILIKE $2
          ORDER BY (trim(p.codprod) = $1) DESC, p.descr LIMIT 20`
      : tipo === 'FORNECEDOR'
        ? `SELECT trim(c.cod_credor) codigo, trim(c.nome) nome, NULLIF(trim(c.nome_fant), '') extra
             FROM db_manaus.dbcredor c
            WHERE trim(c.cod_credor) = $1 OR c.nome ILIKE $2 OR c.nome_fant ILIKE $2
            ORDER BY (trim(c.cod_credor) = $1) DESC, c.nome LIMIT 20`
        : `SELECT trim(g.codgpp) codigo, trim(g.descr) nome, NULL extra
             FROM db_manaus.dbgpprod g
            WHERE trim(g.codgpp) = $1 OR g.descr ILIKE $2
            ORDER BY (trim(g.codgpp) = $1) DESC, g.descr LIMIT 20`;
  return (await q.query(sql, [t, like])).rows;
}

export type FornecedorDoGrupo = { credor: string; nome: string | null; produtos: number; grupo: boolean; mediana: number | null; p80: number | null };

/**
 * Fornecedores atuais dos produtos do grupo (mesma regra da cascata: última entrada, senão última requisição),
 * com quantos produtos e o prazo real dos 15 maiores.
 */
export async function fornecedoresDoGrupo(q: Q, codgpp: string, ate: string): Promise<{ semFornecedor: number; fornecedores: FornecedorDoGrupo[] }> {
  const prods = await q.query(`SELECT trim(codprod) c FROM db_manaus.dbprod WHERE trim(codgpp) = $1`, [String(codgpp).trim()]);
  const cods = prods.rows.map((x) => x.c as string);
  if (!cods.length) return { semFornecedor: 0, fornecedores: [] };
  const atual = await fornecedorDosProdutos(q, cods);
  const conta = new Map<string, number>();
  for (const c of cods) {
    const f = atual.get(c);
    if (f) conta.set(f, (conta.get(f) || 0) + 1);
  }
  const credores = [...conta.keys()];
  const info = credores.length
    ? await q.query(
        `SELECT trim(c.cod_credor) credor, trim(c.nome) nome,
                left(regexp_replace(COALESCE(c.cpf_cgc, ''), '\\D', '', 'g'), 8) IN
                  (SELECT left(regexp_replace(d.cgc, '\\D', '', 'g'), 8) FROM db_manaus.dadosempresa d WHERE COALESCE(d.cgc, '') <> '') grupo
           FROM db_manaus.dbcredor c WHERE trim(c.cod_credor) = ANY($1)`,
        [credores],
      )
    : { rows: [] as any[] };
  const porCredor = new Map(info.rows.map((x: any) => [x.credor, x]));
  const lista: FornecedorDoGrupo[] = credores
    .map((credor) => ({
      credor, nome: porCredor.get(credor)?.nome ?? null, produtos: conta.get(credor) || 0,
      grupo: porCredor.get(credor)?.grupo === true, mediana: null as number | null, p80: null as number | null,
    }))
    .sort((a, b) => b.produtos - a.produtos);
  for (const f of lista.slice(0, 15)) {
    if (f.grupo) continue;
    const [p] = await prazoReal(q, { credor: f.credor, ate, limite: 1 });
    if (p) Object.assign(f, { mediana: p.mediana, p80: p.p80 });
  }
  return { semFornecedor: cods.length - [...conta.values()].reduce((a, b) => a + b, 0), fornecedores: lista };
}
