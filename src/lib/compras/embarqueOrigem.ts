// src/lib/compras/embarqueOrigem.ts
//
// Embarque no lado da ORIGEM (Delphi: Operação de compra › Embarque, TFrmEmbarque; o .pas não
// está no repositório: regras tiradas do .dfm, das mensagens do .dcu e do package EMBARQUE —
// NAVEGA_FILIAL, NAV_EMBARQUES, NAV_EMBARQUE_FATURA, CONSULTAR_FATURA, CONSULTAR_NFE,
// VALIDA_FATURA_CODUNICO, CONSULTA_EMB_EXISTENTE, CADASTRAR_EMBARQUE, EXCLUIR_FATURA_EMBARQUE,
// EXCLUIR_EMBARQUE, VALIDA_DBPROD_CODUNICO, INC_EMBARQUE_TRANSP, GET_FATURAS_EMBARQUE,
// GET_ITENS_EMBARQUE, CONS_RELATORIO_EMBARQUE, CONSULTAR_EMBARQUE(_2)).
//
// Fluxo: escolher a filial de destino → juntar NFs de transferência (por período ou pela chave)
// num embarque → Enviar: dados de transporte + e-mails → gera o XML <EMBARQUE> (mesmo formato do
// serviço do Delphi, lido pela Entrada por XML de Embarque do destino, Delphi ou web) e o PDF.
//
// Diferenças do Delphi:
//  - numeração do web a partir de 100000: Delphi e web podem rodar juntos sem repetir o número
//    (o destino recusa embarque com o mesmo número e a mesma origem);
//  - faturas emitidas pelo web têm tipofat vazio: valem como NF (no Delphi só '1' NF e '3' FAG);
//  - só embarca nota com NF-e autorizada (o XML do Delphi já descartava nota sem NF-e);
//  - preço de transferência = preço da NF: a dbprodfat_transferencia não existe no web
//    (no Oracle, 65 de 39.500 itens embarcados desde 2025 tinham preço bruto diferente).

import { EmbarqueErro } from './embarque';

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number | null }> };

export const CODEMB_WEB_INICIAL = 100000;
const digitos = (s: any) => String(s ?? '').replace(/\D/g, '');

/** Fatura que vale como nota fiscal/FAG para embarque. */
const COND_TIPO = `(f.tipofat IN ('1','3') OR f.tipofat IS NULL)`;
const NFE_AUTORIZADA = `(SELECT n.chave FROM dbfat_nfe n WHERE n.codfat = f.codfat AND n.status = '100' ORDER BY n.data DESC NULLS LAST LIMIT 1)`;

/** NAVEGA_FILIAL: filiais Melo cadastradas como cliente, exceto a própria empresa. */
export async function listarFiliaisDestino(client: Db) {
  const r = await client.query(
    `SELECT c.codcli, u.unm_id AS id, u.unm_nome AS nome, u.unm_sigla AS sigla, u.unm_cnpj AS cnpj, u.unm_ativo AS ativo
       FROM cad_unidade_melo u
       JOIN dbclien_filial c ON regexp_replace(c.cpfcgc, '\\D', '', 'g') = u.unm_cnpj
      WHERE u.unm_cnpj NOT IN (SELECT regexp_replace(cgc, '\\D', '', 'g') FROM dadosempresa)
      ORDER BY (u.unm_ativo = 'S') DESC, u.unm_id::int`,
  );
  return r.rows;
}

