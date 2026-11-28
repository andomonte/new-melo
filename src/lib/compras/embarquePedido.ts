// src/lib/compras/embarquePedido.ts
//
// Pedido de compra do embarque (Delphi: TFrmPedidoEmbarque, aba Pedido de Compra →
// btnSalvar / btnFinalizarPedido; package EMBARQUE.CON_FORNECEDOR, CON_TRANSP, INC_INF_PEDIDO,
// INC_IT_REQ; package ORDEM_COMPRA.INC_REQUISICAO, ALT_STATUS_REQUISICAO, APR_ORDEM_COMPRA).
//
// Salvar grava o rascunho (fornecedor, transportadora, comprador) em dbxml_embarque_pedido.
// Gerar Pedido cria a requisição tipo 'EM' já aprovada e a ordem de compra (sem orçamento),
// com um item por produto local, somando as quantidades de todas as notas.
//
// No web a requisição aprovada fica com status 'A' e a ordem com 'A' (convenção das telas de
// requisição e de ordem), em vez de 'L' do Oracle. O número da ordem usa a filial de destino,
// como o Oracle (prefixo = filial de dadosempresa).
//
// Diferente do Delphi: a requisição usa o fornecedor escolhido na tela (o Delphi gravava na
// requisição o fornecedor da linha da grade e no pedido o do campo, que podiam divergir).

import { EmbarqueErro, type Usuario } from './embarque';
import { validarCNPJ, validarCPF } from '@/utils/validarDocumento';
import { gerarProximoIdOrdem } from './ordemCompraHelper';

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number | null }> };

const digitos = (s: any) => String(s ?? '').replace(/\D/g, '');
const vazio = (s: any) => !String(s ?? '').trim();

/** Problemas no cadastro que impedem o pedido (mesmas regras do btnSalvar do Delphi). */
export async function validarCadastro(client: Db, tipo: 'fornecedor' | 'transportadora', codigo: string): Promise<string[]> {
  const ehForn = tipo === 'fornecedor';
  const r = await client.query(
    ehForn
      ? `SELECT cod_credor AS codigo, nome, tipo, cpf_cgc AS doc, iest, isuframa, uf, codmunicipio, codbairro,
                endereco AS ender, numero, tipofornecedor, codccontabil, codpais
           FROM dbcredor WHERE cod_credor = $1`
      : `SELECT codtransp AS codigo, nome, tipo, cpfcgc AS doc, iest, isuframa, uf, codmunicipio, codbairro,
                ender, numero, codpais
           FROM dbtransp WHERE codtransp = $1`,
    [codigo],
  );
  const c = r.rows[0];
  if (!c) return [ehForn ? 'Fornecedor não identificado.' : 'Transportadora não identificada.'];

  const p: string[] = [];
  const tp = String(c.tipo || '').trim().toUpperCase();
  if (tp !== 'X') {
    if (tp === 'J' && !validarCNPJ(digitos(c.doc))) p.push('CNPJ inválido.');
    if (tp === 'F' && !validarCPF(digitos(c.doc))) p.push('CPF inválido.');
    if (!tp) p.push('Tipo de pessoa (física/jurídica) não informado.');
    const ie = String(c.iest || '').trim().toUpperCase();
    if (ie !== 'ISENTO' && !/^\d+$/.test(digitos(ie))) p.push('Inscrição estadual (informe o número ou ISENTO).');
    const sf = String(c.isuframa || '').trim().toUpperCase();
    if (sf !== 'ISENTO' && !/^\d{8,9}$/.test(digitos(sf))) p.push('Inscrição SUFRAMA (informe o número ou ISENTO).');
  }

  const uf = String(c.uf || '').trim().toUpperCase();
  const mun = String(c.codmunicipio || '').trim();
  if (uf !== 'EX') {
    if (!mun) {
      p.push('Município.');
    } else {
      const u = await client.query(`SELECT btrim("CODIBGE") AS cod FROM dbuf_n WHERE "UF" = $1`, [uf]);
      if (!u.rows[0]?.cod || mun.substring(0, 2) !== u.rows[0].cod) p.push('Divergência entre município e UF.');
    }
    // Bairro: só acusa quando o bairro existe e é de outro município. A dbbairro do web não tem
    // todos os bairros do Oracle (370 de 586 transportadoras apontam para bairro ausente), e o
    // Delphi não bloqueava esses cadastros.
    if (!c.codbairro) {
      p.push('Bairro.');
    } else {
      const b = await client.query(`SELECT btrim(codmunicipio) AS mun FROM dbbairro WHERE codbairro = $1`, [c.codbairro]);
      if (b.rows.length && String(b.rows[0].mun || '') !== mun) p.push('Divergência entre bairro e município.');
    }
  } else {
    if (mun !== '9999999') p.push('Município difere de exterior.');
    if (String(c.codpais || '').trim() === '1058') p.push('Divergência entre tipo e país.');
  }
  if (vazio(c.ender)) p.push('Endereço.');
  if (vazio(c.numero)) p.push('Número.');
  if (ehForn) {
    if ((tp === 'F' || tp === 'J') && vazio(c.tipofornecedor)) p.push('Tipo de fornecedor.');
    if (tp === 'X' && vazio(c.codccontabil)) p.push('Conta contábil de fornecedor exterior.');
  }
  return p;
}

