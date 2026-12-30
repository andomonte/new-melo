/**
 * Relatório de discrepância da Reposição de Estoque (migration 150): o comprador comprou mais ou menos
 * do que a reposição sugeria, ou não comprou o que estava sugerido.
 *
 * De onde vem cada caso:
 *  - a mais / a menos / dentro da faixa: itens de requisição com a sugestão gravada no próprio item
 *    (itr_sugestao_origem preenchida: gerado pela Reposição ou adicionado na tela de Requisições com a
 *    sugestão consultada) cuja requisição JÁ VIROU ORDEM DE COMPRA não cancelada. O período e a data são
 *    os da ordem; a quantidade é a do item na versão da requisição que gerou a ordem.
 *  - aguardando ordem (informativo, não é discrepância): item com sugestão no período cuja requisição
 *    ainda não tem ordem (nem foi cancelada ou reprovada).
 *  - não comprou: produto que esteve com sugestão de compra em todas as fotos diárias do período
 *    (cmp_reposicao_foto), sem ordem no período e sem requisição em andamento no período (requisição
 *    cancelada ou reprovada não conta como compra).
 *
 * Limites (cmp_reposicao_parametro): pct_discrepancia (padrão 10%) e valor_discrepancia (R$ 400).
 *  - a mais: sugestão 0 ou quantidade acima de sugestão × (1 + pct), e excesso × custo > valor;
 *  - a menos: quantidade abaixo de sugestão × (1 − pct), e falta × custo > valor;
 *  - não comprou: sugestão × custo > valor.
 * Só lê: não muda o cálculo da reposição.
 */
import type { Pool, PoolClient } from 'pg';
import ExcelJS from 'exceljs';
import { ErroTela, FILIAL_POSICAO, SITUACOES_COMPRA } from './tela';

type Q = Pool | PoolClient;

// ───────────────────────────────────────────── sugestão no item da requisição

export type SugestaoItem = { sugerida: number; situacao: string; multiplo: number };

/**
 * Sugestão da posição atual por produto. Faltando/Iminente/Breve = quantidade a comprar; demais
 * situações (ok, sobrando) = 0. Produto fora da posição não aparece no mapa (item fica sem sugestão).
 */
export async function sugestoesReposicao(q: Q, cods: string[]): Promise<Map<string, SugestaoItem>> {
  const lista = [...new Set(cods.map((c) => String(c || '').trim()).filter(Boolean))];
  const mapa = new Map<string, SugestaoItem>();
  if (!lista.length) return mapa;
  const r = await q.query(
    `SELECT trim(rp.codprod) codprod, rp.situacao, rp.compra,
            COALESCE(NULLIF(p.multiplocompra, 0), NULLIF(p.multiplo, 0), 1)::float8 multiplo
       FROM db_manaus.cmp_reposicao_posicao rp
       LEFT JOIN db_manaus.dbprod p ON p.codprod = rp.codprod
      WHERE rp.filial = $1 AND rp.codprod = ANY($2)`,
    [FILIAL_POSICAO, lista],
  );
  for (const x of r.rows) {
    const compra = SITUACOES_COMPRA.includes(x.situacao) ? Math.max(0, Math.trunc(Number(x.compra || 0))) : 0;
    mapa.set(String(x.codprod), { sugerida: compra, situacao: String(x.situacao), multiplo: Number(x.multiplo) || 1 });
  }
  return mapa;
}

/** Percentual da faixa da sugestão (o mesmo da discrepância) — justificativa por item, migration 159. */
export async function pctDiscrepancia(q: Q): Promise<number> {
  return (await limites(q, FILIAL_POSICAO)).pct;
}

export type EquivalenteSobrando = {
  codprod: string; ref: string | null; descr: string | null; marca: string | null; estoque: number; sobra: number;
};

/**
 * Equivalentes (mesmo dbprod.codgpe, o grupo do F9) em situação "Produto sobrando" na posição da
 * reposição, por produto: até 5, os de maior sobra primeiro. Para o alerta ao incluir o item na
 * requisição; o comprador pode seguir.
 */
