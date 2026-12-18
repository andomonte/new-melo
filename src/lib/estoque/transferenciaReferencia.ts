/**
 * Transferência por Referência (Estoque) — porte do Delphi frmTransferenciadeReferencia
 * (enviarNfe.dll → PRODUTO.TRANSFERIR_REF + ENTRADASEFAZ / ARMAZEM).
 *
 * Passa `q` unidades do estoque de um produto (origem) para outro (destino), no mesmo armazém,
 * com duas NF-e da Melo para ela mesma (cliente 00002):
 *
 *  Etapa 1 — `iniciarTransferencia` (uma transação):
 *    venda (pré-pedido 'P', operação 5, vendedor 00025, já 'F') do ORIGEM ao prcompra dele,
 *    com baixa de dbprod.qtest e do armazém; documento interno (dbdocinterno) do DESTINO ao
 *    prcompra dele; fatura de saída 5949 (tipodoc 'V') e fatura de entrada 1949 (tipodoc 'I').
 *  Etapa 2 — NF-e de saída e depois a de entrada (lib/fiscal/nfeTransfReferencia.ts).
 *  Etapa 3 — `gerarEntradaTransferencia` (uma transação): entrada (dbent/dbitent, credor 01103,
 *    operação 10 OUTROS, chave da NF 1949) já fechada e alocada; credita o DESTINO no armazém.
 *    O custo do destino NÃO é recalculado (operação OUTROS, como no Delphi).
 *
 * Diferenças decididas com o usuário (08/12/2026): não soma o total no dbclien.debito do 00002
 * (o Delphi soma); "Desfazer" cancela as duas NF-e e estorna tudo.
 * Controle de cada transferência: est_transf_referencia (migration 132).
 */
import { conferirBloqueioInventario } from '@/lib/estoque/bloqueioInventario';
import { proximoNroForm } from '@/lib/faturamento/gerarNumeracaoFatura';
import { creditarSemReserva } from '@/lib/compras/estoqueEntrada';

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number | null }> };

export const CLIENTE_MELO = '00002';
export const CREDOR_MELO = '01103';
const VENDEDOR = '00025'; // EXTRA
const TRANSP_FATURA = '00051';
const TRANSP_ENTRADA = '00021';
// Texto do Delphi (com o erro de digitação original): é por ele que os relatórios acham a operação.
export const OBS_TRANSF = 'TRANSFERENCIA DE REFERNCIA';
export const OBS_ENTRADA = 'ENTRADA AUTOMATICA TRANS.REF';
const NATOP_SAIDA = 'OUTRA SAIDA DE MERCADORIA OU P'; // sem acento, como o Delphi
const NATOP_ENTRADA = 'OUTRA ENTRADA DE MERCADORIA OU';

export type StatusTransf =
  | 'FATURADA'
  | 'SAIDA_AUTORIZADA'
  | 'ENTRADA_AUTORIZADA'
  | 'CONCLUIDA'
  | 'ESTORNADA'
  | 'DESFEITA';

export interface ProdutoTransf {
  codprod: string;
  ref: string;
  descr: string;
  marca: string;
  prcompra: number;
  /** em inventário, bloqueado para movimentar no armazém */
  bloqueado: boolean;
  armId: number;
  armDescricao: string;
  disponivel: number;
}

const r2 = (v: number) => Math.round((Number(v) + Number.EPSILON) * 100) / 100;

