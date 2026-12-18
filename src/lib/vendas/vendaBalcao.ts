/**
 * Vendas › Venda Balcão — porte do Delphi frmVendaBalcao / Oracle PROCESSO_VENDA_TO_BALCAO.
 *
 * O pré-pedido de um cliente autorizado (dbvenda_clien_balcao) vira, numa transação:
 *   1) fatura FAG (tipofat 3, sem nota) para o cliente original, pelo valor de venda, com os
 *      títulos em carteira nos prazos digitados (conta 0213 / conta financeira 277 "FAG");
 *      a venda fica faturada; o estoque não muda (o pré-pedido já baixou ao ser salvo);
 *   2) para cada nota planejada: documento interno (dbdocinterno) + fatura de NFC-e
 *      (tipodoc 'I', modelo 65) para o cliente final (99999 BALCAO), pelo CUSTO
 *      (prcompra × dólar), com 1 título à vista. As notas também não mexem no estoque.
 * As NFC-e são transmitidas depois, uma a uma, pela emissão do web (emitirNotaDaFatura).
 *
 * Divisão das notas (decisões de 08/12/2026): o limite por nota (pelo custo) é o parâmetro
 * tb_parametros.venda_balcao_limite_nota — R$ 1.200, como o Delphi — e pode ser alterado na
 * tela até R$ 10.000 (acima disso a SEFAZ exige identificar o consumidor na NFC-e). Itens em
 * ordem crescente de valor de venda (como o Delphi); a nota fecha quando o próximo item não
 * cabe; item que sozinho passa do limite é QUEBRADO por quantidade (o Delphi não quebrava);
 * se UMA unidade já passa do limite, a venda é bloqueada.
 */
import { proximoNroForm } from '@/lib/faturamento/gerarNumeracaoFatura';
import { nomeDoCodusr } from '@/lib/usuario/codusrDelphi';
import { resolverFiscalArmazem, determinarSeriePorIE } from '@/lib/faturamento/fiscalPorArmazem';
import { inserirCobranca } from '@/lib/faturamento/inserirCobranca';
import { gravarCfopsCabecalho, tipoDestinoFatura } from '@/lib/faturamento/classificacaoFatura';
import { entregarEstoqueVenda } from '@/lib/vendas/estoqueVenda';

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number | null }> };

/** Teto legal: NFC-e acima disso exige identificar o consumidor. */
export const LIMITE_MAXIMO_NOTA_BALCAO = 10000;
/** Padrão do Delphi (PROCESSO_VENDA_TO_BALCAO). */
export const LIMITE_PADRAO_NOTA_BALCAO = 1200;
export const LIMITE_MINIMO_NOTA_BALCAO = 100;
export const CHAVE_LIMITE_NOTA_BALCAO = 'venda_balcao_limite_nota';
const VENDEDOR_NF = '00025';
const TRANSP_FATURA = '00051';
const NATOP_NF = 'VENDA DE MERCADORIA ADQUIRIDA';
const CONTA_FAG = '0213';
const COF_FAG = 277;
const COF_NF = 154; // RECEBIMENTO DE DUPLICATAS MERCADORIAS

const r2 = (v: number) => Math.round((Number(v) + Number.EPSILON) * 100) / 100;
const num = (v: any) => Number(v ?? 0) || 0;

export interface ItemBalcao {
  codprod: string;
  ref: string;
  descr: string;
  qtd: number;
  prunit: number; // preço de venda
  custo: number; // custo unitário (prcompra × dólar), preço da NFC-e
  nrequis: string | null;
  nritem: string | null;
  arm_id: number | null;
}

export interface NotaPlanejada {
  itens: { codprod: string; ref: string; descr: string; qtd: number; custo: number; nrequis: string | null; nritem: string | null }[];
  total: number;
}