export async function equivalentesSobrando(q: Q, cods: string[]): Promise<Map<string, EquivalenteSobrando[]>> {
  const lista = [...new Set(cods.map((c) => String(c || '').trim()).filter(Boolean))];
  const mapa = new Map<string, EquivalenteSobrando[]>();
  if (!lista.length) return mapa;
  const r = await q.query(
    `WITH alvo AS (SELECT codprod, codgpe FROM db_manaus.dbprod
                    WHERE codprod = ANY($2) AND codgpe IS NOT NULL AND trim(codgpe) <> ''),
          eq AS (SELECT trim(a.codprod) alvo, trim(o.codprod) codprod, trim(o.ref) ref, trim(o.descr) descr,
                        trim(ma.descr) marca, GREATEST(COALESCE(rp.estoque, 0), 0)::int estoque,
                        GREATEST(COALESCE(rp.posicao, 0) - COALESCE(rp.necessidade, 0), 0)::int sobra,
                        row_number() OVER (PARTITION BY a.codprod
                                           ORDER BY COALESCE(rp.posicao, 0) - COALESCE(rp.necessidade, 0) DESC) n
                   FROM alvo a
                   JOIN db_manaus.dbprod o ON o.codgpe = a.codgpe AND o.codprod <> a.codprod AND COALESCE(o.excluido, 0) <> 1
                   JOIN db_manaus.cmp_reposicao_posicao rp ON rp.codprod = o.codprod AND rp.filial = $1
                                                          AND rp.situacao = 'Produto sobrando'
                   LEFT JOIN db_manaus.dbmarcas ma ON ma.codmarca = o.codmarca)
     SELECT * FROM eq WHERE n <= 5 ORDER BY alvo, n`,
    [FILIAL_POSICAO, lista],
  );
  for (const x of r.rows) {
    const k = String(x.alvo);
    if (!mapa.has(k)) mapa.set(k, []);
    mapa.get(k)!.push({ codprod: x.codprod, ref: x.ref, descr: x.descr, marca: x.marca, estoque: x.estoque, sobra: x.sobra });
  }
  return mapa;
}

/** Instante "agora" de Manaus para itr_data_sugestao (timestamp sem fuso). */
export const AGORA_MANAUS = `(now() AT TIME ZONE 'America/Manaus')`;

// ───────────────────────────────────────────── período

export type Frequencia = 'SEMANAL' | 'QUINZENAL' | 'MENSAL';
export const FREQUENCIAS: Frequencia[] = ['SEMANAL', 'QUINZENAL', 'MENSAL'];

const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Período coberto por um envio feito em `hoje` (data de Manaus):
 * SEMANAL = 7 dias até ontem; QUINZENAL = quinzena anterior (1–15 ou 16–fim); MENSAL = mês anterior.
 */
export function periodoDaFrequencia(freq: Frequencia, hoje: Date): { de: string; ate: string } {
  const y = hoje.getUTCFullYear(), m = hoje.getUTCMonth(), d = hoje.getUTCDate();
  if (freq === 'MENSAL') return { de: iso(new Date(Date.UTC(y, m - 1, 1))), ate: iso(new Date(Date.UTC(y, m, 0))) };
  if (freq === 'QUINZENAL') {
    if (d >= 16) return { de: iso(new Date(Date.UTC(y, m, 1))), ate: iso(new Date(Date.UTC(y, m, 15))) };
    return { de: iso(new Date(Date.UTC(y, m - 1, 16))), ate: iso(new Date(Date.UTC(y, m, 0))) };
  }
  return { de: iso(new Date(Date.UTC(y, m, d - 7))), ate: iso(new Date(Date.UTC(y, m, d - 1))) };
}

/** Hoje em Manaus (UTC−4) como data UTC à meia-noite. */
export function hojeManaus(agora = new Date()): Date {
  const t = new Date(agora.getTime() - 4 * 3600000);
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()));
}

const DATA = /^\d{4}-\d{2}-\d{2}$/;

// ───────────────────────────────────────────── relatório

