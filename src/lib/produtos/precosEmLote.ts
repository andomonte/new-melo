import type { PoolClient } from 'pg';
import { calcularMargemPorPreco, carregarRegraCalculo } from '@/lib/calcularPrecos';
import { ValidacaoTabelaPreco } from '@/lib/produtos/tabelasPrecoServidor';

/**
 * Preços em lote (etapa 3 do preço de venda) — tela Tabelas de Preço.
 *
 * Pega os produtos com preço na tabela de ORIGEM que passam nos filtros (grupo, marca, lista de
 * referências, faixa de preço e de margem da origem) e grava na tabela de DESTINO o preço da
 * origem × (1 + ajuste/100). Origem = destino é reajuste da própria tabela.
 *
 *  - produto que JÁ tem preço no destino: só é alterado com "substituir" ligado. Muda só preço e
 *    margem; os impostos/comissão gravados no destino ficam, e a margem é recalculada com eles
 *    (mesma conta da Análise de Margem), para a entrada de nota manter o preço novo.
 *  - produto SEM preço no destino: só é criado nas tabelas novas (8, 9), copiando a linha da origem
 *    (como o "Preencher"). Nas tabelas 0–7 os impostos dependem da tabela e não há regra automática
 *    para montá-los: esses produtos são contados como "sem linha" e ficam para a Formação de Preço.
 *
 * Cada lote fica em cad_preco_lote, e cada preço criado/alterado em cad_preco_lote_item com o preço
 * e a margem anteriores — "Desfazer" volta só o que ainda está com o preço que o lote gravou.
 */

const LOTE_PADRAO = 2000;
const LOTE_MAX = 10000;
const TIPO_MIN_NOVA = 8;
const COLS = ['ICMSDEVOL', 'ICMS', 'IPI', 'PIS', 'COFINS', 'DCI', 'COMISSAO', 'FATORDESPESAS', 'TAXACARTAO'] as const;

export interface FiltrosLote {
  grupos?: string[];
  marcas?: string[];
  refs?: string[];
  precoMin?: number | null;
  precoMax?: number | null;
  margemMin?: number | null;
  margemMax?: number | null;
  incluirInativos?: boolean;
}

export interface PedidoLote {
  origem: number;
  destino: number;
  ajustePct?: number;
  substituir?: boolean;
  filtros?: FiltrosLote;
}

interface PedidoNormal {
  origem: number;
  destino: number;
  ajuste: number;
  substituir: boolean;
  filtros: Required<Omit<FiltrosLote, 'precoMin' | 'precoMax' | 'margemMin' | 'margemMax'>> &
    Pick<FiltrosLote, 'precoMin' | 'precoMax' | 'margemMin' | 'margemMax'>;
}

