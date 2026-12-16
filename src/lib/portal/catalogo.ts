/**
 * Portal do Cliente — produtos, preço da tabela do cliente, promoções, equivalentes e reposição.
 * Só servidor. Nunca devolver custo nem quantidade em estoque: o portal mostra só
 * "Disponível" ou "Em falta".
 */
import type { PoolClient } from 'pg';
import { buscarProdutosVenda } from '@/lib/vendas/buscaProduto';
import { maximoPromocao } from '@/lib/vendas/limitePromocao';
import { cteLimitePromocao, lerLimite, promocaoEsgotada, sqlPromocaoDoCliente } from '@/lib/vendas/promocaoCliente';
import { precoComPromocao } from '@/lib/vendas/regraPreco';
import { buscarEquivalentes } from '@/lib/vendaExterna/equivalentes';

/** Armazém de venda (o mesmo da Nova Venda e da Venda Externa). */
export const ARMAZEM = 1001;

export interface PromoPortal {
  idItem: number;
  idPromocao: number;
  preco: number;
  desconto: string; // "-15%"
  ate: string; // "20/12"
  minimo: number;
  maximo: number | null; // quanto o cliente ainda pode levar deste item
}

/** Promoção com os limites separados, para conferir o pedido inteiro. */
export interface PromoVigente extends PromoPortal {
  de: number;
  maxItem: number | null; // limite do item
  restante: number | null; // limite da promoção (Qtd Tot e Qtd/Cli), somando todos os itens dela
}

export interface ProdutoPortal {
  codprod: string;
  ref: string;
  nome: string;
  marca: string;
  preco: number;
  disponivel: boolean;
  estoque: number; // unidades livres para vender agora
  promo: PromoPortal | null;
  foto: string | null;
  equivalentes: ProdutoPortal[];
}

const num = (v: unknown) => Number(v) || 0;

export async function tabelaDoCliente(db: PoolClient, codcli: string): Promise<string> {
  const r = await db.query(`SELECT COALESCE(NULLIF(btrim(prvenda::text), ''), '0') AS t FROM dbclien WHERE codcli = $1`, [codcli]);
  return String(r.rows[0]?.t ?? '0');
}

/**
 * Promoções vigentes para o cliente (mesma vigência da Nova Venda), com o preço já na tabela dele.
 * Limites: "Qtd Tot" e "Qtd/Cli" valem para a promoção inteira (a tela Promoções marca "Esgotada"
 * pela soma dos itens); os do item valem só para ele. Já desconta o que foi vendido e o que o
 * cliente comprou. Promoção sem saldo para a quantidade mínima não aparece.
 */
export async function promocoesVigentes(
  db: PoolClient,
  codcli: string,
  tabela: string,
  codprods?: string[],
): Promise<Map<string, PromoVigente>> {
  const r = await db.query(
    `WITH ${cteLimitePromocao('$2')}
     SELECT DISTINCT ON (i.codprod)
            btrim(i.codprod) AS codprod, i.id_promocao_item, p.id_promocao,
            COALESCE(i.tipo_desconto_item, p.tipo_desconto) AS tipo,
            COALESCE(i.valor_desconto_item, p.valor_desconto) AS valor,
            l.minimo, l.max_item, l.restante,
            to_char(p.data_fim, 'DD/MM') AS ate,
            (SELECT MAX(f."PRECOVENDA") FROM dbformacaoprvenda f
              WHERE f."CODPROD" = i.codprod AND f."TIPOPRECO"::text = $1 AND f."PRECOVENDA" > 0) AS de
       FROM dbpromocao_item i
       JOIN dbpromocao p ON p.id_promocao = i.id_promocao
       JOIN limite l ON l.id_promocao_item = i.id_promocao_item
      WHERE i.codprod IS NOT NULL
        AND ${sqlPromocaoDoCliente('p', '$2')}
        AND ($3::text[] IS NULL OR btrim(i.codprod) = ANY($3::text[]))
      ORDER BY i.codprod, p.id_promocao DESC
      LIMIT 500`,
    [tabela, codcli, codprods ?? null],
  );
  const m = new Map<string, PromoVigente>();
  for (const x of r.rows) {
    const de = num(x.de);
    if (!(de > 0)) continue;
    const preco = precoComPromocao(de, x.tipo, num(x.valor));
    if (!(preco > 0) || preco >= de) continue;
    const limite = lerLimite(x);
    if (promocaoEsgotada(limite)) continue;
    m.set(x.codprod, {
      idItem: Number(x.id_promocao_item),
      idPromocao: Number(x.id_promocao),
      de,
      preco,
      desconto: `-${Math.round((1 - preco / de) * 100)}%`,
      ate: x.ate,
      ...limite,
      maximo: maximoPromocao(limite),
    });
  }
  return m;
}

