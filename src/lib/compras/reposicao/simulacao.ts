/**
 * Simulação das exceções de parâmetros da Reposição de Estoque: calcula os produtos atingidos duas vezes
 * (só o geral × com as exceções), no instante da posição atual, e mostra o que mudaria. Não grava nada:
 * a posição, a tela, o e-mail e a discrepância continuam com o cálculo de hoje.
 */
import type { Pool } from 'pg';
import { calcularProdutosSemGravar, lerInstante } from './posicao';
import { ErroExcecao, fornecedorDosProdutos, montarConjunto, partesGrupoForn, type Excecao } from './excecoes';

const LIMITE_PRODUTOS = 25000;

export type LinhaSimulacao = {
  codprod: string;
  ref: string | null;
  descr: string | null;
  marca: string | null;
  origem: string; // de onde veio o prazo usado (ou o 1º campo de exceção)
  prazo_antes: number;
  prazo_depois: number;
  situacao_antes: string;
  situacao_depois: string;
  compra_antes: number;
  compra_depois: number;
  valor_antes: number; // compra × preço de venda (R$), como o compra_valor da posição
  valor_depois: number;
  perda_antes: number; // perda até a chegada (R$): demanda do prazo − estoque − chegando em 30 dias
  perda_depois: number;
};

export type ResultadoSimulacao = {
  instante: string;
  excecoes: number;
  produtos: number; // atingidos pelas exceções
  aplicados: number; // com algum parâmetro diferente do geral
  mudaramSituacao: number;
  mudaramCompra: number;
  matriz: { de: string; para: string; n: number }[];
  totais: { compraAntes: number; compraDepois: number; valorAntes: number; valorDepois: number; perdaAntes: number; perdaDepois: number; aComprarAntes: number; aComprarDepois: number };
  linhas: LinhaSimulacao[];
};

const COMPRA = ['Produto faltando', 'Reposição iminente', 'Comprar em breve'];
const n = (v: unknown) => Number(v || 0);
const perdaChegada = (l: any) => Math.max(0, n(l.demanda_prazo) - (Math.max(n(l.estoque), 0) + n(l.chegando30))) * n(l.preco);

/** Produtos que as exceções atingem (por produto, grupo ou fornecedor do produto). */
async function produtosAtingidos(pool: Pool, lista: Excecao[]): Promise<string[]> {
  const cods = new Set<string>();
  const prods = lista.filter((e) => e.tipo === 'PRODUTO').map((e) => e.codigo);
  prods.forEach((c) => cods.add(c));
  const grupos = lista.filter((e) => e.tipo === 'GRUPO').map((e) => e.codigo);
  if (grupos.length) {
    const r = await pool.query(
      `SELECT trim(codprod) c FROM db_manaus.dbprod WHERE trim(codgpp) = ANY($1) AND codgpp <> '00000'`,
      [grupos],
    );
    r.rows.forEach((x) => cods.add(x.c));
  }
  // grupo + fornecedor: produtos do grupo cujo fornecedor atual é o credor
  const gf = lista.filter((e) => e.tipo === 'GRUPO_FORN').map((e) => partesGrupoForn(e.codigo));
  if (gf.length) {
    const r = await pool.query(
      `SELECT trim(codprod) c, trim(codgpp) g FROM db_manaus.dbprod WHERE trim(codgpp) = ANY($1)`,
      [[...new Set(gf.map((x) => x.codgpp))]],
    );
    const atual = await fornecedorDosProdutos(pool, r.rows.map((x) => x.c));
    const alvo = new Set(gf.map((x) => `${x.codgpp}/${x.credor}`));
    r.rows.forEach((x) => alvo.has(`${x.g}/${atual.get(x.c) || ''}`) && cods.add(x.c));
  }
  const forn = lista.filter((e) => e.tipo === 'FORNECEDOR').map((e) => e.codigo);
  if (forn.length) {
    // candidatos: produtos que já entraram ou foram pedidos desses fornecedores; vale o fornecedor atual do produto
    const r = await pool.query(
      `SELECT DISTINCT trim(i.codprod) c FROM db_manaus.dbitent i JOIN db_manaus.dbent e ON e.codent = i.codent
        WHERE trim(e.cod_credor) = ANY($1) AND COALESCE(e.status, '') <> 'C'
       UNION
       SELECT DISTINCT trim(it.itr_codprod) FROM db_manaus.cmp_it_requisicao it
         JOIN db_manaus.cmp_requisicao q ON q.req_id = it.itr_req_id AND q.req_versao = it.itr_req_versao
        WHERE trim(q.req_cod_credor) = ANY($1) AND COALESCE(q.req_status, '') NOT IN ('C', 'R')`,
      [forn],
    );
    const candidatos = r.rows.map((x) => x.c as string);
    const atual = await fornecedorDosProdutos(pool, candidatos);
    const alvo = new Set(forn);
    candidatos.forEach((c) => alvo.has(atual.get(c) || '') && cods.add(c));
  }
  return [...cods];
}

