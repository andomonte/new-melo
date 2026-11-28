// src/lib/compras/embarque.ts
//
// Entrada por XML de Embarque (transferência entre filiais da Melo).
// Delphi: serviço XMLEntradaService (TDtMd, documento 'EMB') + package EMBARQUE
// (VALIDA_INC, SET_EMBARQUE, SET_EMBARQUE_FATURA, SET_EMBARQUE_ITENS, ASS_ITEM_EMBARQUE,
// ALT_ITEM_EMBARQUE, ATUALIZA_EMBARQUE_IT).
//
// Formato do XML gerado pela origem (TDtMd.ExportEmbXML):
//   <EMBARQUE CODEMB="1792">
//     <DATA>dd/mm/yyyy</DATA>
//     <ORIGEM><CNPJ/><NOME/><UF/></ORIGEM>
//     <DESTINO><CNPJ/><NOME/><UF/></DESTINO>
//     <TRANSP><CGC/><ENDERECO/><NOME/><CPFCGC/><DTSAIDA/>...</TRANSP>
//     <DET COUNT="n">
//       <FATURA CODFAT="..."><NROFORM/><TRANSP/><DATA/><SERIE/><ICMS/>...<CHAVE/>
//         <ITENS COUNT="n"><PROD NITEM="1" CODPROD=".." REF=".." CODUNICO=".." .../></ITENS>
//       </FATURA>
//     </DET>
//   </EMBARQUE>
// Os números vêm como o Delphi os converte em texto (vírgula decimal na máquina em pt-BR).

import { randomUUID } from 'crypto';
import { parseStringPromise } from 'xml2js';

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number | null }> };

export interface EmbarqueItemXml {
  nitem: number;
  codprod: string;
  descr: string | null;
  ref: string | null;
  marca: string | null;
  aplic: string | null;
  pro_id: number | null;
  codunico: number;
  [campo: string]: any;
}

export interface EmbarqueFaturaXml {
  codfat: string;
  nroform: string | null;
  transp: string | null;
  data: string | null; // yyyy-mm-dd
  serie: string | null;
  icms: number | null;
  baseicms: number | null;
  totalprod: number | null;
  totalipi: number | null;
  totalnf: number | null;
  chave: string | null;
  itens: EmbarqueItemXml[];
}

export interface EmbarqueXml {
  codemb: number;
  data: string | null;
  origem: { cnpj: string; nome: string; uf: string };
  destino: { cnpj: string; nome: string; uf: string };
  transp: { nome: string; cnpj: string };
  faturas: EmbarqueFaturaXml[];
}

export class EmbarqueErro extends Error {
  constructor(message: string, public status = 400, public codigo?: string) {
    super(message);
  }
}

const NUMERICOS_ITEM = [
  'prunit', 'prunitnf', 'qtde', 'icms', 'ipi', 'totalipi', 'baseicms', 'totalicms', 'pis', 'cofins',
  'desconto', 'icmsdeson', 'icmsst', 'frete', 'seguro', 'outro', 'ii', 'custo', 'baseipi',
  'baseicmsst', 'baseii', 'aliqmva', 'aliqii',
];
const TEXTOS_ITEM: Record<string, number> = { ncm: 10, csticms: 3, nfci: 36 };

const txt = (v: any): string => {
  if (v == null) return '';
  if (Array.isArray(v)) return txt(v[0]);
  if (typeof v === 'object') return txt(v._ ?? '');
  return String(v).trim();
};
const corta = (v: string, n: number): string | null => (v ? v.toUpperCase().substring(0, n) : null);

/** Número no texto do Delphi: "1234,56" (pt-BR) ou "1234.56". */
export function numeroDelphi(v: any): number | null {
  const s = txt(v);
  if (!s) return null;
  const norm = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  const n = Number(norm);
  if (!Number.isFinite(n)) throw new EmbarqueErro(`Valor numérico inválido no XML: "${s}"`);
  return n;
}