/** Vale a promoção para esta quantidade? Abaixo do mínimo sai o preço da tabela; acima do máximo o pedido não segue. */
export const promoVale = (p: PromoPortal | null | undefined, qtd: number) =>
  !!p && qtd >= p.minimo;

async function fotosDe(db: PoolClient, codprods: string[]): Promise<Map<string, string>> {
  const m = new Map<string, string>();
  if (!codprods.length) return m;
  const r = await db
    .query(
      `SELECT DISTINCT ON (codprod) btrim(codprod) AS codprod, path_folder FROM db_manaus.dbprod_imagem
        WHERE codprod = ANY($1::text[]) AND path_folder !~* '^https?://' ORDER BY codprod, ordem`,
      [codprods],
    )
    .catch(() => ({ rows: [] as any[] }));
  for (const x of r.rows) {
    const mini = String(x.path_folder).replace(/\.(webp|jpg|png)$/, '_p.$1');
    m.set(x.codprod, `/api/portal/foto?f=${encodeURIComponent(mini)}`);
  }
  return m;
}

interface LinhaProduto { codprod: string; ref: string; nome: string; marca: string; codgpe: string; preco: number; disp: number }

/** Produtos por código, com preço da tabela e disponibilidade (disp = livre para vender). */
export async function produtosPorCodigo(db: PoolClient, codprods: string[], tabela: string): Promise<Map<string, LinhaProduto>> {
  const m = new Map<string, LinhaProduto>();
  if (!codprods.length) return m;
  const r = await db.query(
    `SELECT btrim(p.codprod) AS codprod, p.ref, COALESCE(NULLIF(btrim(p.aplic_extendida), ''), p.descr) AS nome,
            mc.descr AS marca, btrim(COALESCE(p.codgpe, '')) AS codgpe,
            COALESCE((SELECT MAX(f."PRECOVENDA") FROM dbformacaoprvenda f
                       WHERE f."CODPROD" = p.codprod AND f."TIPOPRECO"::text = $2 AND f."PRECOVENDA" > 0), 0) AS preco,
            COALESCE((SELECT SUM(COALESCE(arp_qtest, 0) - COALESCE(arp_qtest_reservada, 0)) FROM cad_armazem_produto
                       WHERE arp_arm_id = $3 AND arp_codprod = p.codprod AND COALESCE(arp_bloqueado, 'N') <> 'S'), 0) AS disp
       FROM dbprod p LEFT JOIN dbmarcas mc ON mc.codmarca = p.codmarca
      WHERE p.codprod = ANY($1::text[]) AND COALESCE(p.inf, '') <> 'D' AND COALESCE(p.excluido, 0) <> 1`,
    [codprods, tabela, ARMAZEM],
  );
  for (const x of r.rows) {
    m.set(x.codprod, { codprod: x.codprod, ref: String(x.ref || '').trim(), nome: String(x.nome || '').trim(), marca: String(x.marca || '').trim(), codgpe: x.codgpe, preco: num(x.preco), disp: num(x.disp) });
  }
  return m;
}

const semPromo = (p: PromoVigente | undefined): PromoPortal | null => {
  if (!p) return null;
  const { de: _de, maxItem: _m, restante: _r, ...resto } = p;
  return resto;
};