/** Divide os itens em notas de até `limite` (pelo custo). Lança se 1 unidade passar do limite. */
export function planejarNotas(itens: ItemBalcao[], limite: number): NotaPlanejada[] {
  const lim = Math.round(limite * 100);
  const caros = itens.filter((i) => Math.round(i.custo * 100) > lim);
  if (caros.length) {
    throw new Error(
      `Não é possível processar: ${caros.map((i) => `${i.ref || i.codprod} (custo unitário R$ ${i.custo.toFixed(2)})`).join(', ')} ` +
      `passa sozinho do limite de R$ ${limite.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} por nota. ` +
      'Trate esta venda manualmente.',
    );
  }
  // ordem do Delphi: valor de venda do item (qtd × preço) crescente, depois o código
  const ord = [...itens].sort(
    (a, b) => a.qtd * a.prunit - b.qtd * b.prunit || a.codprod.localeCompare(b.codprod),
  );
  const notas: NotaPlanejada[] = [];
  let atual: NotaPlanejada['itens'] = [];
  let acum = 0; // centavos
  const fechar = () => {
    if (atual.length) notas.push({ itens: atual, total: acum / 100 });
    atual = [];
    acum = 0;
  };
  for (const it of ord) {
    const unit = Math.round(it.custo * 100);
    const base = { codprod: it.codprod, ref: it.ref, descr: it.descr, custo: it.custo, nrequis: it.nrequis, nritem: it.nritem };
    let resto = it.qtd;
    if (acum + resto * unit > lim) fechar();
    if (resto * unit > lim) {
      // item maior que o limite: notas cheias com o máximo de unidades que cabem
      const porNota = Math.floor(lim / unit);
      while (resto * unit > lim) {
        atual.push({ ...base, qtd: porNota });
        acum = porNota * unit;
        fechar();
        resto -= porNota;
      }
    }
    if (resto > 0) {
      atual.push({ ...base, qtd: resto });
      acum += resto * unit;
    }
  }
  fechar();
  return notas;
}

export interface VendaBalcao {
  codvenda: string;
  nrovenda: string;
  codcli: string;
  nomeCli: string;
  codcliFinal: string;
  nomeCliFinal: string;
  codvend: string | null;
  nomeVend: string | null;
  data: string;
  total: number;
  pedido: string | null;
  obs: string | null;
  obsfat: string | null;
  transp: string | null;
  prazo: string | null;
  usuarioResp: string | null;
  operacao: string | null;
  /** Prazos da venda em dias (dbprazo_pagamento ou o texto de dbvenda.prazo); [0] = à vista. */
  prazosVenda: number[];
  itens: ItemBalcao[];
}

/**
 * Prazos do texto de dbvenda.prazo, nos dois formatos que existem: "020 030 040 000 000 …"
 * (Delphi) e "20  30  40". Zeros são casas vazias; tudo zero = à vista ([0]).
 */
export function prazosDoTexto(prazo: string | null | undefined): number[] {
  const nums = (String(prazo ?? '').match(/\d+/g) || []).map(Number).filter((n) => Number.isFinite(n));
  if (!nums.length) return [];
  const dias = Array.from(new Set(nums.filter((n) => n > 0))).sort((a, b) => a - b);
  return dias.length ? dias : [0];
}

/**
 * Localiza e valida o pré-pedido (VENDAS.SITUACAO_VENDA + VALIDAR_ORDEM_SERVICO do Delphi).
 * `travar` = FOR UPDATE na venda (dentro da transação do processamento).
 */