/** Data dd/mm/yyyy (ou yyyy-mm-dd) → yyyy-mm-dd. */
function dataDelphi(v: any): string | null {
  const s = txt(v);
  if (!s) return null;
  let m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  throw new EmbarqueErro(`Data inválida no XML: "${s}"`);
}

const soDigitos = (s: string) => s.replace(/\D/g, '');

/** Decodifica os bytes do arquivo conforme o encoding declarado (UTF-8 por padrão). */
export function decodificarXml(bytes: Buffer): string {
  const cabeca = bytes.subarray(0, 200).toString('latin1');
  const enc = cabeca.match(/encoding=["']([^"']+)["']/i)?.[1]?.toLowerCase() || 'utf-8';
  const latin = ['iso-8859-1', 'latin1', 'windows-1252', 'cp1252'].includes(enc);
  let s = latin ? bytes.toString('latin1') : bytes.toString('utf8');
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  return s;
}

export async function lerEmbarqueXml(conteudo: string): Promise<EmbarqueXml> {
  let doc: any;
  try {
    doc = await parseStringPromise(conteudo, { explicitArray: true, attrkey: '$', charkey: '_', trim: true });
  } catch (e: any) {
    throw new EmbarqueErro(`Arquivo XML inválido: ${String(e?.message || e).split('\n')[0]}`);
  }
  const emb = doc?.EMBARQUE;
  if (!emb) {
    if (doc?.nfeProc || doc?.NFe) {
      throw new EmbarqueErro('Este arquivo é de NF-e. Use a tela Entrada por XML de NFe.');
    }
    throw new EmbarqueErro('Arquivo não reconhecido: o XML não é de embarque (falta o elemento EMBARQUE).');
  }
  const codembTxt = txt(emb.$?.CODEMB);
  if (!/^\d+$/.test(codembTxt)) throw new EmbarqueErro('Não identificado o número do embarque (atributo CODEMB).');

  const bloco = (nome: string) => (emb[nome]?.[0] && typeof emb[nome][0] === 'object' ? emb[nome][0] : {});
  const origem = bloco('ORIGEM');
  const destino = bloco('DESTINO');
  const transp = bloco('TRANSP');

  const faturas: EmbarqueFaturaXml[] = [];
  for (const det of emb.DET || []) {
    if (typeof det !== 'object') continue;
    for (const f of det.FATURA || []) {
      const codfat = txt(f.$?.CODFAT);
      if (!codfat) throw new EmbarqueErro('Fatura sem CODFAT no XML.');
      const itens: EmbarqueItemXml[] = [];
      for (const bl of f.ITENS || []) {
        if (typeof bl !== 'object') continue;
        for (const p of bl.PROD || []) {
          const a = p.$ || {};
          if (a.NITEM == null) continue;
          const codprod = txt(a.CODPROD);
          const codunico = numeroDelphi(a.CODUNICO);
          if (!codprod) throw new EmbarqueErro(`Item ${txt(a.NITEM)} da fatura ${codfat} sem CODPROD.`);
          if (codunico == null) {
            throw new EmbarqueErro(
              `O produto ${codprod} (${txt(a.REF)}) da fatura ${codfat} veio sem código único. ` +
                'A filial de origem precisa cadastrar o código único antes de embarcar.',
            );
          }
          const item: EmbarqueItemXml = {
            nitem: Number(numeroDelphi(a.NITEM)),
            codprod: codprod.substring(0, 6),
            descr: corta(txt(a.DESCR), 60),
            ref: corta(txt(a.REF), 20),
            marca: corta(txt(a.MARCA), 30),
            aplic: corta(txt(a.APLIC), 555),
            pro_id: numeroDelphi(a.PRO_ID),
            codunico,
          };
          for (const c of NUMERICOS_ITEM) item[c] = numeroDelphi(a[c.toUpperCase()]);
          for (const [c, n] of Object.entries(TEXTOS_ITEM)) item[c] = corta(txt(a[c.toUpperCase()]), n);
          itens.push(item);
        }
      }
      faturas.push({
        codfat: codfat.substring(0, 9),
        nroform: corta(txt(f.NROFORM), 9),
        transp: corta(txt(f.TRANSP), 20),
        data: dataDelphi(f.DATA),
        serie: corta(txt(f.SERIE), 3),
        icms: numeroDelphi(f.ICMS),
        baseicms: numeroDelphi(f.BASEICMS),
        totalprod: numeroDelphi(f.TOTALPROD),
        totalipi: numeroDelphi(f.TOTALIPI),
        totalnf: numeroDelphi(f.TOTALNF),
        chave: corta(txt(f.CHAVE), 100),
        itens,
      });
    }
  }
  if (!faturas.length) throw new EmbarqueErro('O XML não tem nenhuma nota fiscal (DET/FATURA).');

  return {
    codemb: Number(codembTxt),
    data: dataDelphi(emb.DATA),
    origem: { cnpj: soDigitos(txt(origem.CNPJ)), nome: txt(origem.NOME).toUpperCase(), uf: txt(origem.UF).toUpperCase() },
    destino: { cnpj: soDigitos(txt(destino.CNPJ)), nome: txt(destino.NOME).toUpperCase(), uf: txt(destino.UF).toUpperCase() },
    transp: { nome: txt(transp.NOME).toUpperCase(), cnpj: soDigitos(txt(transp.CPFCGC)) },
    faturas,
  };
}

