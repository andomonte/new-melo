/**
 * NF-e da Transferência por Referência (Delphi enviarNfe.dll → transferenciaReferencia).
 *
 * São duas notas modelo 55, série 1, da Melo para ela mesma (cliente 00002), a partir das
 * faturas já gravadas (lib/estoque/transferenciaReferencia.ts):
 *  - saída  CFOP 5949 (dbfatura.tipodoc 'V') → tpNF 1;
 *  - entrada CFOP 1949 (dbfatura.tipodoc 'I') → tpNF 0.
 * finNFe 1 (normal), sem nota referenciada, sem pagamento (tPag 90). Os impostos vêm prontos
 * da dbprodfat (normalizador em "modo espelho"). Ambiente = dadosempresa.ambiente.
 *
 * Também o cancelamento (evento 110111), usado pelo "Desfazer transferência".
 * Base: lib/fiscal/emitirNfeDevolucaoCompra.ts e pages/api/faturamento/cancelar-nfe.ts.
 */
import axios from 'axios';
import https from 'https';
import { parseStringPromise } from 'xml2js';
import { gerarXMLNFe } from '@/components/services/sefazNfe/gerarXml';
import { assinarXMLComCertificados } from '@/components/services/sefazNfe/assinarXml';
import { normalizarPayloadNFe } from '@/utils/normalizarPayloadNFe';
import { decrypt } from '@/utils/crypto';
import { getUrlSefazAtual } from '@/utils/gerarXmlCupomFiscal';
import { ieEmitentePorSerie } from '@/lib/faturamento/fiscalPorArmazem';
import { danfeDoXmlNfe } from '@/lib/danfe/danfeDoXmlNfe';
import { gerarPdfNotaHtml } from '@/lib/danfe/gerarPdfNotaHtml';
import type { PagamentoNota } from '@/lib/fiscal/pagamentoNota';

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number | null }> };

const CMUN_EMITENTE: Record<string, string> = { AM: '1302603', RR: '1400100', RO: '1100205' };

/** Status da SEFAZ em que a nota existe (ou pode existir) lá: não retransmitir nem estornar. */
export const STATUS_NFE_EXISTENTE = ['100', '150', '301', '302', '303', '103', '105'];

export interface ResultadoNfeTransf {
  autorizada: boolean;
  status: string;
  motivo: string;
  chave: string | null;
  protocolo: string | null;
  ambiente: string;
}

async function empresaEmissora(db: Db) {
  const emp = (await db.query(
    `SELECT * FROM dadosempresa
      WHERE "certificadoKey" IS NOT NULL AND "certificadoCrt" IS NOT NULL
      ORDER BY (regexp_replace(COALESCE(cgc,''),'\\D','','g') LIKE '04618302%') DESC, cgc
      LIMIT 1`,
  )).rows[0];
  if (!emp) throw new Error('Nenhuma empresa com certificado configurado.');
  return emp;
}

async function abrirCertificado(emp: any) {
  const key = (await decrypt(emp.certificadoKey)) || '';
  const crt = (await decrypt(emp.certificadoCrt)) || '';
  const cadeia = emp.cadeiaCrt ? await decrypt(emp.cadeiaCrt) : null;
  if (!key || !crt) throw new Error('Não foi possível abrir o certificado da empresa.');
  return { key, crt, cadeia };
}

/** Confere antes de gravar que o certificado abre (erro de configuração não deixa fatura sem NF). */
export async function conferirCertificadoTransf(db: Db): Promise<void> {
  await abrirCertificado(await empresaEmissora(db));
}