/** Monta os produtos do portal com promoção, foto e equivalentes com estoque. */
export async function montarProdutos(
  db: PoolClient,
  codcli: string,
  tabela: string,
  linhas: LinhaProduto[],
): Promise<ProdutoPortal[]> {
  const grupos = linhas.map((l) => l.codgpe).filter((g) => /[1-9]/.test(g));
  const eqs = grupos.length ? await buscarEquivalentes(db, grupos, { arm: ARMAZEM, prvenda: tabela }) : [];
  const usados = new Map<string, typeof eqs>();
  for (const l of linhas) {
    usados.set(l.codprod, eqs.filter((e) => e.codgpe === l.codgpe && e.codprod !== l.codprod && e.preco > 0).slice(0, 8));
  }
  const todos = Array.from(new Set([...linhas.map((l) => l.codprod), ...Array.from(usados.values()).flat().map((e) => e.codprod)]));
  const promos = todos.length ? await promocoesVigentes(db, codcli, tabela, todos) : new Map();
  const fotos = await fotosDe(db, todos);
  const base = (c: string, ref: string, nome: string, marca: string, preco: number, disp: number): ProdutoPortal => ({
    codprod: c, ref: ref.trim(), nome: nome.trim(), marca: marca.trim(), preco, disponivel: disp >= 1, estoque: Math.max(0, Math.floor(disp)),
    promo: semPromo(promos.get(c)), foto: fotos.get(c) ?? null, equivalentes: [],
  });
  return linhas.map((l) => ({
    ...base(l.codprod, l.ref, l.nome, l.marca, l.preco, l.disp),
    equivalentes: (usados.get(l.codprod) ?? []).map((e) => base(e.codprod, e.ref, e.descr, e.marca, e.preco, e.disp)),
  }));
}

const MAX_RESULTADOS = 40;
/** Itens que a Melo compra para si ou distribui: não aparecem na busca do cliente. */
const MARCAS_INTERNAS = new Set(['USO CONSUMO', 'USO E CONSUMO', 'BRINDES', 'LG BRINDES']);

/** Busca do "Nova compra": a mesma da Nova Venda (código, referência, descrição ou aplicação). */
export async function buscarProdutos(db: PoolClient, codcli: string, termo: string, marca: string) {
  const tabela = await tabelaDoCliente(db, codcli);
  const t = termo.replace(/[|%]/g, ' ').trim().slice(0, 80);
  const mq = marca.replace(/[|%]/g, ' ').trim().slice(0, 40);
  let linhas: LinhaProduto[] = [];
  let aproximada = false;

  if (/^\d{4,6}$/.test(t)) {
    // código do produto: vem primeiro
    linhas = Array.from((await produtosPorCodigo(db, [t.padStart(6, '0')], tabela)).values()).filter((l) => l.preco > 0);
  }
  if (t.length >= 2) {
    const r = await buscarProdutosVenda(db, { termo: mq ? `${t}|${mq}` : t, campo: 'aplicacao', tipoPreco: tabela, armId: ARMAZEM, limite: 200 });
    aproximada = !!r[0]?.busca_aproximada;
    const ja = new Set(linhas.map((l) => l.codprod));
    for (const x of r) {
      const c = String(x.codprod).trim();
      if (ja.has(c)) continue;
      linhas.push({ codprod: c, ref: x.ref || '', nome: x.descr || '', marca: String(x.MARCA || '').trim(), codgpe: String(x.CODGPE || '').trim(), preco: num(x.PRECOVENDA), disp: num(x.qtddisponivel) });
    }
  }
  if (mq) linhas = linhas.filter((l) => l.marca.toUpperCase().startsWith(mq.toUpperCase()));
  linhas = linhas.filter((l) => !MARCAS_INTERNAS.has(l.marca.toUpperCase()));
  // quem bate exatamente com o que foi digitado, depois o que tem estoque (na ordem da busca)
  const limpo = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const exato = (l: LinhaProduto) => l.codprod === t.padStart(6, '0') || limpo(l.ref) === limpo(t);
  const peso = (l: LinhaProduto) => (exato(l) ? 0 : l.disp > 0 ? 1 : 2);
  linhas.sort((a, b) => peso(a) - peso(b));
  const marcas = Array.from(new Set(linhas.map((l) => l.marca).filter(Boolean))).sort((a, b) => a.localeCompare(b));
  return {
    produtos: await montarProdutos(db, codcli, tabela, linhas.slice(0, MAX_RESULTADOS)),
    marcas,
    total: linhas.length,
    aproximada,
  };
}

/** Promoções vigentes com estoque (Início e "Ver todas as promoções"). */
export async function listarPromocoes(db: PoolClient, codcli: string, limite: number) {
  const tabela = await tabelaDoCliente(db, codcli);
  const promos = await promocoesVigentes(db, codcli, tabela);
  const prods = await produtosPorCodigo(db, Array.from(promos.keys()), tabela);
  const linhas = Array.from(prods.values()).filter((p) => p.disp > 0 && p.preco > 0);
  linhas.sort((a, b) => promos.get(b.codprod)!.de - promos.get(b.codprod)!.preco - (promos.get(a.codprod)!.de - promos.get(a.codprod)!.preco));
  return montarProdutos(db, codcli, tabela, linhas.slice(0, limite));
}