export async function carregarVendaBalcao(db: Db, nroOuCod: string, travar = false): Promise<VendaBalcao> {
  const nro = String(nroOuCod ?? '').replace(/\D/g, '');
  if (!nro) throw new Error('Informe o NÚMERO DA VENDA.');
  const chave = nro.padStart(9, '0');
  const vs = (await db.query(
    `SELECT v.* FROM dbvenda v
      WHERE v.tipo = 'P' AND v.nrovenda = $1 AND COALESCE(v.estoque_virtual,'N') = 'N'
      ${travar ? 'FOR UPDATE' : ''}`,
    [chave],
  )).rows;
  if (!vs.length) throw new Error('VENDA NÃO LOCALIZADA.');
  if (vs.length > 1) throw new Error(`Há ${vs.length} pré-pedidos com o número ${chave}.`);
  const v = vs[0];

  const transf = (await db.query(
    `SELECT 1 FROM dbprepedidofilial WHERE codvenda = $1 AND transferido = 'S' LIMIT 1`, [v.codvenda])).rowCount;
  if (transf) throw new Error('É UMA TRANSFERÊNCIA! Essa operação deve ser feita na tela de transferências.');
  const dev = (await db.query(
    `SELECT 1 FROM fat_devolucao_registro WHERE der_codigo = $1 AND der_documento = 'VENDA' LIMIT 1`, [v.codvenda])).rowCount;
  if (dev) throw new Error('É UMA DEVOLUÇÃO! Essa operação deve ser feita em Faturamento › Devolução.');
  const os = (await db.query(
    `SELECT o.ors_id FROM ass_ordem_servico o JOIN ass_ordem_servico_venda x ON x.osv_ors_id = o.ors_id
      WHERE o.ors_sta_id <> 'C' AND x.osv_codvenda = $1 LIMIT 1`, [v.codvenda]).catch(() => ({ rows: [] as any[] }))).rows[0];
  if (os) throw new Error(`VENDA REFERENTE À ORDEM DE SERVIÇO ${os.ors_id}. Alteração ou cancelamento não permitidos.`);
  if (String(v.cancel ?? '').trim() === 'S') throw new Error('VENDA JÁ CANCELADA.');
  if (String(v.status ?? '').trim() === 'F') throw new Error('VENDA JÁ FATURADA.');
  if (String(v.status ?? '').trim() === 'B') throw new Error('VENDA BLOQUEADA.');
  const jaFat = (await db.query(
    `SELECT fv.codfat FROM fatura_venda fv JOIN dbfatura f ON f.codfat = fv.codfat
      WHERE fv.codvenda = $1 AND fv.status = 'ativo' AND COALESCE(f.cancel,'N') <> 'S' LIMIT 1`, [v.codvenda])).rows[0];
  if (jaFat) throw new Error(`A venda já tem a fatura ${jaFat.codfat}.`);

  const troca = (await db.query(
    `SELECT b.codcli_final, c.nome FROM dbvenda_clien_balcao b LEFT JOIN dbclien c ON c.codcli = b.codcli_final
      WHERE b.codcli_original = $1`, [v.codcli])).rows[0];
  if (!troca) throw new Error(`CLIENTE ${v.codcli} NÃO AUTORIZADO para venda balcão.`);

  const cli = (await db.query(`SELECT nome FROM dbclien WHERE codcli = $1`, [v.codcli])).rows[0];
  const vend = (await db.query(
    `SELECT vv.codvend, d.nome FROM dbvvend vv LEFT JOIN dbvend d ON d.codvend = vv.codvend
      WHERE vv.codvenda = $1 AND COALESCE(vv.operador,'N') = 'N' LIMIT 1`, [v.codvenda])).rows[0];
  // Nome de quem fez: usuário do Delphi ou, para código do sistema web (W001…), o nome do login.
  const usr = v.codusr ? { nomeusr: await nomeDoCodusr(db, v.codusr) } : null;
  const op = (await db.query(
    `SELECT cod_operacao || ' - ' || descr AS d FROM dboperacao_venda WHERE cod_operacao::text = $1::text LIMIT 1`,
    [v.operacao ?? '1'])).rows[0];

  // prazos: os salvos na venda pelo web (dbprazo_pagamento, os mesmos que o faturamento usa);
  // venda do Delphi não tem, então vale o texto de dbvenda.prazo.
  const pz = (await db.query(
    `SELECT dia FROM dbprazo_pagamento WHERE codvenda = $1 AND dia IS NOT NULL ORDER BY dia`, [v.codvenda],
  ).catch(() => ({ rows: [] as any[] }))).rows.map((r: any) => Number(r.dia)).filter((n: number) => n >= 0);
  const prazosVenda = pz.length ? Array.from(new Set<number>(pz)) : prazosDoTexto(v.prazo);

  const itens = (await db.query(
    `SELECT i.codprod, COALESCE(NULLIF(TRIM(i.ref),''), TRIM(p.ref)) AS ref, COALESCE(i.descr, p.descr) AS descr,
            i.qtd, i.prunit, i.nrequis, i.nritem, i.arm_id,
            ROUND(COALESCE(p.prcompra,0) * CASE WHEN p.dolar = 'S' THEN COALESCE(p.txdolarcompra,1) ELSE 1 END, 2) AS custo
       FROM dbitvenda i JOIN dbprod p ON p.codprod = i.codprod
      WHERE i.codvenda = $1
      ORDER BY i.nritem NULLS LAST, i.codprod`,
    [v.codvenda],
  )).rows.map((r: any): ItemBalcao => ({
    codprod: r.codprod,
    ref: String(r.ref ?? '').trim(),
    descr: String(r.descr ?? '').trim(),
    qtd: num(r.qtd),
    prunit: num(r.prunit),
    custo: num(r.custo),
    nrequis: r.nrequis ?? null,
    nritem: r.nritem ?? null,
    arm_id: r.arm_id != null ? Number(r.arm_id) : null,
  }));
  if (!itens.length) throw new Error('A venda não tem itens.');
  const semCusto = itens.filter((i) => !(i.custo > 0));
  if (semCusto.length) {
    throw new Error(`Produto(s) sem preço de custo: ${semCusto.map((i) => i.ref || i.codprod).join(', ')}.`);
  }
  const fracionados = itens.filter((i) => !Number.isInteger(i.qtd));
  if (fracionados.length) {
    throw new Error(`Quantidade fracionada não suportada: ${fracionados.map((i) => i.ref || i.codprod).join(', ')}.`);
  }

  return {
    codvenda: v.codvenda,
    nrovenda: v.nrovenda,
    codcli: v.codcli,
    nomeCli: String(cli?.nome ?? '').trim(),
    codcliFinal: troca.codcli_final,
    nomeCliFinal: String(troca.nome ?? '').trim(),
    codvend: vend?.codvend ?? null,
    nomeVend: vend?.nome ? String(vend.nome).trim() : null,
    data: v.data ? new Date(v.data).toISOString().slice(0, 10) : '',
    total: num(v.total),
    pedido: v.pedido ?? null,
    obs: v.obs ?? null,
    obsfat: v.obsfat ?? null,
    transp: v.transp ?? null,
    prazo: v.prazo ?? null,
    usuarioResp: usr?.nomeusr ?? null,
    operacao: op?.d ?? (v.operacao != null ? String(v.operacao) : null),
    prazosVenda,
    itens,
  };
}