/** NAV_EMBARQUES: embarques (por destino e período) com a situação do envio. */
export async function listarEmbarquesOrigem(client: Db, f: { codcli?: string; dtIni?: string; dtFim?: string; limite?: number }) {
  const conds: string[] = [];
  const params: any[] = [];
  if (f.codcli) { params.push(f.codcli); conds.push(`e.codcli = $${params.length}`); }
  if (f.dtIni) { params.push(f.dtIni); conds.push(`e.data >= $${params.length}::date`); }
  if (f.dtFim) { params.push(f.dtFim); conds.push(`e.data < $${params.length}::date + 1`); }
  params.push(Math.min(Number(f.limite) || 300, 1000));
  const r = await client.query(
    `SELECT e.codemb, MIN(e.data) AS data, e.codcli, MAX(COALESCE(u.unm_sigla, substr(c.nome, 6))) AS melo,
            COUNT(*)::int AS faturas,
            (SELECT t.situacao FROM dbembarque_transp t WHERE t.codemb = e.codemb ORDER BY t.nro DESC LIMIT 1) AS situacao,
            (SELECT COUNT(*)::int FROM dbembarque_transp t WHERE t.codemb = e.codemb) AS envios
       FROM dbembarque e
       LEFT JOIN dbclien_filial c ON c.codcli = e.codcli
       LEFT JOIN cad_unidade_melo u ON u.unm_cnpj = regexp_replace(c.cpfcgc, '\\D', '', 'g')
      ${conds.length ? 'WHERE ' + conds.join(' AND ') : ''}
      GROUP BY e.codemb, e.codcli
      ORDER BY e.codemb DESC
      LIMIT $${params.length}`,
    params,
  );
  return r.rows;
}

const SELECT_FATURA = `
  SELECT f.codfat, CASE WHEN f.tipofat = '3' THEN f.codfat ELSE f.nroform END AS nroform, f.data, f.serie,
         v.nome AS vendedor, t.nome AS transp, CASE WHEN f.tipofat = '3' THEN 'FAG' ELSE 'NF' END AS tipo,
         f.totalnf, ${NFE_AUTORIZADA} AS chave
    FROM dbfatura f
    LEFT JOIN dbvend v ON v.codvend = f.codvend
    LEFT JOIN dbtransp t ON t.codtransp = f.codtransp`;

/** NAV_EMBARQUE_FATURA */
export async function faturasDoEmbarque(client: Db, codemb: number) {
  // Parte de dbembarque: faturas do Delphi posteriores à migração não estão em dbfatura e
  // aparecem só com o código.
  return (await client.query(
    `SELECT e.codfat, COALESCE(CASE WHEN f.tipofat = '3' THEN f.codfat ELSE f.nroform END, e.codfat) AS nroform,
            COALESCE(f.data, e.data) AS data, f.serie, v.nome AS vendedor, t.nome AS transp,
            CASE WHEN f.codfat IS NULL THEN 'SEM CADASTRO' WHEN f.tipofat = '3' THEN 'FAG' ELSE 'NF' END AS tipo,
            f.totalnf, ${NFE_AUTORIZADA.replace(/f\.codfat/g, 'e.codfat')} AS chave
       FROM dbembarque e
       LEFT JOIN dbfatura f ON f.codfat = e.codfat
       LEFT JOIN dbvend v ON v.codvend = f.codvend
       LEFT JOIN dbtransp t ON t.codtransp = f.codtransp
      WHERE e.codemb = $1
      ORDER BY 2`,
    [codemb],
  )).rows;
}

/** CONSULTAR_FATURA: NFs do destino no período, não canceladas e ainda não embarcadas. */
export async function faturasDisponiveis(client: Db, codcli: string, dtIni: string, dtFim: string) {
  return (await client.query(
    `${SELECT_FATURA}
      WHERE f.codcli = $1 AND COALESCE(f.cancel, 'N') = 'N' AND ${COND_TIPO}
        AND f.data >= $2::date AND f.data < $3::date + 1
        AND NOT EXISTS (SELECT 1 FROM dbembarque e WHERE e.codfat = f.codfat)
      ORDER BY f.nroform`,
    [codcli, dtIni, dtFim],
  )).rows;
}

/** CONSULTAR_NFE: localizar a NF pela chave (Delphi: "Embarcar NF por código de barras"). */
export async function faturaPorChave(client: Db, codcli: string, chave: string) {
  const r = (await client.query(
    `${SELECT_FATURA}
      WHERE COALESCE(f.cancel, 'N') = 'N' AND ${COND_TIPO}
        AND EXISTS (SELECT 1 FROM dbfat_nfe n WHERE n.codfat = f.codfat AND n.chave = $1)`,
    [digitos(chave)],
  )).rows[0];
  if (!r) throw new EmbarqueErro('Fatura não encontrada. Certifique-se de que se trata de uma NF para uma unidade Melo.', 404);
  const cli = (await client.query(`SELECT codcli FROM dbfatura WHERE codfat = $1`, [r.codfat])).rows[0];
  if (cli?.codcli !== codcli) throw new EmbarqueErro('Esta NF é de outro destinatário, não da filial selecionada.');
  return r;
}

