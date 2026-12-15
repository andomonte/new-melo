/**
 * DANFSe própria no layout da DANFSe v1.0 oficial (Documento Auxiliar da NFS-e, portal nacional).
 * Usada quando o ADN não devolve o PDF oficial (comum na produção restrita) ou com ?proprio=1.
 *
 * Fonte dos dados: o XML autorizado da NFS-e (nfs_nota.xml: NFSe/infNFSe + DPS/infDPS), o mesmo
 * que o portal usa para montar a DANFSe. Sem XML (nota lançada à mão), usa as colunas de nfs_nota.
 * Blocos e rótulos seguem a DANFSe v1.0: cabeçalho, chave/QR, emitente, tomador, intermediário,
 * serviço prestado, tributação municipal, tributação federal, valor total, totais aproximados e
 * informações complementares. Campo sem informação = "-".
 */
import QRCode from 'qrcode';
import { parseStringPromise, processors } from 'xml2js';

export interface DadosDanfse {
  chave: string;
  homologacao: boolean;
  cancelada: boolean;
  numero: string; competencia: string; dhNfse: string;
  numeroDps: string; serieDps: string; dhDps: string;
  emitente: {
    doc: string; im: string; fone: string; nome: string; email: string;
    endereco: string; municipio: string; cep: string; simples: string; regimeSn: string;
  };
  tomador: { doc: string; im: string; fone: string; nome: string; email: string; endereco: string; municipio: string; cep: string } | null;
  intermediario: { doc: string; nome: string } | null;
  servico: { codNac: string; codMun: string; localPrestacao: string; pais: string; descricao: string };
  municipal: {
    tributacao: string; paisResultado: string; municipioIncidencia: string; regimeEspecial: string;
    imunidade: string; suspensao: string; processoSuspensao: string; beneficio: string;
    valorServico: number; descIncond: number; deducoes: number; calculoBm: string;
    bc: number; aliquota: number; retencao: string; issqn: number;
  };
  federal: { irrf: number; cp: number; contribSociais: number; descrContrib: string; pis: number; cofins: number };
  total: {
    valorServico: number; descCond: number; descIncond: number; issRetido: number;
    retFederais: number; pisCofinsProprio: number; liquido: number;
  };
  aproximados: { federal: string; estadual: string; municipal: string };
  infCompl: string;
  prefeitura: { nome: string; linhas: string[] };
}

const txt = (v: any): string => (v == null ? '' : (typeof v === 'object' ? String(v._ ?? '') : String(v)).trim());
const num = (v: any) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isNaN(n) ? 0 : Math.round(n * 100) / 100; };
const c = (o: any, ...ks: string[]) => ks.reduce((a, k) => (a == null ? undefined : a[k]), o);
const so = (v: any) => String(v ?? '').replace(/\D/g, '');

