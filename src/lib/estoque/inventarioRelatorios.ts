// src/lib/estoque/inventarioRelatorios.ts
//
// Estoque › Inventário › Relatórios (tela RelatorioPadrao, API /api/estoque/inventario-relatorios).
// "Inventariados" e "Não inventariados" portam a tela Relatórios do INVENTARIO.exe
// (INVENTARIO_MELO.CONSULTA_SIT_INVENTARIADO); divergências, resultado e folha são do web.
//
// Contagens = histórico do Delphi (dbinventario_melo sem inventario_item_id, sem as linhas
// repetidas, como o DISTINCT do Delphi) + itens contados no web (est_inventario_item). Uma
// contagem corrigida aparece uma vez, com o ajuste somado; a desfeita não aparece.

import { RelatorioValidacaoError, type ColunaDef, type Consultavel, type FiltroDef, type Relatorio } from '@/lib/relatorios/tipos';
import { diaIso, hora, moeda, numerar, periodo, qtd } from '@/lib/relatorios/gerenciais/_utilA';
import { escLike, localValido, sqlLocalPrincipal, sqlRua, sqlSetor } from '@/lib/estoque/inventario';

/** Acima disto, quase sempre é o código de barras ou a referência digitada no campo da quantidade. */
const QTD_ABSURDA = 100_000;
const FIM_LOCAL = `(i.fim AT TIME ZONE 'America/Manaus')`;

/** Código usado no filtro para o produto sem marca ou sem grupo. */
const SEM_CODIGO = '-';
const COD_MARCA = `COALESCE(btrim(m.codmarca::text), '${SEM_CODIGO}')`;
const COD_GRUPO = `COALESCE(btrim(g.codgpp::text), '${SEM_CODIGO}')`;
const SEM_LOCAL = 'Sem localização';
/** O filtro de localização aceita o setor inteiro, a rua ou o endereço exato. */
const NIVEIS_LOCAL = [
  { nivel: 1, sql: `COALESCE(NULLIF(${sqlSetor('i.locacao')}, ''), '${SEM_LOCAL}')` },
  { nivel: 2, sql: `${sqlSetor('i.locacao')} || '/' || NULLIF(${sqlRua('i.locacao')}, '')` },
  { nivel: 3, sql: `NULLIF(btrim(i.locacao), '')` },
];

type Params = Record<string, any>;
const novoParams = () => {
  const params: unknown[] = [];
  return { params, val: (v: unknown) => `$${params.push(v)}` };
};

async function opcoesArmazem(db: Consultavel) {
  return (await db.query(
    `SELECT arm_id::int::text AS valor, btrim(arm_descricao) AS rotulo FROM cad_armazem WHERE COALESCE(arm_status, 'A') = 'A' ORDER BY arm_id`,
  )).rows;
}
async function opcoesInventario(db: Consultavel, soAbertos = false) {
  return (await db.query(
    `SELECT id::text AS valor, 'Nº ' || id || ' · ' || descricao || ' (' || to_char(criado_em AT TIME ZONE 'America/Manaus', 'DD/MM/YYYY')
            || CASE situacao WHEN 'A' THEN ', aberto' WHEN 'C' THEN ', cancelado' ELSE '' END || ')' AS rotulo
       FROM est_inventario ${soAbertos ? `WHERE situacao = 'A'` : ''} ORDER BY id DESC LIMIT 200`,
  )).rows;
}

const F_INVENTARIO: FiltroDef = {
  campo: 'inventario', rotulo: 'Inventário', tipo: 'select', padrao: '', ajuda: 'Com um inventário escolhido, o período não vale',
};
const F_ARMAZEM: FiltroDef = { campo: 'armazem', rotulo: 'Armazém', tipo: 'select', padrao: '' };
const F_MARCAS: FiltroDef = { campo: 'marcas', rotulo: 'Marcas', tipo: 'lookup', lookup: 'marca', multiplo: true, largura: 1, dependeDe: 'inventario' };
const F_GRUPOS: FiltroDef = { campo: 'grupos', rotulo: 'Grupos de produto', tipo: 'lookup', lookup: 'grupo', multiplo: true, largura: 1, dependeDe: 'inventario' };
const F_USUARIO: FiltroDef = { campo: 'usuario', rotulo: 'Contado por', tipo: 'lookup', lookup: 'usuario', multiplo: true, largura: 1, dependeDe: 'inventario' };
const FILTROS_CONTAGEM: FiltroDef[] = [
  { campo: 'periodo', rotulo: 'Período', tipo: 'periodo', padrao: { de: 'inicio_mes', ate: 'hoje' }, largura: 2 },
  F_INVENTARIO, F_ARMAZEM, F_MARCAS, F_GRUPOS,
  F_USUARIO,
  { campo: 'produto', rotulo: 'Produto', tipo: 'texto', ajuda: 'Código ou começo da referência' },
];