export type Caso = 'A_MAIS' | 'A_MENOS' | 'NAO_COMPROU' | 'DENTRO' | 'AGUARDANDO';
export const ROTULO_CASO: Record<Caso, string> = {
  A_MAIS: 'Comprou a mais',
  A_MENOS: 'Comprou a menos',
  NAO_COMPROU: 'Não comprou',
  DENTRO: 'Dentro da faixa',
  AGUARDANDO: 'Aguardando ordem',
};

export type LinhaDiscrepancia = {
  caso: Caso;
  codprod: string;
  ref: string | null;
  descr: string | null;
  marca: string | null;
  grupo: string | null;
  codcomprador: string | null;
  comprador: string | null;
  /** dono do grupo do produto (dbgpprod.codcomprador): difere de quem comprou na compra cruzada */
  codresponsavel: string | null;
  responsavel: string | null;
  data: string | null; // DD/MM/YYYY: dia da ordem; aguardando = dia da sugestão; não comprou = última foto
  data_sugestao: string | null; // dia em que o item entrou na requisição
  ordem: string | null; // número(s) da ordem de compra
  situacao: string | null;
  sugerida: number;
  comprada: number;
  diferenca: number;
  pct: number | null; // comprada ÷ sugerida × 100
  custo: number;
  valor: number; // diferença × custo (positivo = a mais, negativo = a menos / não comprou)
  requisicao: string | null;
  fornecedor: string | null;
  origem: string | null;
  dias_sugerido: number | null; // não comprou: em quantas fotos do período esteve sugerido
  justificativa: string | null; // do comprador, quando a quantidade saiu da faixa (migration 159)
};

export type ResumoCaso = { itens: number; valor: number };

export type Relatorio = {
  de: string;
  ate: string;
  pct: number;
  valorMinimo: number;
  diasFoto: number;
  itensComparados: number;
  resumo: Record<Caso, ResumoCaso>;
  linhas: LinhaDiscrepancia[];
};

export type FiltroDiscrepancia = { filial?: string; de: string; ate: string; comprador?: string | null };

async function limites(q: Q, filial: string) {
  const r = await q.query(
    `SELECT pct_discrepancia, valor_discrepancia FROM db_manaus.cmp_reposicao_parametro WHERE filial = $1`,
    [filial],
  );
  return { pct: Number(r.rows[0]?.pct_discrepancia ?? 10), valor: Number(r.rows[0]?.valor_discrepancia ?? 400) };
}

/** Classifica um item de requisição com sugestão. */
export function classificar(sugerida: number, comprada: number, custo: number, pct: number, valorMin: number): Caso {
  const dif = comprada - sugerida;
  const valor = Math.abs(dif * custo);
  if (dif > 0 && (sugerida <= 0 || comprada > sugerida * (1 + pct / 100)) && valor > valorMin) return 'A_MAIS';
  if (dif < 0 && comprada < sugerida * (1 - pct / 100) && valor > valorMin) return 'A_MENOS';
  return 'DENTRO';
}