/** VALIDA_FATURA_CODUNICO: referências da nota sem código único. */
async function refsSemCodunico(client: Db, codfat: string): Promise<string[]> {
  return (await client.query(
    `SELECT DISTINCT p.ref FROM dbprodfat pf JOIN dbprod p ON p.codprod = pf.codprod
      WHERE pf.codfat = $1 AND p.codunico IS NULL ORDER BY p.ref`,
    [codfat],
  )).rows.map((r) => r.ref || '(sem referência)');
}

/**
 * Embarcar (CADASTRAR_EMBARQUE): inclui as notas num embarque novo (codemb vazio) ou existente.
 * Notas recusadas (sem NF-e autorizada, produto sem código único, já em outro embarque) não
 * entram e voltam com o motivo. Se nenhuma entrar, nada é gravado.
 */
export async function embarcarFaturas(
  client: Db,
  p: { codcli: string; codemb?: number | null; codfats: string[]; confirmarEnviado?: boolean },
) {
  if (!p.codcli) throw new EmbarqueErro('Selecione a unidade Melo de destino.');
  const codfats = [...new Set((p.codfats || []).map(String))];
  if (!codfats.length) throw new EmbarqueErro('É necessário selecionar no mínimo uma fatura para embarcar!');
  const filial = (await client.query(`SELECT 1 FROM dbclien_filial WHERE codcli = $1`, [p.codcli])).rows[0];
  if (!filial) throw new EmbarqueErro('O destino selecionado não é uma unidade Melo.');

  await client.query(`SELECT pg_advisory_xact_lock(hashtext('dbembarque'))`);
  let codemb = Number(p.codemb) || 0;
  let data: string | null = null;
  if (codemb) {
    const ex = (await client.query(`SELECT codcli, MIN(data)::text AS data FROM dbembarque WHERE codemb = $1 GROUP BY codcli`, [codemb])).rows;
    if (!ex.length) throw new EmbarqueErro(`Embarque ${codemb} não encontrado.`, 404);
    if (ex[0].codcli !== p.codcli) throw new EmbarqueErro('O embarque é de outra unidade Melo.');
    data = ex[0].data;
    await exigirNaoEnviado(client, codemb, p.confirmarEnviado);
  }

  const recusadas: { codfat: string; nroform: string | null; motivo: string }[] = [];
  const aceitas: string[] = [];
  for (const codfat of codfats) {
    const f = (await client.query(
      `SELECT f.codfat, f.nroform, f.codcli, COALESCE(f.cancel, 'N') AS cancel, f.tipofat, ${NFE_AUTORIZADA} AS chave
         FROM dbfatura f WHERE f.codfat = $1`,
      [codfat],
    )).rows[0];
    if (!f) { recusadas.push({ codfat, nroform: null, motivo: 'Fatura não encontrada.' }); continue; }
    const nf = f.nroform;
    if (f.codcli !== p.codcli) { recusadas.push({ codfat, nroform: nf, motivo: 'Fatura de outro destinatário.' }); continue; }
    if (f.cancel !== 'N') { recusadas.push({ codfat, nroform: nf, motivo: 'Fatura cancelada.' }); continue; }
    if (f.tipofat !== '3' && !f.chave) { recusadas.push({ codfat, nroform: nf, motivo: 'NF-e não autorizada.' }); continue; }
    const ja = (await client.query(`SELECT codemb FROM dbembarque WHERE codfat = $1 LIMIT 1`, [codfat])).rows[0];
    if (ja) {
      recusadas.push({ codfat, nroform: nf, motivo: Number(ja.codemb) === codemb ? 'Fatura já presente neste embarque.' : `Fatura já presente no embarque ${ja.codemb}.` });
      continue;
    }
    const refs = await refsSemCodunico(client, codfat);
    if (refs.length) {
      recusadas.push({
        codfat, nroform: nf,
        motivo: `Produto(s) sem código único: ${refs.join(', ')}. A nota não pode ir pelo embarque até que todos os itens estejam regularizados.`,
      });
      continue;
    }
    aceitas.push(codfat);
  }
  if (!aceitas.length) return { codemb: codemb || null, embarcadas: [] as string[], recusadas };

  if (!codemb) {
    codemb = Number((await client.query(
      `SELECT GREATEST(COALESCE(MAX(codemb), 0), $1 - 1) + 1 AS n FROM dbembarque WHERE codemb >= $1`,
      [CODEMB_WEB_INICIAL],
    )).rows[0].n);
  }
  for (const codfat of aceitas) {
    await client.query(
      `INSERT INTO dbembarque (codemb, codcli, codfat, data) VALUES ($1, $2, $3, COALESCE($4::timestamp, CURRENT_DATE))`,
      [codemb, p.codcli, codfat, data],
    );
  }
  return { codemb, embarcadas: aceitas, recusadas };
}