/** Contagens do filtro: uma linha por contagem, com produto, marca e armazém. */
async function contagens(db: Consultavel, p: Params): Promise<any[]> {
  if (!p.inventario && (!p.de || !p.ate)) throw new RelatorioValidacaoError('Informe o período ou escolha um inventário.');
  const { params, val } = novoParams();
  let delphi = 'false';
  let web: string;
  if (p.inventario) web = `i.inventario_id = ${val(p.inventario)}::bigint`;
  else {
    val(p.de);
    val(p.ate);
    delphi = periodo('h.data', 1, 2);
    web = periodo(FIM_LOCAL, 1, 2);
  }
  const cond = ['true'];
  if (p.armazem) cond.push(`c.arm_id = ${val(p.armazem)}::numeric`);
  if (p.marcas) cond.push(`${COD_MARCA} = ANY(${val(p.marcas)}::text[])`);
  if (p.grupos) cond.push(`${COD_GRUPO} = ANY(${val(p.grupos)}::text[])`);
  if (p.usuario) cond.push(`upper(btrim(c.usuario)) = ANY(${val(p.usuario)}::text[])`);
  if (p.produto) {
    cond.push(`(c.codprod = ${val(String(p.produto).padStart(6, '0'))}::text OR COALESCE(p.ref, c.ref) ILIKE ${val(`${escLike(p.produto)}%`)}::text)`);
  }
  const rows = (await db.query(
    `WITH c AS (
       SELECT DISTINCT lpad(btrim(h.codprod), GREATEST(6, length(btrim(h.codprod))), '0') AS codprod, h.usuario::text AS usuario,
              h.data AS momento, h.qtd_ant AS sistema, h.qtd_cont AS contada, h.met_invetario::text AS metodo, h.c_merc AS custo,
              h.pr_venda AS venda, h.arm_id, h.ref::text AS ref, h.descr::text AS descr, h.marca::text AS marca, NULL::text AS inventario
         FROM dbinventario_melo h
        WHERE h.inventario_item_id IS NULL AND ${delphi}
       UNION ALL
       SELECT i.codprod, i.usuario, ${FIM_LOCAL}, i.contada - i.ajuste, i.contada, i.metodo, u.c_merc, u.pr_venda, i.arm_id,
              NULL, NULL, NULL, COALESCE(v.descricao, 'Avulsa')
         FROM est_inventario_item i
         LEFT JOIN est_inventario v ON v.id = i.inventario_id
         LEFT JOIN LATERAL (SELECT h.c_merc, h.pr_venda FROM dbinventario_melo h
                             WHERE h.codprod = i.codprod AND h.inventario_item_id = i.id ORDER BY h.data DESC LIMIT 1) u ON true
        WHERE i.situacao = 'CONTADO' AND ${web}
     )
     SELECT c.codprod, COALESCE(btrim(p.ref), c.ref) AS ref, COALESCE(btrim(p.descr), c.descr) AS descr,
            COALESCE(btrim(m.descr), c.marca) AS marca, btrim(a.arm_descricao) AS armazem, c.usuario, ${diaIso('c.momento')} AS data,
            CASE WHEN c.momento <> date_trunc('day', c.momento) THEN ${hora('c.momento')} END AS hora,
            c.sistema, c.contada, c.contada - c.sistema AS ajuste,
            CASE WHEN c.metodo LIKE 'CODIGO%' THEN 'Leitor' ELSE 'Digitado' END AS metodo,
            COALESCE(c.custo, 0) AS custo, COALESCE(c.venda, 0) AS venda, COALESCE(c.inventario, 'Delphi') AS inventario
       FROM c
       LEFT JOIN dbprod p ON p.codprod = c.codprod
       LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
       LEFT JOIN dbgpprod g ON g.codgpp = p.codgpp
       LEFT JOIN cad_armazem a ON a.arm_id = c.arm_id
      WHERE ${cond.join(' AND ')}
      ORDER BY c.momento DESC, ref, c.codprod`,
    params,
  )).rows;
  return numerar(rows, ['sistema', 'contada', 'ajuste', 'custo', 'venda']);
}

const absurda = (l: any) => Math.abs(l.contada) >= QTD_ABSURDA || Math.abs(l.sistema) >= QTD_ABSURDA;
const listarAbsurdas = (ls: any[]) =>
  ls.slice(0, 5).map((l) => `${l.ref || l.codprod} (${qtd(l.sistema)} → ${qtd(l.contada)} em ${l.data.split('-').reverse().join('/')})`).join(', ')
  + (ls.length > 5 ? ` e mais ${ls.length - 5}` : '');