/** Filial de origem (cad_unidade_melo.unm_id) = 12º dígito do CNPJ, como em SET_EMBARQUE. */
export const meloDoCnpj = (cnpj: string): number => Number(soDigitos(cnpj).charAt(11));

export interface ResultadoImportacao {
  embId: number;
  melo: number;
  codemb: number;
  faturas: number;
  itens: number;
  associados: number;
}

/**
 * Grava o lote (dentro da transação do chamador). Recusa, como o serviço do Delphi:
 * embarque destinado a outra unidade, já importado, ou já com entrada gerada.
 */
export async function importarEmbarque(client: Db, emb: EmbarqueXml): Promise<ResultadoImportacao> {
  if (emb.destino.cnpj) {
    const r = await client.query(`SELECT 1 FROM dadosempresa WHERE regexp_replace(cgc, '\\D', '', 'g') = $1 LIMIT 1`, [emb.destino.cnpj]);
    if (!r.rows.length) {
      throw new EmbarqueErro(
        `Impossível continuar: embarque destinado a outra unidade (CNPJ ${emb.destino.cnpj}, ${emb.destino.uf}).`,
      );
    }
  }
  if (!emb.origem.cnpj || emb.origem.cnpj.length !== 14) throw new EmbarqueErro('CNPJ da filial de origem ausente ou inválido no XML.');
  const melo = meloDoCnpj(emb.origem.cnpj);
  if (!melo) throw new EmbarqueErro(`Não foi possível identificar a filial de origem pelo CNPJ ${emb.origem.cnpj}.`);

  // Serializa importações (emb_id = MAX + 1, como no Delphi).
  await client.query(`SELECT pg_advisory_xact_lock(hashtext('dbxml_embarque'))`);

  // VALIDA_INC: mesmo embarque da mesma origem.
  const ja = await client.query(
    `SELECT e.emb_id, EXISTS (SELECT 1 FROM dbxml_embarque_entradas x WHERE x.emb_id = e.emb_id AND x.melo = e.melo) AS tem_entrada
       FROM dbxml_embarque e
      WHERE e.codemb = $1 AND (regexp_replace(e.cnpj_origem, '\\D', '', 'g') = $2 OR e.melo = $3)`,
    [emb.codemb, emb.origem.cnpj, melo],
  );
  if (ja.rows.length) {
    if (ja.rows.some((r) => r.tem_entrada)) {
      throw new EmbarqueErro(`Já existe entrada gerada para o embarque ${emb.codemb}.`, 409, 'TEM_ENTRADA');
    }
    throw new EmbarqueErro(`O embarque ${emb.codemb} desta origem já foi importado (nº interno ${ja.rows[0].emb_id}).`, 409, 'JA_IMPORTADO');
  }

  const embId = Number((await client.query(`SELECT COALESCE(MAX(emb_id), 0) + 1 AS id FROM dbxml_embarque`)).rows[0].id);
  await client.query(
    `INSERT INTO dbxml_embarque (emb_id, codemb, nome_destino, cnpj_destino, uf_destino, nome_origem, cnpj_origem,
                                 uf_origem, melo, data, exec, nome_transp, cnpj_transp)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, CURRENT_DATE, 'N', $10, $11)`,
    [
      embId, emb.codemb,
      emb.destino.nome.substring(0, 60) || null, emb.destino.cnpj || null, emb.destino.uf.substring(0, 2) || null,
      emb.origem.nome.substring(0, 60) || null, emb.origem.cnpj, emb.origem.uf.substring(0, 2) || null,
      melo, emb.transp.nome.substring(0, 60) || null, emb.transp.cnpj.substring(0, 20) || null,
    ],
  );

  let nItens = 0;
  const vistos = new Set<string>();
  for (const f of emb.faturas) {
    if (vistos.has(f.codfat)) continue; // SET_EMBARQUE_FATURA ignora repetida
    vistos.add(f.codfat);
    await client.query(
      `INSERT INTO dbxml_embarque_fatura (emb_id, melo, codfat, nroform, transp, data, serie, icms, baseicms,
                                          totalprod, totalipi, totalnf, chave)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [embId, melo, f.codfat, f.nroform, f.transp, f.data, f.serie, f.icms, f.baseicms, f.totalprod, f.totalipi, f.totalnf, f.chave],
    );
    const chaves = new Set<string>();
    for (const it of f.itens) {
      const k = `${it.codprod}|${it.nitem}`;
      if (chaves.has(k)) continue; // SET_EMBARQUE_ITENS ignora repetido
      chaves.add(k);
      await client.query(
        `INSERT INTO dbxml_embarque_itfatura (emb_id, melo, codfat, codprod, descr, ref, marca, pro_id, codunico,
            prunit, prunitnf, qtde, icms, ipi, totalipi, baseicms, totalicms, ncm, csticms, pis, cofins, nitem,
            aplic, desconto, icmsdeson, icmsst, frete, seguro, outro, ii, custo, baseipi, baseicmsst, baseii,
            aliqmva, aliqii, nfci)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,
                 $27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37)`,
        [
          embId, melo, f.codfat, it.codprod, it.descr, it.ref, it.marca, it.pro_id, it.codunico,
          it.prunit, it.prunitnf, it.qtde, it.icms, it.ipi, it.totalipi, it.baseicms, it.totalicms, it.ncm, it.csticms,
          it.pis, it.cofins, it.nitem, it.aplic, it.desconto, it.icmsdeson, it.icmsst, it.frete, it.seguro, it.outro,
          it.ii, it.custo, it.baseipi, it.baseicmsst, it.baseii, it.aliqmva, it.aliqii, it.nfci,
        ],
      );
      nItens++;
    }
  }

  const associados = await associarPorCodunico(client, embId, melo);
  return { embId, melo, codemb: emb.codemb, faturas: vistos.size, itens: nItens, associados };
}

/**
 * Associação automática pelo código único (SET_EMBARQUE_ITENS / ATUALIZA_EMBARQUE_IT): o item
 * vai para o produto local com o mesmo codunico. Se mais de um produto tiver o código, usa o de
 * mesma referência; sem desempate, deixa para o usuário. Só preenche itens ainda sem destino.
 */
export async function associarPorCodunico(client: Db, embId: number, melo: number): Promise<number> {
  const r = await client.query(
    `WITH cand AS (
       SELECT i.codprod, p.codprod AS destino, (p.ref = i.ref) AS mesma_ref,
              COUNT(*) OVER (PARTITION BY i.codprod) AS n,
              COUNT(*) FILTER (WHERE p.ref = i.ref) OVER (PARTITION BY i.codprod) AS n_ref
         FROM (SELECT DISTINCT codprod, codunico, ref FROM dbxml_embarque_itfatura
                WHERE emb_id = $1 AND melo = $2 AND codprod_destino IS NULL) i
         JOIN dbprod p ON p.codunico = i.codunico
     ), escolha AS (
       SELECT codprod, MIN(destino) AS destino FROM cand
        WHERE n = 1 OR (mesma_ref AND n_ref = 1)
        GROUP BY codprod
     )
     UPDATE dbxml_embarque_itfatura x SET codprod_destino = e.destino
       FROM escolha e
      WHERE x.emb_id = $1 AND x.melo = $2 AND x.codprod = e.codprod AND x.codprod_destino IS NULL`,
    [embId, melo],
  );
  return r.rowCount ?? 0;
}

/** Embarque editável: ainda sem pedido (OC) gerado e sem entradas. */
async function exigirEditavel(client: Db, embId: number, melo: number) {
  const r = await client.query(
    `SELECT e.exec, p.codreq,
            EXISTS (SELECT 1 FROM dbxml_embarque_entradas x WHERE x.emb_id = e.emb_id AND x.melo = e.melo) AS tem_entrada
       FROM dbxml_embarque e
       LEFT JOIN dbxml_embarque_pedido p ON p.emb_id = e.emb_id AND p.melo = e.melo
      WHERE e.emb_id = $1 AND e.melo = $2
      FOR UPDATE OF e`,
    [embId, melo],
  );
  const e = r.rows[0];
  if (!e) throw new EmbarqueErro('Embarque não encontrado.', 404);
  if (e.exec === 'S' || e.tem_entrada) throw new EmbarqueErro('As entradas deste embarque já foram geradas: ele não pode mais ser alterado.');
  if (e.codreq) throw new EmbarqueErro(`O pedido (ordem ${e.codreq}) deste embarque já foi gerado: ele não pode mais ser alterado.`);
}

export interface AvisoAssociacao {
  codigo: 'MARCA_DIFERENTE' | 'PRODUTO_TEM_OUTRO_CODUNICO' | 'CODUNICO_EM_OUTRO_PRODUTO';
  mensagem: string;
}

export interface Usuario {
  usuario: string;
  codusr: string | null;
}

/**
 * Associa o item do XML (todas as linhas do mesmo produto de origem no embarque) ao produto
 * local e grava nele o código único do item (ASS_ITEM_EMBARQUE).
 *
 * Diferente do Delphi, que recusava calado quando a marca diferia e sobrescrevia o codunico sem
 * aviso: sem `confirmar`, devolve os avisos e não grava; com `confirmar`, grava e registra em
 * dbxml_embarque_codunico_log o valor anterior de cada produto alterado (inclusive o produto que
 * perde o código, quando ele estava em outro), para o Limpar poder desfazer.
 */
export async function associarItemEmbarque(
  client: Db,
  p: { embId: number; melo: number; codprodOrigem: string; codprodDestino: string; confirmar?: boolean; usuario: Usuario },
): Promise<{ gravado: boolean; avisos: AvisoAssociacao[] }> {
  await exigirEditavel(client, p.embId, p.melo);

  const it = await client.query(
    `SELECT codunico, MAX(marca) AS marca, MAX(ref) AS ref, MAX(descr) AS descr, MAX(codprod_destino) AS destino_atual
       FROM dbxml_embarque_itfatura WHERE emb_id = $1 AND melo = $2 AND codprod = $3
      GROUP BY codunico`,
    [p.embId, p.melo, p.codprodOrigem],
  );
  if (!it.rows.length) throw new EmbarqueErro('Item não encontrado neste embarque.', 404);
  if (it.rows.length > 1) throw new EmbarqueErro('O mesmo produto de origem veio com códigos únicos diferentes no XML.');
  const item = it.rows[0];
  const codunico = Number(item.codunico);

  const pr = await client.query(
    `SELECT p.codprod, p.ref, p.descr, p.codunico, m.descr AS marca
       FROM dbprod p LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
      WHERE p.codprod = $1 FOR UPDATE OF p`,
    [p.codprodDestino],
  );
  const prod = pr.rows[0];
  if (!prod) throw new EmbarqueErro(`Produto ${p.codprodDestino} não encontrado.`, 404);

  if (item.destino_atual && item.destino_atual !== p.codprodDestino) {
    throw new EmbarqueErro(`Este item já está associado ao produto ${item.destino_atual}. Limpe a associação antes de trocar.`);
  }
  if (item.destino_atual === p.codprodDestino) return { gravado: true, avisos: [] };

  const avisos: AvisoAssociacao[] = [];
  const norm = (s: any) => String(s ?? '').trim().toUpperCase();
  if (norm(item.marca) && norm(prod.marca) !== norm(item.marca)) {
    avisos.push({
      codigo: 'MARCA_DIFERENTE',
      mensagem: `A marca do produto local (${prod.marca || 'sem marca'}) é diferente da marca do XML (${item.marca}).`,
    });
  }
  if (prod.codunico != null && Number(prod.codunico) !== codunico) {
    avisos.push({
      codigo: 'PRODUTO_TEM_OUTRO_CODUNICO',
      mensagem: `O produto ${prod.codprod} já tem o código único ${prod.codunico}; passará a ter ${codunico}.`,
    });
  }
  const outros = await client.query(
    `SELECT codprod, ref FROM dbprod WHERE codunico = $1 AND codprod <> $2 FOR UPDATE`,
    [codunico, p.codprodDestino],
  );
  if (outros.rows.length) {
    avisos.push({
      codigo: 'CODUNICO_EM_OUTRO_PRODUTO',
      mensagem:
        `O código único ${codunico} está hoje no produto ${outros.rows.map((o) => `${o.codprod} (${o.ref || 'sem ref'})`).join(', ')}, ` +
        'que deixará de tê-lo.',
    });
  }
  if (avisos.length && !p.confirmar) return { gravado: false, avisos };

  const lote = randomUUID();
  const log = (codprod: string, anterior: any, novo: any) =>
    client.query(
      `INSERT INTO dbxml_embarque_codunico_log (emb_id, melo, codprod_origem, acao, lote, codprod, codunico_anterior,
                                                codunico_novo, usuario, codusr)
       VALUES ($1,$2,$3,'ASSOCIAR',$4,$5,$6,$7,$8,$9)`,
      [p.embId, p.melo, p.codprodOrigem, lote, codprod, anterior, novo, p.usuario.usuario, p.usuario.codusr],
    );

  for (const o of outros.rows) {
    await client.query(`UPDATE dbprod SET codunico = NULL WHERE codprod = $1`, [o.codprod]);
    await log(o.codprod, codunico, null);
  }
  if (prod.codunico == null || Number(prod.codunico) !== codunico) {
    await client.query(`UPDATE dbprod SET codunico = $1 WHERE codprod = $2`, [codunico, p.codprodDestino]);
    await log(p.codprodDestino, prod.codunico, codunico);
  }
  await client.query(
    `UPDATE dbxml_embarque_itfatura SET codprod_destino = $4 WHERE emb_id = $1 AND melo = $2 AND codprod = $3`,
    [p.embId, p.melo, p.codprodOrigem, p.codprodDestino],
  );
  return { gravado: true, avisos };
}

/**
 * Desfaz a associação do item neste embarque (ALT_ITEM_EMBARQUE). Em vez de apagar o codunico
 * do produto como o Delphi, devolve aos produtos o valor que tinham antes da última associação
 * feita pela tela, e só onde o codunico ainda é o que ela gravou. Associação automática (o
 * produto já tinha o código) não mexe no cadastro.
 */
export async function limparItemEmbarque(
  client: Db,
  p: { embId: number; melo: number; codprodOrigem: string; usuario: Usuario },
): Promise<{ restaurados: { codprod: string; codunico: number | null }[]; mantidos: string[] }> {
  await exigirEditavel(client, p.embId, p.melo);

  const it = await client.query(
    `SELECT MAX(codprod_destino) AS destino FROM dbxml_embarque_itfatura WHERE emb_id = $1 AND melo = $2 AND codprod = $3`,
    [p.embId, p.melo, p.codprodOrigem],
  );
  if (!it.rows[0]?.destino) throw new EmbarqueErro('Este item não está associado.');

  const ult = await client.query(
    `SELECT lote FROM dbxml_embarque_codunico_log
      WHERE emb_id = $1 AND melo = $2 AND codprod_origem = $3 AND acao = 'ASSOCIAR' AND NOT revertido
      ORDER BY data DESC, id DESC LIMIT 1`,
    [p.embId, p.melo, p.codprodOrigem],
  );
  const restaurados: { codprod: string; codunico: number | null }[] = [];
  const mantidos: string[] = [];
  if (ult.rows.length) {
    const mud = await client.query(
      `SELECT id, codprod, codunico_anterior, codunico_novo FROM dbxml_embarque_codunico_log WHERE lote = $1 ORDER BY id DESC`,
      [ult.rows[0].lote],
    );
    const lote = randomUUID();
    for (const m of mud.rows) {
      const atual = await client.query(`SELECT codunico FROM dbprod WHERE codprod = $1 FOR UPDATE`, [m.codprod]);
      const valorAtual = atual.rows[0]?.codunico ?? null;
      const igual = (a: any, b: any) => (a == null ? b == null : b != null && Number(a) === Number(b));
      if (!atual.rows.length || !igual(valorAtual, m.codunico_novo)) {
        mantidos.push(m.codprod); // mudou depois por outra via: não sobrescreve
        continue;
      }
      await client.query(`UPDATE dbprod SET codunico = $1 WHERE codprod = $2`, [m.codunico_anterior, m.codprod]);
      await client.query(
        `INSERT INTO dbxml_embarque_codunico_log (emb_id, melo, codprod_origem, acao, lote, codprod, codunico_anterior,
                                                  codunico_novo, usuario, codusr)
         VALUES ($1,$2,$3,'LIMPAR',$4,$5,$6,$7,$8,$9)`,
        [p.embId, p.melo, p.codprodOrigem, lote, m.codprod, valorAtual, m.codunico_anterior, p.usuario.usuario, p.usuario.codusr],
      );
      restaurados.push({ codprod: m.codprod, codunico: m.codunico_anterior == null ? null : Number(m.codunico_anterior) });
    }
    await client.query(`UPDATE dbxml_embarque_codunico_log SET revertido = true WHERE lote = $1`, [ult.rows[0].lote]);
  }
  await client.query(
    `UPDATE dbxml_embarque_itfatura SET codprod_destino = NULL WHERE emb_id = $1 AND melo = $2 AND codprod = $3`,
    [p.embId, p.melo, p.codprodOrigem],
  );
  return { restaurados, mantidos };
}

/** Exclui um embarque importado por engano (DEL_XMLEMBARQUE), só se ainda não tiver pedido nem entradas. */
export async function excluirEmbarque(client: Db, embId: number, melo: number) {
  await exigirEditavel(client, embId, melo);
  const assoc = await client.query(
    `SELECT DISTINCT codprod_origem FROM dbxml_embarque_codunico_log
      WHERE emb_id = $1 AND melo = $2 AND acao = 'ASSOCIAR' AND NOT revertido`,
    [embId, melo],
  );
  if (assoc.rows.length) {
    throw new EmbarqueErro(
      'Há itens associados pela tela que mudaram o código único de produtos. Limpe essas associações antes de excluir.',
    );
  }
  for (const t of ['dbxml_embarque_entradas', 'dbxml_embarque_itfatura', 'dbxml_embarque_fatura', 'dbxml_embarque_pedido', 'dbxml_embarque']) {
    await client.query(`DELETE FROM ${t} WHERE emb_id = $1 AND melo = $2`, [embId, melo]);
  }
}