export async function simularExcecoes(pool: Pool, filial: string, lista: Excecao[]): Promise<ResultadoSimulacao> {
  const ativas = lista.map((e) => ({ ...e, ativo: true }));
  if (!ativas.length) throw new ErroExcecao('Nenhuma exceção para simular.');
  const inst = await pool.query(
    `SELECT to_char(instante, 'YYYY-MM-DD HH24:MI:SS') i FROM db_manaus.cmp_reposicao_posicao
      WHERE filial = $1 GROUP BY 1 ORDER BY count(*) DESC LIMIT 1`,
    [filial.toUpperCase()],
  );
  const instante: string | undefined = inst.rows[0]?.i;
  if (!instante) throw new ErroExcecao('Sem posição calculada para simular.');
  const agora = lerInstante(instante)!;

  const cods = await produtosAtingidos(pool, ativas);
  if (cods.length > LIMITE_PRODUTOS) {
    throw new ErroExcecao(`As exceções atingem ${cods.length.toLocaleString('pt-BR')} produtos; simule no máximo ${LIMITE_PRODUTOS.toLocaleString('pt-BR')} por vez.`);
  }
  const cx = montarConjunto(ativas);
  const [antes, depois] = await Promise.all([
    calcularProdutosSemGravar(pool, filial, agora, cods, null),
    calcularProdutosSemGravar(pool, filial, agora, cods, cx),
  ]);
  const porCod = new Map(antes.map((l: any) => [l.codprod, l]));

  const info = new Map(
    (
      await pool.query(
        `SELECT trim(p.codprod) c, trim(p.ref) ref, trim(p.descr) descr, trim(ma.descr) marca
           FROM db_manaus.dbprod p LEFT JOIN db_manaus.dbmarcas ma ON ma.codmarca = p.codmarca WHERE p.codprod = ANY($1)`,
        [cods],
      )
    ).rows.map((x) => [x.c, x]),
  );

  const matriz = new Map<string, number>();
  const linhas: LinhaSimulacao[] = [];
  const tot = { compraAntes: 0, compraDepois: 0, valorAntes: 0, valorDepois: 0, perdaAntes: 0, perdaDepois: 0, aComprarAntes: 0, aComprarDepois: 0 };
  let aplicados = 0, mudaramSituacao = 0, mudaramCompra = 0;
  for (const d of depois as any[]) {
    const a: any = porCod.get(d.codprod);
    if (!a) continue;
    if (d.param_origem) aplicados++;
    const ca = COMPRA.includes(a.situacao) ? n(a.compra) : 0;
    const cd = COMPRA.includes(d.situacao) ? n(d.compra) : 0;
    const va = COMPRA.includes(a.situacao) ? n(a.compra_valor) : 0;
    const vd = COMPRA.includes(d.situacao) ? n(d.compra_valor) : 0;
    const pa = perdaChegada(a), pd = perdaChegada(d);
    tot.compraAntes += ca; tot.compraDepois += cd; tot.valorAntes += va; tot.valorDepois += vd;
    tot.perdaAntes += pa; tot.perdaDepois += pd;
    if (ca > 0) tot.aComprarAntes++;
    if (cd > 0) tot.aComprarDepois++;
    const mudouSit = a.situacao !== d.situacao;
    const mudouCompra = ca !== cd;
    if (mudouSit) {
      mudaramSituacao++;
      const k = `${a.situacao}→${d.situacao}`;
      matriz.set(k, (matriz.get(k) || 0) + 1);
    }
    if (mudouCompra) mudaramCompra++;
    if (!mudouSit && !mudouCompra && Math.abs(pa - pd) < 0.01) continue;
    const o = d.param_origem;
    const x: any = info.get(d.codprod) || {};
    linhas.push({
      codprod: d.codprod, ref: x.ref ?? null, descr: x.descr ?? null, marca: x.marca ?? null,
      origem: o ? (o.prazo?.o !== 'GERAL' ? o.prazo.o : (Object.values(o) as any[]).find((v) => v.o !== 'GERAL')?.o || 'GERAL') : 'GERAL',
      prazo_antes: n(a.prazo), prazo_depois: n(d.prazo),
      situacao_antes: a.situacao, situacao_depois: d.situacao,
      compra_antes: ca, compra_depois: cd,
      valor_antes: Math.round(va * 100) / 100, valor_depois: Math.round(vd * 100) / 100,
      perda_antes: Math.round(pa * 100) / 100, perda_depois: Math.round(pd * 100) / 100,
    });
  }
  linhas.sort((p, q) => Math.abs(q.valor_depois - q.valor_antes) - Math.abs(p.valor_depois - p.valor_antes) || Math.abs(q.perda_depois - q.perda_antes) - Math.abs(p.perda_depois - p.perda_antes));
  const r2 = (v: number) => Math.round(v * 100) / 100;
  return {
    instante,
    excecoes: ativas.length,
    produtos: cods.length,
    aplicados,
    mudaramSituacao,
    mudaramCompra,
    matriz: [...matriz.entries()].map(([k, v]) => ({ de: k.split('→')[0], para: k.split('→')[1], n: v })).sort((p, q) => q.n - p.n),
    totais: { ...tot, valorAntes: r2(tot.valorAntes), valorDepois: r2(tot.valorDepois), perdaAntes: r2(tot.perdaAntes), perdaDepois: r2(tot.perdaDepois) },
    linhas: linhas.slice(0, 500),
  };
}
