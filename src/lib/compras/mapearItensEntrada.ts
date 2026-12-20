/**
 * Mapeia itens da associação da NFe (web) para linhas de dbitent (modelo Delphi),
 * alimentando os insumos do motor de custo (ver custoEntrada.ts / custoMedio.ts).
 *
 * Fontes por item:
 *   - nfe_item_associacao  → produto, quantidades, preços (real/NF), meia_nota
 *   - nfe_item_pedido_associacao → codreq (ordem/pedido) — 1 linha dbitent por (produto, codreq)
 *   - dbnfe_ent_det        → imposto por item do XML (vicms, vicmsst, vipi, vpis, vcofins, vicmsdeson)
 *   - dbprod               → strib, percsubst (situação tributária p/ desconto SUFRAMA)
 *   - cad_credor_regra_faturamento → regra do fornecedor (desc_icms_sufra)
 *
 * IMPOSTO POR LINHA: os valores do det são totais da linha da NF; ao dividir uma linha
 * entre vários pedidos, cada dbitent recebe a fração (quant / qcom) — mantém o valor
 * por unidade invariante.
 *
 * DESCONTO SUFRAMA (totalicmsdesconto): benefício ZFM. Vale o vICMS do item quando a
 * regra do fornecedor permite e a situação tributária do produto se enquadra; senão 0.
 * Port do gate de ENTRADASEFAZ/CALCULO_IMPOSTO — valida ~89% dos itens históricos;
 * as exceções (regra default, petróleo/protocolo, drift histórico) ficam para refino.
 */

export interface RegraCredorFat {
  desc_icms_sufra?: number | null;
  desc_icms_sufra_importado?: number | null;
}
export interface ProdutoFiscal {
  strib?: string | null;
  percsubst?: number | null;
  isentoipi?: string | null;
  ipi?: number | null;
  dolar?: string | null;
}

const N = (v: unknown): number => (v == null ? 0 : Number(v));
const c2 = (v: number): number => Number(v.toFixed(2));

/**
 * Quantidade quebrada (ex.: 80,4 de uma NF em litros/metros) → inteiros para o ESTOQUE, que é
 * inteiro em dbprod (qtest, qtdreservada). Regra do usuário (25/11/2026): sobe para o próximo
 * inteiro — 80,4 → 81. Com o item dividido entre pedidos, o total arredondado é repartido sem
 * inflar (40,2 + 40,2 → 41 + 40 = 81): parte inteira de cada um e o que falta vai para as
 * maiores frações. Quantidades já inteiras não mudam.
 */
export function distribuirInteiros(qtds: number[]): number[] {
  const q = qtds.map((x) => Math.max(0, N(x)));
  const eps = 1e-9;
  const total = Math.ceil(q.reduce((s, x) => s + x, 0) - eps);
  const base = q.map((x) => Math.floor(x + eps));
  let falta = total - base.reduce((s, x) => s + x, 0);
  const ordem = q.map((x, i) => ({ i, frac: x - Math.floor(x + eps) })).sort((a, b) => b.frac - a.frac);
  for (const o of ordem) {
    if (falta <= 0) break;
    if (o.frac > eps) { base[o.i] += 1; falta -= 1; }
  }
  return base;
}

/**
 * Desconto de ICMS SUFRAMA por item. Retorna o vICMS quando o benefício se aplica, senão 0.
 * Nacional: desc_icms_sufra=1, strib[0] ∈ {0,3,4,5,8}, percsubst=0.
 * Importado: desc_icms_sufra_importado=1, strib[0] ∈ {1,2,6,7}, percsubst=0.
 * (Exceções petróleo/PROTOCOLO_1785 ainda não portadas.)
 */
