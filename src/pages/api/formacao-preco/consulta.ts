import type { NextApiRequest, NextApiResponse } from 'next';
import type { PoolClient } from 'pg';
import { getPgPoolFilial } from '@/lib/pg';
import { colunaPreco } from '@/lib/produtos/tabelasPreco';
import { listarTabelasPreco } from '@/lib/produtos/tabelasPrecoServidor';

/**
 * POST /api/formacao-preco/consulta  — só leitura.
 * Body: { page, perPage, busca, filtros: [{campo, tipo, valor}], ordem?: {col, dir}, status?, somenteCodigos? }
 *   somenteCodigos: devolve só os códigos do filtro (até 20.000), para selecionar e ajustar em lote.
 *
 * Uma linha por produto com o preço de cada tabela lado a lado (dbformacaoprvenda), custo base
 * e estoque. Alterar preço fica na Análise de Margem.
 *
 * Busca e filtros no padrão da tela de Produtos:
 *   espaço = E (todas as palavras) · ';' = OU · ex.: "alavanca fiat;retentor".
 * Nas colunas de preço, "É nulo" = sem preço na tabela (sem linha ou preço zerado).
 * As colunas de preço vêm do cadastro Tabelas de Preço (todas, ativas e inativas); a resposta traz `tabelas`.
 */

type Tipo = 'texto' | 'numero';
interface Coluna {
  sql: string;
  tipo: Tipo;
  preco?: boolean;
}

const CUSTO = `ROUND(COALESCE(p.prcompra,0) * CASE WHEN p.dolar = 'S' AND COALESCE(p.txdolarcompra,0) > 0
                 THEN p.txdolarcompra ELSE 1 END, 2)`;

const COLUNAS_FIXAS: Record<string, Coluna> = {
  ref: { sql: `p.ref`, tipo: 'texto' },
  codprod: { sql: `p.codprod`, tipo: 'texto' },
  descr: { sql: `p.descr`, tipo: 'texto' },
  marca: {
    sql: `(p.codmarca || ' - ' || COALESCE((SELECT m.descr FROM dbmarcas m WHERE m.codmarca = p.codmarca LIMIT 1), ''))`,
    tipo: 'texto',
  },
  grupo: {
    sql: `(p.codgpp || ' - ' || COALESCE((SELECT g.descr FROM dbgpprod g WHERE g.codgpp = p.codgpp LIMIT 1), ''))`,
    tipo: 'texto',
  },
  custo: { sql: CUSTO, tipo: 'numero' },
  estoque: { sql: `COALESCE(p.qtest,0)`, tipo: 'numero' },
  reservada: { sql: `COALESCE(p.qtdreservada,0)`, tipo: 'numero' },
  disponivel: {
    sql: `(COALESCE(p.qtest,0) - COALESCE(p.qtdreservada,0))`,
    tipo: 'numero',
  },
};

/** Colunas da consulta + pivô dos preços (uma consulta indexada por CODPROD+TIPOPRECO) para as tabelas dadas. */
function montarColunas(tipos: number[]) {
  const colunas: Record<string, Coluna> = { ...COLUNAS_FIXAS };
  for (const t of tipos)
    colunas[colunaPreco(t)] = { sql: `fp.p${t}`, tipo: 'numero', preco: true };
  const pivo = `LEFT JOIN LATERAL (
    SELECT ${tipos.length ? tipos.map((t) => `MAX(CASE WHEN f."TIPOPRECO" = ${t} THEN f."PRECOVENDA" END) AS p${t}`).join(', ') : 'NULL::numeric AS nenhuma'}
      FROM dbformacaoprvenda f WHERE f."CODPROD" = p.codprod
  ) fp ON TRUE`;
  return { colunas, pivo };
}

const MAX_POR_PAGINA = 20000;
/** "Selecionar todo o filtro" da Consulta de Preços (ajuste de preço em lote). */
const MAX_CODIGOS = 20000;

/** "a b;c" → [[a,b],[c]] (grupos OU de termos E). */
const grupos = (valor: string) =>
  String(valor ?? '')
    .split(';')
    .map((g) =>
      g
        .trim()
        .split(/\s+/)
        .map((t) => t.replace(/%/g, '').trim())
        .filter(Boolean),
    )
    .filter((g) => g.length > 0);

