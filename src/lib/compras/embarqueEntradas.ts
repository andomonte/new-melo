// src/lib/compras/embarqueEntradas.ts
//
// Gerar Entradas do embarque (Delphi: TFrmPedidoEmbarque.btnGerarEntradaClick; Oracle
// EMBARQUE.ALT_INF_PEDIDO_CUSTO / ALT_INF_PEDIDO_CONHEC / INC_ENTRADAS_EMBARQUE →
// ENTRADASEFAZ.ENTRADA_INCLUIR + Inc_AuxItEnt + Inc_ItEntrada).
//
// Uma entrada por nota do embarque, como transferência (operação 1), aberta ('A'), com os itens
// ligados à ordem EM do embarque. O custo fica para o Confirmar Preço da tela de Entradas, como
// nas entradas de NF-e do web (mesmo ciclo do Delphi). Estoque: entra reservado no armazém GERAL
// e a ordem recebe a quantidade atendida (mesmo modelo de /api/entradas/gerar-por-chave).
//
// Impostos dos itens: o Oracle recalcula IPI, ICMS-ST (antecipado da transferência
// interestadual) e desconto SUFRAMA pelo CALCULO_IMPOSTO; aqui vêm do motor de custo de compra
// do web (motorCustoCompra), que reproduz o custo do Oracle em 76 de 80 itens de embarques
// recentes. PIS/COFINS ficam zerados (transferência; 271 de 271 itens no Oracle).
//
// Correções em relação ao Delphi:
//  - custo, conhecimento e entradas numa transação só (o Delphi gravava custo e conhecimento
//    antes e, se as entradas falhassem, ficavam gravados);
//  - Desconto ICMS / Desconto ST chegam à entrada (dbent.desconto_icms / desconto_st);
//  - o conhecimento informado é gravado em dbconhecimentoent quando ainda não existe (no Delphi
//    a inclusão estava comentada e a entrada ficava com temcon='S' sem conhecimento);
//  - tipo do conhecimento no padrão do web: 08 rodoviário, 09 aquaviário, 10 aéreo.

import { EmbarqueErro, type Usuario } from './embarque';
import { ARMAZEM_GERAL, creditarReservado } from './estoqueEntrada';
import { registrarHistoricoOrdem } from './ordemHistoricoHelper';
import { montarEstadoCompraPg } from '@/lib/impostos/dadosCustoCompra';
import { calcularComponentesCompra, type EstadoCompraCompleto } from '@/lib/impostos/motorCustoCompra';

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number | null }> };

const N = (v: any) => (v == null || v === '' ? 0 : Number(v) || 0);
const r2 = (v: number) => Math.round((v + (v >= 0 ? 1 : -1) * Number.EPSILON) * 100) / 100;
const strzero = (v: any, n: number) => String(v ?? '').replace(/\D/g, '').padStart(n, '0').slice(-n);
const sn = (v: any) => (v === true || v === 'S' ? 'S' : 'N');

export interface CustoEmbarque {
  custofin?: number;
  desconto?: number;
  acrescimo?: number;
  verba_tmk?: number;
  desconto_icms?: boolean | string;
  desconto_st?: boolean | string;
  zerar_ipi?: boolean | string;
  zerar_st?: boolean | string;
}

export interface ConhecimentoEmbarque {
  nrocon: string;
  serie?: string;
  cfop?: string | number;
  icms?: number;
  baseicms?: number;
  totalcon?: number;
  totaltransp?: number;
  dtcon?: string; // yyyy-mm-dd
  cif?: string; // S/N
  tipocalc?: string; // 1 peso / 2 cubagem
  tipocon?: string; // 08 rodoviário / 09 aquaviário / 10 aéreo
}

/** Conhecimento já cadastrado para a transportadora (Delphi: spPesq_ConhecimentoEnt). */
export async function buscarConhecimento(client: Db, codtransp: string, nrocon: string) {
  const r = await client.query(
    `SELECT codtransp, nrocon, serie, cfop, icms, baseicms, totalcon, totaltransp, dtcon, cif, tipocalc, tipocon,
            COALESCE(cancel, 'N') AS cancel
       FROM dbconhecimentoent WHERE codtransp = $1 AND nrocon = $2`,
    [codtransp, strzero(nrocon, 9)],
  );
  return r.rows[0] || null;
}