/** Monta o XML (assinado, salvo `semAssinatura`) da NF de uma fatura da transferência. */
export async function montarXmlTransfReferencia(
  db: Db,
  codfat: string,
  schema: string,
  opcoes?: { semAssinatura?: boolean },
) {
  const dbfatura = (await db.query(`SELECT * FROM dbfatura WHERE codfat = $1`, [codfat])).rows[0];
  if (!dbfatura) throw new Error(`Fatura ${codfat} não encontrada.`);
  const tpNF = String(dbfatura.tipodoc) === 'I' ? '0' : '1';

  const dbclien = (await db.query(`SELECT * FROM dbclien WHERE codcli = $1`, [dbfatura.codcli])).rows[0] || {};
  const itens = (await db.query(
    `SELECT * FROM dbprodfat WHERE codfat = $1 ORDER BY nroitemnfe NULLS LAST, codprod`,
    [codfat],
  )).rows;
  if (!itens.length) throw new Error('Fatura sem itens.');
  const dbitvenda = itens.map((r: any) => ({
    ...r,
    qtd: r.qtde,
    dbprod: { descr: r.descr, clasfiscal: String(r.ncm ?? '').replace(/\D/g, '') },
  }));

  const emp = await empresaEmissora(db);
  const ambiente = String(emp.ambiente || process.env.AMBIENTE_NFCE || '2');
  const uf = String(emp.uf || 'AM').toUpperCase();
  const emitente: any = {
    cnpj: emp.cgc,
    cgc: emp.cgc,
    xNome: emp.nomecontribuinte,
    nomecontribuinte: emp.nomecontribuinte,
    ie: emp.inscricaoestadual,
    inscricaoestadual: emp.inscricaoestadual,
    crt: emp.crt || '3',
    enderEmit: {
      xLgr: emp.logradouro,
      nro: emp.numero,
      xBairro: emp.bairro,
      cMun: CMUN_EMITENTE[uf] ?? '1302603',
      xMun: emp.municipio,
      UF: uf,
      CEP: emp.cep,
    },
    uf,
  };
  try {
    const ie = await ieEmitentePorSerie(db, emp.cgc, dbfatura.serie || '1', schema);
    if (ie) {
      emitente.ie = ie;
      emitente.inscricaoestadual = ie;
    }
  } catch {
    /* segue com a IE do cadastro */
  }

  let nomeTransp = '';
  if (dbfatura.codtransp) {
    nomeTransp = (await db.query(`SELECT nome FROM dbtransp WHERE codtransp = $1`, [dbfatura.codtransp])).rows[0]?.nome ?? '';
  }
  const dbvenda = {
    obs: String(dbfatura.info_compl ?? '').trim() || 'TRANSFERENCIA DE REFERENCIA',
    especie: '',
    marca: '',
    numero: '',
    quantidade: '1',
    pesoBruto: '0',
    pesoLiquido: '0',
  };

  const norm: any = await normalizarPayloadNFe({
    codfat,
    dbfatura,
    dbvenda,
    dbclien,
    dbitvenda,
    produtos: dbitvenda,
    emitente,
    modoEspelho: true,
  });
  norm.transportadora = nomeTransp;

  const xmlBruto = gerarXMLNFe({
    ...norm,
    ambiente,
    naturezaOperacao: dbfatura.descrcfop || (tpNF === '0' ? 'OUTRA ENTRADA DE MERCADORIA OU' : 'OUTRA SAIDA DE MERCADORIA OU P'),
    tpNF,
    finNFe: '1',
    idDest: '1',
    indFinal: '0',
    cMunDest: String(dbclien.codmunicipio ?? '').replace(/\D/g, ''),
    pagamentoNota: { tPag: '90', vPagZero: true } satisfies PagamentoNota,
  });

  if (opcoes?.semAssinatura) {
    return { dbfatura, xmlBruto, xmlAssinado: '', chave: xmlBruto.match(/Id="NFe(\d{44})"/)?.[1] ?? '', ambiente, emitente, tpNF, cert: null };
  }
  const cert = await abrirCertificado(emp);
  const xmlAssinado = await assinarXMLComCertificados(xmlBruto, 'infNFe', cert.key, cert.crt);
  const chave = xmlAssinado.match(/Id="NFe(\d{44})"/)?.[1] ?? '';
  return { dbfatura, xmlBruto, xmlAssinado, chave, ambiente, emitente, tpNF, cert };
}