async function cabecalho(client: Db, embId: number, melo: number) {
  const r = await client.query(
    `SELECT e.*, EXISTS (SELECT 1 FROM dbxml_embarque_entradas x WHERE x.emb_id = e.emb_id AND x.melo = e.melo) AS tem_entrada
       FROM dbxml_embarque e WHERE e.emb_id = $1 AND e.melo = $2 FOR UPDATE`,
    [embId, melo],
  );
  if (!r.rows[0]) throw new EmbarqueErro('Embarque não encontrado.', 404);
  return r.rows[0];
}

/** Dados da aba "Pedido de Compra": candidatos, rascunho salvo e situação. */
export async function consultarPedido(client: Db, embId: number, melo: number) {
  const r = await client.query(
    `SELECT e.emb_id, e.melo, e.codemb, e.cnpj_origem, e.cnpj_transp, e.nome_transp, e.exec,
            EXISTS (SELECT 1 FROM dbxml_embarque_entradas x WHERE x.emb_id = e.emb_id AND x.melo = e.melo) AS tem_entrada
       FROM dbxml_embarque e WHERE e.emb_id = $1 AND e.melo = $2`,
    [embId, melo],
  );
  const e = r.rows[0];
  if (!e) throw new EmbarqueErro('Embarque não encontrado.', 404);

  // CON_FORNECEDOR: cadastro da filial de origem como fornecedor ("MELO D...").
  const fornecedores = (
    await client.query(
      `SELECT cod_credor AS codigo, nome, cpf_cgc AS doc, uf, (nome ILIKE 'MELO D%') AS melo
         FROM dbcredor WHERE regexp_replace(cpf_cgc, '\\D', '', 'g') = $1
        ORDER BY (nome ILIKE 'MELO D%') DESC, cod_credor`,
      [digitos(e.cnpj_origem)],
    )
  ).rows;

  // CON_TRANSP: E = CNPJ do transportador do embarque; F = transportador das notas.
  const transportadoras = (
    await client.query(
      `SELECT t.codtransp AS codigo, t.nome, t.cpfcgc AS doc, t.uf, 'E' AS fonte
         FROM dbtransp t WHERE regexp_replace(t.cpfcgc, '\\D', '', 'g') = $1
       UNION ALL
       SELECT t.codtransp, t.nome, t.cpfcgc, t.uf, 'F'
         FROM dbtransp t
        WHERE regexp_replace(t.cpfcgc, '\\D', '', 'g') IN (
                SELECT DISTINCT regexp_replace(transp, '\\D', '', 'g') FROM dbxml_embarque_fatura WHERE emb_id = $2 AND melo = $3)
          AND regexp_replace(t.cpfcgc, '\\D', '', 'g') <> $1
        ORDER BY 5, 1`,
      [digitos(e.cnpj_transp), embId, melo],
    )
  ).rows;

  const ped = (await client.query(`SELECT * FROM dbxml_embarque_pedido WHERE emb_id = $1 AND melo = $2`, [embId, melo])).rows[0] || null;
  let ordem = null;
  if (ped?.codreq) {
    ordem = (
      await client.query(
        `SELECT o.orc_id, o.orc_status, o.orc_data, o.orc_valor_total, r.req_id, r.req_id_composto
           FROM cmp_ordem_compra o JOIN cmp_requisicao r ON r.req_id = o.orc_req_id AND r.req_versao = o.orc_req_versao
          WHERE o.orc_id::text = $1`,
        [String(ped.codreq)],
      )
    ).rows[0] || null;
  }
  const nomes = async (sql: string, cod: any) => (cod ? (await client.query(sql, [cod])).rows[0]?.nome ?? null : null);
  const rascunho = ped
    ? {
        codcredor: ped.codcredor,
        nomeCredor: await nomes(`SELECT nome FROM dbcredor WHERE cod_credor = $1`, ped.codcredor),
        codtransp: ped.codtransp,
        nomeTransp: await nomes(`SELECT nome FROM dbtransp WHERE codtransp = $1`, ped.codtransp),
        codcomprador: ped.codcomprador,
        nomeComprador: await nomes(`SELECT nome FROM dbcompradores WHERE codcomprador = $1`, ped.codcomprador),
      }
    : null;

  const itens = (
    await client.query(
      `SELECT COUNT(DISTINCT codprod)::int AS total, COUNT(DISTINCT codprod) FILTER (WHERE codprod_destino IS NULL)::int AS sem
         FROM dbxml_embarque_itfatura WHERE emb_id = $1 AND melo = $2`,
      [embId, melo],
    )
  ).rows[0];

  const sugestao = {
    codcredor: rascunho?.codcredor || (fornecedores.filter((f) => f.melo).length === 1 ? fornecedores.find((f) => f.melo).codigo : null),
    codtransp:
      rascunho?.codtransp ||
      (transportadoras.filter((t) => t.fonte === 'E').length === 1
        ? transportadoras.find((t) => t.fonte === 'E').codigo
        : transportadoras.length === 1 ? transportadoras[0].codigo : null),
  };

  return {
    fornecedores,
    transportadoras,
    rascunho,
    sugestao,
    codreq: ped?.codreq || null,
    ordem,
    itensSemAssociacao: itens.sem,
    itensTotal: itens.total,
    transpNaoEncontrada: !transportadoras.length,
    bloqueado: e.exec === 'S' || e.tem_entrada,
  };
}