const round2 = (x: number) => {
  const v = x * 100;
  const s = v >= 0 ? 1 : -1;
  return (s * Math.floor(Math.abs(v) + 0.5 + 1e-9)) / 100;
};
const num = (v: any): number | null => {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
const lista = (v: any, max: number, maiusc = false): string[] =>
  Array.from(new Set((Array.isArray(v) ? v : String(v ?? '').split(/[\s,;]+/))
    .map((x: any) => String(x ?? '').trim())
    .map((x) => (maiusc ? x.toUpperCase() : x))
    .filter(Boolean))).slice(0, max);

export function normalizarPedido(p: PedidoLote): PedidoNormal {
  const origem = Number(p.origem);
  const destino = Number(p.destino);
  const ajuste = num(p.ajustePct) ?? 0;
  if (!Number.isInteger(origem) || origem < 0 || origem > 9) throw new ValidacaoTabelaPreco('Tabela de origem inválida.');
  if (!Number.isInteger(destino) || destino < 0 || destino > 9) throw new ValidacaoTabelaPreco('Tabela de destino inválida.');
  if (ajuste <= -100 || ajuste > 1000) throw new ValidacaoTabelaPreco('Ajuste (%) inválido.');
  if (origem === destino && ajuste === 0) {
    throw new ValidacaoTabelaPreco('Origem e destino iguais só para reajuste: informe o ajuste (%).');
  }
  const f = p.filtros || {};
  const filtros = {
    grupos: lista(f.grupos, 500),
    marcas: lista(f.marcas, 500),
    refs: lista(f.refs, 5000, true),
    precoMin: num(f.precoMin),
    precoMax: num(f.precoMax),
    margemMin: num(f.margemMin),
    margemMax: num(f.margemMax),
    incluirInativos: !!f.incluirInativos,
  };
  return {
    origem,
    destino,
    ajuste: Math.round(ajuste * 100) / 100,
    // reajuste da própria tabela sempre altera o preço existente
    substituir: origem === destino ? true : !!p.substituir,
    filtros,
  };
}

/** WHERE dos produtos da origem (f = origem, p = dbprod). Parâmetros a partir de $inicio. */
function whereFiltros(p: PedidoNormal, inicio: number) {
  const cond: string[] = [`f."TIPOPRECO" = $${inicio}`, `f."PRECOVENDA" > 0`];
  const params: any[] = [p.origem];
  const add = (sql: (i: string) => string, v: any) => { params.push(v); cond.push(sql(`$${inicio + params.length - 1}`)); };
  const fl = p.filtros;
  if (!fl.incluirInativos) cond.push(`p.inf IS DISTINCT FROM 'D'`);
  if (fl.grupos.length) add((i) => `btrim(p.codgpp) = ANY(${i}::text[])`, fl.grupos);
  if (fl.marcas.length) add((i) => `btrim(p.codmarca) = ANY(${i}::text[])`, fl.marcas);
  if (fl.refs.length) add((i) => `(upper(btrim(p.ref)) = ANY(${i}::text[]) OR p.codprod = ANY(${i}::text[]))`, fl.refs);
  if (fl.precoMin != null) add((i) => `f."PRECOVENDA" >= ${i}`, fl.precoMin);
  if (fl.precoMax != null) add((i) => `f."PRECOVENDA" <= ${i}`, fl.precoMax);
  if (fl.margemMin != null) add((i) => `f."MARGEMLIQUIDA" >= ${i}`, fl.margemMin);
  if (fl.margemMax != null) add((i) => `f."MARGEMLIQUIDA" <= ${i}`, fl.margemMax);
  return { sql: cond.join(' AND '), params };
}

/** Linha vai entrar no lote? (d = destino) */
const condAcao = (p: PedidoNormal) => {
  const partes: string[] = [];
  if (p.substituir) partes.push(`d."CODPROD" IS NOT NULL`);
  if (p.destino >= TIPO_MIN_NOVA) partes.push(`d."CODPROD" IS NULL`);
  return partes.length ? `(${partes.join(' OR ')})` : 'FALSE';
};

const SELECT_LINHAS = `
  SELECT f."CODPROD" AS codprod, p.ref, COALESCE(p.descr,'') AS descr, p.codmarca, p.codgpp, p.strib,
         COALESCE(p.prcompra,0)::float AS prcompra, COALESCE(p.dolar,'N') AS dolar,
         COALESCE(p.txdolarcompra,0)::float AS txdolarcompra,
         f."PRECOVENDA"::text AS f_preco, f."MARGEMLIQUIDA"::text AS f_margem,
         ${COLS.map((c) => `f."${c}"::text AS "f_${c}"`).join(', ')},
         d."CODPROD" AS d_cod, d."PRECOVENDA"::text AS d_preco, d."MARGEMLIQUIDA"::text AS d_margem,
         ${COLS.map((c) => `d."${c}"::text AS "d_${c}"`).join(', ')}`;

interface LinhaCalculada {
  codprod: string;
  ref: string;
  descr: string;
  acao: 'I' | 'U';
  precoOrigem: number;
  precoAtual: number | null;
  margemAtual: number | null;
  precoNovo: number;
  margemNova: number | null;
  semCusto: boolean;
  linha: any;
}

function calcular(r: any, p: PedidoNormal, regraDestino: number): LinhaCalculada {
  const acao: 'I' | 'U' = r.d_cod ? 'U' : 'I';
  const precoOrigem = Number(r.f_preco);
  const precoNovo = round2(precoOrigem * (1 + p.ajuste / 100));
  const pre = acao === 'U' ? 'd_' : 'f_';
  const tx = Number(r.txdolarcompra);
  const base = round2(Number(r.prcompra) * (r.dolar === 'S' && tx > 0 ? tx : 1));
  const calc = base > 0
    ? calcularMargemPorPreco(
        base,
        {
          TIPOPRECO: regraDestino,
          IPI: Number(r[`${pre}IPI`] || 0), DCI: Number(r[`${pre}DCI`] || 0), ICMS: Number(r[`${pre}ICMS`] || 0),
          PIS: Number(r[`${pre}PIS`] || 0), COFINS: Number(r[`${pre}COFINS`] || 0), COMISSAO: Number(r[`${pre}COMISSAO`] || 0),
          TAXACARTAO: Number(r[`${pre}TAXACARTAO`] || 0), ICMSDEVOL: Number(r[`${pre}ICMSDEVOL`] || 0),
        },
        { dolar: r.dolar, codgpp: r.codgpp, codmarca: r.codmarca, strib: r.strib },
        precoNovo,
      )
    : null;
  const margemGuardada = acao === 'U' ? num(r.d_margem) : num(r.f_margem);
  return {
    codprod: String(r.codprod),
    ref: String(r.ref ?? '').trim(),
    descr: String(r.descr ?? '').trim(),
    acao,
    precoOrigem,
    precoAtual: acao === 'U' ? Number(r.d_preco) : null,
    margemAtual: acao === 'U' ? num(r.d_margem) : null,
    precoNovo,
    margemNova: calc ?? margemGuardada,
    semCusto: calc == null,
    linha: r,
  };
}

async function cadastroTabelas(client: PoolClient, p: PedidoNormal) {
  const cad = await client.query(`SELECT tipo, descricao, calculo_como FROM cad_tabela_preco WHERE tipo = ANY($1::int[])`, [[p.origem, p.destino]]);
  const dst = cad.rows.find((r: any) => Number(r.tipo) === p.destino);
  const org = cad.rows.find((r: any) => Number(r.tipo) === p.origem);
  if (!dst) throw new ValidacaoTabelaPreco(`Tabela ${p.destino} não cadastrada.`);
  if (!org) throw new ValidacaoTabelaPreco(`Tabela de origem ${p.origem} não cadastrada.`);
  return { dst, org };
}

/** Regra de cálculo que a tabela de destino passa a usar ao receber linhas novas (8/9 sem calculo_como). */
const regraDaOrigem = (org: any) => (Number(org.tipo) <= 7 ? Number(org.tipo) : org.calculo_como != null ? Number(org.calculo_como) : 6);

export async function previaLote(client: PoolClient, pedido: PedidoLote) {
  const p = normalizarPedido(pedido);
  const { dst, org } = await cadastroTabelas(client, p);
  const w = whereFiltros(p, 2);
  const base = `FROM dbformacaoprvenda f JOIN dbprod p ON p.codprod = f."CODPROD"
                LEFT JOIN dbformacaoprvenda d ON d."CODPROD" = f."CODPROD" AND d."TIPOPRECO" = $1
               WHERE ${w.sql}`;
  const params = [p.destino, ...w.params];
  const cont = await client.query(
    `SELECT COUNT(*)::int AS total, COUNT(d."CODPROD")::int AS com_destino ${base}`,
    params,
  );
  const total = Number(cont.rows[0]?.total || 0);
  const comDestino = Number(cont.rows[0]?.com_destino || 0);
  const semDestino = total - comDestino;

  const regra = await carregarRegraCalculo(client);
  const regraDestino = p.destino > 7 && dst.calculo_como == null ? regraDaOrigem(org) : regra(p.destino);
  const amostra = await client.query(`${SELECT_LINHAS} ${base} AND ${condAcao(p)} ORDER BY f."CODPROD" LIMIT 30`, params);

  let refsNaoEncontradas: string[] = [];
  if (p.filtros.refs.length) {
    const r = await client.query(
      `SELECT x.ref FROM unnest($1::text[]) AS x(ref)
        WHERE NOT EXISTS (SELECT 1 FROM dbprod p WHERE upper(btrim(p.ref)) = x.ref OR p.codprod = x.ref)`,
      [p.filtros.refs],
    );
    refsNaoEncontradas = r.rows.map((x: any) => x.ref);
  }

  return {
    origem: { tipo: p.origem, descricao: String(org.descricao).trim() },
    destino: { tipo: p.destino, descricao: String(dst.descricao).trim() },
    ajuste: p.ajuste,
    substituir: p.substituir,
    total,
    alterar: p.substituir ? comDestino : 0,
    manter: p.substituir ? 0 : comDestino,
    criar: p.destino >= TIPO_MIN_NOVA ? semDestino : 0,
    semLinha: p.destino >= TIPO_MIN_NOVA ? 0 : semDestino,
    refsNaoEncontradas,
    amostra: amostra.rows.map((r: any) => {
      const c = calcular(r, p, regraDestino);
      return {
        codprod: c.codprod, ref: c.ref, descr: c.descr, acao: c.acao, precoOrigem: c.precoOrigem,
        precoAtual: c.precoAtual, margemAtual: c.margemAtual, precoNovo: c.precoNovo, margemNova: c.margemNova, semCusto: c.semCusto,
      };
    }),
  };
}

export interface ResultadoParte {
  loteId: number;
  processados: number;
  criados: number;
  alterados: number;
  semCusto: number;
  proximo: string | null;
  total?: number;
}

/**
 * Aplica UMA parte do lote (abre e fecha a própria transação). 1ª chamada: { pedido } — cria o lote.
 * Seguintes: { loteId, depois } — o pedido é lido do lote gravado (não do corpo da requisição).
 */
export async function aplicarParte(
  client: PoolClient,
  args: { pedido?: PedidoLote; loteId?: number; depois?: string | null; lote?: number },
  usuario: string,
): Promise<ResultadoParte> {
  const tam = Math.min(Math.max(Number(args.lote) || LOTE_PADRAO, 100), LOTE_MAX);
  await client.query('BEGIN');
  try {
    let loteId = Number(args.loteId) || 0;
    let p: PedidoNormal;
    let total: number | undefined;
    if (!loteId) {
      p = normalizarPedido(args.pedido as PedidoLote);
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('preencher_tabela_preco'), $1::int)`, [p.destino]);
      const { dst, org } = await cadastroTabelas(client, p);
      const andamento = await client.query(
        `SELECT id FROM cad_preco_lote WHERE destino = $1 AND situacao = 'andamento' AND criado_em > now() - interval '30 minutes'`,
        [p.destino],
      );
      if (andamento.rows.length) {
        throw new ValidacaoTabelaPreco(`Já há um lote em andamento na tabela ${p.destino} (#${andamento.rows[0].id}). Aguarde terminar.`);
      }
      // Tabela nova recebendo linhas pela 1ª vez: passa a calcular como a origem (igual ao "Preencher").
      if (p.destino >= TIPO_MIN_NOVA && dst.calculo_como == null) {
        const regra = regraDaOrigem(org);
        await client.query(`UPDATE cad_tabela_preco SET calculo_como = $2, alterado_em = now(), alterado_por = $3 WHERE tipo = $1`, [p.destino, regra, usuario || null]);
        await client.query(
          `INSERT INTO cad_tabela_preco_log (tipo, campo, valor_anterior, valor_novo, usuario) VALUES ($1,'calculo_como',NULL,$2,$3)`,
          [p.destino, String(regra), usuario || null],
        );
      }
      const w = whereFiltros(p, 2);
      const t = await client.query(
        `SELECT COUNT(*)::int AS n FROM dbformacaoprvenda f JOIN dbprod p ON p.codprod = f."CODPROD"
           LEFT JOIN dbformacaoprvenda d ON d."CODPROD" = f."CODPROD" AND d."TIPOPRECO" = $1
          WHERE ${w.sql} AND ${condAcao(p)}`,
        [p.destino, ...w.params],
      );
      total = Number(t.rows[0]?.n || 0);
      if (!total) throw new ValidacaoTabelaPreco('Nenhum produto a criar ou alterar com esses filtros.');
      const ins = await client.query(
        `INSERT INTO cad_preco_lote (origem, destino, ajuste_pct, substituir, filtros, usuario)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [p.origem, p.destino, p.ajuste, p.substituir, JSON.stringify(p.filtros), usuario || null],
      );
      loteId = Number(ins.rows[0].id);
    } else {
      const l = await client.query(`SELECT * FROM cad_preco_lote WHERE id = $1`, [loteId]);
      const x = l.rows[0];
      if (!x) throw new ValidacaoTabelaPreco(`Lote ${loteId} não encontrado.`);
      if (x.situacao !== 'andamento') throw new ValidacaoTabelaPreco(`O lote ${loteId} já está ${x.situacao}.`);
      p = normalizarPedido({ origem: x.origem, destino: x.destino, ajustePct: Number(x.ajuste_pct), substituir: x.substituir, filtros: x.filtros || {} });
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('preencher_tabela_preco'), $1::int)`, [p.destino]);
    }

    const { dst, org } = await cadastroTabelas(client, p);
    const regra = await carregarRegraCalculo(client);
    const regraDestino = p.destino > 7 && dst.calculo_como == null ? regraDaOrigem(org) : regra(p.destino);

    const w = whereFiltros(p, 3);
    const sel = await client.query(
      `${SELECT_LINHAS}
         FROM dbformacaoprvenda f JOIN dbprod p ON p.codprod = f."CODPROD"
         LEFT JOIN dbformacaoprvenda d ON d."CODPROD" = f."CODPROD" AND d."TIPOPRECO" = $1
        WHERE ${w.sql} AND ${condAcao(p)} AND ($2::text IS NULL OR f."CODPROD" > $2)
        ORDER BY f."CODPROD" LIMIT ${tam}`,
      [p.destino, args.depois ? String(args.depois) : null, ...w.params],
    );
    const linhas = sel.rows.map((r: any) => calcular(r, p, regraDestino));
    const upd = linhas.filter((l) => l.acao === 'U');
    const nov = linhas.filter((l) => l.acao === 'I');
    const semCusto = linhas.filter((l) => l.semCusto).length;

    if (linhas.length) {
      await client.query(
        `INSERT INTO cad_preco_lote_item (lote_id, codprod, acao, preco_anterior, margem_anterior, preco_novo, margem_nova)
         SELECT $1, u.cod, u.acao, u.pa, u.ma, u.pn, u.mn
           FROM unnest($2::text[], $3::text[], $4::numeric[], $5::numeric[], $6::numeric[], $7::numeric[]) AS u(cod, acao, pa, ma, pn, mn)
         ON CONFLICT (lote_id, codprod) DO NOTHING`,
        [
          loteId,
          linhas.map((l) => l.codprod),
          linhas.map((l) => l.acao),
          linhas.map((l) => (l.acao === 'U' ? l.linha.d_preco : null)),
          linhas.map((l) => (l.acao === 'U' ? l.linha.d_margem : null)),
          linhas.map((l) => l.precoNovo.toFixed(2)),
          linhas.map((l) => (l.margemNova == null ? null : l.margemNova.toFixed(2))),
        ],
      );
    }
    let alterados = 0;
    if (upd.length) {
      const r = await client.query(
        `UPDATE dbformacaoprvenda d SET "PRECOVENDA" = u.pn, "MARGEMLIQUIDA" = COALESCE(u.mn, d."MARGEMLIQUIDA")
           FROM unnest($2::text[], $3::numeric[], $4::numeric[]) AS u(cod, pn, mn)
          WHERE d."CODPROD" = u.cod AND d."TIPOPRECO" = $1`,
        [p.destino, upd.map((l) => l.codprod), upd.map((l) => l.precoNovo.toFixed(2)), upd.map((l) => (l.margemNova == null ? null : l.margemNova.toFixed(2)))],
      );
      alterados = r.rowCount ?? 0;
    }
    let criados = 0;
    if (nov.length) {
      const r = await client.query(
        `INSERT INTO dbformacaoprvenda ("CODPROD","TIPOPRECO","MARGEMLIQUIDA","PRECOVENDA",${COLS.map((c) => `"${c}"`).join(',')})
         SELECT u.cod, $2::numeric, u.m, u.pv, ${COLS.map((c) => `u."${c}"`).join(', ')}
           FROM unnest($1::text[], $3::numeric[], $4::numeric[], ${COLS.map((_, i) => `$${i + 5}::numeric[]`).join(', ')})
                AS u(cod, m, pv, ${COLS.map((c) => `"${c}"`).join(', ')})
         ON CONFLICT ("CODPROD","TIPOPRECO") DO NOTHING`,
        [
          nov.map((l) => l.codprod),
          p.destino,
          nov.map((l) => (l.margemNova == null ? null : l.margemNova.toFixed(2))),
          nov.map((l) => l.precoNovo.toFixed(2)),
          ...COLS.map((c) => nov.map((l) => l.linha[`f_${c}`])),
        ],
      );
      criados = r.rowCount ?? 0;
    }

    const terminou = sel.rows.length < tam;
    await client.query(
      `UPDATE cad_preco_lote SET criados = criados + $2, alterados = alterados + $3, sem_custo = sem_custo + $4,
              situacao = CASE WHEN $5 THEN 'concluido' ELSE situacao END,
              concluido_em = CASE WHEN $5 THEN now() ELSE concluido_em END
        WHERE id = $1`,
      [loteId, criados, alterados, semCusto, terminou],
    );
    if (terminou) {
      const l = (await client.query(`SELECT criados, alterados FROM cad_preco_lote WHERE id = $1`, [loteId])).rows[0];
      await client.query(
        `INSERT INTO cad_tabela_preco_log (tipo, campo, valor_anterior, valor_novo, usuario) VALUES ($1,'preços em lote',NULL,$2,$3)`,
        [
          p.destino,
          `lote #${loteId}: a partir de ${p.origem} - ${String(org.descricao).trim()} · ajuste ${p.ajuste.toLocaleString('pt-BR')}% · ` +
            `${Number(l.criados).toLocaleString('pt-BR')} criados, ${Number(l.alterados).toLocaleString('pt-BR')} alterados`,
          usuario || null,
        ],
      );
    }
    await client.query('COMMIT');
    return {
      loteId,
      processados: sel.rows.length,
      criados,
      alterados,
      semCusto,
      proximo: terminou ? null : linhas[linhas.length - 1].codprod,
      total,
    };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  }
}