/** Dados do produto para a tela (preço de custo, situação e disponível no armazém). */
export async function dadosProdutoTransf(db: Db, codprod: string, armId: number): Promise<ProdutoTransf | null> {
  const r = (await db.query(
    `SELECT p.codprod, p.ref, p.descr, COALESCE(m.descr,'') AS marca, COALESCE(p.prcompra,0) AS prcompra,
            COALESCE(ap.arp_bloqueado, 'N') = 'S' AS bloqueado, a.arm_id, a.arm_descricao,
            COALESCE(ap.arp_qtest, 0) - COALESCE(ap.arp_qtest_reservada, 0) - COALESCE(ap.arp_qtest_reserva_venda, 0) AS disponivel
       FROM dbprod p
       LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
       LEFT JOIN cad_armazem a ON a.arm_id = $2
       LEFT JOIN cad_armazem_produto ap ON ap.arp_codprod = p.codprod AND ap.arp_arm_id = $2
      WHERE p.codprod = $1`,
    [codprod, armId],
  )).rows[0];
  if (!r) return null;
  return {
    codprod: r.codprod,
    ref: String(r.ref ?? '').trim(),
    descr: String(r.descr ?? '').trim(),
    marca: String(r.marca ?? '').trim(),
    prcompra: Number(r.prcompra) || 0,
    bloqueado: !!r.bloqueado,
    armId,
    armDescricao: String(r.arm_descricao ?? '').trim(),
    disponivel: Number(r.disponivel) || 0,
  };
}