export interface DadosPedido {
  embId: number;
  melo: number;
  codcredor: string;
  codtransp: string;
  codcomprador: string;
}

/** Confere comprador e cadastros. Devolve os problemas (vazio = ok). */
async function conferir(client: Db, d: DadosPedido) {
  const problemas: { campo: string; itens: string[] }[] = [];
  if (!d.codcomprador || !(await client.query(`SELECT 1 FROM dbcompradores WHERE codcomprador = $1`, [d.codcomprador])).rows.length) {
    problemas.push({ campo: 'comprador', itens: ['Indique um comprador válido.'] });
  }
  if (!d.codcredor) problemas.push({ campo: 'fornecedor', itens: ['Indique o fornecedor.'] });
  else {
    const p = await validarCadastro(client, 'fornecedor', d.codcredor);
    if (p.length) problemas.push({ campo: 'fornecedor', itens: p });
  }
  if (!d.codtransp) problemas.push({ campo: 'transportadora', itens: ['Indique a transportadora.'] });
  else {
    const p = await validarCadastro(client, 'transportadora', d.codtransp);
    if (p.length) problemas.push({ campo: 'transportadora', itens: p });
  }
  return problemas;
}

/** Salvar (INC_INF_PEDIDO): grava o rascunho, se os cadastros estiverem em ordem. */
export async function salvarDadosPedido(client: Db, d: DadosPedido) {
  const e = await cabecalho(client, d.embId, d.melo);
  if (e.exec === 'S' || e.tem_entrada) throw new EmbarqueErro('As entradas deste embarque já foram geradas.');
  const ped = (await client.query(`SELECT codreq FROM dbxml_embarque_pedido WHERE emb_id = $1 AND melo = $2`, [d.embId, d.melo])).rows[0];
  if (ped?.codreq) throw new EmbarqueErro(`O pedido deste embarque já foi gerado (ordem ${ped.codreq}).`);

  const problemas = await conferir(client, d);
  if (problemas.length) return { salvo: false, problemas };

  await client.query(
    `INSERT INTO dbxml_embarque_pedido (emb_id, melo, codreq, status, codcredor, codtransp, codcomprador)
     VALUES ($1, $2, NULL, '1', $3, $4, $5)
     ON CONFLICT (emb_id, melo) DO UPDATE
        SET codcredor = EXCLUDED.codcredor, codtransp = EXCLUDED.codtransp, codcomprador = EXCLUDED.codcomprador`,
    [d.embId, d.melo, d.codcredor, d.codtransp, d.codcomprador],
  );
  return { salvo: true, problemas: [] };
}