async function exigirNaoEnviado(client: Db, codemb: number, confirmar?: boolean) {
  const env = (await client.query(`SELECT COUNT(*)::int AS n FROM dbembarque_transp WHERE codemb = $1`, [codemb])).rows[0].n;
  if (env && !confirmar) {
    throw new EmbarqueErro('Lote já enviado com este embarque. Confirme para modificá-lo (será preciso enviar de novo).', 409, 'JA_ENVIADO');
  }
}

/** EXCLUIR_FATURA_EMBARQUE: o embarque precisa manter ao menos uma fatura. */
export async function excluirFaturaEmbarque(client: Db, codemb: number, codfats: string[], confirmarEnviado?: boolean) {
  await exigirNaoEnviado(client, codemb, confirmarEnviado);
  const total = (await client.query(`SELECT COUNT(*)::int AS n FROM dbembarque WHERE codemb = $1`, [codemb])).rows[0].n;
  if (!total) throw new EmbarqueErro(`Embarque ${codemb} não encontrado.`, 404);
  const alvo = [...new Set(codfats.map(String))];
  if (alvo.length >= total) throw new EmbarqueErro('Não é possível excluir todas as faturas. Mantenha no mínimo uma fatura (ou exclua o embarque).');
  const r = await client.query(`DELETE FROM dbembarque WHERE codemb = $1 AND codfat = ANY($2::varchar[])`, [codemb, alvo]);
  return r.rowCount ?? 0;
}

/** EXCLUIR_EMBARQUE (e o envio registrado: DEL_EMBARQUETRANSP). */
export async function excluirEmbarqueOrigem(client: Db, codemb: number) {
  const n = (await client.query(`DELETE FROM dbembarque WHERE codemb = $1`, [codemb])).rowCount ?? 0;
  if (!n) throw new EmbarqueErro(`Embarque ${codemb} não encontrado.`, 404);
  await client.query(`DELETE FROM dbembarque_transp WHERE codemb = $1`, [codemb]);
  return n;
}

export interface DadosEnvio {
  codemb: number;
  codtransp: string;
  dtsaida: string; // yyyy-mm-dd
  dtviaja: string;
  previsao?: string;
  lacre?: string;
  conteiner?: string;
  obs?: string;
  emails: string[];
  sender?: string;
}

/**
 * Enviar (INC_EMBARQUE_TRANSP): valida e registra o envio (situação 0 = pendente). O XML/PDF e o
 * e-mail são feitos depois, fora da transação, e a situação vira 3 (enviado) ou 2 (não enviado).
 */