export function descontoIcmsSuframa(
  regra: RegraCredorFat | null | undefined,
  prod: ProdutoFiscal,
  vIcmsItem: number
): number {
  const s = (prod.strib || '').charAt(0);
  const percsubst = N(prod.percsubst);
  if (percsubst !== 0) return 0;
  if (N(regra?.desc_icms_sufra) === 1 && ['0', '3', '4', '5', '8'].includes(s)) return vIcmsItem;
  if (N(regra?.desc_icms_sufra_importado) === 1 && ['1', '2', '6', '7'].includes(s)) return vIcmsItem;
  return 0;
}

export interface AssocItem {
  produto_cod: string;
  quantidade_associada: number;
  quantidade_nf?: number | null;
  valor_unitario?: number | null;
  preco_real?: number | null;
  preco_unitario_nf?: number | null;
  meia_nota?: boolean | null;
}
export interface DetImposto {
  qcom?: number | null;
  vuncom?: number | null; // preço unitário da NF (XML VUNCOM) — Pç.Unit.NF
  vprod?: number | null; // valor total do item na NF (XML) — fallback: vprod/qcom
  vicms?: number | null;
  vicmsst?: number | null;
  vipi?: number | null;
  vpis?: number | null;
  vcofins?: number | null;
  vicmsdeson?: number | null;
}
export interface PedidoAssoc {
  req_id?: string | null;
  quantidade: number;
  valor_unitario?: number | null;
}

/** Linha de insumo de dbitent (campos que o motor de custo consome). */
export interface LinhaDbitent {
  codprod: string;
  codreq: string;
  quant: number;
  quantnf: number;
  prunit: number;
  prunitnf: number;
  valor_icms: number;
  valor_ipi: number;
  valor_icms_subst: number;
  pis: number;
  cofins: number;
  totalicmsdesconto: number;
  fis_icmsdeson: number;
  prtransf: number;
  /** 'S' quando o preço real foi declarado na associação (Meia Nota) */
  meianota: 'S' | 'N';
}

/**
 * Junta linhas com o mesmo (codprod, codreq) — o mesmo produto em duas linhas da NF para o
 * mesmo pedido. Como no Delphi (Inc_ItEntrada), soma quantidades e impostos numa linha só.
 * Os preços unitários viram a média ponderada pela quantidade, o que preserva o valor total
 * (com preços iguais, que é o caso comum, o preço não muda).
 */
export function juntarLinhasDbitent(linhas: LinhaDbitent[]): LinhaDbitent[] {
  const porChave = new Map<string, LinhaDbitent>();
  for (const ln of linhas) {
    const k = `${ln.codprod}|${ln.codreq}`;
    const ac = porChave.get(k);
    if (!ac) { porChave.set(k, { ...ln }); continue; }
    const q = ac.quant + ln.quant;
    const media = (a: number, b: number) => (q > 0 ? c2((a * ac.quant + b * ln.quant) / q) : a);
    ac.prunit = media(ac.prunit, ln.prunit);
    ac.prunitnf = media(ac.prunitnf, ln.prunitnf);
    ac.prtransf = media(ac.prtransf, ln.prtransf);
    ac.quant = q;
    ac.quantnf = ac.quantnf + ln.quantnf;
    ac.valor_icms = c2(ac.valor_icms + ln.valor_icms);
    ac.valor_ipi = c2(ac.valor_ipi + ln.valor_ipi);
    ac.valor_icms_subst = c2(ac.valor_icms_subst + ln.valor_icms_subst);
    ac.pis = c2(ac.pis + ln.pis);
    ac.cofins = c2(ac.cofins + ln.cofins);
    ac.totalicmsdesconto = c2(ac.totalicmsdesconto + ln.totalicmsdesconto);
    ac.fis_icmsdeson = c2(ac.fis_icmsdeson + ln.fis_icmsdeson);
    if (ln.meianota === 'S') ac.meianota = 'S';
  }
  return [...porChave.values()];
}

/**
 * Monta as linhas de dbitent de UMA associação (uma por pedido; se não houver pedido,
 * uma única linha com codreq '0'). Rateia o imposto do det pela fração quant/qcom.
 */