// ───────────────────────────── hora de repor

export interface ItemRepor {
  codprod: string; // o que vai para o pedido (o próprio item ou o equivalente)
  nome: string;
  marca: string;
  aviso: string | null; // "MARCA A em falta"
  ritmo: boolean; // false = só "já comprou": sem compras suficientes para calcular o ritmo, ou ainda não é hora
  vezes: number; // dias diferentes em que comprou
  intervalo: number;
  diasDesde: number;
  faltam: number; // negativo = já deve ter acabado (só com ritmo)
  qtd: number;
  preco: number;
}

/**
 * Pelo histórico dos últimos 12 meses: intervalo médio entre as compras e quantidade média.
 * Entra o item comprado em pelo menos 3 dias diferentes que, pelo ritmo, acaba em até 7 dias.
 * Item parado há mais de 3 intervalos (e mais de 60 dias) não conta como reposição.
 * As vagas que sobram são completadas com o que o cliente já comprou ("peça novamente").
 */
export async function listarReposicao(db: PoolClient, codcli: string, limite = 8): Promise<ItemRepor[]> {
  const r = await db.query(
    `WITH dia AS (
       SELECT i.codprod, v.data::date AS d, SUM(i.qtd) AS q
         FROM dbvenda v JOIN dbitvenda i ON i.codvenda = v.codvenda
        WHERE v.codcli = $1 AND v.data >= CURRENT_DATE - interval '12 months'
          AND COALESCE(v.cancel, 'N') <> 'S' AND COALESCE(v.status, '') NOT IN ('C', 'B')
        GROUP BY 1, 2
     ), item AS (
       SELECT codprod, COUNT(*) AS n, (MAX(d) - MIN(d))::numeric / NULLIF(COUNT(*) - 1, 0) AS intervalo,
              CURRENT_DATE - MAX(d) AS desde, AVG(q) AS q
         FROM dia GROUP BY codprod
     ), marcado AS (
       SELECT *, COALESCE(n >= 3 AND intervalo - desde <= 7 AND desde <= GREATEST(intervalo * 3, 60), FALSE) AS ritmo
         FROM item
     )
     SELECT btrim(codprod) AS codprod, n::int AS n, ritmo, COALESCE(round(intervalo), 0)::int AS intervalo, desde, GREATEST(1, round(q))::int AS q
       FROM marcado
      ORDER BY ritmo DESC, n DESC, CASE WHEN ritmo THEN desde - intervalo END DESC, desde, codprod
      LIMIT 40`,
    [codcli],
  );
  if (!r.rows.length) return [];
  const tabela = await tabelaDoCliente(db, codcli);
  const prods = await produtosPorCodigo(db, r.rows.map((x: any) => x.codprod), tabela);
  const emFalta = Array.from(prods.values()).filter((p) => p.disp <= 0 && /[1-9]/.test(p.codgpe));
  const eqs = emFalta.length ? await buscarEquivalentes(db, emFalta.map((p) => p.codgpe), { arm: ARMAZEM, prvenda: tabela }) : [];
  const saida: ItemRepor[] = [];
  const ja = new Set<string>();
  for (const x of r.rows) {
    const p = prods.get(x.codprod);
    if (!p || MARCAS_INTERNAS.has(p.marca.toUpperCase())) continue;
    let alvo = { codprod: p.codprod, nome: p.nome, marca: p.marca, preco: p.preco };
    let aviso: string | null = null;
    if (p.disp <= 0) {
      const e = eqs.find((q) => q.codgpe === p.codgpe && q.codprod !== p.codprod && q.preco > 0);
      if (!e) continue; // sem estoque e sem equivalente: não dá para sugerir
      alvo = { codprod: e.codprod, nome: e.descr, marca: e.marca, preco: e.preco };
      aviso = `${p.marca} em falta: equivalente de ${p.ref || p.codprod}`;
    }
    if (!(alvo.preco > 0) || ja.has(alvo.codprod)) continue;
    ja.add(alvo.codprod);
    saida.push({ ...alvo, aviso, ritmo: x.ritmo, vezes: num(x.n), intervalo: num(x.intervalo), diasDesde: num(x.desde), faltam: num(x.intervalo) - num(x.desde), qtd: num(x.q) });
    if (saida.length >= limite) break;
  }
  return saida.sort((a, b) => Number(b.ritmo) - Number(a.ritmo) || (a.ritmo ? a.faltam - b.faltam : 0));
}