export async function registrarEnvio(client: Db, d: DadosEnvio, codusr: string | null) {
  const itens = (await client.query(`SELECT e.codcli FROM dbembarque e WHERE e.codemb = $1 LIMIT 1`, [d.codemb])).rows[0];
  if (!itens) throw new EmbarqueErro(`Embarque ${d.codemb} não encontrado.`, 404);
  const t = (await client.query(`SELECT codtransp FROM dbtransp WHERE codtransp = $1`, [String(d.codtransp || '').trim()])).rows[0];
  if (!t) throw new EmbarqueErro('INDIQUE UMA TRANSPORTADORA VÁLIDA.');
  if (!d.dtsaida || !d.dtviaja) throw new EmbarqueErro('Informe as datas de saída e de viagem.');
  if (d.dtviaja < d.dtsaida) throw new EmbarqueErro('DATA DE VIAGEM MENOR QUE A DATA DE SAÍDA.');
  const emails = (d.emails || []).map((e) => String(e).trim()).filter(Boolean);
  if (!emails.length) throw new EmbarqueErro('Informe ao menos um endereço de e-mail para envio do embarque.');
  const invalido = emails.find((e) => !/^[^@\s;]+@[^@\s;]+\.[^@\s;]+$/.test(e));
  if (invalido) throw new EmbarqueErro(`E-mail inválido: ${invalido}`);
  if (d.sender && !/^[^@\s;]+@[^@\s;]+\.[^@\s;]+$/.test(d.sender.trim())) throw new EmbarqueErro(`E-mail do remetente inválido: ${d.sender}`);

  // VALIDA_DBPROD_CODUNICO: nenhum item sem identificação.
  const sem = (await client.query(
    `SELECT DISTINCT p.ref FROM dbembarque e JOIN dbprodfat pf ON pf.codfat = e.codfat JOIN dbprod p ON p.codprod = pf.codprod
      WHERE e.codemb = $1 AND p.codunico IS NULL ORDER BY p.ref`,
    [d.codemb],
  )).rows.map((r) => r.ref);
  if (sem.length) {
    const err = new EmbarqueErro('Existem itens sem identificação (código único) neste embarque.', 400, 'ITENS_SEM_CODUNICO');
    (err as any).itens = sem;
    throw err;
  }
  const notas = await faturasDoEmbarque(client, d.codemb);
  const semNfe = notas.filter((n) => n.tipo !== 'FAG' && !n.chave);
  if (semNfe.length) throw new EmbarqueErro(`NF sem NF-e autorizada no embarque: ${semNfe.map((n) => n.nroform).join(', ')}.`);

  const sigla = (await client.query(
    `SELECT COALESCE(u.unm_sigla, substr(c.nome, 6)) AS sigla FROM dbclien_filial c
       LEFT JOIN cad_unidade_melo u ON u.unm_cnpj = regexp_replace(c.cpfcgc, '\\D', '', 'g') WHERE c.codcli = $1`,
    [itens.codcli],
  )).rows[0]?.sigla || 'MELO';
  const agora = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Manaus' }));
  const pad = (n: number, l = 2) => String(n).padStart(l, '0');
  const filename = `EMBARQUE${String(d.codemb).padStart(6, '0')}_${String(sigla).trim()}_${pad(agora.getDate())}${pad(agora.getMonth() + 1)}${agora.getFullYear()}${pad(agora.getHours())}${pad(agora.getMinutes())}${pad(agora.getSeconds())}${pad(agora.getMilliseconds(), 3)}`;

  const nro = Number((await client.query(`SELECT COALESCE(MAX(nro), 0) + 1 AS n FROM dbembarque_transp WHERE codemb = $1`, [d.codemb])).rows[0].n);
  await client.query(
    `INSERT INTO dbembarque_transp (codemb, nro, codtransp, dtsaida, dtviaja, lacre, conteiner, previsao, obs, filename,
                                    sender, email, situacao)
     VALUES ($1,$2,$3,$4::date,$5::date,$6,$7,$8,UPPER($9),$10,$11,$12,0)`,
    [d.codemb, nro, t.codtransp, d.dtsaida, d.dtviaja, (d.lacre || '').substring(0, 50) || null,
     (d.conteiner || '').substring(0, 50) || null, (d.previsao || '').substring(0, 20) || null,
     (d.obs || '').substring(0, 4000) || null, filename, (d.sender || '').substring(0, 100) || null,
     emails.map((e) => e + ';').join('').substring(0, 2000)],
  );
  return { nro, filename, codusr };
}

// ---------------------------------------------------------------------------------------------
// XML <EMBARQUE> — mesmo formato de TDtMd.ExportEmbXML (serviço do Delphi). Números no padrão
// do Delphi em pt-BR (vírgula decimal) e datas dd/mm/yyyy: o destino em Delphi converte o texto
// direto para os parâmetros NUMBER/DATE das procedures.