const numero = (v: string) => {
  const bruto = String(v ?? '').trim();
  // "1.234,56" → 1234.56 · "129,86" → 129.86 · "129.86" → 129.86
  const s = bruto.includes(',')
    ? bruto.replace(/\./g, '').replace(',', '.')
    : bruto;
  const n = Number(s);
  return s !== '' && Number.isFinite(n) ? n : null;
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).json({ error: 'Método não permitido' });
  }
  const body = req.body || {};
  const page = Math.max(1, Number(body.page) || 1);
  const perPage = Math.min(
    MAX_POR_PAGINA,
    Math.max(1, Number(body.perPage) || 20),
  );
  const status = String(body.status || 'ativo');

  let client: PoolClient | undefined;
  try {
    const pool = await getPgPoolFilial(req);
    client = await pool.connect();
    const tabelas = await listarTabelasPreco(client);
    const tipos = tabelas
      .map((t) => Number(t.tipo))
      .filter((t) => Number.isInteger(t) && t >= 0);
    const { colunas: COLUNAS, pivo: PIVO } = montarColunas(tipos);

    const where: string[] = [];
    const params: any[] = [];
    const p = (v: any) => {
      params.push(v);
      return `$${params.length}`;
    };
    let usaPivo = false;

    if (status === 'inativo') where.push(`p.inf = 'D'`);
    else if (status !== 'todos') where.push(`p.inf IS DISTINCT FROM 'D'`);

    // Busca geral: código, referência ou descrição.
    const gBusca = grupos(body.busca);
    if (gBusca.length) {
      where.push(
        `(${gBusca
          .map(
            (termos) =>
              `(${termos
                .map((t) => {
                  const x = p(`%${t}%`);
                  return `(p.codprod ILIKE ${x} OR p.ref ILIKE ${x} OR p.descr ILIKE ${x})`;
                })
                .join(' AND ')})`,
          )
          .join(' OR ')})`,
      );
    }

    for (const f of Array.isArray(body.filtros) ? body.filtros : []) {
      const col = COLUNAS[String(f?.campo || '').trim()];
      if (!col) continue;
      if (col.preco) usaPivo = true;
      const tipo = String(f.tipo || 'contém');
      const valor = String(f.valor ?? '');
      const expr = col.sql;

      if (tipo === 'nulo') {
        where.push(col.preco ? `COALESCE(${expr},0) <= 0` : `${expr} IS NULL`);
        continue;
      }
      if (tipo === 'nao_nulo') {
        where.push(
          col.preco ? `COALESCE(${expr},0) > 0` : `${expr} IS NOT NULL`,
        );
        continue;
      }
      if (!valor.trim()) continue;

      const ops: Record<string, string> = {
        igual: '=',
        diferente: '<>',
        maior: '>',
        maior_igual: '>=',
        menor: '<',
        menor_igual: '<=',
      };
      if (ops[tipo]) {
        if (col.tipo === 'numero') {
          const n = numero(valor);
          if (n == null) continue;
          where.push(`${expr} ${ops[tipo]} ${p(n)}::numeric`);
        } else {
          where.push(`UPPER(${expr}) ${ops[tipo]} UPPER(${p(valor.trim())})`);
        }
        continue;
      }
      const padrao =
        tipo === 'começa'
          ? (t: string) => `${t}%`
          : tipo === 'termina'
            ? (t: string) => `%${t}`
            : (t: string) => `%${t}%`;
      const texto = col.tipo === 'numero' ? `${expr}::text` : expr;
      const g = grupos(valor);
      if (!g.length) continue;
      where.push(
        `(${g.map((termos) => `(${termos.map((t) => `${texto} ILIKE ${p(padrao(t))}`).join(' AND ')})`).join(' OR ')})`,
      );
    }

    // Ordenação (coluna da lista acima; padrão descrição).
    const ordCol = COLUNAS[String(body.ordem?.col || '')];
    const dir = body.ordem?.dir === 'desc' ? 'DESC' : 'ASC';
    if (ordCol?.preco) usaPivo = true;
    const orderBy = ordCol
      ? `${ordCol.sql} ${dir} NULLS LAST, p.codprod`
      : `p.descr, p.codprod`;

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const fromFiltro = `dbprod p ${usaPivo ? PIVO : ''}`;

    const total = Number(
      (
        await client.query(
          `SELECT COUNT(*)::int AS n FROM ${fromFiltro} ${whereSql}`,
          params,
        )
      ).rows[0]?.n || 0,
    );

    // "Selecionar todo o filtro": só os códigos (até o máximo do ajuste em lote).
    if (body.somenteCodigos) {
      const r = await client.query(
        `SELECT p.codprod FROM ${fromFiltro} ${whereSql} ORDER BY ${orderBy} LIMIT ${p(MAX_CODIGOS + 1)}`,
        params,
      );
      const codigos = r.rows.map((x: any) => String(x.codprod).trim());
      return res.status(200).json({
        codigos: codigos.slice(0, MAX_CODIGOS),
        total,
        limitado: codigos.length > MAX_CODIGOS,
        limite: MAX_CODIGOS,
      });
    }

    // 1) a página de códigos já filtrada/ordenada; 2) os dados completos só dessa página.
    const pagina = `SELECT s.codprod, ROW_NUMBER() OVER () AS ord FROM (
                      SELECT p.codprod FROM ${fromFiltro} ${whereSql}
                       ORDER BY ${orderBy}
                       LIMIT ${p(perPage)} OFFSET ${p((page - 1) * perPage)}) s`;
    const campos = Object.entries(COLUNAS)
      .map(([k, c]) => `${c.sql} AS "${k}"`)
      .join(', ');
    const dados = await client.query(
      `WITH pg AS (${pagina})
       SELECT ${campos}
         FROM pg JOIN dbprod p ON p.codprod = pg.codprod
         ${PIVO}
        ORDER BY pg.ord`,
      params,
    );

    const data = dados.rows.map((r: any) => {
      const o: Record<string, any> = {};
      for (const [k, c] of Object.entries(COLUNAS)) {
        const v = r[k];
        o[k] = c.tipo === 'numero' ? (v == null ? null : Number(v)) : (v ?? '');
      }
      return o;
    });

    return res.status(200).json({
      tabelas: tabelas.map((t) => ({
        tipo: t.tipo,
        descricao: t.descricao,
        ativa: t.ativa,
      })),
      data,
      meta: {
        total,
        currentPage: page,
        perPage,
        lastPage: Math.max(1, Math.ceil(total / perPage)),
      },
    });
  } catch (error) {
    console.error('Erro na consulta de preços:', error);
    return res
      .status(500)
      .json({
        error:
          error instanceof Error
            ? error.message
            : 'Erro ao consultar os preços.',
      });
  } finally {
    client?.release();
  }
}