async function proximoCodfat(db: Db): Promise<string> {
  await db.query('LOCK TABLE dbfatura IN EXCLUSIVE MODE');
  const SENTINELA_MIN = 90000000;
  const u = (await db.query(
    `SELECT GREATEST(
        COALESCE((SELECT MAX(CAST(codfat AS BIGINT)) FROM dbfatura
                   WHERE codfat ~ '^[0-9]+$' AND CAST(codfat AS BIGINT) < $1), 0),
        COALESCE((SELECT MAX(CAST(cod_fat AS BIGINT)) FROM dbreceb
                   WHERE cod_fat ~ '^[0-9]+$' AND CAST(cod_fat AS BIGINT) < $1), 0)) AS u`,
    [SENTINELA_MIN],
  )).rows[0].u;
  return String(Number(u) + 1).padStart(9, '0');
}

interface LinhaItem {
  codprod: string;
  qtd: number;
  prunit: number;
  descr: string;
  ref: string;
  nrequis: string | null;
  nritem: string | null;
}

/** Grava os itens com o imposto do motor PG (calcular_imposto_item = CALCULO_IMPOSTO do Oracle). */
async function gravarItens(
  db: Db,
  codfat: string,
  codcli: string,
  itens: LinhaItem[],
  op: { movimento: string; operacao: string; tipofat: string; zerar: boolean; codvenda: string | null; codint: string | null },
) {
  let totalProd = 0;
  let totalNF = 0;
  let n = 0;
  for (const it of itens) {
    const z = op.zerar ? 'S' : 'N';
    const r = (await db.query(
      `SELECT * FROM calcular_imposto_item($1,$2,$3,$4,$5,$6,$7,'04',$8,0,$8,$8,'N',NULL)`,
      [String(it.codprod).trim().padStart(6, '0'), codcli, it.qtd, it.prunit, op.movimento, op.operacao, op.tipofat, z],
    )).rows[0];
    if (!r) throw new Error(`Cálculo fiscal: produto ${it.codprod} / cliente ${codcli} não encontrado.`);
    n++;
    const cols: Record<string, any> = {
      codfat,
      codprod: it.codprod,
      qtde: it.qtd,
      prunit: it.prunit,
      descr: String(it.descr ?? '').slice(0, 60),
      codvenda: op.codvenda,
      codint: op.codint,
      ref: String(it.ref ?? '').slice(0, 20) || null,
      nrequis: it.nrequis,
      nritem: it.nritem,
      nroitemnfe: n,
      icms: num(r.totalicms),
      aliquota_icms: num(r.icms),
      baseicms: num(r.baseicms),
      totalicms: num(r.totalicms),
      icmsinterno_dest: num(r.icmsinterno_dest),
      icmsexterno_orig: num(r.icmsexterno_orig),
      csticms: r.csticms ?? '',
      mva: num(r.mva),
      basesubst_trib: num(r.basesubst_trib),
      totalsubst_trib: num(r.totalsubst_trib),
      ipi: num(r.totalipi),
      aliquota_ipi: num(r.ipi),
      baseipi: num(r.baseipi),
      totalipi: num(r.totalipi),
      cstipi: r.cstipi ?? '',
      pis: num(r.pis),
      basepis: num(r.basepis),
      valorpis: num(r.valorpis),
      cstpis: r.cstpis ?? '',
      cofins: num(r.cofins),
      basecofins: num(r.basecofins),
      valorcofins: num(r.valorcofins),
      cstcofins: r.cstcofins ?? '',
      cfop: r.cfop,
      tipocfop: '',
      ncm: r.ncm,
      totalproduto: num(r.totalproduto),
      totalicmsdesconto: 0,
      aliquota_ibs: num(r.ibs_e) + num(r.ibs_m),
      aliquota_cbs: num(r.cbs_aliquota),
      ibs_e: num(r.ibs_e),
      ibs_m: num(r.ibs_m),
      valor_ibs: num(r.valor_ibs),
      valor_cbs: num(r.valor_cbs),
      cstibscbs: r.ibscbs_cst ?? null,
      cclasstrib: r.ibscbs_cclasstrib ?? null,
      fretebase: 0,
      acrescimo: 0,
      freteicms: 0,
      desconto: 0,
    };
    const keys = Object.keys(cols);
    await db.query(
      `INSERT INTO dbprodfat (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})`,
      keys.map((k) => cols[k]),
    );
    totalProd += num(r.totalproduto);
    totalNF += num(r.totalproduto) + num(r.totalipi) + num(r.totalsubst_trib);
  }
  return { totalProd: r2(totalProd), totalNF: r2(totalNF) };
}

