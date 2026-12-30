// src/lib/danfe/gerarDanfeHtml.ts
//
// Gerador da DANFE (NF-e mod. 55) em HTML — layout fiel ao MELO (reconstruído a partir
// do Rave Danfe_Nao_Pre_Impresso.rav). Recebe os MESMOS dados que os geradores jsPDF
// (fatura, produtos, venda, dadosEmpresa, dadosNFe) e devolve uma string HTML pronta
// para renderizar em <iframe srcdoc> (preview) ou virar PDF via puppeteer (emissão).
//
// O jsPDF (gerarPreviewNF) segue INTACTO como fallback — este módulo é a via nova.

import { cabeNumaFolha, gerarDanfeNacionalizacaoHtml, unidadeDanfe } from './gerarDanfeNacionalizacaoHtml';

type Any = Record<string, any>;

const getValue = (v: any, d = ''): string =>
  v !== null && v !== undefined && v !== '' ? String(v) : String(d);

const num = (v: any): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const formatValue = (v: any): string =>
  num(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const formatPercent = (v: any): string =>
  num(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const esc = (s: any): string =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const nbsp = (s: string) => (s && s.trim() ? esc(s) : '&nbsp;');

const chaveEmGrupos = (chave: string): string =>
  (getValue(chave).replace(/\D/g, '').match(/.{1,4}/g) || []).join(' ') || getValue(chave);

export interface DanfeHtmlOpts {
  logoSrc?: string; // ex.: '/images/logoPdf.png' (preview) ou data URI (servidor)
  barcodeSvg?: string; // SVG do código de barras pré-renderizado (cliente) — opcional
  jsBarcodeSrc?: string; // fonte UMD do JsBarcode p/ renderizar no servidor (puppeteer)
  marcaDagua?: string; // tarja diagonal (ex.: 'SEM VALIDADE'); auto quando sem protocolo
  homologacao?: boolean; // ambiente de homologação → força "SEM VALOR FISCAL"
  cancelada?: boolean; // nota cancelada → tarja "CANCELADA" (mantém os dados originais)
  entrada?: boolean; // nota de ENTRADA (tpNF=0) → marca "0" na caixa E/S (ex.: nacionalização)
}

const HOMOLOG_NOME = 'NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL';

export function gerarDanfeHtmlNFe(
  fatura: Any,
  produtos: Any[],
  venda: Any,
  dadosEmpresa: Any,
  dadosNFe?: Any,
  opts: DanfeHtmlOpts = {},
): string {
  fatura = fatura || {};
  venda = venda || {};
  dadosEmpresa = dadosEmpresa || {};
  dadosNFe = dadosNFe || {};
  const itens = Array.isArray(produtos) ? produtos : [];

  // Nota longa: este layout é de UMA folha (FOLHA 1/1). Com muitos itens a tabela
  // estourava a folha e o rodapé (totais + inf. complementares) saía sobreposto aos
  // itens na última página. Nesse caso usa o layout paginado (mesmo desenho, com o
  // cabeçalho em todas as folhas, FOLHA x/N e o rodapé só na última).
  if (!cabeNumaFolha(itens)) {
    return gerarDanfeNacionalizacaoHtml(fatura, itens, venda, dadosEmpresa, dadosNFe, {
      logoSrc: opts.logoSrc,
      jsBarcodeSrc: opts.jsBarcodeSrc,
      barcodeSvg: opts.barcodeSvg,
      marcaDagua: opts.marcaDagua,
      homologacao: opts.homologacao,
      cancelada: opts.cancelada,
      entrada: opts.entrada,
      cfopPadrao: '5405',
    });
  }

  const logoSrc = opts.logoSrc || '/images/logoPdf.png';

  // ---- Emitente ----
  const emitNome = getValue(dadosEmpresa.nomecontribuinte || dadosEmpresa.nomefantasia, 'EMITENTE');
  const emitEnd = `${getValue(dadosEmpresa.logradouro)}${dadosEmpresa.numero ? ', No.' + getValue(dadosEmpresa.numero) : ''}`;
  const emitCep = `CEP: ${getValue(dadosEmpresa.cep)} ${getValue(dadosEmpresa.municipio)} (${getValue(dadosEmpresa.uf)})`;
  const emitFone = dadosEmpresa.telefone ? `FONE: ${getValue(dadosEmpresa.telefone)}` : '';
  const emitIE = getValue(dadosEmpresa.inscricaoestadual);
  const emitCnpj = getValue(dadosEmpresa.cgc);

  // ---- Cabeçalho / DANFE ----
  const numeroNota = getValue(dadosNFe.numeroNFe || fatura.nroform, '0').padStart(9, '0');
  const serie = getValue(dadosNFe.serieNFe || fatura.serie, '1').padStart(3, '0');
  const chave = getValue(dadosNFe.chaveAcesso);
  const chaveNum = chave.replace(/\D/g, '');
  const protocolo = getValue(dadosNFe.protocolo, 'SEM VALIDADE');

  // ---- Datas ----
  // Preferir o dhEmi REAL da nota (dadosNFe.dataEmissao, ex.: "2026-08-14T15:15:42-04:00")
  // e ler os componentes direto da string (já vem no horário de Manaus -04:00) para não
  // escorregar de fuso. Só cai em fatura.data (data da venda, hora zerada) se não houver dhEmi.
  const dataEmissao = (() => {
    const src = getValue(dadosNFe.dataEmissao) || fatura.data;
    const p = (n: number) => String(n).padStart(2, '0');
    const m = String(src).match(/(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
    if (m) return `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}`;
    const d = src ? new Date(src) : new Date();
    return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
  })();

  // ---- Totais + IBS/CBS (mesma fórmula do gerarPreviewNF) ----
  const totalItem = (p: Any) => num(p.total_item ?? p.totalproduto ?? num(p.qtd) * num(p.prunit));
  const totalIBS = itens.reduce((a, p) => a + (num(p.aliquota_ibs ?? p.aliq_ibs ?? 0.1) / 100) * totalItem(p), 0);
  const totalCBS = itens.reduce((a, p) => a + (num(p.aliquota_cbs ?? p.aliq_cbs ?? 0.9) / 100) * totalItem(p), 0);
  const aliqIBSExib = num(fatura.aliquota_ibs ?? (itens[0] as Any)?.aliquota_ibs ?? 0.1);
  const aliqCBSExib = num(fatura.aliquota_cbs ?? (itens[0] as Any)?.aliquota_cbs ?? 0.9);

  const valorTotalNota = (() => {
    // Total oficial da NF-e (ICMSTot.vNF) quando o chamador tem o XML — já inclui IPI e ST.
    if (num(fatura.vNF) > 0) return num(fatura.vNF);
    const calc =
      num(fatura.totalprod) + num(fatura.valor_icms) + num(fatura.valor_ipi) +
      num(fatura.vlrfrete) + num(fatura.vlrseg) + num(fatura.vlrdesp) -
      num(fatura.desconto ?? fatura.vlrdesc);
    return calc > 0 ? calc : num(fatura.totalnf);
  })();

  // ---- FATURA / DUPLICATA ----
  // dupTexto vem pré-montado na emissão (parcelas reais conforme a forma de
  // pagamento: Boleto/Carteira → "Parc N. Venc DD/MM/AAAA ..."; PIX/Cartão/
  // Dinheiro → nome da forma; senão A VISTA). Fallback: PRAZO/A VISTA.
  const prazo = getValue(fatura.prazo ?? fatura.cond_pagto ?? fatura.prazopag);
  const dupTexto =
    getValue((fatura as Any).dupTexto) ||
    (prazo ? `PRAZO: ${prazo}` : 'A VISTA');
  // Fonte adaptativa: encolhe conforme o comprimento (ex.: 10 parcelas) p/ caber.
  const dupFontPx =
    dupTexto.length > 150 ? 5 : dupTexto.length > 95 ? 6 : dupTexto.length > 55 ? 7 : 8;

  // ---- Linhas de produto ----
  const linhas = itens
    .map((p) => {
      const descricao = getValue(p.descr || p.dbprod?.descr || p.descricao || `PRODUTO ${p.codprod}`);
      const ref = getValue(p.ref || p.referencia || p.dbprod?.ref);
      const cod = (() => {
        const raw = String(p.codprod || '');
        return /^\d+$/.test(raw) ? raw.padStart(9, '0') : raw || 'SEM_CODIGO';
      })();
      const cst = `${getValue(p.origem ?? p.origemcom ?? '0')}${getValue(p.cst ?? p.csticms ?? '00')}`;
      const cfop = getValue(p.cfop || fatura.cfop2 || '5405');
      const un = unidadeDanfe(p.unimed || p.dbprod?.unimed);
      const vtot = totalItem(p);
      const aliqIbs = num(p.aliquota_ibs ?? p.aliq_ibs ?? 0.1);
      const aliqCbs = num(p.aliquota_cbs ?? p.aliq_cbs ?? 0.9);
      const aliqIcms = num(p.aliquota_icms ?? p.aliq_icms);
      const aliqIpi = num(p.aliquota_ipi ?? p.aliq_ipi);
      const descCell = ref
        ? `<b>${esc(ref)}</b><br>${esc(descricao)}`
        : esc(descricao);
      return (
        `<tr>` +
        `<td class="l">${esc(cod)}</td>` +
        `<td class="l">${descCell}</td>` +
        `<td class="c">${esc(getValue(p.ncm, 'N/A'))}</td>` +
        `<td class="c">${esc(cst)}</td>` +
        `<td class="c">${esc(cfop)}</td>` +
        `<td class="c">${esc(un)}</td>` +
        `<td class="r">${formatValue(p.qtd)}</td>` +
        `<td class="r">${formatValue(p.prunit)}</td>` +
        `<td class="r">${formatValue(vtot)}</td>` +
        `<td class="r">${formatValue(p.baseicms)}</td>` +
        `<td class="r">${formatValue(p.totalicms)}</td>` +
        `<td class="r">${formatValue(p.totalipi)}</td>` +
        `<td class="r">${formatPercent(aliqIcms)}</td>` +
        `<td class="r">${formatPercent(aliqIpi)}</td>` +
        `<td class="r">${formatPercent(aliqIbs)}</td>` +
        `<td class="r">${formatPercent(aliqCbs)}</td>` +
        `<td class="r">${formatValue((aliqIbs / 100) * vtot)}</td>` +
        `<td class="r">${formatValue((aliqCbs / 100) * vtot)}</td>` +
        `</tr>`
      );
    })
    .join('');

  // ---- Inf. complementares ----
  const crt = getValue(dadosEmpresa.crt).trim();
  const regimeTxt =
    crt === '3'
      ? ''
      : 'DOCUMENTO EMITIDO POR ME OU EPP OPTANTE PELO SIMPLES NACIONAL. NÃO GERA DIREITO A CRÉDITO FISCAL DE ICMS, ISS E IPI.<br>';
  const obsIBSCBS =
    `VALORES REFERENTES AO IBS (${formatPercent(aliqIBSExib)}%) E CBS (${formatPercent(aliqCBSExib)}%) CALCULADOS PARA FINS DE ` +
    `TRANSIÇÃO E APRENDIZADO, CONFORME LEI COMPLEMENTAR Nº 214/2025. ESTES VALORES NÃO COMPÕEM O TOTAL DA OPERAÇÃO NESTE ` +
    `PERÍODO. VALOR IBS: R$ ${formatValue(totalIBS)} | VALOR CBS: R$ ${formatValue(totalCBS)}`;
  const infComplement =
    `Venda: ${esc(getValue(venda.nrovenda))} | Vendedor: ${esc(getValue(fatura.nomevendedor))} | Obs: ${esc(getValue(venda.obs))}<br>` +
    regimeTxt +
    obsIBSCBS;

  const barcode = opts.barcodeSvg
    ? opts.barcodeSvg
    : `<svg id="barcode"></svg>`;

  // Nome do destinatário — em homologação, a SEFAZ exige o marcador padrão
  const nomeDest = opts.homologacao ? HOMOLOG_NOME : getValue(fatura.nomefant);

  // Marca d'água: cancelada → "CANCELADA" (mantendo os dados originais da nota);
  // homologação → "SEM VALOR FISCAL"; sem protocolo (preview) → "SEM VALIDADE".
  const marcaDagua =
    opts.marcaDagua ??
    (opts.cancelada
      ? 'CANCELADA'
      : opts.homologacao
        ? 'SEM VALOR FISCAL'
        : protocolo === 'SEM VALIDADE' || !protocolo
          ? 'SEM VALIDADE'
          : '');
  const marcaHtml = marcaDagua ? `<div class="marca"><span>${esc(marcaDagua)}</span></div>` : '';

  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>DANFE ${esc(numeroNota)}</title>
<style>
  @page { size: A4 landscape; margin: 4mm; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { font-family: Arial, Helvetica, sans-serif; color: #000; font-size: 6.2pt; background:#fff; }
  .danfe { width: 289mm; min-height: 200mm; border: 0.6mm solid #000; display: flex; margin: 0 auto; position: relative; }
  .marca { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; pointer-events: none; z-index: 50; overflow: hidden; }
  .marca span { font-size: 64pt; font-weight: 700; color: rgba(90,90,90,0.16); transform: rotate(-32deg); white-space: nowrap; letter-spacing: 6pt; }
  .canhoto { width: 9mm; border-right: 0.4mm solid #000; display: flex; flex-direction: column; }
  .canhoto .cel { border-bottom: 0.4mm solid #000; position: relative; }
  .canhoto .cel:last-child { border-bottom: none; }
  .canhoto .cel span { position: absolute; inset: 0; writing-mode: vertical-rl; transform: rotate(180deg); font-size: 5pt; line-height: 1.1; padding: 1mm 0.5mm; }
  .canhoto .cel.recibo { flex: 3.2; } .canhoto .cel.data { flex: 1.1; } .canhoto .cel.assin { flex: 2.6; }
  .nfnum { width: 8mm; border-right: 0.4mm solid #000; position: relative; }
  .nfnum .rot { position: absolute; inset: 0; writing-mode: vertical-rl; transform: rotate(180deg); display: flex; align-items: center; justify-content: center; gap: 3mm; font-weight: 700; text-align: center; }
  .nfnum .rot .lab { font-size: 6.5pt; } .nfnum .rot .val { font-size: 10pt; letter-spacing: 0.3pt; }
  .corpo { flex: 1; display: flex; flex-direction: column; }
  .sec { display: flex; border-top: 0.4mm solid #000; } .sec:first-child { border-top: none; }
  .sec .rotlbl { width: 4mm; border-right: 0.4mm solid #000; position: relative; flex: none; }
  .sec .rotlbl span { position: absolute; inset: 0; writing-mode: vertical-rl; transform: rotate(180deg); display: flex; align-items: center; justify-content: center; font-size: 5pt; font-weight: 700; text-align: center; letter-spacing: 0.2pt; }
  .sec .body { flex: 1; }
  .row { display: flex; }
  .row > .cell { border-left: 0.3mm solid #000; padding: 0.4mm 1mm 1mm; min-height: 6.6mm; position: relative; }
  .row > .cell:first-child { border-left: none; }
  .row + .row { border-top: 0.3mm solid #000; }
  .k { font-size: 4.6pt; line-height: 1; white-space: nowrap; }
  .v { font-size: 7pt; font-weight: 700; line-height: 1.1; margin-top: 0.4mm; } .v.big { font-size: 9pt; }
  .r { text-align: right; } .c { text-align: center; } .grow { flex: 1; }
  .header { display: flex; align-items: stretch; }
  .header .emit { flex: 3.0; display: flex; gap: 2mm; padding: 1.5mm; align-items: center; }
  .header .emit img { height: 13mm; }
  .header .emit .dados { font-size: 6.5pt; line-height: 1.25; }
  .header .emit .dados .nome { font-weight: 700; font-size: 8pt; } .header .emit .dados .ttl { font-weight: 700; font-size: 7pt; }
  .header .danfe-box { flex: 1.0; border-left: 0.4mm solid #000; padding: 1mm; text-align: center; display: flex; flex-direction: column; }
  .header .danfe-box .t1 { font-weight: 700; font-size: 11pt; } .header .danfe-box .t2 { font-size: 5.4pt; line-height: 1.05; }
  .header .danfe-box .es { display: flex; justify-content: space-between; align-items: center; margin-top: 1mm; font-size: 6pt; text-align: left; }
  .header .danfe-box .es .box1 { border: 0.4mm solid #000; width: 6mm; height: 6mm; font-size: 10pt; font-weight: 700; display: flex; align-items: center; justify-content: center; }
  .header .danfe-box .nsf { display: flex; justify-content: space-between; margin-top: 1mm; font-size: 6pt; } .header .danfe-box .nsf b { font-size: 8pt; }
  .header .chave { flex: 1.9; border-left: 0.4mm solid #000; padding: 1mm; display: flex; flex-direction: column; gap: 0.8mm; }
  .barwrap { text-align: center; } .barwrap svg { height: 15mm; width: 100%; }
  .header .chave .lin { border-top: 0.3mm solid #000; padding-top: 0.6mm; } .header .chave .lin .k { font-size: 4.6pt; }
  .header .chave .chv { font-weight: 700; font-size: 6.6pt; text-align: center; letter-spacing: 0.2pt; }
  .prod { flex: 1; display: flex; flex-direction: column; }
  table.itens { width: 100%; border-collapse: collapse; table-layout: fixed; }
  table.itens th, table.itens td { border: 0.3mm solid #000; font-size: 5.6pt; padding: 0.3mm 0.6mm; overflow: hidden; }
  table.itens thead th { font-weight: 700; text-align: center; font-size: 5pt; line-height: 1.05; }
  table.itens td { height: 3.6mm; vertical-align: top; }
  table.itens td.l { text-align: left; } table.itens td.r { text-align: right; } table.itens td.c { text-align: center; }
  .prod .fill { flex: 1; border: 0.3mm solid #000; border-top: none; }
  .prod .fill .cols { display: flex; height: 100%; }
  .prod .fill .cols span { border-right: 0.3mm solid #000; } .prod .fill .cols span:last-child { border-right: none; }
  col.c-cod { width: 17mm; } col.c-ncm { width: 12mm; } col.c-cst { width: 6mm; } col.c-cfop { width: 7mm; }
  col.c-un { width: 6mm; } col.c-qtd { width: 8mm; } col.c-vu { width: 12mm; } col.c-vt { width: 13mm; }
  col.c-bic { width: 11mm; } col.c-vic { width: 11mm; } col.c-vipi { width: 9mm; } col.c-aic { width: 8mm; } col.c-aipi { width: 8mm; }
  col.c-pibs { width: 7mm; } col.c-pcbs { width: 7mm; } col.c-vibs { width: 8mm; } col.c-vcbs { width: 8mm; }
  .foot .compl { display: flex; }
  .foot .compl .ic { flex: 0.62; border-right: 0.4mm solid #000; padding: 1mm; min-height: 16mm; }
  .foot .compl .rf { flex: 0.38; padding: 1mm; }
  .foot .compl .k { font-size: 5pt; font-weight: 700; } .foot .compl .msg { font-size: 5.4pt; line-height: 1.25; margin-top: 0.6mm; }
</style></head><body>
<div class="danfe">
  ${marcaHtml}
  <div class="canhoto">
    <div class="cel recibo"><span>RECEBEMOS DE ${esc(emitNome)} OS PRODUTOS CONSTANTES NA NOTA FISCAL NOTIFICADA AO LADO.</span></div>
    <div class="cel data"><span>DATA DE RECEBIMENTO</span></div>
    <div class="cel assin"><span>IDENTIFICAÇÃO E ASSINATURA DO RECEBEDOR</span></div>
  </div>
  <div class="nfnum"><div class="rot"><span class="lab">NOTA FISCAL Nº</span><span class="val">${esc(numeroNota)}</span></div></div>
  <div class="corpo">
    <div class="header">
      <div class="emit">
        <img src="${esc(logoSrc)}" alt="Logo">
        <div class="dados">
          <div class="ttl">Identificação do Emitente</div>
          <div class="nome">${esc(emitNome)}</div>
          ${esc(emitEnd)}<br>${esc(emitCep)}<br>${esc(emitFone)}
        </div>
      </div>
      <div class="danfe-box">
        <div class="t1">DANFE</div>
        <div class="t2">DOCUMENTO AUXILIAR DE<br>NOTA FISCAL ELETRÔNICA</div>
        <div class="es"><div>0 - ENTRADA<br>1 - SAÍDA</div><div class="box1">${opts.entrada ? '0' : '1'}</div></div>
        <div class="nsf"><span>Nº <b>${esc(numeroNota)}</b></span></div>
        <div class="nsf"><span>SÉRIE <b>${esc(serie)}</b></span><span>FOLHA <b>1/1</b></span></div>
      </div>
      <div class="chave">
        <div class="barwrap">${barcode}</div>
        <div class="lin"><div class="k">CHAVE DE ACESSO</div><div class="chv">${esc(chaveEmGrupos(chave))}</div></div>
        <div class="lin"><div class="k">Consulta de autenticidade no portal nacional da NF-e www.nfe.fazenda.gov.br/portal ou no Site da Sefaz Autorizadora</div></div>
        <div class="lin"><div class="k">PROTOCOLO DE AUTORIZAÇÃO DE USO</div><div class="v">${esc(protocolo)}${dadosNFe.dataEmissao ? ' ' + dataEmissao : ''}</div></div>
      </div>
    </div>
    <div class="sec">
      <div class="rotlbl"><span>VALOR&nbsp;&nbsp;${formatValue(valorTotalNota)}</span></div>
      <div class="body">
        <div class="row">
          <div class="cell grow"><div class="k">NATUREZA DA OPERAÇÃO</div><div class="v">${nbsp(getValue(fatura.natureza))}</div></div>
          <div class="cell" style="flex:0.6"><div class="k">DADOS DA NF-e</div><div class="v">&nbsp;</div></div>
        </div>
        <div class="row">
          <div class="cell grow"><div class="k">INSCRIÇÃO ESTADUAL</div><div class="v">${nbsp(emitIE)}</div></div>
          <div class="cell grow"><div class="k">INSC. EST. DA SUBST. TRIBUTÁRIO</div><div class="v">&nbsp;</div></div>
          <div class="cell grow"><div class="k">CNPJ</div><div class="v">${nbsp(emitCnpj)}</div></div>
        </div>
      </div>
    </div>
    <div class="sec">
      <div class="rotlbl"><span>DESTINATÁRIO</span></div>
      <div class="body">
        <div class="row">
          <div class="cell grow"><div class="k">NOME/RAZÃO SOCIAL</div><div class="v">${nbsp(nomeDest)}</div></div>
          <div class="cell" style="flex:0.5"><div class="k">CPF/CNPJ</div><div class="v">${nbsp(getValue(fatura.cpfcgc))}</div></div>
          <div class="cell" style="flex:0.4"><div class="k">DATA DA EMISSÃO</div><div class="v r">${esc(dataEmissao)}</div></div>
        </div>
        <div class="row">
          <div class="cell grow"><div class="k">ENDEREÇO</div><div class="v">${nbsp(getValue(fatura.ender) + (fatura.numero ? ', ' + getValue(fatura.numero) : ''))}</div></div>
          <div class="cell" style="flex:0.5"><div class="k">BAIRRO</div><div class="v">${nbsp(getValue(fatura.bairro))}</div></div>
          <div class="cell" style="flex:0.25"><div class="k">CEP</div><div class="v">${nbsp(getValue(fatura.cep))}</div></div>
          <div class="cell" style="flex:0.3"><div class="k">DATA DE SAÍDA/ENTRADA</div><div class="v">&nbsp;</div></div>
        </div>
        <div class="row">
          <div class="cell" style="flex:0.5"><div class="k">MUNICÍPIO</div><div class="v">${nbsp(getValue(fatura.cidade))}</div></div>
          <div class="cell" style="flex:0.3"><div class="k">FONE</div><div class="v">${nbsp(getValue(fatura.fone))}</div></div>
          <div class="cell" style="flex:0.12"><div class="k">UF</div><div class="v c">${nbsp(getValue(fatura.uf))}</div></div>
          <div class="cell" style="flex:0.4"><div class="k">INSCRIÇÃO ESTADUAL</div><div class="v">${nbsp(getValue(fatura.iest))}</div></div>
          <div class="cell" style="flex:0.3"><div class="k">HORA DE SAÍDA</div><div class="v">&nbsp;</div></div>
        </div>
      </div>
    </div>
    <div class="sec">
      <div class="rotlbl"><span>DUP</span></div>
      <div class="body"><div class="row"><div class="cell grow"><div class="k">FATURA / DUPLICATA</div><div class="v" style="font-size:${dupFontPx}px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(dupTexto)}</div></div></div></div>
    </div>
    <div class="sec">
      <div class="rotlbl"><span>IMPOSTO</span></div>
      <div class="body">
        <div class="row">
          <div class="cell grow"><div class="k">BASE DE CÁLCULO DE ICMS</div><div class="v r">${formatValue(fatura.baseicms)}</div></div>
          <div class="cell grow"><div class="k">VALOR DO ICMS</div><div class="v r">${formatValue(fatura.valor_icms)}</div></div>
          <div class="cell grow"><div class="k">BASE DE CÁLCULO DO ICMS SUBSTITUIÇÃO</div><div class="v r">${formatValue(fatura.baseicms_subst)}</div></div>
          <div class="cell grow"><div class="k">VALOR DO ICMS SUBSTITUIÇÃO</div><div class="v r">${formatValue(fatura.valor_icms_st)}</div></div>
          <div class="cell grow"><div class="k">VALOR TOTAL DOS PRODUTOS</div><div class="v r">${formatValue(fatura.totalprod)}</div></div>
        </div>
        <div class="row">
          <div class="cell grow"><div class="k">ALÍQUOTA IBS (%)</div><div class="v r">${formatPercent(aliqIBSExib)}</div></div>
          <div class="cell grow"><div class="k">VALOR IBS</div><div class="v r">${formatValue(totalIBS)}</div></div>
          <div class="cell grow"><div class="k">ALÍQUOTA CBS (%)</div><div class="v r">${formatPercent(aliqCBSExib)}</div></div>
          <div class="cell grow"><div class="k">VALOR CBS</div><div class="v r">${formatValue(totalCBS)}</div></div>
          <div class="cell grow"><div class="k">IBS ESTADUAL</div><div class="v r">${formatValue(totalIBS)}</div></div>
          <div class="cell grow"><div class="k">IBS MUNICIPAL</div><div class="v r">0,00</div></div>
        </div>
        <div class="row">
          <div class="cell grow"><div class="k">VALOR DO FRETE</div><div class="v r">${formatValue(fatura.vlrfrete)}</div></div>
          <div class="cell grow"><div class="k">VALOR DO SEGURO</div><div class="v r">${formatValue(fatura.vlrseg)}</div></div>
          <div class="cell grow"><div class="k">DESCONTO</div><div class="v r">${formatValue(fatura.desconto ?? fatura.vlrdesc)}</div></div>
          <div class="cell grow"><div class="k">OUTRAS DESPESAS ACESSORIAS</div><div class="v r">${formatValue(fatura.vlrdesp)}</div></div>
          <div class="cell grow"><div class="k">VALOR DO IPI</div><div class="v r">${formatValue(fatura.valor_ipi)}</div></div>
          <div class="cell grow" style="background:#eee"><div class="k">VALOR DA NOTA</div><div class="v r big">${formatValue(valorTotalNota)}</div></div>
        </div>
      </div>
    </div>
    <div class="sec">
      <div class="rotlbl"><span>TRANSPORTE</span></div>
      <div class="body">
        <div class="row">
          <div class="cell grow"><div class="k">RAZÃO SOCIAL</div><div class="v">${nbsp(getValue(venda.transp))}</div></div>
          <div class="cell" style="flex:0.5"><div class="k">FRETE POR CONTA</div><div class="v">${(() => {
            // Fiel ao Delphi: dbfatura.destfrete é BASE 1; modFrete NF-e = destfrete − 1.
            const df = Number(fatura.destfrete);
            const mf = Number.isFinite(df) && df > 0 ? df - 1 : 0; // default 0 = Remetente/CIF
            const desc = ({ 0: 'Remetente (CIF)', 1: 'Destinatário (FOB)', 2: 'Terceiros', 3: 'Próprio (Rem.)', 4: 'Próprio (Dest.)', 9: 'Sem ocorrência' })[mf] || 'Sem ocorrência';
            return `${mf} - ${desc}`;
          })()}</div></div>
          <div class="cell" style="flex:0.3"><div class="k">CÓDIGO ANTT.</div><div class="v">&nbsp;</div></div>
          <div class="cell" style="flex:0.35"><div class="k">PLACA DO VEÍCULO</div><div class="v">&nbsp;</div></div>
          <div class="cell" style="flex:0.12"><div class="k">UF</div><div class="v c">&nbsp;</div></div>
          <div class="cell" style="flex:0.4"><div class="k">CNPJ/CPF</div><div class="v">&nbsp;</div></div>
        </div>
        <div class="row">
          <div class="cell grow"><div class="k">ENDEREÇO</div><div class="v">&nbsp;</div></div>
          <div class="cell" style="flex:0.6"><div class="k">MUNICÍPIO</div><div class="v">&nbsp;</div></div>
          <div class="cell" style="flex:0.5"><div class="k">INSCRIÇÃO ESTADUAL</div><div class="v">&nbsp;</div></div>
        </div>
        <div class="row">
          <div class="cell grow"><div class="k">QUANTIDADE</div><div class="v">&nbsp;</div></div>
          <div class="cell grow"><div class="k">ESPÉCIE</div><div class="v">&nbsp;</div></div>
          <div class="cell grow"><div class="k">MARCA</div><div class="v">&nbsp;</div></div>
          <div class="cell grow"><div class="k">NUMERAÇÃO</div><div class="v">&nbsp;</div></div>
          <div class="cell grow"><div class="k">PESO BRUTO</div><div class="v">&nbsp;</div></div>
          <div class="cell grow"><div class="k">PESO LÍQUIDO</div><div class="v">&nbsp;</div></div>
        </div>
      </div>
    </div>
    <div class="sec" style="flex:1">
      <div class="rotlbl"><span>DADOS DOS PRODUTOS/SERVIÇOS</span></div>
      <div class="body prod">
        <table class="itens">
          <colgroup><col class="c-cod"><col class="c-desc"><col class="c-ncm"><col class="c-cst"><col class="c-cfop"><col class="c-un"><col class="c-qtd"><col class="c-vu"><col class="c-vt"><col class="c-bic"><col class="c-vic"><col class="c-vipi"><col class="c-aic"><col class="c-aipi"><col class="c-pibs"><col class="c-pcbs"><col class="c-vibs"><col class="c-vcbs"></colgroup>
          <thead><tr><th>CÓD. PRODUTO</th><th>DESCRIÇÃO DOS PRODUTOS / SERVIÇOS</th><th>NCM</th><th>CST</th><th>CFOP</th><th>UND</th><th>QTD</th><th>V. UNITÁRIO</th><th>V. TOTAL</th><th>BS. ICMS</th><th>V. ICMS</th><th>V. IPI</th><th>ALIQ. ICMS</th><th>ALIQ. IPI</th><th>%IBS</th><th>%CBS</th><th>V.IBS</th><th>V.CBS</th></tr></thead>
          <tbody>${linhas}</tbody>
        </table>
        <div class="fill"><div class="cols">
          <span style="width:17mm"></span><span style="flex:1"></span><span style="width:12mm"></span><span style="width:6mm"></span><span style="width:7mm"></span><span style="width:6mm"></span><span style="width:8mm"></span><span style="width:12mm"></span><span style="width:13mm"></span><span style="width:11mm"></span><span style="width:11mm"></span><span style="width:9mm"></span><span style="width:8mm"></span><span style="width:8mm"></span><span style="width:7mm"></span><span style="width:7mm"></span><span style="width:8mm"></span><span style="width:8mm"></span>
        </div></div>
      </div>
    </div>
    <div class="sec">
      <div class="rotlbl"><span>&nbsp;</span></div>
      <div class="body">
        <div class="row">
          <div class="cell grow"><div class="k">INSCRIÇÃO ESTADUAL</div><div class="v">&nbsp;</div></div>
          <div class="cell grow"><div class="k">VALOR TOTAL DOS PRODUTOS</div><div class="v r">${formatValue(fatura.totalprod)}</div></div>
          <div class="cell grow"><div class="k">BASE DE CÁLCULO DO ISSQN</div><div class="v r">0,00</div></div>
          <div class="cell grow"><div class="k">VALOR DO ISSQN</div><div class="v r">0,00</div></div>
          <div class="cell grow"><div class="k">QUANTIDADE DE ITENS</div><div class="v r">${itens.length}</div></div>
        </div>
      </div>
    </div>
    <div class="sec foot">
      <div class="rotlbl"><span>INF. ADICIONAIS</span></div>
      <div class="body">
        <div class="compl">
          <div class="ic"><div class="k">INFORMAÇÕES COMPLEMENTARES</div><div class="msg">${infComplement}</div></div>
          <div class="rf"><div class="k">RESERVADO AO FISCO</div></div>
        </div>
      </div>
    </div>
  </div>
</div>
${
    opts.barcodeSvg
      ? ''
      : opts.jsBarcodeSrc && chaveNum
        ? `<script>${opts.jsBarcodeSrc}</script><script>try{JsBarcode('#barcode',${JSON.stringify(chaveNum)},{format:'CODE128C',displayValue:false,margin:10,height:40,width:1.4});}catch(e){}</script>`
        : `<script>window.__CHAVE__=${JSON.stringify(chaveNum)};</script>`
  }
</body></html>`;
}