/** Assina, transmite e grava o resultado em dbfat_nfe. Não retransmite nota já existente na SEFAZ. */
export async function emitirNfeTransfReferencia(db: Db, codfat: string, schema: string): Promise<ResultadoNfeTransf> {
  const ja = (await db.query(
    `SELECT status, chave, numprotocolo, motivo FROM dbfat_nfe WHERE codfat = $1 AND status = ANY($2::text[])
      ORDER BY (status = '100') DESC LIMIT 1`,
    [codfat, STATUS_NFE_EXISTENTE],
  )).rows[0];
  if (ja) {
    return {
      autorizada: String(ja.status) === '100',
      status: String(ja.status),
      motivo: String(ja.motivo ?? ''),
      chave: ja.chave ?? null,
      protocolo: ja.numprotocolo ?? null,
      ambiente: '',
    };
  }

  const m = await montarXmlTransfReferencia(db, codfat, schema);
  const cert = m.cert!;
  const url = getUrlSefazAtual('NFE_AUTORIZACAO', m.ambiente);
  const xmlNFe = m.xmlAssinado.replace(/^<\?xml[^>]*\?>/, '').trim();
  const envi = `<enviNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><idLote>000000000000001</idLote><indSinc>1</indSinc>${xmlNFe}</enviNFe>`;
  const envelope = `<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body><nfeDadosMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeAutorizacao4">${envi}</nfeDadosMsg></soap:Body></soap:Envelope>`;
  const agent = new https.Agent({
    key: Buffer.from(cert.key),
    cert: Buffer.from(cert.crt),
    ca: cert.cadeia ? Buffer.from(cert.cadeia) : undefined,
    rejectUnauthorized: false,
  });
  const resp = await axios.post(url, envelope, {
    httpsAgent: agent,
    headers: {
      'Content-Type': 'application/soap+xml; charset=utf-8',
      SOAPAction: 'http://www.portalfiscal.inf.br/nfe/wsdl/NFeAutorizacao4/nfeAutorizacaoLote',
    },
    timeout: 30000,
  });
  const json = await parseStringPromise(resp.data, {
    explicitArray: false,
    tagNameProcessors: [(n: string) => n.split(':').pop() || n],
  });
  const ret = json?.Envelope?.Body?.nfeResultMsg?.retEnviNFe;
  if (!ret) throw new Error('Resposta inesperada da SEFAZ.');
  const inf = ret.cStat === '104' ? ret.protNFe?.infProt : null;
  const status = String(inf?.cStat ?? ret.cStat);
  const motivo = String(inf?.xMotivo ?? ret.xMotivo ?? '');
  const protocolo = inf?.nProt ?? null;
  const chave = inf?.chNFe ?? m.chave;
  const autorizada = status === '100';

  let pdf: Buffer | null = null;
  if (autorizada) {
    try {
      const dx = danfeDoXmlNfe(m.xmlAssinado, { protocolo });
      pdf = await gerarPdfNotaHtml(
        'nfe-importacao',
        dx.fatura,
        dx.produtos,
        dx.venda,
        { ...m.emitente, ...dx.emitente },
        { ...dx.dadosNFe, protocolo: protocolo || dx.dadosNFe?.protocolo },
        { homologacao: m.ambiente === '2', entrada: m.tpNF === '0' },
      );
    } catch (e: any) {
      console.error(`DANFE da transferência ${codfat} não gerado:`, e?.message ?? e);
    }
  }

  await db.query(
    `INSERT INTO dbfat_nfe
       (codfat, nrodoc_fiscal, codnumerico, "data", chave, versao, xmlremessa, xmlretorno,
        status, numprotocolo, dthrprotocolo, motivo, tipo_emissao, modelo, tpemissao, imagem, emailenviado)
     VALUES ($1,$2,$3,now(),$4,'4.00',$5,$6,$7,$8,$9,$10,1,'55','1',$11,'N')`,
    [
      codfat, m.dbfatura.nroform || '', String(chave).substring(35, 43), chave, m.xmlAssinado,
      typeof resp.data === 'string' ? resp.data : JSON.stringify(resp.data),
      status, protocolo, autorizada ? new Date() : null, motivo.slice(0, 255), pdf,
    ],
  );

  return { autorizada, status, motivo, chave: chave || null, protocolo, ambiente: m.ambiente };
}

/**
 * Cancela na SEFAZ a NF-e autorizada de uma fatura (evento 110111) e marca dbfat_nfe 'C'.
 * Nota já cancelada: não faz nada. Prazo da SEFAZ para NF-e: 24 h após a autorização.
 */