const esc = (v: any) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const numBr = (v: any) => {
  if (v == null || v === '') return '';
  const n = Number(v);
  if (!Number.isFinite(n)) return '';
  return String(Number(n.toFixed(6))).replace('.', ',');
};
const dataBr = (v: any) => {
  if (!v) return '';
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
};

async function origemEmpresa(client: Db) {
  const r = (await client.query(
    `SELECT nomecontribuinte, regexp_replace(cgc, '\\D', '', 'g') AS cgc, uf, logradouro, numero, bairro, municipio
       FROM dadosempresa
      ORDER BY (regexp_replace(cgc, '\\D', '', 'g') IN (SELECT unm_cnpj FROM cad_unidade_melo)) DESC
      LIMIT 1`,
  )).rows[0];
  if (!r) throw new EmbarqueErro('Dados da empresa não encontrados.');
  return r;
}

export async function dadosEnvio(client: Db, codemb: number, nro?: number) {
  const t = (await client.query(
    `SELECT et.*, tr.nome, regexp_replace(tr.cpfcgc, '\\D', '', 'g') AS cpfcgc
       FROM dbembarque_transp et LEFT JOIN dbtransp tr ON tr.codtransp = et.codtransp
      WHERE et.codemb = $1 ${nro ? 'AND et.nro = $2' : ''} ORDER BY et.nro DESC LIMIT 1`,
    nro ? [codemb, nro] : [codemb],
  )).rows[0];
  if (!t) throw new EmbarqueErro('Este embarque ainda não tem dados de envio.');
  return t;
}