interface LinhaItem {
  codprod: string;
  quant: number;
  quantnf: number;
  prunit: number;
  prunitnf: number;
  aliqIcms: number;
  aliqIpi: number;
  valorIcms: number;
  valorIpi: number;
  valorSt: number;
  descSuframa: number;
  mva: number;
  ncm: string | null;
  csticms: string | null;
  fis: Record<string, number | string | null>;
}

/**
 * Gera as entradas (dentro da transação do chamador). Devolve uma linha por nota:
 * a entrada criada ou o motivo de ter pulado (nota já lançada para o fornecedor).
 */
export async function gerarEntradasEmbarque(
  client: Db,
  p: {
    embId: number;
    melo: number;
    usuario: Usuario;
    custo?: CustoEmbarque | null;
    conhecimento?: ConhecimentoEmbarque | null;
  },
) {
  const emb = (await client.query(
    `SELECT * FROM dbxml_embarque WHERE emb_id = $1 AND melo = $2 FOR UPDATE`, [p.embId, p.melo],
  )).rows[0];
  if (!emb) throw new EmbarqueErro('Embarque não encontrado.', 404);
  if (emb.exec === 'S') throw new EmbarqueErro('As entradas deste embarque já foram geradas.');
  const ped = (await client.query(
    `SELECT * FROM dbxml_embarque_pedido WHERE emb_id = $1 AND melo = $2 FOR UPDATE`, [p.embId, p.melo],
  )).rows[0];
  if (!ped?.codreq) throw new EmbarqueErro('Não existe pedido de compra relacionado a este embarque. Gere o pedido antes.');

  const ordem = (await client.query(
    `SELECT orc_id, orc_req_id, orc_req_versao, orc_status FROM cmp_ordem_compra WHERE orc_id::text = $1 FOR UPDATE`,
    [String(ped.codreq)],
  )).rows[0];
  if (!ordem) throw new EmbarqueErro(`A ordem de compra ${ped.codreq} não foi encontrada no banco.`);
  if (ordem.orc_status !== 'A') throw new EmbarqueErro(`A ordem de compra ${ped.codreq} não está aberta (status ${ordem.orc_status}).`);

  // 1) Custo (ALT_INF_PEDIDO_CUSTO): sem custo informado, tudo zero/'N' como no Delphi.
  const c = p.custo || {};
  const custo = {
    custofin: N(c.custofin), desconto: N(c.desconto), acrescimo: N(c.acrescimo), verba_tmk: N(c.verba_tmk),
    desconto_icms: sn(c.desconto_icms), desconto_st: sn(c.desconto_icms) === 'S' ? sn(c.desconto_st) : 'N',
    zerar_ipi: sn(c.zerar_ipi), zerar_st: sn(c.zerar_st),
  };
  for (const [k, v] of Object.entries({ custofin: custo.custofin, desconto: custo.desconto, acrescimo: custo.acrescimo, verba_tmk: custo.verba_tmk })) {
    if (v < 0 || v > 100) throw new EmbarqueErro(`Percentual inválido em ${k}: ${v}.`);
  }
  await client.query(
    `UPDATE dbxml_embarque_pedido SET custofin = $3, desconto = $4, acrescimo = $5, verba_tmk = $6,
            desconto_icms = $7, desconto_st = $8, zerar_ipi = $9, zerar_st = $10
      WHERE emb_id = $1 AND melo = $2`,
    [p.embId, p.melo, custo.custofin, custo.desconto, custo.acrescimo, custo.verba_tmk,
     custo.desconto_icms, custo.desconto_st, custo.zerar_ipi, custo.zerar_st],
  );

  // 2) Conhecimento (ALT_INF_PEDIDO_CONHEC + Inc_ConhecimentoEnt quando ainda não existe).
  let nrocon: string | null = null;
  if (p.conhecimento?.nrocon) {
    const k = p.conhecimento;
    nrocon = strzero(k.nrocon, 9);
    if (!/^\d+$/.test(String(k.nrocon).trim()) || Number(k.nrocon) === 0) throw new EmbarqueErro('Número do conhecimento inválido.');
    const tipocon = String(k.tipocon || '');
    if (!['08', '09', '10'].includes(tipocon)) throw new EmbarqueErro('Informe o tipo do conhecimento (rodoviário, aquaviário ou aéreo).');
    const existente = await buscarConhecimento(client, ped.codtransp, nrocon);
    if (existente && existente.cancel === 'S') throw new EmbarqueErro(`O conhecimento ${nrocon} desta transportadora está cancelado.`);
    const dados = existente
      ? existente
      : {
          serie: String(k.serie || 'U').substring(0, 3), cfop: N(k.cfop) || 662, icms: N(k.icms), baseicms: N(k.baseicms),
          totalcon: N(k.totalcon), totaltransp: N(k.totaltransp), dtcon: k.dtcon || null,
          cif: sn(k.cif), tipocalc: String(k.tipocalc || '1').substring(0, 1), tipocon,
        };
    if (!existente) {
      if (N(dados.totalcon) <= 0) throw new EmbarqueErro('Informe o valor total do conhecimento.');
      if (N(dados.totaltransp) <= 0) throw new EmbarqueErro('Informe o valor total transportado do conhecimento.');
      await client.query(
        `INSERT INTO dbconhecimentoent (codtransp, nrocon, serie, cfop, icms, baseicms, totalcon, dtcon, totaltransp,
                                        tipocalc, tipocon, cif, cancel, dtcadastro, uname)
         VALUES ($1,$2,$3,$4,$5,$6,$7,COALESCE($8::date, CURRENT_DATE),$9,$10,$11,$12,'N',NOW(),$13)`,
        [ped.codtransp, nrocon, dados.serie, dados.cfop, dados.icms, dados.baseicms, dados.totalcon, dados.dtcon,
         dados.totaltransp, dados.tipocalc, dados.tipocon, dados.cif, p.usuario.usuario.substring(0, 30)],
      );
    }
    await client.query(
      `UPDATE dbxml_embarque_pedido SET temcon = 'S', nrocon = $3, serie = $4, cfopcon = $5, icmscon = $6, baseicmscon = $7,
              totalcon = $8, totaltransp = $9, dtcon = $10, tipocalc = $11, cif = $12, tipocon = $13
        WHERE emb_id = $1 AND melo = $2`,
      [p.embId, p.melo, nrocon, dados.serie, N(dados.cfop), N(dados.icms), N(dados.baseicms), N(dados.totalcon),
       N(dados.totaltransp), dados.dtcon || null, dados.tipocalc, dados.cif, dados.tipocon],
    );
  } else {
    await client.query(
      `UPDATE dbxml_embarque_pedido SET temcon = 'N', nrocon = NULL, serie = NULL, cfopcon = NULL, icmscon = NULL,
              baseicmscon = NULL, totalcon = NULL, totaltransp = NULL, dtcon = NULL, tipocalc = NULL, cif = NULL, tipocon = NULL
        WHERE emb_id = $1 AND melo = $2`,
      [p.embId, p.melo],
    );
  }
  const temcon = nrocon ? 'S' : 'N';

  const sem = (await client.query(
    `SELECT COUNT(*)::int AS n FROM dbxml_embarque_itfatura WHERE emb_id = $1 AND melo = $2 AND codprod_destino IS NULL`,
    [p.embId, p.melo],
  )).rows[0].n;
  if (sem) throw new EmbarqueErro(`Existem ${sem} linha(s) de item sem produto associado.`);

  // Estado fiscal por produto (uma vez por produto; muda só o preço em cada linha).
  const estados = new Map<string, EstadoCompraCompleto>();
  const zeroParams = { desconto: 0, acrescimo: 0, custoFin: 0, verbaMkt: 0, frete: 0 };
  const estadoDe = async (codprod: string) => {
    if (!estados.has(codprod)) {
      const e = await montarEstadoCompraPg(client as any, codprod, ped.codcredor, 0, 0, zeroParams,
        custo.zerar_st === 'S', custo.zerar_ipi === 'S');
      if ('erro' in e) throw new EmbarqueErro(`Produto ${codprod}: ${e.erro}`);
      estados.set(codprod, e);
    }
    return estados.get(codprod)!;
  };

  await client.query(`SELECT pg_advisory_xact_lock(hashtext('dbent'))`);
  const faturas = (await client.query(
    `SELECT * FROM dbxml_embarque_fatura WHERE emb_id = $1 AND melo = $2 ORDER BY codfat`, [p.embId, p.melo],
  )).rows;

  const resultado: { nroform: string; codfat: string; codent: string | null; itens: number; motivo?: string }[] = [];
  const atendidoPorProduto = new Map<string, number>();

  for (const f of faturas) {
    const nroform = strzero(f.nroform, 9);
    const dup = (await client.query(
      `SELECT codent FROM dbent WHERE COALESCE(status, '') <> 'C' AND
              ((nroform = $1 AND cod_credor = $2) OR ($3::text IS NOT NULL AND chave = $3))
        LIMIT 1`,
      [nroform, ped.codcredor, f.chave || null],
    )).rows[0];
    if (dup) {
      resultado.push({ nroform, codfat: f.codfat, codent: null, itens: 0, motivo: `NF já lançada (entrada ${dup.codent})` });
      continue;
    }

    // Itens da nota, somados por produto local (chave de dbitent = codent+codprod+codreq).
    const its = (await client.query(
      `SELECT * FROM dbxml_embarque_itfatura WHERE emb_id = $1 AND melo = $2 AND codfat = $3 ORDER BY nitem`,
      [p.embId, p.melo, f.codfat],
    )).rows;
    const porProduto = new Map<string, LinhaItem>();
    for (const it of its) {
      const codprod = it.codprod_destino;
      const q = N(it.qtde);
      const e = await estadoDe(codprod);
      // Impostos pelo motor sobre o total da linha (como o Calcular_Impostos do Oracle).
      const comp = calcularComponentesCompra({ ...e, prNF: r2(N(it.prunitnf) * q), prSNF: r2(N(it.prunit) * q) });
      const desc = r2(comp.descontoICMSSuframa);
      const linha: LinhaItem = {
        codprod, quant: q, quantnf: q, prunit: N(it.prunit), prunitnf: N(it.prunitnf),
        aliqIcms: N(it.icms), aliqIpi: comp.aliquotaIPI,
        valorIcms: desc > 0 ? 0 : N(it.totalicms),
        valorIpi: r2(comp.valorIPI), valorSt: r2(comp.valorICMSSubst), descSuframa: desc, mva: comp.mva,
        ncm: it.ncm, csticms: it.csticms,
        fis: {
          fis_vprod: r2(q * N(it.prunitnf)), fis_desconto: N(it.desconto), fis_icmsdeson: N(it.icmsdeson),
          fis_icmsst: N(it.icmsst), fis_frete: N(it.frete), fis_seguro: N(it.seguro), fis_outro: N(it.outro),
          fis_ipi: N(it.totalipi), fis_ii: N(it.ii), fis_custo: N(it.custo), fis_baseicms: N(it.baseicms),
          fis_baseipi: N(it.baseipi), fis_baseicmsst: N(it.baseicmsst), fis_baseii: N(it.baseii),
          fis_aliqicms: N(it.icms), fis_aliqipi: N(it.ipi), fis_aliqmva: N(it.aliqmva), fis_aliqii: N(it.aliqii),
          fis_icms: N(it.totalicms), fis_icmscst: it.csticms,
        },
      };
      const ac = porProduto.get(codprod);
      if (!ac) { porProduto.set(codprod, linha); continue; }
      const qt = ac.quant + linha.quant;
      const media = (a: number, b: number) => (qt > 0 ? r2((a * ac.quant + b * linha.quant) / qt) : a);
      ac.prunit = media(ac.prunit, linha.prunit);
      ac.prunitnf = media(ac.prunitnf, linha.prunitnf);
      ac.quant = qt; ac.quantnf += linha.quantnf;
      ac.valorIcms = r2(ac.valorIcms + linha.valorIcms); ac.valorIpi = r2(ac.valorIpi + linha.valorIpi);
      ac.valorSt = r2(ac.valorSt + linha.valorSt); ac.descSuframa = r2(ac.descSuframa + linha.descSuframa);
      for (const k of Object.keys(linha.fis)) {
        if (typeof linha.fis[k] === 'number' && !k.startsWith('fis_aliq')) ac.fis[k] = r2(N(ac.fis[k]) + N(linha.fis[k]));
      }
    }

    // Estoque é inteiro: quantidade quebrada sobe para o próximo inteiro, preço ajustado (mesma
    // regra de distribuirInteiros nas entradas de NF-e).
    for (const ln of porProduto.values()) {
      const inteira = Math.ceil(ln.quant - 1e-9);
      if (inteira !== ln.quant && inteira > 0) {
        ln.prunit = (ln.prunit * ln.quant) / inteira;
        ln.quant = inteira;
      }
    }

    const algumSt = [...porProduto.values()].some((l) => l.valorSt > 0);
    const prox = await client.query(`SELECT COALESCE(MAX(codent::bigint), 0) + 1 AS n FROM dbent WHERE codent ~ '^[0-9]+$'`);
    const codent = strzero(prox.rows[0].n, 9);
    const obs = `ENTRADA GERADA POR XML DE EMBARQUE. EMB${emb.codemb}.`.substring(0, 50);

    // ENTRADA_INCLUIR
    await client.query(
      `INSERT INTO dbent (codent, cod_credor, codtransp, nrocon, nroform, selo, dtnota, nrodi, dtdi, codcomprador, dtselo,
                          serie, icms, baseicms, totalprod, totalipi, totalnf, custofin, desconto, origem, obs, valordolar,
                          temcon, temcusto, codusr, verba_tmk, acrescimo, operacao, cfop, zerar_ipi, zerar_st, chave,
                          desconto_icms, desconto_st, dtent, status, selecionada, est_alocado, romaneio)
       VALUES ($1,$2,$3,$4,$5,'0000000000',$6,NULL,CURRENT_DATE,$7,CURRENT_DATE,$8,$9,$10,$11,$12,$13,$14,$15,'A',$16,0,
               $17,'S',$18,$19,$20,1,$21,$22,$23,$24,$25,$26,NOW(),'A','N',0,'N')`,
      [codent, ped.codcredor, ped.codtransp, nrocon, nroform, f.data, ped.codcomprador, strzero(f.serie || '1', 3),
       N(f.icms), N(f.baseicms), N(f.totalprod), N(f.totalipi), N(f.totalnf), custo.custofin, custo.desconto, obs,
       temcon, p.usuario.codusr, custo.verba_tmk, custo.acrescimo, algumSt ? '2409' : '2152',
       custo.zerar_ipi, custo.zerar_st, f.chave || null, custo.desconto_icms, custo.desconto_st],
    );
    await client.query(`INSERT INTO dbent_recebimento (codent, status) VALUES ($1, 'PENDENTE') ON CONFLICT (codent) DO NOTHING`, [codent]);

    // Inc_AuxItEnt + Inc_ItEntrada
    for (const ln of porProduto.values()) {
      const prod = (await client.query(`SELECT qtest, prcompra FROM dbprod WHERE codprod = $1`, [ln.codprod])).rows[0] || {};
      const cfop = ln.valorSt > 0 ? '2409' : '2152';
      await client.query(
        `INSERT INTO dbitent (codent, codprod, codreq, prunit, quant, ipi, prcompraant, quantant, prunitnf, quant_filial,
                              icms, base_icms, valor_icms, valor_ipi, valor_icms_subst, mva, quantnf, meianota, cfop,
                              pis, cofins, ncm, csticms, totalproduto, totalicmsdesconto, aplicardescontoicms,
                              qtd_transferido, prtransf, prcusto, prcusto_zf, prcusto_fe, prcusto_contabil,
                              prtransferencia_liquido, prtransferencia_bruto,
                              fis_vprod, fis_desconto, fis_icmsdeson, fis_icmsst, fis_frete, fis_seguro, fis_outro, fis_ipi,
                              fis_ii, fis_custo, fis_baseicms, fis_baseipi, fis_baseicmsst, fis_baseii, fis_aliqicms,
                              fis_aliqipi, fis_aliqmva, fis_aliqii, fis_icms, fis_icmscst)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,0,$10,$11,$12,$13,$14,$15,$16,'S',$17,0,0,$18,$19,$20,$21,$22,0,0,0,0,0,0,0,0,
                 $23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42)`,
        [codent, ln.codprod, String(ped.codreq), ln.prunit, ln.quant, ln.aliqIpi, N(prod.prcompra), N(prod.qtest),
         ln.prunitnf, ln.aliqIcms, r2(ln.prunitnf * ln.quantnf), ln.valorIcms, ln.valorIpi, ln.valorSt, ln.mva, ln.quantnf,
         cfop, ln.ncm, ln.csticms, r2(ln.prunitnf * ln.quantnf), ln.descSuframa, ln.descSuframa > 0 ? 'S' : 'N',
         ln.fis.fis_vprod, ln.fis.fis_desconto, ln.fis.fis_icmsdeson, ln.fis.fis_icmsst, ln.fis.fis_frete,
         ln.fis.fis_seguro, ln.fis.fis_outro, ln.fis.fis_ipi, ln.fis.fis_ii, ln.fis.fis_custo, ln.fis.fis_baseicms,
         ln.fis.fis_baseipi, ln.fis.fis_baseicmsst, ln.fis.fis_baseii, ln.fis.fis_aliqicms, ln.fis.fis_aliqipi,
         ln.fis.fis_aliqmva, ln.fis.fis_aliqii, ln.fis.fis_icms, ln.fis.fis_icmscst],
      );

      // Estoque reservado (dbprod) + romaneio no GERAL e reserva no armazém.
      await client.query(
        `UPDATE dbprod SET qtest = COALESCE(qtest, 0) + $1, qtdreservada = COALESCE(qtdreservada, 0) + $1 WHERE codprod = $2`,
        [ln.quant, ln.codprod],
      );
      await client.query(
        `INSERT INTO dbitent_armazem (codent, codprod, codreq, arm_id, qtd) VALUES ($1, $2, $3, $4, $5)`,
        [codent, ln.codprod, String(ped.codreq), ARMAZEM_GERAL, ln.quant],
      );
      await creditarReservado(client, ln.codprod, ARMAZEM_GERAL, ln.quant);
      atendidoPorProduto.set(ln.codprod, (atendidoPorProduto.get(ln.codprod) || 0) + ln.quant);
    }
    await client.query(`UPDATE dbent SET romaneio = 'S' WHERE codent = $1`, [codent]);

    // NFCI do produto (INC_ENTRADAS_EMBARQUE): mercadoria importada com FCI.
    for (const it of its) {
      if (it.nfci && ['3', '5', '8'].includes(String(it.csticms || '').charAt(0))) {
        await client.query(`UPDATE dbprod SET nfci = $1 WHERE codprod = $2`, [it.nfci, it.codprod_destino]);
      }
    }

    await client.query(
      `INSERT INTO dbxml_embarque_entradas (emb_id, melo, codemb, nroform, codent) VALUES ($1,$2,$3,$4,$5)`,
      [p.embId, p.melo, emb.codemb, f.nroform, codent],
    );
    resultado.push({ nroform, codfat: f.codfat, codent, itens: porProduto.size });
  }

  if (!resultado.some((r) => r.codent)) {
    throw new EmbarqueErro('Nenhuma entrada gerada: todas as notas deste embarque já foram lançadas.');
  }

  // Quantidade atendida na ordem EM e fechamento automático quando tudo chegou.
  for (const [codprod, q] of atendidoPorProduto) {
    await client.query(
      `UPDATE cmp_it_requisicao SET itr_quantidade_atendida = LEAST(itr_quantidade, COALESCE(itr_quantidade_atendida, 0) + $1)
        WHERE itr_req_id = $2 AND itr_req_versao = $3 AND itr_codprod = $4`,
      [q, ordem.orc_req_id, ordem.orc_req_versao, codprod],
    );
  }
  const pend = (await client.query(
    `SELECT COUNT(*)::int AS n FROM cmp_it_requisicao
      WHERE itr_req_id = $1 AND itr_req_versao = $2
        AND (itr_quantidade - COALESCE(itr_quantidade_atendida, 0) - COALESCE(itr_quantidade_fechada, 0)) > 0`,
    [ordem.orc_req_id, ordem.orc_req_versao],
  )).rows[0].n;
  if (pend === 0) {
    await client.query(`UPDATE cmp_ordem_compra SET orc_status = 'F' WHERE orc_id = $1`, [ordem.orc_id]);
    await registrarHistoricoOrdem(client as any, {
      orcId: Number(ordem.orc_id), previousStatus: 'A', newStatus: 'F',
      userId: p.usuario.codusr || p.usuario.usuario, userName: p.usuario.usuario,
      reason: `Ordem fechada automaticamente - entradas do embarque ${emb.codemb}`,
      comments: { tipo: 'FINALIZACAO', motivo: 'auto_entrada_embarque', emb_id: p.embId, melo: p.melo },
    });
  }

  await client.query(`UPDATE dbxml_embarque_pedido SET status = '2' WHERE emb_id = $1 AND melo = $2`, [p.embId, p.melo]);
  await client.query(`UPDATE dbxml_embarque SET exec = 'S' WHERE emb_id = $1 AND melo = $2`, [p.embId, p.melo]);

  return { entradas: resultado, ordemFechada: pend === 0, ordem: String(ordem.orc_id) };
}