export async function cancelarNfeTransfReferencia(
  db: Db,
  codfat: string,
  justificativa: string,
  usuario: string,
): Promise<{ cancelada: boolean; jaEstava: boolean; status?: string; motivo?: string }> {
  const nota = (await db.query(
    `SELECT * FROM dbfat_nfe WHERE codfat = $1 AND status IN ('100','C')
      ORDER BY (status = 'C') DESC, dthrprotocolo DESC NULLS LAST LIMIT 1`,
    [codfat],
  )).rows[0];
  if (!nota) return { cancelada: false, jaEstava: false, motivo: 'Fatura sem NF-e autorizada.' };
  if (nota.status === 'C' || nota.dthrcancelamento) return { cancelada: true, jaEstava: true };
  if (!nota.chave || !nota.numprotocolo || !nota.dthrprotocolo) {
    throw new Error(`NF-e da fatura ${codfat} sem chave/protocolo: não dá para cancelar.`);
  }
  const decorridoMin = (Date.now() - new Date(nota.dthrprotocolo).getTime()) / 60000;
  if (decorridoMin > 24 * 60) {
    throw new Error(
      `A NF-e ${nota.nrodoc_fiscal || ''} foi autorizada há mais de 24 horas: a SEFAZ não aceita mais o cancelamento.`,
    );
  }
  const just = justificativa.trim().slice(0, 255);
  if (just.length < 15) throw new Error('A justificativa do cancelamento precisa de pelo menos 15 caracteres.');

  const emp = await empresaEmissora(db);
  const cert = await abrirCertificado(emp);
  const ambiente = String(emp.ambiente || process.env.AMBIENTE_NFCE || '2');
  const cnpj = String(emp.cgc || '').replace(/\D/g, '');
  const url = ambiente === '1'
    ? 'https://nfe.sefaz.am.gov.br/services2/services/RecepcaoEvento4'
    : 'https://homnfe.sefaz.am.gov.br/services2/services/RecepcaoEvento4';

  // dhEvento no fuso do Amazonas (UTC-4), independente do fuso do servidor.
  const am = new Date(Date.now() - 4 * 60 * 60 * 1000);
  const p2 = (n: number) => String(n).padStart(2, '0');
  const dhEvento = `${am.getUTCFullYear()}-${p2(am.getUTCMonth() + 1)}-${p2(am.getUTCDate())}` +
    `T${p2(am.getUTCHours())}:${p2(am.getUTCMinutes())}:${p2(am.getUTCSeconds())}-04:00`;
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const xmlEvento = `<envEvento xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.00"><idLote>1</idLote><evento versao="1.00"><infEvento Id="ID110111${nota.chave}01"><cOrgao>13</cOrgao><tpAmb>${ambiente === '1' ? '1' : '2'}</tpAmb><CNPJ>${cnpj}</CNPJ><chNFe>${nota.chave}</chNFe><dhEvento>${dhEvento}</dhEvento><tpEvento>110111</tpEvento><nSeqEvento>1</nSeqEvento><verEvento>1.00</verEvento><detEvento versao="1.00"><descEvento>Cancelamento</descEvento><nProt>${nota.numprotocolo}</nProt><xJust>${esc(just)}</xJust></detEvento></infEvento></evento></envEvento>`;
  const assinado = (await assinarXMLComCertificados(xmlEvento, 'infEvento', cert.key, cert.crt))
    .replace(/<\?xml[^>]*\?>\s*/, '');
  const envelope = `<?xml version="1.0" encoding="UTF-8"?><soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope" xmlns:nfe="http://www.portalfiscal.inf.br/nfe/wsdl/NFeRecepcaoEvento4"><soap:Header/><soap:Body><nfe:nfeDadosMsg>${assinado}</nfe:nfeDadosMsg></soap:Body></soap:Envelope>`;
  const agent = new https.Agent({
    key: Buffer.from(cert.key),
    cert: Buffer.from(cert.crt),
    ca: cert.cadeia ? Buffer.from(cert.cadeia) : undefined,
    rejectUnauthorized: false,
  });
  const resp = await axios.post(url, envelope, {
    httpsAgent: agent,
    headers: {
      'Content-Type': 'application/soap+xml; charset=utf-8',
      SOAPAction: 'http://www.portalfiscal.inf.br/nfe/wsdl/NFeRecepcaoEvento4/nfeRecepcaoEvento',
    },
    timeout: 30000,
  });
  const json = await parseStringPromise(resp.data, {
    explicitArray: false,
    tagNameProcessors: [(n: string) => n.split(':').pop() || n],
  });
  const inf = json?.Envelope?.Body?.nfeResultMsg?.retEnvEvento?.retEvento?.infEvento;
  if (!inf) throw new Error('Resposta inesperada da SEFAZ no cancelamento.');
  const status = String(inf.cStat ?? '');
  const motivo = String(inf.xMotivo ?? '');
  // 135 = homologado; 155 = homologado fora de prazo; 573 = evento já registrado (já cancelada)
  if (!['135', '155', '573'].includes(status)) {
    return { cancelada: false, jaEstava: false, status, motivo };
  }
  await db.query(
    `UPDATE dbfat_nfe SET status = 'C', dthrcancelamento = now(), motivocancelamento = $2,
            numcancelamento = $3, usuariocancelamento = $4
      WHERE codfat = $1 AND status = '100'`,
    [codfat, just, inf.nProt ?? null, usuario.slice(0, 10)],
  );
  return { cancelada: true, jaEstava: status === '573', status, motivo };
}