export async function gerarXmlEmbarque(client: Db, codemb: number, nro?: number): Promise<string> {
  const cab = (await client.query(
    `SELECT MIN(e.data) AS data, e.codcli, c.nome, regexp_replace(c.cpfcgc, '\\D', '', 'g') AS cnpj, c.uf
       FROM dbembarque e JOIN dbclien c ON c.codcli = e.codcli WHERE e.codemb = $1 GROUP BY e.codcli, c.nome, c.cpfcgc, c.uf`,
    [codemb],
  )).rows[0];
  if (!cab) throw new EmbarqueErro(`Embarque ${codemb} não encontrado.`, 404);
  const emp = await origemEmpresa(client);
  const t = await dadosEnvio(client, codemb, nro);

  // GET_FATURAS_EMBARQUE: só notas com NF-e (e não canceladas).
  const faturas = (await client.query(
    `SELECT f.codfat, f.nroform, regexp_replace(tr.cpfcgc, '\\D', '', 'g') AS transp, f.data, f.serie, f.icms, f.baseicms,
            f.totalprod, f.totalipi, f.totalnf, ${NFE_AUTORIZADA} AS chave
       FROM dbembarque e JOIN dbfatura f ON f.codfat = e.codfat LEFT JOIN dbtransp tr ON tr.codtransp = f.codtransp
      WHERE e.codemb = $1 AND COALESCE(f.cancel, 'N') = 'N'
      ORDER BY f.codfat`,
    [codemb],
  )).rows.filter((f) => f.chave);
  if (!faturas.length) throw new EmbarqueErro('Não existem faturas ativas (com NF-e) dentro deste embarque.');

  const linhas: string[] = [];
  linhas.push('<?xml version="1.0" encoding="UTF-8"?>');
  linhas.push(`<EMBARQUE CODEMB="${codemb}">`);
  linhas.push(`<DATA>${dataBr(cab.data)}</DATA>`);
  linhas.push(`<ORIGEM><CNPJ>${esc(emp.cgc)}</CNPJ><NOME>${esc(emp.nomecontribuinte)}</NOME><UF>${esc(emp.uf)}</UF></ORIGEM>`);
  linhas.push(`<DESTINO><CNPJ>${esc(cab.cnpj)}</CNPJ><NOME>${esc(cab.nome)}</NOME><UF>${esc(cab.uf)}</UF></DESTINO>`);
  const endereco = `${emp.logradouro || ''} No ${emp.numero || ''} ${emp.bairro || ''} ${emp.municipio || ''} - ${emp.uf || ''}`;
  linhas.push(
    `<TRANSP><CGC>${esc(emp.cgc)}</CGC><ENDERECO>${esc(endereco)}</ENDERECO><NOME>${esc(t.nome)}</NOME>` +
    `<CPFCGC>${esc(t.cpfcgc)}</CPFCGC><DTSAIDA>${dataBr(t.dtsaida)}</DTSAIDA><DTVIAJA>${dataBr(t.dtviaja)}</DTVIAJA>` +
    `<LACRE>${esc(t.lacre)}</LACRE><CONTEINER>${esc(t.conteiner)}</CONTEINER><PREVISAO>${esc(t.previsao)}</PREVISAO></TRANSP>`,
  );
  linhas.push(`<DET COUNT="${faturas.length}">`);
  for (const f of faturas) {
    linhas.push(
      `<FATURA CODFAT="${esc(f.codfat)}"><NROFORM>${esc(f.nroform)}</NROFORM><TRANSP>${esc(f.transp)}</TRANSP>` +
      `<DATA>${dataBr(f.data)}</DATA><SERIE>${esc(f.serie)}</SERIE><ICMS>${numBr(f.icms)}</ICMS><BASEICMS>${numBr(f.baseicms)}</BASEICMS>` +
      `<TOTALPROD>${numBr(f.totalprod)}</TOTALPROD><TOTALIPI>${numBr(f.totalipi)}</TOTALIPI><TOTALNF>${numBr(f.totalnf)}</TOTALNF>` +
      `<CHAVE>${esc(f.chave)}</CHAVE>`,
    );
    // GET_ITENS_EMBARQUE
    const its = (await client.query(
      `SELECT p.codprod, p.ref, m.descr AS marca, p.descr, p.aplic_extendida AS aplic, p.pro_id, p.codunico,
              pf.prunit, pf.prunit AS prunitnf, pf.qtde, pf.icms, pf.ipi, pf.totalipi, pf.baseicms, pf.totalicms, pf.ncm,
              pf.csticms, pf.pis, pf.cofins, COALESCE(pf.desconto, 0) AS desconto, 0 AS icmsdeson,
              COALESCE(pf.totalsubst_trib, 0) AS icmsst, COALESCE(pf.fretebase, 0) AS frete, 0 AS seguro,
              COALESCE(pf.acrescimo, 0) AS outro, 0 AS ii,
              (pf.prunit * pf.qtde) - COALESCE(pf.desconto, 0) + COALESCE(pf.totalsubst_trib, 0) + COALESCE(pf.fretebase, 0)
                + COALESCE(pf.acrescimo, 0) + COALESCE(pf.totalipi, 0) AS custo,
              pf.baseipi, pf.basesubst_trib AS baseicmsst, 0 AS baseii, COALESCE(pf.mva, 0) * 100 AS aliqmva, 0 AS aliqii,
              CASE WHEN substr(pf.csticms, 1, 1) IN ('3','5','8') THEN COALESCE(pf.nfci, p.nfci) END AS nfci
         FROM dbprodfat pf JOIN dbprod p ON p.codprod = pf.codprod LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
        WHERE pf.codfat = $1
        ORDER BY p.ref`,
      [f.codfat],
    )).rows;
    linhas.push(`<ITENS COUNT="${its.length}">`);
    its.forEach((i, k) => {
      const num = ['prunit', 'prunitnf', 'qtde', 'icms', 'ipi', 'totalipi', 'baseicms', 'totalicms', 'pis', 'cofins', 'desconto',
        'icmsdeson', 'icmsst', 'frete', 'seguro', 'outro', 'ii', 'custo', 'baseipi', 'baseicmsst', 'baseii', 'aliqmva', 'aliqii'];
      const attrs: [string, string][] = [
        ['NITEM', String(k + 1)], ['CODPROD', esc(i.codprod)], ['REF', esc(i.ref)], ['MARCA', esc(i.marca)], ['DESCR', esc(i.descr)],
        ['APLIC', esc(i.aplic)], ['PRO_ID', esc(i.pro_id)], ['CODUNICO', esc(i.codunico)],
      ];
      for (const c of num.slice(0, 8)) attrs.push([c.toUpperCase(), numBr(i[c])]);
      attrs.push(['NCM', esc(i.ncm)], ['CSTICMS', esc(i.csticms)]);
      for (const c of num.slice(8)) attrs.push([c.toUpperCase(), numBr(i[c])]);
      attrs.push(['NFCI', esc(i.nfci)]);
      linhas.push(`<PROD ${attrs.map(([a, v]) => `${a}="${v}"`).join(' ')}/>`);
    });
    linhas.push('</ITENS></FATURA>');
  }
  linhas.push('</DET></EMBARQUE>');
  return linhas.join('');
}