/** Volta os preços do lote. Só mexe no que ainda está com o preço que o lote gravou. */
export async function desfazerLote(client: PoolClient, loteId: number, usuario: string) {
  await client.query('BEGIN');
  try {
    const l = (await client.query(`SELECT * FROM cad_preco_lote WHERE id = $1 FOR UPDATE`, [loteId])).rows[0];
    if (!l) throw new ValidacaoTabelaPreco(`Lote ${loteId} não encontrado.`);
    if (l.situacao === 'desfeito') throw new ValidacaoTabelaPreco(`O lote ${loteId} já foi desfeito.`);
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('preencher_tabela_preco'), $1::int)`, [Number(l.destino)]);

    const u = await client.query(
      `UPDATE dbformacaoprvenda d SET "PRECOVENDA" = i.preco_anterior, "MARGEMLIQUIDA" = i.margem_anterior
         FROM cad_preco_lote_item i
        WHERE i.lote_id = $1 AND i.acao = 'U' AND d."CODPROD" = i.codprod AND d."TIPOPRECO" = $2
          AND d."PRECOVENDA" = i.preco_novo`,
      [loteId, Number(l.destino)],
    );
    const del = await client.query(
      `DELETE FROM dbformacaoprvenda d USING cad_preco_lote_item i
        WHERE i.lote_id = $1 AND i.acao = 'I' AND d."CODPROD" = i.codprod AND d."TIPOPRECO" = $2
          AND d."PRECOVENDA" = i.preco_novo`,
      [loteId, Number(l.destino)],
    );
    const tot = Number((await client.query(`SELECT COUNT(*)::int AS n FROM cad_preco_lote_item WHERE lote_id = $1`, [loteId])).rows[0].n);
    const voltados = (u.rowCount ?? 0) + (del.rowCount ?? 0);
    const ignorados = tot - voltados;
    await client.query(
      `UPDATE cad_preco_lote SET situacao = 'desfeito', desfeito_por = $2, desfeito_em = now(), desfeito_qtd = $3, desfeito_ignorados = $4 WHERE id = $1`,
      [loteId, usuario || null, voltados, ignorados],
    );
    await client.query(
      `INSERT INTO cad_tabela_preco_log (tipo, campo, valor_anterior, valor_novo, usuario) VALUES ($1,'preços em lote',NULL,$2,$3)`,
      [Number(l.destino), `lote #${loteId} desfeito: ${voltados.toLocaleString('pt-BR')} preços voltaram` +
        (ignorados ? `, ${ignorados.toLocaleString('pt-BR')} mantidos (alterados depois do lote)` : ''), usuario || null],
    );
    await client.query('COMMIT');
    return { voltados, ignorados };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  }
}

export async function listarLotes(client: PoolClient, destino?: number | null) {
  const r = await client.query(
    `SELECT l.*, (SELECT descricao FROM cad_tabela_preco t WHERE t.tipo = l.origem) AS origem_descr,
            (SELECT descricao FROM cad_tabela_preco t WHERE t.tipo = l.destino) AS destino_descr
       FROM cad_preco_lote l
      WHERE ($1::int IS NULL OR l.destino = $1)
      ORDER BY l.id DESC LIMIT 100`,
    [destino ?? null],
  );
  return r.rows;
}

/** Grupos e marcas para os filtros da tela. */
export async function opcoesFiltros(client: PoolClient) {
  const [g, m] = await Promise.all([
    client.query(`SELECT btrim(codgpp) AS cod, btrim(COALESCE(descr,'')) AS descr FROM dbgpprod ORDER BY descr`),
    client.query(`SELECT btrim(codmarca) AS cod, btrim(COALESCE(descr,'')) AS descr FROM dbmarcas ORDER BY descr`),
  ]);
  return { grupos: g.rows, marcas: m.rows };
}