function hojeMais(dias: number) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + dias);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Limite por nota do parâmetro (tb_parametros); sem parâmetro válido, o padrão do Delphi. */
export async function lerLimiteNotaBalcao(db: Db): Promise<number> {
  const r = await db.query(`SELECT valor FROM tb_parametros WHERE chave = $1 LIMIT 1`, [CHAVE_LIMITE_NOTA_BALCAO]);
  const v = Number(String(r.rows[0]?.valor ?? '').replace(',', '.'));
  if (Number.isFinite(v) && v >= LIMITE_MINIMO_NOTA_BALCAO && v <= LIMITE_MAXIMO_NOTA_BALCAO) return v;
  return LIMITE_PADRAO_NOTA_BALCAO;
}

export interface ParamsProcessar {
  nrovenda: string;
  prazos: number[];
  codvend?: string | null;
  codusr: string;
  usuario: string;
  schema: string;
  limite?: number;
}

export interface ResultadoProcessamento {
  id: number;
  codvenda: string;
  codfatFag: string;
  notas: { codfat: string; codint: string; nroform: string; serie: string; total: number }[];
}

/** Processamento completo (na transação do chamador). Não transmite as NFC-e. */
export async function processarVendaBalcao(db: Db, p: ParamsProcessar): Promise<ResultadoProcessamento> {
  const limite = p.limite ?? (await lerLimiteNotaBalcao(db));
  if (!(limite >= LIMITE_MINIMO_NOTA_BALCAO && limite <= LIMITE_MAXIMO_NOTA_BALCAO)) {
    throw new Error(`Limite por nota inválido (R$ ${limite}).`);
  }
  const prazos = Array.from(
    new Set((p.prazos || []).map((x) => Number(x)).filter((x) => Number.isInteger(x) && x >= 0)),
  ).sort((a, b) => a - b);
  if (!prazos.length) throw new Error('NECESSÁRIO DEFINIR UM PRAZO.');
  if (prazos.length > 12) throw new Error('No máximo 12 prazos.');
  // como o faturamento: a última parcela não passa de 12 meses
  const lim = new Date();
  lim.setMonth(lim.getMonth() + 12);
  const limite12m = `${lim.getFullYear()}-${String(lim.getMonth() + 1).padStart(2, '0')}-${String(lim.getDate()).padStart(2, '0')}`;
  if (hojeMais(prazos[prazos.length - 1]) > limite12m) {
    throw new Error('O último vencimento passa de 12 meses. Reduza os prazos.');
  }

  const v = await carregarVendaBalcao(db, p.nrovenda, true);
  const notas = planejarNotas(v.itens, limite);
  const codvend = p.codvend ? String(p.codvend).padStart(5, '0') : v.codvend;
  if (codvend) {
    const ok = (await db.query(`SELECT 1 FROM dbvend WHERE codvend = $1`, [codvend])).rowCount;
    if (!ok) throw new Error(`Vendedor ${codvend} não cadastrado.`);
  }

  // série/numeração da NFC-e: armazém dos itens (IE 04 → série 3, modelo 65)
  const armId = v.itens.find((i) => i.arm_id)?.arm_id ?? 1001;
  const fiscal = await resolverFiscalArmazem(db, armId, p.schema);
  const reg = determinarSeriePorIE(fiscal?.tipo ?? '04', '65');
  if (reg.bloqueado || !reg.serie) throw new Error(reg.motivo || 'Armazém sem série de NFC-e.');
  const serieNF = reg.serie;

  // ---------- 1) FAG do cliente original ----------
  const codfatFag = await proximoCodfat(db);
  const tipoDestFag = await tipoDestinoFatura(db as any, { fag: true, codcli: v.codcli });
  await db.query(
    `INSERT INTO dbfatura (codfat, codcli, nroform, data, codvend, codtransp, totalprod, totalfat, totalnf,
        tipodoc, cobranca, insc07, pedido, nfs, serie, descrcfop, totalfrete, frete_nf, desconto, desconto_nf,
        acrescimo, acrescimo_nf, destfrete, tipofat, tipodest, tiponf, cancel)
     VALUES ($1,$2,NULL,CURRENT_DATE,$3,$4,0,0,0,'V','S','N',$5,'N',NULL,'OUTRAS SAIDAS',0,'N',0,'N',0,'N','1','3',$6,NULL,'N')`,
    [codfatFag, v.codcli, codvend, TRANSP_FATURA, v.pedido ? String(v.pedido).slice(0, 30) : null, tipoDestFag],
  );
  const totFag = await gravarItens(
    db, codfatFag, v.codcli,
    v.itens.map((i) => ({ codprod: i.codprod, qtd: i.qtd, prunit: i.prunit, descr: i.descr, ref: i.ref, nrequis: i.nrequis, nritem: i.nritem })),
    { movimento: 'SAIDA', operacao: 'OUTROS', tipofat: 'FAG', zerar: true, codvenda: v.codvenda, codint: null },
  );
  await db.query(
    `UPDATE dbfatura SET totalprod = $2, totalfat = $2, totalnf = $2 WHERE codfat = $1`,
    [codfatFag, totFag.totalProd],
  );
  await db.query(
    `INSERT INTO fatura_venda (codfat, codvenda, data_associacao, usuario_associacao, status)
     VALUES ($1, $2, NOW(), $3, 'ativo')`,
    [codfatFag, v.codvenda, p.codusr],
  );
  await db.query(`UPDATE dbvenda SET status = 'F' WHERE codvenda = $1`, [v.codvenda]);
  await db.query(
    `INSERT INTO dbfecharvendas (codvenda, codfat, data, status) VALUES ($1, $2, CURRENT_DATE, '1')`,
    [v.codvenda, codfatFag],
  );
  // Estoque: a venda sai pela FAG. Modelo R: as peças saem da expedição (ou da prateleira, se
  // não passou pela separação). Modelo antigo: o pré-pedido já baixou ao ser salvo; as notas
  // de balcão (documentos internos) não mexem no estoque.
  await entregarEstoqueVenda(db as any, v.codvenda, codfatFag, p.codusr);
  // títulos da FAG: um por prazo (valor dividido; centavos no último)
  const totalFag = totFag.totalProd;
  const parte = r2(totalFag / prazos.length);
  await inserirCobranca(db, {
    codfat: codfatFag,
    codcli: v.codcli,
    banco: 5,
    tipofat: 'CARTEIRA',
    codvenda: v.codvenda,
    parcelas: prazos.map((d, i) => ({
      vencimento: hojeMais(d),
      valor: i === prazos.length - 1 ? r2(totalFag - parte * (prazos.length - 1)) : parte,
      documento: `F${codfatFag}${String.fromCharCode(65 + i)}`,
    })),
  });
  await db.query(
    `UPDATE dbreceb SET cod_conta = $2, rec_cof_id = $3 WHERE cod_fat = $1`,
    [codfatFag, CONTA_FAG, COF_FAG],
  );

  // ---------- 2) documentos internos + NFC-e do cliente final ----------
  const resNotas: ResultadoProcessamento['notas'] = [];
  for (const nota of notas) {
    await db.query(`LOCK TABLE dbdocinterno IN EXCLUSIVE MODE`);
    const codint = String(
      Number((await db.query(
        `SELECT GREATEST(
            COALESCE((SELECT MAX(codint::bigint) FROM dbdocinterno WHERE codint ~ '^[0-9]+$'), 0),
            COALESCE((SELECT MAX(codint::bigint) FROM dbprodfat WHERE codint ~ '^[0-9]+$'), 0)) AS u`,
      )).rows[0].u) + 1,
    ).padStart(9, '0');
    await db.query(
      `INSERT INTO dbdocinterno (codint, codusr, codvend, codcli, data, transp, obs, total, tipodesc, status, cancel)
       VALUES ($1, $2, $3, $4, CURRENT_DATE, 'CLIENTE RETIRA', 'CONTRATO USINA', $5, '1', 'F', 'N')`,
      [codint, p.codusr, VENDEDOR_NF, v.codcliFinal, r2(nota.total)],
    );
    for (const it of nota.itens) {
      await db.query(
        `INSERT INTO dbitdocinterno (codint, codprod, qtd, prunit, descr, nrequis, nritem) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [codint, it.codprod, it.qtd, it.custo, String(it.descr ?? '').slice(0, 60), it.nrequis, it.nritem],
      );
    }

    const codfat = await proximoCodfat(db);
    const nroform = await proximoNroForm(db, { serie: serieNF, insc07: 'N', cgc: fiscal?.cgc ?? null, schema: p.schema });
    await db.query(
      `INSERT INTO dbfatura (codfat, codcli, nroform, data, codvend, codtransp, totalprod, totalfat, totalnf,
          tipodoc, cobranca, insc07, pedido, nfs, serie, descrcfop, totalfrete, frete_nf, desconto, desconto_nf,
          acrescimo, acrescimo_nf, destfrete, tipofat, tipodest, tiponf, cancel, obsdesconto)
       VALUES ($1,$2,$3,CURRENT_DATE,$4,$5,0,0,0,'I','S','N',NULL,'N',$6,$7,0,'N',0,'N',0,'N','1','1','C','C','N',$8)`,
      [codfat, v.codcliFinal, nroform, VENDEDOR_NF, TRANSP_FATURA, serieNF, NATOP_NF, `F. ${codfatFag}`],
    );
    const tot = await gravarItens(
      db, codfat, v.codcliFinal,
      nota.itens.map((i) => ({ codprod: i.codprod, qtd: i.qtd, prunit: i.custo, descr: i.descr, ref: i.ref, nrequis: i.nrequis, nritem: i.nritem })),
      { movimento: 'SAIDA', operacao: 'VENDA', tipofat: 'NOTA_FISCAL', zerar: false, codvenda: null, codint },
    );
    if (tot.totalNF > limite) {
      throw new Error(
        `A nota ${resNotas.length + 1} ficou com R$ ${tot.totalNF.toFixed(2)} com os impostos, acima do limite de ` +
        `R$ ${limite.toFixed(2)}. Nada foi gravado.`,
      );
    }
    await db.query(
      `UPDATE dbfatura SET totalprod = $2, totalfat = $3, totalnf = $3 WHERE codfat = $1`,
      [codfat, tot.totalProd, tot.totalNF],
    );
    await gravarCfopsCabecalho(db as any, codfat, false);
    await inserirCobranca(db, {
      codfat,
      codcli: v.codcliFinal,
      banco: 5,
      tipofat: 'CARTEIRA',
      codvenda: null,
      parcelas: [{ vencimento: hojeMais(0), valor: tot.totalNF, documento: `NF${nroform}A` }],
    });
    await db.query(`UPDATE dbreceb SET rec_cof_id = COALESCE(rec_cof_id, $2) WHERE cod_fat = $1`, [codfat, COF_NF]);
    resNotas.push({ codfat, codint, nroform, serie: serieNF, total: tot.totalNF });
  }

  // ---------- 3) controle do processo ----------
  const id = Number((await db.query(
    `INSERT INTO dbvenda_clien_balcao_pro (codvenda, data, usuario, codusr, codfat_fag, limite, prazos, status)
     VALUES ($1, now(), $2, $3, $4, $5, $6, 'PROCESSADO') RETURNING id`,
    [v.codvenda, p.usuario.slice(0, 30), p.codusr, codfatFag, limite, prazos.join(';')],
  )).rows[0].id);
  await db.query(
    `INSERT INTO dbvenda_clien_balcao_det (id_processo, codfat, codint, tipo) VALUES ($1, $2, NULL, 'FAG')`,
    [id, codfatFag],
  );
  for (const n of resNotas) {
    await db.query(
      `INSERT INTO dbvenda_clien_balcao_det (id_processo, codfat, codint, tipo) VALUES ($1, $2, $3, 'NF')`,
      [id, n.codfat, n.codint],
    );
  }
  for (const cf of [codfatFag, ...resNotas.map((n) => n.codfat)]) {
    await db.query(
      `INSERT INTO dbacao (codusr, acao, tabela, obs, data) VALUES ($1, 'INCLUIR', 'DBFATURA', $2, now())`,
      [p.codusr, `COD:${cf} VENDA BALCAO ${v.codvenda}`],
    );
  }
  return { id, codvenda: v.codvenda, codfatFag, notas: resNotas };
}