export async function relatorioDiscrepancia(q: Q, f: FiltroDiscrepancia): Promise<Relatorio> {
  const filial = (f.filial || FILIAL_POSICAO).toUpperCase();
  if (!DATA.test(f.de) || !DATA.test(f.ate)) throw new ErroTela('Período inválido.');
  if (f.de > f.ate) throw new ErroTela('A data inicial é maior que a final.');
  const { pct, valor: valorMin } = await limites(q, filial);
  const comprador = f.comprador ? String(f.comprador).trim() : null;

  // 1) itens de requisição com sugestão gravada (última versão de cada requisição, não cancelada):
  //    com ordem no período → comparados; sem ordem e com sugestão no período → aguardando ordem
  const itens = await q.query(
    `WITH its AS (
       SELECT it.* FROM db_manaus.cmp_it_requisicao it
        WHERE it.itr_sugestao_origem IS NOT NULL AND it.itr_data_sugestao < $2::date + 1
     ),
     -- última versão de cada requisição desses itens (cmp_requisicao não tem índice pela chave)
     ultima AS (
       SELECT r.req_id, max(r.req_versao) v FROM db_manaus.cmp_requisicao r
        WHERE r.req_id IN (SELECT DISTINCT itr_req_id FROM its) GROUP BY r.req_id
     ),
     ord AS (
       SELECT o.orc_req_id, o.orc_req_versao, min(o.orc_data) data_ordem, string_agg(DISTINCT o.orc_id::text, ', ') ordens
         FROM db_manaus.cmp_ordem_compra o
        WHERE COALESCE(o.orc_status, '') <> 'C' AND o.orc_req_id IN (SELECT DISTINCT itr_req_id FROM its)
        GROUP BY 1, 2
     )
     SELECT trim(it.itr_codprod) codprod, trim(p.ref) ref, trim(p.descr) descr, trim(ma.descr) marca, trim(g.descr) grupo,
            trim(r.req_codcomprador) codcomprador, trim(cp.nome) comprador,
            NULLIF(trim(g.codcomprador), '') codresponsavel, trim(cg.nome) responsavel,
            to_char(it.itr_data_sugestao, 'DD/MM/YYYY') data_sugestao, to_char(o.data_ordem, 'DD/MM/YYYY') data_ordem,
            o.ordens, it.itr_sugestao_situacao situacao,
            COALESCE(it.itr_quantidade_sugerida, 0)::float8 sugerida, COALESCE(it.itr_quantidade, 0)::float8 comprada,
            COALESCE(it.itr_pr_unitario, 0)::float8 custo,
            COALESCE(NULLIF(trim(r.req_id_composto), ''), 'REQ-' || lpad(r.req_id::text, 6, '0')) requisicao,
            trim(r.req_cod_credor) || COALESCE(' - ' || trim(cr.nome), '') fornecedor, it.itr_sugestao_origem origem,
            it.itr_justificativa justificativa
       FROM its it
       JOIN ultima u ON u.req_id = it.itr_req_id AND u.v = it.itr_req_versao
       JOIN db_manaus.cmp_requisicao r ON r.req_id = it.itr_req_id AND r.req_versao = it.itr_req_versao
       LEFT JOIN db_manaus.dbprod p ON p.codprod = it.itr_codprod
       LEFT JOIN db_manaus.dbmarcas ma ON ma.codmarca = p.codmarca
       LEFT JOIN db_manaus.dbgpprod g ON g.codgpp = p.codgpp
       LEFT JOIN db_manaus.dbcompradores cp ON cp.codcomprador = r.req_codcomprador
       LEFT JOIN db_manaus.dbcompradores cg ON cg.codcomprador = g.codcomprador
       LEFT JOIN db_manaus.dbcredor cr ON cr.cod_credor = r.req_cod_credor
       LEFT JOIN ord o ON o.orc_req_id = it.itr_req_id AND o.orc_req_versao = it.itr_req_versao
      WHERE COALESCE(r.req_status, '') <> 'C'
        AND ((o.data_ordem >= $1::date AND o.data_ordem < $2::date + 1)
          OR (o.data_ordem IS NULL AND COALESCE(r.req_status, '') <> 'R' AND it.itr_data_sugestao >= $1::date))
        -- o filtro de comprador pega quem comprou OU o dono do grupo (compra cruzada aparece para os dois)
        AND ($3::text IS NULL OR trim(r.req_codcomprador) = $3 OR trim(g.codcomprador) = $3)
      ORDER BY it.itr_data_sugestao, r.req_id`,
    [f.de, f.ate, comprador],
  );

  const linhas: LinhaDiscrepancia[] = [];
  for (const x of itens.rows) {
    const sug = Number(x.sugerida), q2 = Number(x.comprada), custo = Number(x.custo);
    const dif = q2 - sug;
    const temOrdem = !!x.data_ordem;
    linhas.push({
      caso: temOrdem ? classificar(sug, q2, custo, pct, valorMin) : 'AGUARDANDO',
      codprod: x.codprod, ref: x.ref, descr: x.descr, marca: x.marca, grupo: x.grupo,
      codcomprador: x.codcomprador, comprador: x.comprador, codresponsavel: x.codresponsavel, responsavel: x.responsavel,
      data: temOrdem ? x.data_ordem : x.data_sugestao,
      data_sugestao: x.data_sugestao, ordem: x.ordens || null, situacao: x.situacao,
      sugerida: sug, comprada: q2, diferenca: dif, pct: sug > 0 ? Math.round((q2 * 100) / sug) : null,
      custo, valor: Math.round(dif * custo * 100) / 100,
      requisicao: x.requisicao, fornecedor: x.fornecedor, origem: x.origem, dias_sugerido: null,
      justificativa: x.justificativa || null,
    });
  }
  const itensComparados = linhas.filter((l) => l.caso !== 'AGUARDANDO').length;

  // 2) não comprou: sugerido em todas as fotos do período e sem requisição no período
  const fotos = await q.query(
    `SELECT count(DISTINCT dia)::int n FROM db_manaus.cmp_reposicao_foto WHERE filial = $1 AND dia BETWEEN $2 AND $3`,
    [filial, f.de, f.ate],
  );
  const diasFoto: number = fotos.rows[0]?.n ?? 0;
  if (diasFoto > 0) {
    const nc = await q.query(
      `WITH f AS (
         SELECT codprod, count(*)::int dias, max(dia) ultimo
           FROM db_manaus.cmp_reposicao_foto
          WHERE filial = $1 AND dia BETWEEN $2 AND $3
          GROUP BY codprod HAVING count(*) = $4
       ),
       -- produtos com compra em andamento no período: requisição não cancelada nem reprovada, ou ordem
       -- não cancelada (de qualquer origem). Calculado uma vez só.
       pedidos AS (
         SELECT trim(it.itr_codprod) codprod
           FROM db_manaus.cmp_requisicao r
           JOIN db_manaus.cmp_it_requisicao it ON it.itr_req_id = r.req_id AND it.itr_req_versao = r.req_versao
          WHERE r.req_data >= $2::date AND r.req_data < $3::date + 1 AND COALESCE(r.req_status, '') NOT IN ('C', 'R')
         UNION
         SELECT trim(it.itr_codprod)
           FROM db_manaus.cmp_ordem_compra o
           JOIN db_manaus.cmp_it_requisicao it ON it.itr_req_id = o.orc_req_id AND it.itr_req_versao = o.orc_req_versao
          WHERE o.orc_data >= $2::date AND o.orc_data < $3::date + 1 AND COALESCE(o.orc_status, '') <> 'C'
       )
       SELECT trim(u.codprod) codprod, trim(p.ref) ref, trim(p.descr) descr, trim(ma.descr) marca, trim(g.descr) grupo,
              u.codcomprador, trim(cp.nome) comprador, to_char(u.dia, 'DD/MM/YYYY') data, u.situacao,
              u.compra::float8 sugerida, COALESCE(u.custo, 0)::float8 custo, f.dias
         FROM f
         JOIN db_manaus.cmp_reposicao_foto u ON u.filial = $1 AND u.codprod = f.codprod AND u.dia = f.ultimo
         LEFT JOIN db_manaus.dbprod p ON p.codprod = u.codprod
         LEFT JOIN db_manaus.dbmarcas ma ON ma.codmarca = p.codmarca
         LEFT JOIN db_manaus.dbgpprod g ON g.codgpp = u.codgpp
         LEFT JOIN db_manaus.dbcompradores cp ON cp.codcomprador = u.codcomprador
        WHERE ($5::text IS NULL OR u.codcomprador = $5)
          AND u.compra * COALESCE(u.custo, 0) > $6
          AND NOT EXISTS (SELECT 1 FROM pedidos pd WHERE pd.codprod = trim(u.codprod))
        ORDER BY u.compra * COALESCE(u.custo, 0) DESC`,
      [filial, f.de, f.ate, diasFoto, comprador, valorMin],
    );
    for (const x of nc.rows) {
      const sug = Number(x.sugerida), custo = Number(x.custo);
      linhas.push({
        caso: 'NAO_COMPROU',
        codprod: x.codprod, ref: x.ref, descr: x.descr, marca: x.marca, grupo: x.grupo,
        codcomprador: x.codcomprador, comprador: x.comprador, codresponsavel: x.codcomprador, responsavel: x.comprador,
        data: x.data, data_sugestao: null, ordem: null,
        situacao: x.situacao, sugerida: sug, comprada: 0, diferenca: -sug, pct: 0, custo, valor: Math.round(-sug * custo * 100) / 100,
        requisicao: null, fornecedor: null, origem: null, dias_sugerido: x.dias, justificativa: null,
      });
    }
  }

  const resumo: Record<Caso, ResumoCaso> = {
    A_MAIS: { itens: 0, valor: 0 }, A_MENOS: { itens: 0, valor: 0 }, NAO_COMPROU: { itens: 0, valor: 0 },
    DENTRO: { itens: 0, valor: 0 }, AGUARDANDO: { itens: 0, valor: 0 },
  };
  for (const l of linhas) {
    resumo[l.caso].itens++;
    resumo[l.caso].valor = Math.round((resumo[l.caso].valor + Math.abs(l.valor)) * 100) / 100;
  }
  return { de: f.de, ate: f.ate, pct, valorMinimo: valorMin, diasFoto, itensComparados, resumo, linhas };
}