/** Relatório 01 (CONSULTAR_EMBARQUE): itens somados por marca/referência, NF × FAG. */
export async function relatorioPorItem(client: Db, codemb: number) {
  return (await client.query(
    `SELECT m.descr AS marca, p.ref, p.aplic_extendida,
            SUM(CASE WHEN COALESCE(f.tipofat, '1') <> '3' THEN pf.qtde ELSE 0 END) AS qtd_nf,
            SUM(CASE WHEN f.tipofat = '3' THEN pf.qtde ELSE 0 END) AS qtd_fag,
            SUM(pf.qtde) AS total,
            SUM(CASE WHEN COALESCE(f.tipofat, '1') <> '3' THEN pf.qtde * pf.prunit ELSE 0 END) AS total_nf
       FROM dbembarque e JOIN dbfatura f ON f.codfat = e.codfat JOIN dbprodfat pf ON pf.codfat = f.codfat
       JOIN dbprod p ON p.codprod = pf.codprod LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
      WHERE e.codemb = $1
      GROUP BY m.descr, p.ref, p.aplic_extendida
      ORDER BY m.descr, p.ref`,
    [codemb],
  )).rows;
}

/** Relatório 02 (CONSULTAR_EMBARQUE_2): itens por NF com IPI e NCM. */
export async function relatorioPorNota(client: Db, codemb: number) {
  return (await client.query(
    `SELECT f.nroform, m.descr AS marca, p.ref, p.aplic_extendida, pf.ipi,
            CASE p.isentoipi WHEN 'S' THEN 'Suspenso' WHEN 'C' THEN 'Cobrar' WHEN 'P' THEN 'Pago' WHEN 'Z' THEN 'Zerado' ELSE 'Indefinido' END AS situacao_ipi,
            pf.ncm, SUM(pf.qtde) AS qtd_nf, SUM(pf.qtde * pf.prunit) AS total
       FROM dbembarque e JOIN dbfatura f ON f.codfat = e.codfat JOIN dbprodfat pf ON pf.codfat = f.codfat
       JOIN dbprod p ON p.codprod = pf.codprod LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
      WHERE e.codemb = $1 AND COALESCE(f.tipofat, '1') <> '3'
      GROUP BY f.nroform, m.descr, p.ref, p.aplic_extendida, pf.ipi, p.isentoipi, pf.ncm
      ORDER BY m.descr, p.ref, f.nroform`,
    [codemb],
  )).rows;
}

/** CONS_RELATORIO_EMBARQUE: linhas do relatório de embarque (PDF que segue no e-mail). */
export async function linhasRelatorioEnvio(client: Db, codemb: number) {
  return (await client.query(
    `SELECT f.nroform AS nf, f.totalnf AS total, f.data, p.ref AS referencia, p.descr AS descricao, m.descr AS marca,
            pf.qtde, pf.prunit AS prunitnf, pf.prunit, COALESCE(NULLIF(regexp_replace(COALESCE(f.quatidade, ''), '\\D', '', 'g'), ''), '0')::numeric AS volume
       FROM dbembarque e JOIN dbfatura f ON f.codfat = e.codfat JOIN dbprodfat pf ON pf.codfat = f.codfat
       JOIN dbprod p ON p.codprod = pf.codprod LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
      WHERE e.codemb = $1
      ORDER BY f.nroform, p.ref`,
    [codemb],
  )).rows;
}

export { origemEmpresa };