/** Só Manaus: o cliente 00002 / credor 01103 do Delphi são os da Melo AM. */
async function conferirEmpresa(db: Db) {
  const emp = (await db.query(
    `SELECT uf, cgc FROM dadosempresa
      ORDER BY (regexp_replace(COALESCE(cgc,''),'\\D','','g') LIKE '04618302%') DESC, cgc LIMIT 1`,
  )).rows[0];
  if (String(emp?.uf ?? '').toUpperCase() !== 'AM') {
    throw new Error('Transferência por referência só está liberada para Manaus.');
  }
  return emp;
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

interface LinhaFatura {
  codfat: string;
  nroform: string;
  tipodoc: 'V' | 'I';
  cfop: '5949' | '1949';
  natOp: string;
  prod: any; // linha de dbprod
  qtd: number;
  prunit: number;
  codvenda: string | null;
  codint: string | null;
}

/** dbfatura + dbprodfat no formato das faturas de transferência do Delphi (sem imposto). */
async function gravarFatura(db: Db, f: LinhaFatura) {
  const total = r2(f.qtd * f.prunit);
  const origem = String(f.prod.strib ?? '0').trim().charAt(0) || '0';
  const saida = f.tipodoc === 'V';
  await db.query(
    `INSERT INTO dbfatura (
       codfat, cod_banco, codvend, codtransp, cod_conta, serie, nroform, nro_formulario, totalnf, tipofat,
       data, tiponf, codcli, cancel, totalprod, totalipi, baseicms, baseicms_subst, icms, ipi, tipodest,
       descrcfop, cfop1, tipodoc, valoricms_subst, desconto, acrescimo, totalfat, kickback, nfs, totalfrete,
       destfrete, import, insc07, valor_icms, desconto_nf, acrescimo_nf, frete_nf, agp, cobranca,
       zerar_ipi, zerar_icms, zerar_substituicao, mva_antecipado, despesa, descontosuframa,
       totalprodsuframa, totalicmsdesconto, valor_pis, valor_cofins, origem, denegada, info_compl)
     VALUES ($1,'0000',$2,$3,'0000','1',$4,$5,$6,'1',
       CURRENT_DATE,'A',$7,'N',$6,0,0,0,0,'N','M',
       $8,$9,$10,0,0,0,$6,'N','N',0,
       '1','N','N',0,'N','N','N','N','N',
       'S','S','S',0,0,'N',
       $6,0,0,0,'N','N',$11)`,
    [
      f.codfat, VENDEDOR, TRANSP_FATURA, f.nroform, Number(f.nroform), total, CLIENTE_MELO,
      f.natOp, f.cfop, f.tipodoc, 'TRANSFERENCIA DE REFERENCIA',
    ],
  );
  await db.query(
    `INSERT INTO dbprodfat (
       codprod, codfat, prunit, qtde, descr, codvenda, codint, icms, ipi, cfop, totalipi, baseicms, totalicms,
       mva, basesubst_trib, totalsubst_trib, ref, ncm, baseipi, icmsinterno_dest, icmsexterno_orig,
       totalproduto, totalicmsdesconto, cstipi, cstpis, pis, cstcofins, cofins, basepis, valorpis,
       basecofins, valorcofins, csticms, fretebase, acrescimo, freteicms, desconto, cest, nroitemnfe,
       aliquota_icms, aliquota_ipi)
     VALUES ($1,$2,$3,$4,$5,$6,$7,0,0,$8,0,0,0,
       0,0,0,$9,$10,0,0,0,
       $11,0,$12,$13,0,$13,0,$14,0,
       $14,0,$15,0,0,0,0,$16,1,
       0,0)`,
    [
      f.prod.codprod, f.codfat, f.prunit, f.qtd, String(f.prod.descr ?? '').slice(0, 60), f.codvenda, f.codint,
      f.cfop, String(f.prod.ref ?? '').slice(0, 20) || null, String(f.prod.clasfiscal ?? '').replace(/\D/g, '') || null,
      total,
      saida ? '55' : '05', // IPI: 55 (saída) / 05 (entrada), como as notas do Delphi
      saida ? '49' : '08', // PIS/COFINS
      saida ? 0 : total,
      `${origem}${saida ? '40' : '60'}`, // ICMS: origem do produto + 40 (saída) / 60 (entrada)
      f.prod.cest ? String(f.prod.cest) : null,
    ],
  );
}

export interface ParamsTransf {
  codprodOrigem: string;
  codprodDestino: string;
  qtd: number;
  armId: number;
  codusr: string | null;
  usuario: string;
  schema: string;
}

/** Etapa 1 (na transação do chamador). Devolve o id da transferência. */
export async function iniciarTransferencia(db: Db, p: ParamsTransf): Promise<number> {
  const qtd = Number(p.qtd);
  if (!p.codprodOrigem || !p.codprodDestino) throw new Error('SELECIONE OS PRODUTOS PARA A TRANSFERÊNCIA.');
  if (p.codprodOrigem === p.codprodDestino) throw new Error('TRANSFERÊNCIA SOMENTE COM PRODUTOS DIFERENTES.');
  if (!Number.isInteger(qtd) || qtd <= 0) throw new Error('QUANTIDADE DE TRANSFERÊNCIA DEVE SER MAIOR QUE ZERO.');
  const emp = await conferirEmpresa(db);

  const prods = (await db.query(
    `SELECT * FROM dbprod WHERE codprod = ANY($1::text[]) ORDER BY codprod FOR UPDATE`,
    [[p.codprodOrigem, p.codprodDestino]],
  )).rows;
  const orig = prods.find((x: any) => x.codprod === p.codprodOrigem);
  const dest = prods.find((x: any) => x.codprod === p.codprodDestino);
  if (!orig) throw new Error(`Produto de origem ${p.codprodOrigem} não encontrado.`);
  if (!dest) throw new Error(`Produto de destino ${p.codprodDestino} não encontrado.`);
  for (const x of [orig, dest]) {
    if (!(Number(x.prcompra) > 0)) throw new Error(`PREÇO DE CUSTO DO PRODUTO ${x.ref} DEVE SER MAIOR QUE ZERO.`);
  }
  const arm = (await db.query(`SELECT arm_id FROM cad_armazem WHERE arm_id = $1`, [p.armId])).rows[0];
  if (!arm) throw new Error(`Armazém ${p.armId} não encontrado.`);
  await conferirBloqueioInventario(db, [orig.codprod, dest.codprod], p.armId);

  const ap = (await db.query(
    `SELECT COALESCE(arp_qtest,0) AS qtest,
            COALESCE(arp_qtest_reservada,0) + COALESCE(arp_qtest_reserva_venda,0) AS reservada
       FROM cad_armazem_produto WHERE arp_codprod = $1 AND arp_arm_id = $2 FOR UPDATE`,
    [orig.codprod, p.armId],
  )).rows[0];
  const disponivel = ap ? Number(ap.qtest) - Number(ap.reservada) : 0;
  if (disponivel < qtd) {
    throw new Error(
      `QUANTIDADE DE TRANSFERÊNCIA MAIOR QUE O ESTOQUE. Em estoque no armazém: ${disponivel}; digitada: ${qtd}.`,
    );
  }
  const okCli = (await db.query(`SELECT 1 FROM dbclien WHERE codcli = $1`, [CLIENTE_MELO])).rowCount;
  if (!okCli) throw new Error(`Cliente ${CLIENTE_MELO} (Melo AM) não cadastrado.`);

  const prOrig = r2(Number(orig.prcompra));
  const prDest = r2(Number(dest.prcompra));
  const totalSaida = r2(qtd * prOrig);
  const totalEntrada = r2(qtd * prDest);

  // 1) venda do origem (já fechada: não entra em fila de faturamento, caixa nem separação)
  await db.query(`SELECT pg_advisory_xact_lock(hashtext('dbvenda_codvenda'))`);
  const ids = (await db.query(
    `SELECT LPAD((COALESCE(MAX(NULLIF(regexp_replace(codvenda,'\\D','','g'),'')::bigint),0)+1)::text, 9, '0') AS codvenda,
            (SELECT LPAD((COALESCE(MAX(NULLIF(regexp_replace(nrovenda,'\\D','','g'),'')::bigint),0)+1)::text, 9, '0')
               FROM dbvenda WHERE tipo = 'P') AS nrovenda
       FROM dbvenda`,
  )).rows[0];
  const codvenda: string = ids.codvenda;
  await db.query(
    `INSERT INTO dbvenda
       (operacao, codvenda, codusr, codvend, nrovenda, codcli, data, total, pedido, status, transp, obs,
        tipo_desc, tipo, tele, cancel, statusest, impresso, vlrfrete, codtptransp, bloqueada,
        estoque_virtual, numeroserie, statuspedido, dtupdate)
     VALUES (5, $1, $2, $3, $4, $5, now(), $6, NULL, 'F', 'CLIENTE RETIRA', $7,
             '1', 'P', 'N', 'N', 'N', 'N', 0, '001', '0',
             'N', 'SO PRENOTA TEM NUMERO DE SERIE', NULL, now())`,
    [codvenda, p.codusr, VENDEDOR, ids.nrovenda, CLIENTE_MELO, totalSaida, OBS_TRANSF],
  );
  await db.query(
    `INSERT INTO dbitvenda
       (codprod, codvenda, qtd, prunit, demanda, descr, comissao, codvend, prcompra, prmedio,
        comissaovend, comissao_operador, desconto, arm_id, ref)
     VALUES ($1, $2, $3, $4, 'N', $5, 0, $6, $4, 0, 0, 0, 0, $7, $8)`,
    [orig.codprod, codvenda, qtd, prOrig, String(orig.descr ?? '').slice(0, 60), VENDEDOR, p.armId, orig.ref ?? null],
  );
  await db.query(`INSERT INTO dbvvend (codvenda, codvend, operador) VALUES ($1, $2, 'N')`, [codvenda, VENDEDOR]);

  // baixa do origem (produto e armazém; a reserva não muda — VENDAS.SALVAR_VENDA)
  await db.query(`UPDATE dbprod SET qtest = COALESCE(qtest,0) - $1, dtvenda = CURRENT_DATE WHERE codprod = $2`,
    [qtd, orig.codprod]);
  await db.query(
    `UPDATE cad_armazem_produto SET arp_qtest = COALESCE(arp_qtest,0) - $1 WHERE arp_codprod = $2 AND arp_arm_id = $3`,
    [qtd, orig.codprod, p.armId],
  );

  // 2) documento interno do destino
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
     VALUES ($1, $2, $3, $4, CURRENT_DATE, 'CLIENTE RETIRA', $5, $6, '1', '0', 'N')`,
    [codint, p.codusr, VENDEDOR, CLIENTE_MELO, OBS_TRANSF, totalEntrada],
  );
  await db.query(
    `INSERT INTO dbitdocinterno (codint, codprod, qtd, prunit, descr) VALUES ($1, $2, $3, $4, $5)`,
    [codint, dest.codprod, qtd, prDest, String(dest.descr ?? '').slice(0, 60)],
  );

  // 3) fatura de saída (5949) — fecha a venda
  const codfatSaida = await proximoCodfat(db);
  const nroSaida = await proximoNroForm(db, { serie: '1', insc07: 'N', cgc: emp.cgc, schema: p.schema });
  await gravarFatura(db, {
    codfat: codfatSaida, nroform: nroSaida, tipodoc: 'V', cfop: '5949', natOp: NATOP_SAIDA,
    prod: orig, qtd, prunit: prOrig, codvenda, codint: null,
  });
  await db.query(
    `INSERT INTO fatura_venda (codfat, codvenda, data_associacao, usuario_associacao, status)
     VALUES ($1, $2, NOW(), $3, 'ativo')`,
    [codfatSaida, codvenda, p.codusr],
  );
  await db.query(
    `INSERT INTO dbfecharvendas (codvenda, codfat, data, status) VALUES ($1, $2, CURRENT_DATE, '1')`,
    [codvenda, codfatSaida],
  );
  await db.query(`UPDATE dbprod_contabil SET estoque = COALESCE(estoque,0) - $1 WHERE codprod = $2`, [qtd, orig.codprod]);

  // 4) fatura de entrada (1949) — fecha o documento interno
  const codfatEntrada = String(Number(codfatSaida) + 1).padStart(9, '0');
  const nroEntrada = String(Number(nroSaida) + 1).padStart(9, '0');
  await gravarFatura(db, {
    codfat: codfatEntrada, nroform: nroEntrada, tipodoc: 'I', cfop: '1949', natOp: NATOP_ENTRADA,
    prod: dest, qtd, prunit: prDest, codvenda: null, codint,
  });
  await db.query(`UPDATE dbdocinterno SET status = 'F' WHERE codint = $1`, [codint]);

  const id = Number((await db.query(
    `INSERT INTO est_transf_referencia
       (usuario, codusr, codprod_origem, codprod_destino, qtd, arm_id, prunit_origem, prunit_destino,
        codvenda, codint, codfat_saida, codfat_entrada, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'FATURADA') RETURNING id`,
    [p.usuario.slice(0, 30), p.codusr, orig.codprod, dest.codprod, qtd, p.armId, prOrig, prDest,
     codvenda, codint, codfatSaida, codfatEntrada],
  )).rows[0].id);

  await db.query(
    `INSERT INTO dbacao (codusr, acao, tabela, obs, data) VALUES ($1, 'INCLUIR', 'TRANSF.REF', $2, now())`,
    [p.codusr, `ID:${id} ${orig.codprod}->${dest.codprod} QTD:${qtd} ARM:${p.armId} FAT:${codfatSaida}/${codfatEntrada}`],
  );
  return id;
}

/** Linha de controle travada para atualização. */
export async function carregarTransf(db: Db, id: number, travar = false) {
  const t = (await db.query(
    `SELECT * FROM est_transf_referencia WHERE id = $1 ${travar ? 'FOR UPDATE' : ''}`,
    [id],
  )).rows[0];
  if (!t) throw new Error(`Transferência ${id} não encontrada.`);
  return t;
}

export async function marcarStatus(db: Db, id: number, status: StatusTransf, mensagem: string | null) {
  await db.query(
    `UPDATE est_transf_referencia SET status = $2, mensagem = $3, atualizado_em = now() WHERE id = $1`,
    [id, status, mensagem],
  );
}

/** Etapa 3 (na transação do chamador): entrada do destino, já fechada e alocada. */
export async function gerarEntradaTransferencia(db: Db, id: number): Promise<string> {
  const t = await carregarTransf(db, id, true);
  if (t.status !== 'ENTRADA_AUTORIZADA') throw new Error(`Transferência ${id} não está pronta para a entrada (${t.status}).`);
  const nfe = (await db.query(
    `SELECT chave FROM dbfat_nfe WHERE codfat = $1 AND status = '100' LIMIT 1`, [t.codfat_entrada])).rows[0];
  if (!nfe?.chave) throw new Error('NF-e de entrada autorizada não encontrada.');
  const fat = (await db.query(`SELECT nroform, serie FROM dbfatura WHERE codfat = $1`, [t.codfat_entrada])).rows[0];
  const dest = (await db.query(`SELECT * FROM dbprod WHERE codprod = $1 FOR UPDATE`, [t.codprod_destino])).rows[0];
  const qtd = Number(t.qtd);
  const pr = Number(t.prunit_destino);
  const total = r2(qtd * pr);
  const origem = String(dest.strib ?? '0').trim().charAt(0) || '0';

  const codent = String(Number((await db.query(
    `SELECT COALESCE(MAX(codent::bigint), 0) AS n FROM dbent WHERE codent ~ '^[0-9]+$'`)).rows[0].n) + 1).padStart(9, '0');
  await db.query(
    `INSERT INTO dbent
       (codent, codusr, codtransp, cod_credor, dtent, nroform, serie, selo, cfop, icms, desconto, custofin,
        baseicms, totalnf, totalprod, totalipi, obs, status, origem, temcon, valordolar, temcusto, dtselo,
        dtnota, dtdi, import, verba_tmk, acrescimo, operacao, selecionada, zerar_ipi, zerar_st, chave,
        est_alocado, dtcontabil, romaneio)
     VALUES ($1,$2,$3,$4,now(),$5,$6,'0000000000','1949',0,0,0,
        0,$7,$7,0,$8,'F','A','N',0,'N',CURRENT_DATE,
        CURRENT_DATE,CURRENT_DATE,'N',0,0,10,'N','S','S',$9,
        1,CURRENT_DATE,'S')`,
    [codent, t.codusr, TRANSP_ENTRADA, CREDOR_MELO, fat?.nroform ?? null, fat?.serie ?? '1', total, OBS_ENTRADA, nfe.chave],
  );
  await db.query(
    `INSERT INTO dbitent
       (codent, codprod, codreq, prunit, quant, ipi, prcompraant, quantant, prunitnf, quant_filial, icms,
        base_ipi, valor_ipi, base_icms, valor_icms, base_icms_subst, valor_icms_subst, mva, quantnf, meianota,
        cfop, pis, cofins, ncm, csticms, cstipi, aliquota_pis, aliquota_cofins, basepis, basecofins, cstpis,
        cstcofins, totalproduto, totalicmsdesconto, aplicardescontoicms, qtd_transferido, prtransf, prcusto,
        fis_vprod, fis_custo, fis_icmscst, fis_ipicst, fis_piscst, fis_cofinscst, fis_basepis, fis_basecofins, fis_cest,
        prtransferencia_liquido, prtransferencia_bruto, prcusto_contabil, prcusto_fe, prcusto_zf)
     VALUES ($1,$2,'AUTOMATIC',$3,$4,0,$5,$6,$3,0,0,
        0,0,0,0,0,0,0,$4,'N',
        '1949',0,0,$7,$8,'05',0,0,0,0,'73',
        '73',$9,0,'N',0,$3,$3,
        $9,$9,$8,'05','08','08',$9,$9,$10,
        $3,$11,$3,$3,$12)`,
    [codent, dest.codprod, pr, qtd, Number(dest.prcompra) || pr, Number(dest.qtest) || 0,
     String(dest.clasfiscal ?? '').replace(/\D/g, '') || null, `${origem}60`, total, dest.cest ?? null,
     // Custos do item como ENTRADASEFAZ.CALCULAR_CUSTO faz para AM sem desconto/IPI/frete:
     // bruto = preço + 5% (importado: o próprio preço); zona franca = preço + 10,1%.
     String(dest.dolar ?? '').trim() === 'S' ? pr : r2(pr * 1.05), r2(pr * 1.101)],
  );
  await db.query(
    `INSERT INTO dbitent_armazem (codent, codprod, codreq, arm_id, qtd) VALUES ($1,$2,'AUTOMATIC',$3,$4)`,
    [codent, dest.codprod, t.arm_id, qtd],
  );
  // crédito do destino: produto, armazém (já alocado, sem reserva) e contábil
  await db.query(`UPDATE dbprod SET qtest = COALESCE(qtest,0) + $1 WHERE codprod = $2`, [qtd, dest.codprod]);
  await creditarSemReserva(db as any, dest.codprod, Number(t.arm_id), qtd);
  await db.query(`UPDATE dbprod_contabil SET estoque = COALESCE(estoque,0) + $1 WHERE codprod = $2`, [qtd, dest.codprod]);

  await db.query(
    `UPDATE est_transf_referencia SET codent = $2, status = 'CONCLUIDA', mensagem = NULL, atualizado_em = now() WHERE id = $1`,
    [id, codent],
  );
  await db.query(
    `INSERT INTO dbacao (codusr, acao, tabela, obs, data) VALUES ($1, 'INCLUIR', 'DBENT', $2, now())`,
    [t.codusr, `COD:${codent} TRANSF.REF ID:${id}`],
  );
  return codent;
}

/** Desfaz a etapa 1 (estoque do origem volta; venda, documento interno e faturas cancelados). */
async function estornarFaturamento(db: Db, t: any) {
  const qtd = Number(t.qtd);
  await db.query(`UPDATE dbprod SET qtest = COALESCE(qtest,0) + $1 WHERE codprod = $2`, [qtd, t.codprod_origem]);
  await creditarSemReserva(db as any, t.codprod_origem, Number(t.arm_id), qtd);
  await db.query(`UPDATE dbprod_contabil SET estoque = COALESCE(estoque,0) + $1 WHERE codprod = $2`, [qtd, t.codprod_origem]);
  await db.query(`UPDATE dbfatura SET cancel = 'S' WHERE codfat = ANY($1::text[])`, [[t.codfat_saida, t.codfat_entrada]]);
  await db.query(`UPDATE fatura_venda SET status = 'cancelado' WHERE codfat = $1 AND status = 'ativo'`, [t.codfat_saida]);
  await db.query(`DELETE FROM dbfecharvendas WHERE codfat = $1 AND codvenda = $2`, [t.codfat_saida, t.codvenda]);
  await db.query(`UPDATE dbvenda SET cancel = 'S' WHERE codvenda = $1`, [t.codvenda]);
  await db.query(`UPDATE dbdocinterno SET cancel = 'S' WHERE codint = $1`, [t.codint]);
}

/** Desfaz a etapa 3 (entrada cancelada e estoque do destino debitado). Exige saldo livre no armazém. */
async function estornarEntrada(db: Db, t: any) {
  const qtd = Number(t.qtd);
  const ap = (await db.query(
    `SELECT COALESCE(arp_qtest, 0) - COALESCE(arp_qtest_reservada, 0) - COALESCE(arp_qtest_reserva_venda, 0) AS livre
       FROM cad_armazem_produto WHERE arp_codprod = $1 AND arp_arm_id = $2 FOR UPDATE`,
    [t.codprod_destino, t.arm_id],
  )).rows[0];
  const livre = Number(ap?.livre ?? 0);
  if (livre < qtd) {
    throw new Error(`O produto de destino só tem ${livre} livre(s) no armazém; para desfazer são necessárias ${qtd}.`);
  }
  await db.query(`UPDATE dbent SET status = 'C' WHERE codent = $1`, [t.codent]);
  await db.query(`UPDATE dbprod SET qtest = COALESCE(qtest,0) - $1 WHERE codprod = $2`, [qtd, t.codprod_destino]);
  await db.query(
    `UPDATE cad_armazem_produto SET arp_qtest = COALESCE(arp_qtest,0) - $1 WHERE arp_codprod = $2 AND arp_arm_id = $3`,
    [qtd, t.codprod_destino, t.arm_id],
  );
  await db.query(`UPDATE dbprod_contabil SET estoque = COALESCE(estoque,0) - $1 WHERE codprod = $2`, [qtd, t.codprod_destino]);
}

/** Saldo livre do destino para desfazer (conferido ANTES de cancelar as notas na SEFAZ). */
export async function conferirSaldoParaDesfazer(db: Db, t: any) {
  if (t.status !== 'CONCLUIDA') return;
  const livre = Number((await db.query(
    `SELECT COALESCE(arp_qtest, 0) - COALESCE(arp_qtest_reservada, 0) - COALESCE(arp_qtest_reserva_venda, 0) AS livre
       FROM cad_armazem_produto WHERE arp_codprod = $1 AND arp_arm_id = $2`,
    [t.codprod_destino, t.arm_id],
  )).rows[0]?.livre ?? 0);
  if (livre < Number(t.qtd)) {
    throw new Error(`O produto de destino só tem ${livre} livre(s) no armazém; para desfazer são necessárias ${Number(t.qtd)}.`);
  }
}

/**
 * Estorno final (na transação do chamador), depois que as NF-e autorizadas foram canceladas.
 * `status` final: ESTORNADA (NF de saída rejeitada, nada autorizado) ou DESFEITA (pelo usuário).
 */
export async function estornarTransferencia(
  db: Db,
  id: number,
  final: 'ESTORNADA' | 'DESFEITA',
  info: { usuario: string; codusr: string | null; motivo?: string | null; mensagem?: string | null },
) {
  const t = await carregarTransf(db, id, true);
  if (t.status === 'ESTORNADA' || t.status === 'DESFEITA') throw new Error('Esta transferência já foi desfeita.');
  const autorizadas = (await db.query(
    `SELECT codfat FROM dbfat_nfe WHERE codfat = ANY($1::text[]) AND status = '100'`,
    [[t.codfat_saida, t.codfat_entrada]],
  )).rows;
  if (autorizadas.length) {
    throw new Error(`Há NF-e autorizada não cancelada (fatura ${autorizadas.map((r: any) => r.codfat).join(', ')}).`);
  }
  if (t.status === 'CONCLUIDA' && t.codent) await estornarEntrada(db, t);
  await estornarFaturamento(db, t);
  await db.query(
    `UPDATE est_transf_referencia
        SET status = $2::varchar, mensagem = $3, atualizado_em = now(),
            desfeita_em = CASE WHEN $2::varchar = 'DESFEITA' THEN now() END,
            desfeita_por = CASE WHEN $2::varchar = 'DESFEITA' THEN $4 END,
            motivo_desfazer = $5
      WHERE id = $1`,
    [id, final, info.mensagem ?? null, info.usuario.slice(0, 30), info.motivo ?? null],
  );
  await db.query(
    `INSERT INTO dbacao (codusr, acao, tabela, obs, data) VALUES ($1, 'ESTORNAR', 'TRANSF.REF', $2, now())`,
    [info.codusr, `ID:${id} ${final} ${String(info.motivo ?? info.mensagem ?? '').slice(0, 150)}`],
  );
}