/**
 * Gerar Pedido (btnFinalizarPedido): requisição 'EM' + itens + aprovação + ordem de compra,
 * tudo na transação do chamador. Exige o rascunho salvo e todos os itens associados.
 */
export async function gerarPedidoEmbarque(client: Db, p: { embId: number; melo: number; usuario: Usuario }) {
  const e = await cabecalho(client, p.embId, p.melo);
  if (e.exec === 'S' || e.tem_entrada) throw new EmbarqueErro('As entradas deste embarque já foram geradas.');
  const ped = (await client.query(`SELECT * FROM dbxml_embarque_pedido WHERE emb_id = $1 AND melo = $2 FOR UPDATE`, [p.embId, p.melo])).rows[0];
  if (!ped) throw new EmbarqueErro('Salve os dados do pedido (fornecedor, transportadora e comprador) antes de gerar.');
  if (ped.codreq) throw new EmbarqueErro(`Já existe um pedido de compra para este embarque: ordem ${ped.codreq}.`);

  const problemas = await conferir(client, { embId: p.embId, melo: p.melo, codcredor: ped.codcredor, codtransp: ped.codtransp, codcomprador: ped.codcomprador });
  if (problemas.length) {
    throw new EmbarqueErro('Cadastro com pendências: ' + problemas.map((x) => `${x.campo}: ${x.itens.join(' ')}`).join(' | '));
  }

  const sem = (await client.query(
    `SELECT COUNT(DISTINCT codprod)::int AS n FROM dbxml_embarque_itfatura WHERE emb_id = $1 AND melo = $2 AND codprod_destino IS NULL`,
    [p.embId, p.melo],
  )).rows[0].n;
  if (sem > 0) throw new EmbarqueErro(`Existem ${sem} item(ns) ainda não associados. Associe todos os itens para continuar.`);

  // INC_IT_REQ: um item por produto local, quantidade somada; preço = média ponderada do preço de
  // transferência (no Delphi ficava o da última linha lida).
  const itens = (await client.query(
    `SELECT codprod_destino AS codprod, SUM(qtde) AS qtde,
            ROUND(SUM(prunit * qtde) / NULLIF(SUM(qtde), 0), 4) AS prunit
       FROM dbxml_embarque_itfatura WHERE emb_id = $1 AND melo = $2
      GROUP BY codprod_destino ORDER BY codprod_destino`,
    [p.embId, p.melo],
  )).rows;
  if (!itens.length) throw new EmbarqueErro('O embarque não tem itens.');

  // Filial de destino (quem compra) pelo CNPJ de destino do embarque; entrega = filial de origem.
  const dest = (await client.query(
    `SELECT unm_id FROM cad_unidade_melo WHERE regexp_replace(unm_cnpj, '\\D', '', 'g') = $1`,
    [digitos(e.cnpj_destino)],
  )).rows[0];
  const unmDestino = dest ? Number(dest.unm_id) : Number(digitos(e.cnpj_destino).charAt(11)) || 1;
  const unmEntrega = Number(p.melo);

  await client.query(`SELECT pg_advisory_xact_lock(hashtext('cmp_requisicao'))`);
  const reqId = Number((await client.query(`SELECT COALESCE(MAX(req_id), 0) + 1 AS id FROM cmp_requisicao`)).rows[0].id);
  const obs = `ORDEM DE COMPRA GERADA POR LOTE XML DO EMBARQUE No.${e.codemb}.`.substring(0, 100);
  await client.query(
    `INSERT INTO cmp_requisicao (req_id, req_versao, req_id_composto, req_data, req_status, req_cond_pagto, req_observacao,
                                 req_tipo, req_cod_credor, req_codcomprador, req_unm_id_entrega, req_unm_id_destino,
                                 req_previsao_chegada, req_codusr, req_situacao)
     VALUES ($1, 1, $2, NOW(), 'A', NULL, $3, 'EM', $4, $5, $6, $7, NULL, $8, 3)`,
    [reqId, `EM${unmEntrega}${unmDestino}${reqId}`.substring(0, 20), obs, ped.codcredor, ped.codcomprador, unmEntrega, unmDestino, p.usuario.codusr],
  );
  for (const it of itens) {
    await client.query(
      `INSERT INTO cmp_it_requisicao (itr_req_id, itr_req_versao, itr_codprod, itr_pr_unitario, itr_quantidade,
                                      itr_base_indicacao, itr_quantidade_sugerida, itr_quantidade_atendida,
                                      itr_quantidade_fechada, itr_status)
       VALUES ($1, 1, $2, $3, $4, 'EMBARQUE', $4, 0, 0, 'P')`,
      [reqId, it.codprod, it.prunit ?? 0, it.qtde],
    );
  }
  const total = itens.reduce((s, i) => s + Number(i.prunit || 0) * Number(i.qtde || 0), 0);

  const orcId = await gerarProximoIdOrdem(client as any, unmDestino);
  await client.query(
    `INSERT INTO cmp_ordem_compra (orc_id, orc_req_id, orc_req_versao, orc_data, orc_status, orc_valor_total,
                                   orc_unm_id_entrega, orc_unm_id_destino, orc_observacao, orc_usuario_responsavel)
     VALUES ($1, $2, 1, NOW(), 'A', $3, $4, $5, $6, $7)`,
    [orcId, reqId, Math.round(total * 100) / 100, unmEntrega, unmDestino, obs, p.usuario.usuario.substring(0, 50)],
  );

  const hist = (prev: string, novo: string, reason: string, comments: string) =>
    client.query(
      `INSERT INTO cmp_requisicao_historico (req_id, req_versao, previous_status, new_status, user_id, user_name, reason, comments)
       VALUES ($1, 1, $2, $3, $4, $5, $6, $7)`,
      [reqId, prev, novo, (p.usuario.codusr || p.usuario.usuario).substring(0, 50), p.usuario.usuario, reason, comments],
    );
  await hist('', 'S', 'CRIACAO', `Requisição criada pela Entrada por XML de Embarque nº ${e.codemb}`);
  await hist('S', 'A', 'Requisição aprovada', `Aprovada automaticamente (embarque entre filiais, sem orçamento). Ordem ${orcId}`);

  await client.query(
    `UPDATE dbxml_embarque_pedido SET codreq = $3, status = '1' WHERE emb_id = $1 AND melo = $2`,
    [p.embId, p.melo, String(orcId)],
  );
  return { reqId, orcId, itens: itens.length, total: Math.round(total * 100) / 100 };
}