const acerto = (bateram: number, total: number) =>
  (total ? `${((100 * bateram) / total).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : '-');

const COL_PRODUTO: ColunaDef[] = [
  { campo: 'ref', titulo: 'Referência' }, { campo: 'codprod', titulo: 'Código' },
  { campo: 'descr', titulo: 'Descrição' }, { campo: 'marca', titulo: 'Marca' },
];

const inventariados: Relatorio = {
  slug: 'inventariados',
  titulo: 'Produtos inventariados',
  descricao: 'Todas as contagens do período, inclusive as feitas no Delphi. Contagem corrigida aparece uma vez, com a última quantidade; a desfeita não aparece.',
  filtros: FILTROS_CONTAGEM,
  paisagem: true,
  colunas: [
    { campo: 'data', titulo: 'Data', tipo: 'data' }, { campo: 'hora', titulo: 'Hora' }, ...COL_PRODUTO,
    { campo: 'sistema', titulo: 'No sistema', tipo: 'inteiro' }, { campo: 'contada', titulo: 'Contada', tipo: 'inteiro' },
    { campo: 'ajuste', titulo: 'Ajuste', tipo: 'inteiro', total: true },
    { campo: 'custo', titulo: 'Custo', tipo: 'moeda' }, { campo: 'venda', titulo: 'Preço de venda', tipo: 'moeda' },
    { campo: 'usuario', titulo: 'Contado por' }, { campo: 'metodo', titulo: 'Como' },
    { campo: 'armazem', titulo: 'Armazém' }, { campo: 'inventario', titulo: 'Inventário' },
  ],
  opcoes: async (db) => ({ armazem: await opcoesArmazem(db), inventario: await opcoesInventario(db) }),
  async executar(db, p) {
    const linhas = await contagens(db, p);
    const erradas = linhas.filter(absurda);
    const bateram = linhas.filter((l) => !l.ajuste).length;
    return {
      linhas,
      resumo: linhas.length
        ? [`${qtd(linhas.length)} contagem(ns) · ${qtd(new Set(linhas.map((l) => l.codprod)).size)} produto(s) · ${qtd(bateram)} bateram (${acerto(bateram, linhas.length)})`,
          ...(erradas.length ? [`Atenção: quantidade fora do normal distorce o total de ajuste (provável código digitado no campo da quantidade): ${listarAbsurdas(erradas)}.`] : [])]
        : [],
    };
  },
};

const divergencias: Relatorio = {
  slug: 'divergencias',
  titulo: 'Divergências',
  descricao: 'Só as contagens que deram diferença, da maior para a menor em valor. Valores pelo custo do produto no dia da contagem.',
  filtros: [
    ...FILTROS_CONTAGEM,
    { campo: 'tipo', rotulo: 'Diferença', tipo: 'select', padrao: '', vazio: 'Sobras e faltas', opcoes: [{ valor: 'S', rotulo: 'Só sobras' }, { valor: 'F', rotulo: 'Só faltas' }] },
    { campo: 'minimo', rotulo: 'A partir de (R$)', tipo: 'numero' },
  ],
  paisagem: true,
  colunas: [
    ...COL_PRODUTO,
    { campo: 'sistema', titulo: 'No sistema', tipo: 'inteiro' }, { campo: 'contada', titulo: 'Contada', tipo: 'inteiro' },
    { campo: 'sobra', titulo: 'Sobra', tipo: 'inteiro', total: true }, { campo: 'falta', titulo: 'Falta', tipo: 'inteiro', total: true },
    { campo: 'custo', titulo: 'Custo', tipo: 'moeda' },
    { campo: 'valor_sobra', titulo: 'Sobra R$', tipo: 'moeda', total: true }, { campo: 'valor_falta', titulo: 'Falta R$', tipo: 'moeda', total: true },
    { campo: 'data', titulo: 'Data', tipo: 'data' }, { campo: 'usuario', titulo: 'Contado por' },
    { campo: 'armazem', titulo: 'Armazém' }, { campo: 'inventario', titulo: 'Inventário' },
  ],
  opcoes: inventariados.opcoes,
  async executar(db, p) {
    const todas = await contagens(db, p);
    const erradas = todas.filter(absurda);
    const certas = todas.filter((l) => !absurda(l));
    const valor = (l: any) => l.valor_sobra + l.valor_falta;
    const linhas: any[] = certas
      .map((l) => {
        const sobra = Math.max(0, l.ajuste);
        const falta = Math.max(0, -l.ajuste);
        return { ...l, sobra, falta, valor_sobra: sobra * l.custo, valor_falta: falta * l.custo };
      })
      .filter((l) => l.ajuste && (p.tipo === 'S' ? l.sobra : p.tipo === 'F' ? l.falta : true) && valor(l) >= (p.minimo ?? 0))
      .sort((a, b) => valor(b) - valor(a));
    const soma = (c: string) => linhas.reduce((s, l) => s + l[c], 0);
    const bateram = certas.filter((l) => !l.ajuste).length;
    const semCusto = linhas.filter((l) => !l.custo).length;
    return {
      linhas,
      resumo: certas.length ? [
        `De ${qtd(certas.length)} contagem(ns), ${qtd(bateram)} bateram (${acerto(bateram, certas.length)}) e ${qtd(certas.length - bateram)} deram diferença`,
        `Nesta lista: sobra R$ ${moeda(soma('valor_sobra'))} · falta R$ ${moeda(soma('valor_falta'))} · resultado R$ ${moeda(soma('valor_sobra') - soma('valor_falta'))}`,
        ...(erradas.length ? [`Fora da lista e dos totais, por quantidade fora do normal (provável código digitado no campo da quantidade): ${listarAbsurdas(erradas)}.`] : []),
        ...(semCusto ? [`${qtd(semCusto)} diferença(s) sem custo gravado entram com valor zero.`] : []),
      ] : [],
    };
  },
};

const naoInventariados: Relatorio = {
  slug: 'naoInventariados',
  titulo: 'Não inventariados',
  descricao: 'Produtos ativos sem nenhuma contagem no período. Com um armazém escolhido, valem o estoque, a localização e as contagens dele; sem escolher, o estoque total.',
  filtros: [
    { campo: 'periodo', rotulo: 'Sem contagem de', tipo: 'periodo', obrigatorio: true, padrao: { de: '-365d', ate: 'hoje' }, largura: 2 },
    F_ARMAZEM,
    { campo: 'local', rotulo: 'Localização', tipo: 'texto', ajuda: 'Começo da localização, por exemplo DP1-P1/19' },
    F_MARCAS, F_GRUPOS,
    { campo: 'curva', rotulo: 'Curva', tipo: 'select', padrao: '', opcoes: ['A', 'B', 'C', 'D'].map((c) => ({ valor: c, rotulo: c })) },
    {
      campo: 'operador', rotulo: 'Estoque', tipo: 'select', padrao: '>',
      opcoes: [{ valor: '>', rotulo: 'Maior que' }, { valor: '=', rotulo: 'Igual a' }, { valor: 'T', rotulo: 'Qualquer quantidade' }],
    },
    { campo: 'quantidade', rotulo: 'Quantidade', tipo: 'numero', padrao: 0 },
  ],
  paisagem: true,
  colunas: [
    { campo: 'local', titulo: 'Localização' }, ...COL_PRODUTO, { campo: 'grupo', titulo: 'Grupo' }, { campo: 'curva', titulo: 'Curva' },
    { campo: 'estoque', titulo: 'Estoque', tipo: 'inteiro', total: true }, { campo: 'custo', titulo: 'Custo', tipo: 'moeda' },
    { campo: 'valor', titulo: 'Estoque em R$', tipo: 'moeda', total: true }, { campo: 'venda', titulo: 'Preço de venda', tipo: 'moeda' },
    { campo: 'ultima', titulo: 'Última contagem', tipo: 'data' }, { campo: 'dias', titulo: 'Dias sem contar', tipo: 'inteiro' },
  ],
  opcoes: async (db) => ({ armazem: await opcoesArmazem(db) }),
  async executar(db, p) {
    const semEstoque = p.operador === 'T' || (p.operador === '=' && !p.quantidade);
    if (semEstoque && !p.marcas && !p.grupos && !p.local) {
      throw new RelatorioValidacaoError('Para listar produtos sem estoque, escolha também uma marca, um grupo ou uma localização.');
    }
    const { params, val } = novoParams();
    val(p.de);
    val(p.ate);
    const arm = p.armazem ? `${val(p.armazem)}::numeric` : null;
    const estoque = arm ? 'COALESCE(ap.arp_qtest, 0)' : 'COALESCE(p.qtest, 0)';
    const cond = ['COALESCE(p.excluido, 0) <> 1', `COALESCE(p.inf, '') <> 'D'`, 'NOT EXISTS (SELECT 1 FROM feitas f WHERE f.codprod = p.codprod)'];
    if (p.operador !== 'T') cond.push(`${estoque} ${p.operador === '=' ? '=' : '>'} ${val(p.quantidade ?? 0)}::numeric`);
    if (p.marcas) cond.push(`p.codmarca = ANY(${val(p.marcas)}::text[])`);
    if (p.grupos) cond.push(`p.codgpp = ANY(${val(p.grupos)}::text[])`);
    if (p.curva) cond.push(`p.curva = ${val(p.curva)}::text`);
    if (p.local) {
      cond.push(`EXISTS (SELECT 1 FROM cad_armazem_produto_locacao l WHERE l.apl_codprod = p.codprod ${arm ? `AND l.apl_arm_id = ${arm}` : ''}
                          AND upper(btrim(l.apl_descricao)) LIKE ${val(`${escLike(String(p.local).toUpperCase())}%`)}::text)`);
    }
    // contagem antiga do Delphi, sem armazém gravado, vale para qualquer um
    const noArmazem = (c: string) => (arm ? `AND (${c} = ${arm} OR ${c} IS NULL)` : '');
    const linhas = (await db.query(
      `WITH feitas AS (
         SELECT lpad(btrim(h.codprod), 6, '0') AS codprod FROM dbinventario_melo h
          WHERE h.inventario_item_id IS NULL AND ${periodo('h.data', 1, 2)} ${noArmazem('h.arm_id')}
         UNION
         SELECT i.codprod FROM est_inventario_item i WHERE i.situacao = 'CONTADO' AND ${periodo(FIM_LOCAL, 1, 2)} ${noArmazem('i.arm_id')}
       )
       SELECT p.codprod, btrim(p.ref) AS ref, btrim(p.descr) AS descr, btrim(m.descr) AS marca, btrim(g.descr) AS grupo, p.curva,
              (SELECT upper(btrim(l.apl_descricao)) FROM cad_armazem_produto_locacao l
                WHERE l.apl_codprod = p.codprod ${arm ? `AND l.apl_arm_id = ${arm}` : ''} AND ${localValido('l.apl_descricao')}
                ORDER BY l.apl_arm_id, l.apl_id LIMIT 1) AS local,
              ${estoque} AS estoque, COALESCE(p.prcompra, 0) AS custo, ${estoque} * COALESCE(p.prcompra, 0) AS valor, COALESCE(p.prvenda, 0) AS venda,
              to_char(p.dtinventario, 'YYYY-MM-DD') AS ultima, (now() AT TIME ZONE 'America/Manaus')::date - p.dtinventario AS dias
         FROM dbprod p
         ${arm ? `JOIN cad_armazem_produto ap ON ap.arp_codprod = p.codprod AND ap.arp_arm_id = ${arm}` : ''}
         LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
         LEFT JOIN dbgpprod g ON g.codgpp = p.codgpp
        WHERE ${cond.join(' AND ')}
        ORDER BY local NULLS LAST, ref, p.codprod`,
      params,
    )).rows;
    numerar(linhas, ['estoque', 'custo', 'valor', 'venda', 'dias']);
    const nunca = linhas.filter((l) => !l.ultima).length;
    return { linhas, resumo: linhas.length ? [`${qtd(linhas.length)} produto(s) sem contagem no período · ${qtd(nunca)} nunca contado(s)`] : [] };
  },
};

const AGRUPAR: Record<string, { rotulo: string; sql: string }> = {
  setor: { rotulo: 'Setor', sql: NIVEIS_LOCAL[0].sql },
  marca: { rotulo: 'Marca', sql: `COALESCE(btrim(m.descr), 'Sem marca')` },
  grupo: { rotulo: 'Grupo de produto', sql: `COALESCE(btrim(g.descr), 'Sem grupo')` },
  pessoa: { rotulo: 'Pessoa', sql: `CASE WHEN i.situacao = 'CONTADO' THEN i.usuario ELSE 'Sem contar' END` },
};
const SITUACAO_ITEM: Record<string, { rotulo: string; sql: string }> = {
  contados: { rotulo: 'Contados', sql: `i.situacao = 'CONTADO'` },
  bateu: { rotulo: 'Bateu', sql: `i.situacao = 'CONTADO' AND i.ajuste = 0` },
  diferenca: { rotulo: 'Com diferença', sql: `i.situacao = 'CONTADO' AND i.ajuste <> 0` },
  sobra: { rotulo: 'Só sobras', sql: `i.situacao = 'CONTADO' AND i.ajuste > 0` },
  falta: { rotulo: 'Só faltas', sql: `i.situacao = 'CONTADO' AND i.ajuste < 0` },
  sem: { rotulo: 'Sem contar', sql: `i.situacao <> 'CONTADO'` },
};

/** WHERE do resultado (aliases i, m e g). */
function filtroResultado(p: Params) {
  const { params, val } = novoParams();
  const cond = [`i.inventario_id = ${val(p.inventario)}::bigint`];
  if (p.local) {
    const v = val(p.local);
    cond.push(`${NIVEIS_LOCAL.map((n) => `${n.sql} = ANY(${v}::text[])`).join(' OR ')}`);
  }
  if (p.marcas) cond.push(`${COD_MARCA} = ANY(${val(p.marcas)}::text[])`);
  if (p.grupos) cond.push(`${COD_GRUPO} = ANY(${val(p.grupos)}::text[])`);
  if (p.usuario) cond.push(`i.situacao = 'CONTADO' AND upper(btrim(i.usuario)) = ANY(${val(p.usuario)}::text[])`);
  if (p.situacao) cond.push(SITUACAO_ITEM[p.situacao].sql);
  return { onde: cond.map((c) => `(${c})`).join(' AND '), params, filtrado: cond.length > 1 };
}

/**
 * Opções dos filtros: só o que existe no inventário escolhido. Sem inventário, "Contado por" traz
 * quem já contou (web e Delphi) e os outros devolvem null (a API busca no cadastro).
 */
export async function opcoesDoFiltro(db: Consultavel, tipo: string, inventario: string | null, texto: unknown) {
  const q = String(texto ?? '').trim();
  const busca = `%${escLike(q)}%`;
  const deItem = `FROM est_inventario_item i JOIN dbprod p ON p.codprod = i.codprod
       LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca LEFT JOIN dbgpprod g ON g.codgpp = p.codgpp WHERE i.inventario_id = $1::bigint`;
  const listar = async (sql: string, params: unknown[]) => (await db.query(sql, params)).rows as { value: string; label: string }[];
  if (tipo === 'usuario') {
    return inventario
      ? listar(`SELECT DISTINCT upper(btrim(usuario)) AS value, upper(btrim(usuario)) AS label FROM est_inventario_item
                 WHERE inventario_id = $1::bigint AND situacao = 'CONTADO' AND usuario ILIKE $2::text ORDER BY 1 LIMIT 200`, [inventario, busca])
      : listar(`SELECT u AS value, u AS label FROM (SELECT upper(btrim(usuario::text)) AS u FROM dbinventario_melo
                 UNION SELECT upper(btrim(usuario)) FROM est_inventario_item WHERE situacao = 'CONTADO') x
                 WHERE u <> '' AND u ILIKE $1::text ORDER BY 1 LIMIT 200`, [busca]);
  }
  if (!inventario) return tipo === 'local' ? [] : null;
  if (tipo === 'local') {
    // setores primeiro, depois ruas e endereços; nome repetido entre níveis aparece uma vez, no mais amplo
    return listar(
      `SELECT v AS value, v || CASE min(nivel) WHEN 1 THEN ' (setor)' WHEN 2 THEN ' (rua)' ELSE '' END AS label
         FROM (${NIVEIS_LOCAL.map((n) => `SELECT DISTINCT ${n.nivel} AS nivel, ${n.sql} AS v FROM est_inventario_item i WHERE i.inventario_id = $1::bigint`).join(' UNION ALL ')}) x
        WHERE v IS NOT NULL AND v ILIKE $2::text GROUP BY v ORDER BY (v = '${SEM_LOCAL}'), min(nivel), v LIMIT 200`, [inventario, busca]);
  }
  const [cod, nome, sem] = tipo === 'marca' ? [COD_MARCA, 'm.descr', 'Sem marca'] : [COD_GRUPO, 'g.descr', 'Sem grupo'];
  return listar(
    `SELECT value, label FROM (
       SELECT DISTINCT ${cod} AS value, btrim(${nome}) AS nome, CASE WHEN ${cod} = '${SEM_CODIGO}' THEN '${sem}' ELSE ${cod} || ' - ' || COALESCE(btrim(${nome}), '') END AS label
         ${deItem}) x
      WHERE label ILIKE $2::text ORDER BY (value = '${SEM_CODIGO}'), nome, value LIMIT 200`, [inventario, busca]);
}

/** Resultado produto a produto: contados e os que ficaram sem contar, na ordem do endereço. */
async function itensDoInventario(db: Consultavel, onde: string, params: unknown[]) {
  const linhas = (await db.query(
    `SELECT i.locacao AS local, btrim(p.ref) AS ref, i.codprod, btrim(p.descr) AS descr, btrim(m.descr) AS marca,
            CASE WHEN i.situacao <> 'CONTADO' THEN 'Sem contar' WHEN i.ajuste = 0 THEN 'Bateu' WHEN i.ajuste > 0 THEN 'Sobra' ELSE 'Falta' END AS situacao,
            CASE WHEN i.situacao = 'CONTADO' THEN i.contada - i.ajuste END AS sistema, CASE WHEN i.situacao = 'CONTADO' THEN i.contada END AS contada,
            CASE WHEN i.situacao = 'CONTADO' THEN i.ajuste END AS ajuste, u.custo,
            CASE WHEN i.situacao = 'CONTADO' THEN i.ajuste * COALESCE(u.custo, 0) END AS valor,
            CASE WHEN i.situacao = 'CONTADO' THEN i.usuario END AS usuario,
            CASE WHEN i.situacao = 'CONTADO' THEN to_char(${FIM_LOCAL}, 'DD/MM/YYYY HH24:MI') END AS quando
       FROM est_inventario_item i
       JOIN dbprod p ON p.codprod = i.codprod
       LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
       LEFT JOIN dbgpprod g ON g.codgpp = p.codgpp
       LEFT JOIN LATERAL (SELECT h.c_merc AS custo FROM dbinventario_melo h
                           WHERE h.codprod = i.codprod AND h.inventario_item_id = i.id ORDER BY h.data DESC LIMIT 1) u ON i.situacao = 'CONTADO'
      WHERE ${onde} ORDER BY i.locacao NULLS LAST, ref, i.codprod`, params,
  )).rows;
  return numerar(linhas, ['sistema', 'contada', 'ajuste', 'custo', 'valor']);
}
const COLUNAS_ITENS: ColunaDef[] = [
  { campo: 'local', titulo: 'Localização' }, ...COL_PRODUTO, { campo: 'situacao', titulo: 'Situação' },
  { campo: 'sistema', titulo: 'No sistema', tipo: 'inteiro' }, { campo: 'contada', titulo: 'Contada', tipo: 'inteiro' },
  { campo: 'ajuste', titulo: 'Ajuste', tipo: 'inteiro', total: true }, { campo: 'custo', titulo: 'Custo', tipo: 'moeda' },
  { campo: 'valor', titulo: 'Ajuste R$', tipo: 'moeda', total: true },
  { campo: 'usuario', titulo: 'Contado por' }, { campo: 'quando', titulo: 'Quando' },
];

const resultado: Relatorio = {
  slug: 'resultado',
  titulo: 'Resultado do inventário',
  descricao: 'Os produtos de um inventário, o que bateu e o valor das sobras e faltas; ou os totais por setor, marca, grupo ou pessoa (clique na linha para ver os produtos dela). Valores pelo custo do produto no dia da contagem.',
  filtros: [
    { ...F_INVENTARIO, largura: 2, obrigatorio: true, ajuda: undefined },
    {
      campo: 'agrupar', rotulo: 'Mostrar', tipo: 'select', obrigatorio: true, padrao: 'produto',
      opcoes: [{ valor: 'produto', rotulo: 'Produto a produto' },
        ...Object.entries(AGRUPAR).map(([valor, a]) => ({ valor, rotulo: `Total por ${a.rotulo.toLowerCase()}` }))],
    },
    {
      campo: 'situacao', rotulo: 'Situação', tipo: 'select', padrao: '', vazio: 'Todas',
      opcoes: Object.entries(SITUACAO_ITEM).map(([valor, s]) => ({ valor, rotulo: s.rotulo })),
    },
    { campo: 'local', rotulo: 'Setor ou localização', tipo: 'lookup', lookup: 'local', multiplo: true, largura: 1, dependeDe: 'inventario' },
    F_MARCAS, F_GRUPOS,
    F_USUARIO,
  ],
  paisagem: true,
  colunas: [],
  opcoes: async (db) => ({ inventario: [{ valor: '', rotulo: 'Escolha' }, ...(await opcoesInventario(db))] }),
  async executar(db, p) {
    const porProduto = p.agrupar === 'produto';
    /** Filtros que mostram só os produtos da linha do total. */
    const abrir = (nome: string, marcas: string[], grupos: string[]) => {
      const chips = (cods: string[]) => cods.map((c) => ({ value: c, label: nome }));
      const filtros: Params = { agrupar: 'produto' };
      if (p.agrupar === 'setor') filtros.local = chips([nome]);
      if (p.agrupar === 'marca') filtros.marcas = chips(marcas);
      if (p.agrupar === 'grupo') filtros.grupos = chips(grupos);
      if (p.agrupar === 'pessoa') Object.assign(filtros, nome === 'Sem contar' ? { situacao: 'sem' } : { usuario: [{ value: nome.trim().toUpperCase(), label: nome }] });
      return filtros;
    };
    const por = AGRUPAR[porProduto ? 'setor' : p.agrupar]; // produto a produto: os totais do resumo saem daqui
    const { onde, params, filtrado } = filtroResultado(p);
    const linhas: any[] = numerar((await db.query(
      `SELECT ${por.sql} AS nome, array_agg(DISTINCT ${COD_MARCA}) AS cod_marcas,
              array_agg(DISTINCT ${COD_GRUPO}) AS cod_grupos, count(*) AS total, count(*) FILTER (WHERE i.situacao = 'CONTADO') AS contados,
              count(*) FILTER (WHERE i.situacao <> 'CONTADO') AS sem_contar,
              count(*) FILTER (WHERE i.situacao = 'CONTADO' AND i.ajuste = 0) AS bateram,
              COALESCE(sum(i.ajuste) FILTER (WHERE i.situacao = 'CONTADO' AND i.ajuste > 0), 0) AS sobra,
              COALESCE(-sum(i.ajuste) FILTER (WHERE i.situacao = 'CONTADO' AND i.ajuste < 0), 0) AS falta,
              COALESCE(sum(i.ajuste * u.custo) FILTER (WHERE i.situacao = 'CONTADO' AND i.ajuste > 0), 0) AS valor_sobra,
              COALESCE(-sum(i.ajuste * u.custo) FILTER (WHERE i.situacao = 'CONTADO' AND i.ajuste < 0), 0) AS valor_falta
         FROM est_inventario_item i
         JOIN dbprod p ON p.codprod = i.codprod
         LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
         LEFT JOIN dbgpprod g ON g.codgpp = p.codgpp
         LEFT JOIN LATERAL (SELECT COALESCE(h.c_merc, 0) AS custo FROM dbinventario_melo h
                             WHERE h.codprod = i.codprod AND h.inventario_item_id = i.id ORDER BY h.data DESC LIMIT 1) u ON i.situacao = 'CONTADO'
        WHERE ${onde} GROUP BY 1 ORDER BY 1`,
      params,
    )).rows, ['total', 'contados', 'sem_contar', 'bateram', 'sobra', 'falta', 'valor_sobra', 'valor_falta'])
      .map(({ cod_marcas, cod_grupos, ...l }) => ({ ...l, _abrir: abrir(l.nome, cod_marcas, cod_grupos), acerto: l.contados ? (100 * l.bateram) / l.contados : null, liquido: l.valor_sobra - l.valor_falta }));
    const t = (c: string) => linhas.reduce((s, l) => s + l[c], 0);
    const v = (await db.query(
      `SELECT v.situacao, btrim(a.arm_descricao) AS armazem, v.criado_por, to_char(v.criado_em AT TIME ZONE 'America/Manaus', 'DD/MM/YYYY HH24:MI') AS aberto,
              to_char(v.encerrado_em AT TIME ZONE 'America/Manaus', 'DD/MM/YYYY HH24:MI') AS fechado
         FROM est_inventario v LEFT JOIN cad_armazem a ON a.arm_id = v.arm_id WHERE v.id = $1::bigint`, [p.inventario],
    )).rows[0];
    const n = (campo: string, titulo: string): ColunaDef => ({ campo, titulo, tipo: 'inteiro', total: true });
    const r = (campo: string, titulo: string): ColunaDef => ({ campo, titulo, tipo: 'moeda', total: true });
    const situacao = v?.situacao === 'A' ? 'em andamento' : `${v?.situacao === 'C' ? 'cancelado' : 'encerrado'} em ${v?.fechado}`;
    const resumo = v ? [
      `Armazém ${v.armazem} · aberto por ${v.criado_por} em ${v.aberto} · ${situacao}`,
      `${filtrado ? 'Só o filtro: ' : ''}${qtd(t('contados'))} de ${qtd(t('total'))} contados · ${qtd(t('bateram'))} bateram (${acerto(t('bateram'), t('contados'))}) · resultado R$ ${moeda(t('liquido'))}`,
    ] : [];
    if (porProduto) return { linhas: await itensDoInventario(db, onde, params), colunas: COLUNAS_ITENS, resumo };
    return {
      linhas,
      colunas: [
        { campo: 'nome', titulo: por.rotulo }, n('total', 'Produtos'), n('contados', 'Contados'), n('sem_contar', 'Sem contar'),
        n('bateram', 'Bateram'), { campo: 'acerto', titulo: 'Acerto', tipo: 'percentual' }, n('sobra', 'Peças a mais'), n('falta', 'Peças a menos'),
        r('valor_sobra', 'Sobra R$'), r('valor_falta', 'Falta R$'), r('liquido', 'Resultado R$'),
      ],
      totais: t('contados') ? { acerto: (100 * t('bateram')) / t('contados') } : undefined,
      resumo,
    };
  },
};

const folha: Relatorio = {
  slug: 'folha',
  titulo: 'Folha de contagem',
  descricao: 'Lista para imprimir e anotar na prateleira, na ordem do endereço e sem mostrar a quantidade do sistema. Depois, digite na aba Contar.',
  filtros: [
    { ...F_INVENTARIO, largura: 2, vazio: 'Sem inventário (escolha armazém e local)', ajuda: 'Só o que falta contar neste inventário' },
    { ...F_ARMAZEM, vazio: 'Escolha', ajuda: 'Sem inventário escolhido, é obrigatório' },
    { campo: 'local', rotulo: 'Localização', tipo: 'texto', ajuda: 'Começo da localização, por exemplo DP1-P1/19' },
    F_MARCAS, F_GRUPOS,
  ],
  paisagem: true,
  paraAnotar: true,
  quebra: 'rua',
  colunas: [
    { campo: 'rua', titulo: 'Rua' }, { campo: 'local', titulo: 'Localização', largura: 80 }, { campo: 'ref', titulo: 'Referência', largura: 85 },
    { campo: 'codprod', titulo: 'Código', largura: 42 }, { campo: 'descr', titulo: 'Descrição' }, { campo: 'marca', titulo: 'Marca', largura: 75 },
    { campo: 'outros', titulo: 'Outros locais', largura: 90 }, { campo: 'contada', titulo: 'Quantidade', largura: 70 },
    { campo: 'obs', titulo: 'Observação', largura: 110 },
  ],
  opcoes: async (db) => ({ armazem: await opcoesArmazem(db), inventario: await opcoesInventario(db, true) }),
  async executar(db, p) {
    const { params, val } = novoParams();
    let base: string;
    if (p.inventario) {
      base = `SELECT i.codprod, i.arm_id, i.locacao AS local FROM est_inventario_item i
               WHERE i.inventario_id = ${val(p.inventario)}::bigint AND i.situacao IN ('PENDENTE', 'CONTANDO')`;
    } else {
      if (!p.armazem) throw new RelatorioValidacaoError('Escolha um inventário aberto ou um armazém.');
      if (!p.local && !p.marcas && !p.grupos) throw new RelatorioValidacaoError('Informe a localização, a marca ou o grupo.');
      base = `SELECT a.arp_codprod AS codprod, a.arp_arm_id AS arm_id, ${sqlLocalPrincipal('a.arp_codprod', 'a.arp_arm_id')} AS local
                FROM cad_armazem_produto a WHERE a.arp_arm_id = ${val(p.armazem)}::numeric AND COALESCE(a.arp_qtest, 0) <> 0`;
    }
    const cond = ['COALESCE(p.excluido, 0) <> 1', `COALESCE(p.inf, '') <> 'D'`];
    if (p.marcas) cond.push(`${COD_MARCA} = ANY(${val(p.marcas)}::text[])`);
    if (p.grupos) cond.push(`${COD_GRUPO} = ANY(${val(p.grupos)}::text[])`);
    // filtrou por localização: vale o endereço filtrado, não o principal do produto
    if (p.local) {
      base = `SELECT b.codprod, b.arm_id, l.local FROM (${base}) b
                JOIN LATERAL (SELECT upper(btrim(l.apl_descricao)) AS local FROM cad_armazem_produto_locacao l
                               WHERE l.apl_codprod = b.codprod AND l.apl_arm_id = b.arm_id
                                 AND upper(btrim(l.apl_descricao)) LIKE ${val(`${escLike(String(p.local).toUpperCase())}%`)}::text
                               ORDER BY l.apl_id LIMIT 1) l ON true`;
    }
    const setor = sqlSetor('x.local');
    const rua = sqlRua('x.local');
    const linhas = (await db.query(
      `SELECT CASE WHEN x.local IS NULL THEN 'Sem localização' WHEN ${rua} = '' THEN ${setor} ELSE ${setor} || '/' || ${rua} END AS rua,
              x.local, btrim(p.ref) AS ref, x.codprod, btrim(p.descr) AS descr, btrim(m.descr) AS marca, '' AS contada, '' AS obs,
              (SELECT string_agg(DISTINCT upper(btrim(l.apl_descricao)), ', ') FROM cad_armazem_produto_locacao l
                WHERE l.apl_codprod = x.codprod AND l.apl_arm_id = x.arm_id AND ${localValido('l.apl_descricao')}
                  AND upper(btrim(l.apl_descricao)) <> COALESCE(x.local, '')) AS outros
         FROM (${base}) x JOIN dbprod p ON p.codprod = x.codprod LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
              LEFT JOIN dbgpprod g ON g.codgpp = p.codgpp
        WHERE ${cond.join(' AND ')}
        ORDER BY (x.local IS NULL), ${setor}, NULLIF(regexp_replace(${rua}, '[^0-9]', '', 'g'), '')::numeric NULLS LAST, 1, x.local, p.ref`,
      params,
    )).rows;
    return {
      linhas,
      resumo: linhas.length ? [`${qtd(linhas.length)} produto(s)`, 'Contado por: ______________________________     Data: ____/____/________     Hora: ____:____'] : [],
      avisos: linhas.length > 2000 ? [`A folha vai ter cerca de ${qtd(Math.ceil(linhas.length / 22))} páginas. Filtre por localização para imprimir por partes.`] : [],
    };
  },
};

export const RELATORIOS_INVENTARIO: Record<string, Relatorio> = Object.fromEntries(
  [inventariados, naoInventariados, divergencias, resultado, folha].map((r) => [r.slug, r]),
);