export function montarLinhasDbitent(
  assoc: AssocItem,
  det: DetImposto | null | undefined,
  prod: ProdutoFiscal,
  regra: RegraCredorFat | null | undefined,
  pedidos: PedidoAssoc[]
): LinhaDbitent[] {
  const qcom = N(det?.qcom) || N(assoc.quantidade_associada);
  const destino: PedidoAssoc[] = pedidos.length
    ? pedidos
    : [{ req_id: '0', quantidade: N(assoc.quantidade_associada), valor_unitario: assoc.valor_unitario }];

  // estoque é inteiro: 80,4 → 81 (ver distribuirInteiros)
  const inteiras = distribuirInteiros(destino.map((p) => N(p.quantidade)));

  return destino.map((ped, idx) => {
    const quantFiscal = N(ped.quantidade);           // parte da quantidade da NF (pode ser quebrada)
    const quant = inteiras[idx];                      // quantidade que entra no estoque (inteira)
    // impostos rateados pela quantidade FISCAL (a nota não muda por causa do arredondamento)
    const fator = qcom > 0 ? quantFiscal / qcom : 0;
    // Preço unitário da NFe (VUNCOM do XML; fallback vprod/qcom). Validado no
    // Delphi (UniExecEntrada.pas 3203-3223): no caso NORMAL é ele que vira
    // PRUNIT, e é SEMPRE o PRUNITNF. O preço da OC NUNCA vira custo do item.
    const xmlNfUnit = N(det?.vuncom) || (qcom > 0 ? N(det?.vprod) / qcom : 0);
    // MEIA NOTA: `preco_unitario_nf` guarda o preço REAL declarado (>= NFe).
    const meia = assoc.meia_nota === true;
    // PRUNIT (custo): normal = preço da NFe; meia nota = preço real declarado.
    // NUNCA o preço da OC (valor_unitario) — só como último fallback se, por
    // algum motivo, não houver preço da NFe no XML.
    const prunitFiscal = meia
      ? N(assoc.preco_unitario_nf)
      : xmlNfUnit || N(assoc.preco_real) || N(assoc.valor_unitario) || N(ped.valor_unitario);
    // quantidade arredondada para cima: o custo unitário cai na mesma proporção, para o valor
    // total do item continuar o da nota (80,4 × 10,00 = 81 × 9,93)
    const prunit = quant > 0 && quant !== quantFiscal ? (prunitFiscal * quantFiscal) / quant : prunitFiscal;
    // PRUNITNF: sempre o preço FISCAL da nota (VUNCOM), independente de meia nota.
    const prunitnf = xmlNfUnit || prunitFiscal;

    const vIcmsRateado = N(det?.vicms) * fator;
    const totalicmsdesconto = descontoIcmsSuframa(regra, prod, vIcmsRateado);
    // Quando o desconto SUFRAMA se aplica, o ICMS do item é zerado (como no Inc_ItEntrada)
    const valor_icms = totalicmsdesconto > 0 ? 0 : vIcmsRateado;

    return {
      codprod: assoc.produto_cod,
      codreq: ped.req_id || '0',
      quant,
      quantnf: N(assoc.quantidade_nf) || quantFiscal,
      prunit: c2(prunit),
      prunitnf: c2(prunitnf),
      valor_icms: c2(valor_icms),
      valor_ipi: c2(N(det?.vipi) * fator),
      valor_icms_subst: c2(N(det?.vicmsst) * fator),
      pis: c2(N(det?.vpis) * fator),
      cofins: c2(N(det?.vcofins) * fator),
      totalicmsdesconto: c2(totalicmsdesconto),
      fis_icmsdeson: c2(N(det?.vicmsdeson) * fator),
      prtransf: 0,
      meianota: meia ? 'S' : 'N',
    };
  });
}