export const fmtDoc = (s?: string | null) => {
  const d = so(s);
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return String(s || '').trim();
};
const fmtCep = (s?: string | null) => { const d = so(s); return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : String(s || '').trim(); };
const fmtFone = (s?: string | null) => {
  const d = so(s);
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  return String(s || '').trim();
};
/** yyyy-mm-dd → dd/mm/aaaa */
const fmtData = (s?: string | null) => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
/** ISO com hora → dd/mm/aaaa hh:mm:ss (hora local do documento, sem converter fuso) */
const fmtDataHora = (s?: string | null) => {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}:${m[6]}` : fmtData(s);
};
const codNacFmt = (s: string) => (/^\d{6}$/.test(s) ? `${s.slice(0, 2)}.${s.slice(2, 4)}.${s.slice(4)}` : s);
const juntar = (...p: (string | null | undefined)[]) => p.map((x) => String(x || '').trim()).filter(Boolean).join(', ');

const SIMPLES: Record<string, string> = { '1': 'Não optante', '2': 'Optante - Microempreendedor Individual (MEI)', '3': 'Optante - Microempresa ou Empresa de Pequeno Porte (ME/EPP)' };
const REG_SN: Record<string, string> = {
  '1': 'Regime de apuração dos tributos federais e municipal pelo SN',
  '2': 'Regime de apuração dos tributos federais pelo SN e o ISSQN pela NFS-e conforme legislação municipal',
  '3': 'Regime de apuração dos tributos federais e municipal pela NFS-e conforme legislações federal e municipal',
};
const REG_ESP: Record<string, string> = {
  '0': 'Nenhum', '1': 'Ato Cooperado (Cooperativa)', '2': 'Estimativa', '3': 'Microempresa Municipal',
  '4': 'Notário ou Registrador', '5': 'Profissional Autônomo', '6': 'Sociedade de Profissionais',
};
const TRIB_ISSQN: Record<string, string> = { '1': 'Operação Tributável', '2': 'Imunidade', '3': 'Exportação de serviço', '4': 'Não Incidência' };
const RET_ISSQN: Record<string, string> = { '1': 'Não Retido', '2': 'Retido pelo Tomador', '3': 'Retido pelo Intermediário' };

/** Bloco da prefeitura no cabeçalho (o portal usa o cadastro do município emissor). */
const PREFEITURAS: Record<string, { nome: string; linhas: string[] }> = {
  '1302603': {
    nome: 'Prefeitura de Manaus',
    linhas: ['Secretaria Municipal de Finanças, Planejamento e', 'Tecnologia da Informação - SEMEF', '(92)3672-1600', 'nota.monitoramento@manaus.am.gov.br'],
  },
};

export interface ComplementosDanfse {
  /** Município/UF do tomador (o XML só traz o código IBGE). */
  tomadorMunicipio?: string;
  /** Telefone do prestador quando o XML não traz. */
  emitenteFone?: string;
  emitenteUf?: string;
  cancelada?: boolean;
  obs?: string;
}

/** Monta os dados da DANFSe a partir do XML autorizado da NFS-e. Devolve null se não for uma NFS-e. */
export async function dadosDoXmlNfse(xml: string, comp: ComplementosDanfse = {}): Promise<DadosDanfse | null> {
  if (!xml) return null;
  const j: any = await parseStringPromise(xml, { explicitArray: false, mergeAttrs: true, tagNameProcessors: [processors.stripPrefix] });
  const inf = j?.NFSe?.infNFSe;
  if (!inf) return null;
  const dps = c(inf, 'DPS', 'infDPS') || {};
  const emit = inf.emit || {};
  const prest = dps.prest || {};
  const toma = dps.toma;
  const interm = dps.interm;
  const v = dps.valores || {};
  const tribMun = c(v, 'trib', 'tribMun') || {};
  const tribFed = c(v, 'trib', 'tribFed') || {};
  const pc = tribFed.piscofins || {};
  const vNfse = inf.valores || {};
  const tot = c(v, 'trib', 'totTrib') || {};
  const docDe = (o: any) => txt(o?.CNPJ) || txt(o?.CPF) || txt(o?.NIF);

  const en = emit.enderNac || {};
  const cLocEmi = txt(dps.cLocEmi) || txt(en.cMun);
  const ufEmit = txt(en.UF) || comp.emitenteUf || '';
  const xLocEmi = txt(inf.xLocEmi);

  const tEnd = toma?.end || {};
  const opSimp = txt(c(prest, 'regTrib', 'opSimpNac'));
  const regSn = txt(c(prest, 'regTrib', 'regApTribSN'));
  const regEsp = txt(c(prest, 'regTrib', 'regEspTrib'));

  const retCod = txt(tribMun.tpRetISSQN);
  const issqn = num(vNfse.vISSQN);
  const issRetido = ['2', '3'].includes(retCod);
  const pisCofinsRetido = txt(pc.tpRetPisCofins) === '1';
  const pis = num(pc.vPis);
  const cofins = num(pc.vCofins);
  const irrf = num(tribFed.vRetIRRF);
  const cp = num(tribFed.vRetCP);
  const csll = num(tribFed.vRetCSLL);
  const contribSociais = pisCofinsRetido ? pis + cofins + csll : csll;
  const retFederais = num(vNfse.vTotalRet) ? num(vNfse.vTotalRet) - (issRetido ? issqn : 0) : irrf + cp + contribSociais;
  const vServ = num(c(v, 'vServPrest', 'vServ'));

  const pTot = tot.pTotTrib;
  const vTot = tot.vTotTrib;
  const pct = (x: any) => `${num(x).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`;
  const rs = (x: any) => `R$ ${num(x).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const aproximados = pTot
    ? { federal: pct(pTot.pTotTribFed), estadual: pct(pTot.pTotTribEst), municipal: pct(pTot.pTotTribMun) }
    : vTot
      ? { federal: rs(vTot.vTotTribFed), estadual: rs(vTot.vTotTribEst), municipal: rs(vTot.vTotTribMun) }
      : { federal: '-', estadual: '-', municipal: '-' };

  const id = txt(inf.Id);
  return {
    chave: id.replace(/^NFS/, ''),
    // tpAmb da DPS: 1 = produção, 2 = homologação (produção restrita). ambGer é outra coisa
    // (quem gerou a nota: prefeitura ou Sefin Nacional).
    homologacao: txt(dps.tpAmb) === '2',
    cancelada: !!comp.cancelada,
    numero: txt(inf.nNFSe),
    competencia: fmtData(txt(dps.dCompet)),
    dhNfse: fmtDataHora(txt(inf.dhProc)),
    numeroDps: txt(dps.nDPS),
    serieDps: txt(dps.serie),
    dhDps: fmtDataHora(txt(dps.dhEmi)),
    emitente: {
      doc: fmtDoc(docDe(emit) || docDe(prest)),
      im: txt(emit.IM) || txt(prest.IM),
      fone: fmtFone(txt(emit.fone) || txt(prest.fone) || comp.emitenteFone),
      nome: txt(emit.xNome) || txt(prest.xNome),
      email: txt(emit.email) || txt(prest.email),
      endereco: juntar(txt(en.xLgr), txt(en.nro), txt(en.xCpl), txt(en.xBairro)),
      municipio: xLocEmi ? `${xLocEmi}${ufEmit ? ` - ${ufEmit}` : ''}` : '',
      cep: fmtCep(txt(en.CEP)),
      simples: SIMPLES[opSimp] || '',
      regimeSn: REG_SN[regSn] || '',
    },
    tomador: toma ? {
      doc: fmtDoc(docDe(toma)),
      im: txt(toma.IM) && txt(toma.IM).toUpperCase() !== 'ISENTO' ? txt(toma.IM) : '',
      fone: fmtFone(txt(toma.fone)),
      nome: txt(toma.xNome),
      email: txt(toma.email),
      endereco: juntar(txt(tEnd.xLgr), txt(tEnd.nro), txt(tEnd.xCpl), txt(tEnd.xBairro)),
      municipio: comp.tomadorMunicipio || '',
      cep: fmtCep(txt(c(tEnd, 'endNac', 'CEP'))),
    } : null,
    intermediario: interm ? { doc: fmtDoc(docDe(interm)), nome: txt(interm.xNome) } : null,
    servico: {
      codNac: [codNacFmt(txt(c(dps, 'serv', 'cServ', 'cTribNac'))), txt(inf.xTribNac)].filter(Boolean).join(' - '),
      codMun: [txt(c(dps, 'serv', 'cServ', 'cTribMun')), txt(inf.xTribMun)].filter(Boolean).join(' - '),
      localPrestacao: txt(inf.xLocPrestacao) ? `${txt(inf.xLocPrestacao)}${txt(c(dps, 'serv', 'locPrest', 'cLocPrestacao')) === cLocEmi && ufEmit ? ` - ${ufEmit}` : ''}` : '',
      pais: txt(c(dps, 'serv', 'locPrest', 'cPaisPrestacao')),
      descricao: txt(c(dps, 'serv', 'cServ', 'xDescServ')),
    },
    municipal: {
      tributacao: TRIB_ISSQN[txt(tribMun.tribISSQN)] || '',
      paisResultado: txt(tribMun.cPaisResult),
      municipioIncidencia: txt(inf.xLocIncid) ? `${txt(inf.xLocIncid)}${txt(inf.cLocIncid) === cLocEmi && ufEmit ? ` - ${ufEmit}` : ''}` : '',
      regimeEspecial: REG_ESP[regEsp] || '',
      imunidade: txt(tribMun.tpImunidade),
      suspensao: tribMun.exigSusp ? 'Sim' : 'Não',
      processoSuspensao: txt(c(tribMun, 'exigSusp', 'nProcesso')),
      beneficio: txt(c(tribMun, 'BM', 'nBM')),
      valorServico: vServ,
      descIncond: num(c(v, 'vDescCondIncond', 'vDescIncond')),
      deducoes: num(c(v, 'vDedRed', 'vDR')),
      calculoBm: txt(vNfse.vCalcBM),
      bc: num(vNfse.vBC),
      aliquota: num(vNfse.pAliqAplic) || num(tribMun.pAliq),
      retencao: RET_ISSQN[retCod] || '',
      issqn,
    },
    federal: {
      irrf, cp, contribSociais: Math.round(contribSociais * 100) / 100,
      descrContrib: pisCofinsRetido ? (csll ? 'PIS/COFINS/CSLL' : 'PIS/COFINS') : csll ? 'CSLL' : '',
      pis: pisCofinsRetido ? 0 : pis,
      cofins: pisCofinsRetido ? 0 : cofins,
    },
    total: {
      valorServico: vServ,
      descCond: num(c(v, 'vDescCondIncond', 'vDescCond')),
      descIncond: num(c(v, 'vDescCondIncond', 'vDescIncond')),
      issRetido: issRetido ? issqn : 0,
      retFederais: Math.max(0, Math.round(retFederais * 100) / 100),
      pisCofinsProprio: pisCofinsRetido ? 0 : Math.round((pis + cofins) * 100) / 100,
      liquido: num(vNfse.vLiq) || vServ,
    },
    aproximados,
    infCompl: [txt(c(dps, 'serv', 'infoCompl', 'xInfComp')), comp.obs || ''].filter(Boolean).join(' '),
    prefeitura: PREFEITURAS[cLocEmi] || { nome: xLocEmi ? `Prefeitura de ${xLocEmi}` : '', linhas: [] },
  };
}

const esc = (v: any) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const ou = (v: any) => (String(v ?? '').trim() ? esc(v) : '-');
const din = (v: number) => (Number(v) ? `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '-');
const pctOu = (v: number) => (Number(v) ? `${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%` : '-');
/** Corta o texto longo como o portal faz nos códigos de tributação. */
const curto = (s: string, max = 70) => (s.length > max ? `${s.slice(0, max).trimEnd()}...` : s);

const campo = (rotulo: string, valor: string, extra = '') => `<div class="c"${extra}><b>${esc(rotulo)}</b><span>${valor}</span></div>`;

export async function renderDanfseHtml(d: DadosDanfse, opts: { aviso?: string } = {}): Promise<string> {
  const consulta = d.chave ? `https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=${d.chave}` : '';
  const qr = consulta ? await QRCode.toDataURL(consulta, { margin: 0, width: 220 }) : '';
  const t = d.tomador;
  const m = d.municipal;
  const f = d.federal;
  const tt = d.total;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>DANFSe ${esc(d.numero)}</title>
<style>
 @page{size:A4;margin:8mm}
 *{box-sizing:border-box}
 body{font-family:Arial,Helvetica,sans-serif;font-size:10px;color:#000;margin:12px;background:#fff}
 .folha{width:194mm;margin:auto;border:1px solid #000;padding:3mm 3mm 6mm;position:relative}
 .cab{display:grid;grid-template-columns:1fr 1fr 1fr;align-items:center;border-bottom:1px solid #000;padding-bottom:2mm}
 .logo{font-family:Arial Black,Arial,sans-serif;font-size:26px;font-weight:900;color:#2e7d32;letter-spacing:-1px;line-height:1}
 .logo i{font-style:normal;color:#1565c0}.logo small{font-family:Arial;font-size:8px;font-weight:normal;color:#555;letter-spacing:0;display:inline-block;margin-left:4px;line-height:1.1}
 .titulo{text-align:center;font-weight:bold;font-size:12px;line-height:1.3}
 .pref{font-size:8px;line-height:1.25}.pref b{font-size:10px;font-weight:normal}
 .g4{display:grid;grid-template-columns:repeat(4,1fr);gap:1.6mm 2mm;padding:1.2mm 0}
 .c b{display:block;font-size:8.5px}.c span{display:block;font-size:9.5px;word-break:break-word}
 .topo{display:grid;grid-template-columns:3fr 1fr;border-bottom:1px solid #000}
 .qr{text-align:center;font-size:7.5px;line-height:1.2;padding:1mm}.qr img{width:23mm;height:23mm;display:block;margin:0 auto 1mm}
 .sec{border-bottom:1px solid #000}
 .sec h3{margin:0;font-size:10.5px;font-weight:bold;padding-top:1mm}
 .faixa{text-align:center;font-size:9px;border-bottom:1px solid #000;padding:.6mm 0}
 .sp2{grid-column:span 2}.sp4{grid-column:span 4}
 .liq span{font-weight:bold;font-size:11px}
 .tot{display:grid;grid-template-columns:repeat(3,1fr);text-align:center;padding:1mm 0}
 .marca{position:absolute;top:45%;left:0;right:0;text-align:center;transform:rotate(-28deg);font-size:46px;font-weight:bold;color:rgba(200,0,0,.13);pointer-events:none}
 .cancel{position:absolute;top:30%;left:0;right:0;text-align:center;transform:rotate(-28deg);font-size:60px;font-weight:bold;color:rgba(200,0,0,.25);pointer-events:none}
 .aviso{width:194mm;margin:2mm auto 0;font-size:8px;color:#555}
 @media print{.noprint{display:none}body{margin:0}}
</style></head><body>
<button class="noprint" onclick="window.print()" style="margin-bottom:8px">Imprimir</button>
<div class="folha">
 ${d.homologacao ? '<div class="marca">NFS-e SEM VALIDADE JURÍDICA</div>' : ''}
 ${d.cancelada ? '<div class="cancel">CANCELADA</div>' : ''}
 <div class="cab">
  <div class="logo">NFS<i>e</i><small>Nota Fiscal de<br>Serviço eletrônica</small></div>
  <div class="titulo">DANFSe v1.0<br>Documento Auxiliar da NFS-e</div>
  <div class="pref">${d.prefeitura.nome ? `<b>${esc(d.prefeitura.nome)}</b><br>` : ''}${d.prefeitura.linhas.map(esc).join('<br>')}</div>
 </div>
 <div class="topo">
  <div class="g4">
   ${campo('Chave de Acesso da NFS-e', `<span style="font-size:10px">${ou(d.chave)}</span>`, ' style="grid-column:span 4"')}
   ${campo('Número da NFS-e', ou(d.numero))}
   ${campo('Competência da NFS-e', ou(d.competencia))}
   ${campo('Data e Hora da emissão da NFS-e', ou(d.dhNfse), ' style="grid-column:span 2"')}
   ${campo('Número da DPS', ou(d.numeroDps))}
   ${campo('Série da DPS', ou(d.serieDps))}
   ${campo('Data e Hora da emissão da DPS', ou(d.dhDps), ' style="grid-column:span 2"')}
  </div>
  <div class="qr">${qr ? `<img src="${qr}" alt="QR Code">` : ''}A autenticidade desta NFS-e pode ser verificada pela leitura deste código QR ou pela consulta da chave de acesso no portal nacional da NFS-e</div>
 </div>
 <div class="sec"><div class="g4">
  <div class="c"><h3 style="padding:0">EMITENTE DA NFS-e</h3><span>Prestador do Serviço</span></div>
  ${campo('CNPJ / CPF / NIF', ou(d.emitente.doc))}
  ${campo('Inscrição Municipal', ou(d.emitente.im))}
  ${campo('Telefone', ou(d.emitente.fone))}
  ${campo('Nome / Nome Empresarial', ou(d.emitente.nome), ' style="grid-column:span 2"')}
  ${campo('E-mail', ou(d.emitente.email), ' style="grid-column:span 2"')}
  ${campo('Endereço', ou(d.emitente.endereco), ' style="grid-column:span 2"')}
  ${campo('Município', ou(d.emitente.municipio))}
  ${campo('CEP', ou(d.emitente.cep))}
  ${campo('Simples Nacional na Data de Competência', ou(d.emitente.simples), ' style="grid-column:span 2"')}
  ${campo('Regime de Apuração Tributária pelo SN', ou(d.emitente.regimeSn), ' style="grid-column:span 2"')}
 </div></div>
 ${t ? `<div class="sec"><div class="g4">
  <div class="c"><h3 style="padding:0">TOMADOR DO SERVIÇO</h3></div>
  ${campo('CNPJ / CPF / NIF', ou(t.doc))}
  ${campo('Inscrição Municipal', ou(t.im))}
  ${campo('Telefone', ou(t.fone))}
  ${campo('Nome / Nome Empresarial', ou(t.nome), ' style="grid-column:span 2"')}
  ${campo('E-mail', ou(t.email), ' style="grid-column:span 2"')}
  ${campo('Endereço', ou(t.endereco), ' style="grid-column:span 2"')}
  ${campo('Município', ou(t.municipio))}
  ${campo('CEP', ou(t.cep))}
 </div></div>` : '<div class="faixa">TOMADOR DO SERVIÇO NÃO IDENTIFICADO NA NFS-e</div>'}
 ${d.intermediario ? `<div class="sec"><div class="g4">
  <div class="c"><h3 style="padding:0">INTERMEDIÁRIO DO SERVIÇO</h3></div>
  ${campo('CNPJ / CPF / NIF', ou(d.intermediario.doc))}
  ${campo('Nome / Nome Empresarial', ou(d.intermediario.nome), ' style="grid-column:span 2"')}
 </div></div>` : '<div class="faixa">INTERMEDIÁRIO DO SERVIÇO NÃO IDENTIFICADO NA NFS-e</div>'}
 <div class="sec"><h3>SERVIÇO PRESTADO</h3><div class="g4">
  ${campo('Código de Tributação Nacional', ou(curto(d.servico.codNac)))}
  ${campo('Código de Tributação Municipal', ou(curto(d.servico.codMun)))}
  ${campo('Local da Prestação', ou(d.servico.localPrestacao))}
  ${campo('País da Prestação', ou(d.servico.pais))}
  ${campo('Descrição do Serviço', ou(d.servico.descricao), ' style="grid-column:span 4"')}
 </div></div>
 <div class="sec"><h3>TRIBUTAÇÃO MUNICIPAL</h3><div class="g4">
  ${campo('Tributação do ISSQN', ou(m.tributacao))}
  ${campo('País Resultado da Prestação do Serviço', ou(m.paisResultado))}
  ${campo('Município de Incidência do ISSQN', ou(m.municipioIncidencia))}
  ${campo('Regime Especial de Tributação', ou(m.regimeEspecial))}
  ${campo('Tipo de Imunidade', ou(m.imunidade))}
  ${campo('Suspensão da Exigibilidade do ISSQN', ou(m.suspensao))}
  ${campo('Número Processo Suspensão', ou(m.processoSuspensao))}
  ${campo('Benefício Municipal', ou(m.beneficio))}
  ${campo('Valor do Serviço', din(m.valorServico))}
  ${campo('Desconto Incondicionado', din(m.descIncond))}
  ${campo('Total Deduções/Reduções', din(m.deducoes))}
  ${campo('Cálculo do BM', ou(m.calculoBm))}
  ${campo('BC ISSQN', din(m.bc))}
  ${campo('Alíquota Aplicada', pctOu(m.aliquota))}
  ${campo('Retenção do ISSQN', ou(m.retencao))}
  ${campo('ISSQN Apurado', din(m.issqn))}
 </div></div>
 <div class="sec"><h3>TRIBUTAÇÃO FEDERAL</h3><div class="g4">
  ${campo('IRRF', din(f.irrf))}
  ${campo('Contribuição Previdenciária - Retida', din(f.cp))}
  ${campo('Contribuições Sociais - Retidas', din(f.contribSociais))}
  ${campo('Descrição Contrib. Sociais - Retidas', ou(f.descrContrib))}
  ${campo('PIS - Débito Apuração Própria', din(f.pis))}
  ${campo('COFINS - Débito Apuração Própria', din(f.cofins))}
 </div></div>
 <div class="sec"><h3>VALOR TOTAL DA NFS-E</h3><div class="g4">
  ${campo('Valor do Serviço', din(tt.valorServico))}
  ${campo('Desconto Condicionado', din(tt.descCond))}
  ${campo('Desconto Incondicionado', din(tt.descIncond))}
  ${campo('ISSQN Retido', din(tt.issRetido))}
  ${campo('Total das Retenções Federais', din(tt.retFederais))}
  ${campo('PIS/COFINS - Débito Apur. Própria', din(tt.pisCofinsProprio))}
  <div></div>
  <div class="c liq"><b>Valor Líquido da NFS-e</b><span>${din(tt.liquido)}</span></div>
 </div></div>
 <div class="sec"><h3>TOTAIS APROXIMADOS DOS TRIBUTOS</h3>
  <div class="tot">
   <div class="c"><b>Federais</b><span>${esc(d.aproximados.federal)}</span></div>
   <div class="c"><b>Estaduais</b><span>${esc(d.aproximados.estadual)}</span></div>
   <div class="c"><b>Municipais</b><span>${esc(d.aproximados.municipal)}</span></div>
  </div>
 </div>
 <div><h3 style="margin:1mm 0 0;font-size:10.5px">INFORMAÇÕES COMPLEMENTARES</h3>
  <div style="white-space:pre-wrap;min-height:20mm">${esc(d.infCompl)}</div>
 </div>
</div>
${opts.aviso ? `<div class="aviso">${esc(opts.aviso)}</div>` : ''}
</body></html>`;
}
