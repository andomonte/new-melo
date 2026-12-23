// src/pages/api/gruposProduto/get.ts
// Lista os grupos de produtos. GET: pesquisa simples (?search=). POST: pesquisa + filtros da grade.

import { NextApiRequest, NextApiResponse } from 'next';
import { PoolClient } from 'pg';
import { getPgPoolPorNomeFilial } from '@/lib/pg';
import { serializeBigInt } from '@/utils/serializeBigInt';
import { parseCookies } from 'nookies';

type Filtro = { campo: string; tipo: string; valor?: unknown };

// Comprador e vendedor aparecem como "código - nome"; o filtro compara com o mesmo texto.
const COMPRADOR = `CASE WHEN cp.nome IS NULL THEN g.codcomprador ELSE trim(g.codcomprador) || ' - ' || trim(cp.nome) END`;
const VENDEDOR = `CASE WHEN v.nome IS NULL THEN g.codvend ELSE trim(g.codvend) || ' - ' || trim(v.nome) END`;

/** Colunas da grade que podem ser filtradas → expressão SQL (lista fechada). */
const COLUNAS: Record<string, string> = {
  codgpp: 'g.codgpp',
  descr: 'g.descr',
  codvend: VENDEDOR,
  codcomprador: COMPRADOR,
  ...Object.fromEntries(
    [
      'descbalcao', 'dscrev30', 'dscrev45', 'dscrev60', 'dscrv30', 'dscrv45', 'dscrv60',
      'dscbv30', 'dscbv45', 'dscbv60', 'dscpv30', 'dscpv45', 'dscpv60', 'comgpp', 'comgpptmk',
      'comgppextmk', 'codseg', 'diasreposicao', 'ramonegocio', 'gpp_id', 'p_comercial',
      'v_marketing', 'codgpc', 'margem_min_venda', 'margem_med_venda', 'margem_ide_venda',
      'bloquear_preco', 'codgrupai', 'codgrupoprod',
    ].map((c) => [c, `g.${c}`]),
  ),
  DSCBALCAO: 'g."DSCBALCAO"',
};

const DE = `FROM dbgpprod g
      LEFT JOIN dbcompradores cp ON cp.codcomprador = g.codcomprador
      LEFT JOIN dbvend v ON v.codvend = g.codvend`;

function montarWhere(search: string, filtros: Filtro[]) {
  const args: unknown[] = [];
  const grupos: string[] = [];
  if (search) {
    args.push(`%${search}%`);
    const n = args.length;
    grupos.push(
      `(g.codgpp ILIKE $${n} OR g.descr ILIKE $${n} OR g.codcomprador ILIKE $${n} OR cp.nome ILIKE $${n} OR g.codvend ILIKE $${n} OR v.nome ILIKE $${n})`,
    );
  }
  // Filtros do mesmo campo se juntam com OR; campos diferentes, com AND.
  const porCampo = new Map<string, string[]>();
  for (const f of Array.isArray(filtros) ? filtros : []) {
    const col = COLUNAS[f?.campo];
    if (!col) continue;
    const valor = String(f.valor ?? '');
    let cond: string | null = null;
    const p = (v: string) => {
      args.push(v);
      return `$${args.length}`;
    };
    switch (f.tipo) {
      case 'igual': cond = `${col}::text = ${p(valor)}`; break;
      case 'diferente': cond = `${col}::text IS DISTINCT FROM ${p(valor)}`; break;
      case 'contém': cond = `${col}::text ILIKE ${p(`%${valor}%`)}`; break;
      case 'começa': cond = `${col}::text ILIKE ${p(`${valor}%`)}`; break;
      case 'termina': cond = `${col}::text ILIKE ${p(`%${valor}`)}`; break;
      case 'nulo': cond = `NULLIF(trim(${col}::text), '') IS NULL`; break;
      case 'nao_nulo': cond = `NULLIF(trim(${col}::text), '') IS NOT NULL`; break;
      case 'maior':
      case 'maior_igual':
      case 'menor':
      case 'menor_igual': {
        const op = { maior: '>', maior_igual: '>=', menor: '<', menor_igual: '<=' }[f.tipo];
        const num = Number(valor.replace(',', '.'));
        // número compara como número; texto (códigos), como texto
        cond = Number.isFinite(num) && valor.trim() !== ''
          ? `(CASE WHEN ${col}::text ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN ${col}::text::numeric END) ${op} ${p(String(num))}::numeric`
          : `${col}::text ${op} ${p(valor)}`;
        break;
      }
      default: break;
    }
    if (!cond) continue;
    porCampo.set(f.campo, [...(porCampo.get(f.campo) || []), cond]);
  }
  porCampo.forEach((conds) => grupos.push(`(${conds.join(' OR ')})`));
  return { where: grupos.length ? `WHERE ${grupos.join(' AND ')}` : '', args };
}

export default async function handle(req: NextApiRequest, res: NextApiResponse): Promise<void> {
  const fonte: Record<string, any> = req.method === 'POST' ? { ...req.query, ...(req.body || {}) } : req.query;
  const pageNumber = Math.max(1, parseInt(String(fonte.page ?? '1'), 10) || 1);
  const perPageNumber = Math.max(1, parseInt(String(fonte.perPage ?? '9999'), 10) || 9999);
  const search = String(fonte.search ?? '').trim();
  const filtros: Filtro[] = Array.isArray(fonte.filtros) ? fonte.filtros : [];

  const cookies = parseCookies({ req });
  const filial = cookies.filial_melo;
  if (!filial) {
    return res.status(400).json({ error: 'Filial não informada no cookie' });
  }

  let client: PoolClient | undefined;
  try {
    const pool = await getPgPoolPorNomeFilial(filial);
    client = await pool.connect();

    const offset = (pageNumber - 1) * perPageNumber;
    const { where, args } = montarWhere(search, filtros);

    const gruposProdutosResult = await client.query(
      `
      SELECT g.codgpp, g.descr, g.codvend, trim(v.nome) AS vendedor_nome, g.descbalcao, g.dscrev30, g.dscrev45, g.dscrev60,
             g.dscrv30, g.dscrv45, g.dscrv60, g.dscbv30, g.dscbv45, g.dscbv60, g.dscpv30, g.dscpv45, g.dscpv60,
             g.comgpp, g.comgpptmk, g.comgppextmk, g.codseg, g.diasreposicao, g.codcomprador,
             trim(cp.nome) AS comprador_nome, g.ramonegocio, g.gpp_id, g.p_comercial, g.v_marketing, g.codgpc,
             g.margem_min_venda, g.margem_med_venda, g.margem_ide_venda, g.bloquear_preco, g.codgrupai,
             g.codgrupoprod, g."DSCBALCAO"
      ${DE}
      ${where}
      ORDER BY g.codgpp
      OFFSET $${args.length + 1}
      LIMIT $${args.length + 2}
    `,
      [...args, offset, perPageNumber],
    );

    const countResult = await client.query(`SELECT COUNT(*) AS total ${DE} ${where}`, args);
    const total = parseInt(countResult.rows[0].total, 10);

    res.status(200).json({
      data: gruposProdutosResult.rows.map((grupo) => serializeBigInt(grupo)),
      meta: {
        total,
        lastPage: total > 0 ? Math.ceil(total / perPageNumber) : 1,
        currentPage: total > 0 ? pageNumber : 1,
        perPage: perPageNumber,
      },
    });
  } catch (error) {
    console.error('Erro ao buscar grupos de produtos:', error);
    res.status(500).json({ error: 'Erro ao buscar grupos de produtos' });
  } finally {
    if (client) client.release();
  }
}