// ───────────────────────────────────────────── planilha

const br = (d: string) => d.split('-').reverse().join('/');

export async function planilhaDiscrepancia(rel: Relatorio): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('DISCREPANCIA');
  ws.addRow([`Discrepância da Reposição de Estoque — ${br(rel.de)} a ${br(rel.ate)}`]).font = { bold: true, size: 12 };
  ws.addRow([
    `Limites: ${rel.pct}% acima ou abaixo do sugerido e diferença acima de R$ ${rel.valorMinimo.toLocaleString('pt-BR')} · ` +
      `${rel.itensComparados} item(ns) com ordem de compra no período · ${rel.resumo.AGUARDANDO.itens} aguardando ordem (não conta) · ` +
      `${rel.diasFoto} dia(s) com foto para "não comprou"`,
  ]);
  ws.addRow([]);
  const cab = ws.addRow([
    'Caso', 'Comprador', 'Responsável do grupo', 'Data da ordem', 'Ordem', 'Requisição', 'Data da sugestão', 'Fornecedor', 'Referência', 'Código',
    'Descrição', 'Marca', 'Grupo', 'Situação no dia', 'Sugerido', 'Comprado', 'Diferença', '% do sugerido', 'Custo (R$)',
    'Diferença (R$)', 'Dias sugerido', 'Justificativa do comprador',
  ]);
  cab.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  cab.eachCell((c) => (c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1D4E89' } }));
  const ordem: Caso[] = ['A_MAIS', 'A_MENOS', 'NAO_COMPROU', 'DENTRO', 'AGUARDANDO'];
  const linhas = [...rel.linhas].sort((a, b) => ordem.indexOf(a.caso) - ordem.indexOf(b.caso) || Math.abs(b.valor) - Math.abs(a.valor));
  for (const l of linhas) {
    ws.addRow([
      ROTULO_CASO[l.caso], [l.codcomprador, l.comprador].filter(Boolean).join(' - '),
      [l.codresponsavel, l.responsavel].filter(Boolean).join(' - '), l.ordem ? l.data : null, l.ordem,
      l.requisicao, l.caso === 'NAO_COMPROU' ? null : l.data_sugestao, l.fornecedor, l.ref, l.codprod, l.descr, l.marca,
      l.grupo, l.situacao, l.sugerida, l.comprada, l.diferenca, l.pct === null ? null : l.pct / 100, l.custo, l.valor,
      l.dias_sugerido, l.justificativa,
    ]);
  }
  ws.getColumn(18).numFmt = '0%';
  ws.getColumn(19).numFmt = '#,##0.00';
  ws.getColumn(20).numFmt = '#,##0.00';
  [16, 22, 22, 12, 12, 16, 14, 30, 18, 9, 40, 16, 22, 18, 10, 10, 10, 12, 12, 14, 12, 50].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.views = [{ state: 'frozen', ySplit: 4 }];
  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: 22 } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}
