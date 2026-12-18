import { NextApiRequest, NextApiResponse } from 'next';
import { queryWithReleaseFilial } from '@/lib/pg';

/**
 * Consultas do menu do botão direito da tela de Produtos (Delphi UNIPRODUTO).
 *
 * GET /api/produtos/consultas?tipo=...&codprod=...
 *
 * tipo:
 *  - pedidos-fabrica      (Ctrl+B) GERAL.PRODUTO_PEDIDO_FABRICA
 *  - entradas             (Ctrl+N) TEMP1.ENTRADAS_PRODUTO — &dtini=YYYY-MM-DD&dtfim=YYYY-MM-DD
 *  - saidas-cliente       (Ctrl+S) GARANTIA.VENDAS_PARA_CLIENTE tipo 'T' — &codcli=
 *  - reservas             (Ctrl+R) reserva do produto por armazém
 *  - pendencias-produto   PENDENCIA.OBTER_PENDENCIAS('2', codprod)
 *  - pendencias-cliente   PENDENCIA.OBTER_PENDENCIAS('1', codcli) — &codcli=
 *
 * Datas saem como texto (to_char) — DATE do PG convertido em Date vira o dia anterior.
 */

const TIPOS = [
  'pedidos-fabrica',
  'entradas',
  'saidas-cliente',
  'reservas',
  'pendencias-produto',
  'pendencias-cliente',
] as const;
type Tipo = (typeof TIPOS)[number];

const DATA = (expr: string) => `to_char(${expr}, 'DD/MM/YYYY')`;

/**
 * Pedidos na Fábrica.
 * Parte 1 (A/P): itens de ordem/requisição não canceladas com saldo
 *   (quantidade - atendida). Parte 2 (T): NF já associada à ordem no web e
 *   ainda sem entrada gerada — no Oracle o atendido é somado na associação; no
 *   web só ao gerar a entrada, por isso o "em trânsito" é descontado do saldo.
 */
const SQL_PEDIDOS_FABRICA = `
WITH transito AS (
  SELECT pa.req_id AS orc_id, e.nnf, SUM(pa.quantidade) AS qtd
    FROM nfe_item_associacao a
    JOIN nfe_item_pedido_associacao pa ON pa.nfe_associacao_id = a.id
    JOIN dbnfe_ent e ON e.codnfe_ent = a.nfe_id
   WHERE a.produto_cod = $1 AND a.status = 'ASSOCIADO'
     AND NOT EXISTS (SELECT 1 FROM dbent d WHERE d.chave = e.chave AND d.status <> 'C')
   GROUP BY pa.req_id, e.nnf
), base AS (
  SELECT orc.orc_id, req.req_data,
         COALESCE(orc.orc_previsao_chegada, req.req_previsao_chegada) AS previsao,
         req.req_unm_id_entrega, req.req_unm_id_destino,
         itr.itr_quantidade,
         COALESCE(itr.itr_quantidade_atendida, 0)
           + COALESCE((SELECT SUM(t.qtd) FROM transito t WHERE t.orc_id = orc.orc_id), 0) AS atendida
    FROM cmp_ordem_compra orc
    JOIN cmp_requisicao req    ON req.req_id = orc.orc_req_id AND req.req_versao = orc.orc_req_versao
    JOIN cmp_it_requisicao itr ON itr.itr_req_id = req.req_id AND itr.itr_req_versao = req.req_versao
   WHERE itr.itr_codprod = $1 AND req.req_status <> 'C' AND orc.orc_status <> 'C'
)
SELECT codreq, ${DATA('data')} AS data, ${DATA('previsao')} AS previsao, quant, quantprev,
       status, locentrega, dest, nf
  FROM (
    SELECT b.orc_id::text AS codreq, b.req_data::date AS data, b.previsao::date AS previsao,
           b.itr_quantidade - b.atendida AS quant, b.itr_quantidade AS quantprev,
           CASE WHEN b.atendida = 0 THEN 'A' WHEN b.atendida = b.itr_quantidade THEN 'F' ELSE 'P' END AS status,
           ue.unm_sigla AS locentrega, ud.unm_sigla AS dest, NULL::text AS nf
      FROM base b
      LEFT JOIN cad_unidade_melo ue ON ue.unm_id = b.req_unm_id_entrega
      LEFT JOIN cad_unidade_melo ud ON ud.unm_id = b.req_unm_id_destino
     WHERE b.itr_quantidade <> b.atendida
    UNION ALL
    SELECT b.orc_id::text, b.req_data::date, b.previsao::date, t.qtd, b.itr_quantidade, 'T',
           ue.unm_sigla, ud.unm_sigla, t.nnf::text
      FROM base b
      JOIN transito t ON t.orc_id = b.orc_id
      LEFT JOIN cad_unidade_melo ue ON ue.unm_id = b.req_unm_id_entrega
      LEFT JOIN cad_unidade_melo ud ON ud.unm_id = b.req_unm_id_destino
  ) x
 ORDER BY dest, x.data DESC`;

/** Entradas do Produto no período (todas as origens, exceto canceladas). */
const SQL_ENTRADAS = `
SELECT e.codent, ${DATA('e.dtent::date')} AS dtent, e.nroform, e.nrodi,
       CASE e.status WHEN 'F' THEN 'FECHADA' WHEN 'C' THEN 'CANCELADA' ELSE 'ABERTA' END AS status,
       ie.quant, ie.prunit, ie.prunitnf, e.obs, e.nrocon
  FROM dbent e
  JOIN dbitent ie ON ie.codent = e.codent
 WHERE ie.codprod = $1
   AND e.dtent::date >= $2::date AND e.dtent::date <= $3::date
   AND e.status <> 'C'
 ORDER BY e.codent DESC`;

/** Saída para cliente: vendas tipo 1/2, NFs (tipofat 1) e faturas sem NF (tipofat 3). */
const SQL_SAIDAS_CLIENTE = `
SELECT t.coddoc, ${DATA('t.data')} AS data, t.qtd, t.prunit, t.total
  FROM (
    SELECT 'D' || v.tipo || v.nrovenda AS coddoc, v.data::date AS data, iv.qtd::numeric AS qtd,
           iv.prunit, iv.qtd * iv.prunit AS total
      FROM dbvenda v JOIN dbitvenda iv ON iv.codvenda = v.codvenda
     WHERE v.codcli = $2 AND iv.codprod = $1 AND v.cancel = 'N' AND v.tipo IN ('1', '2')
    UNION
    SELECT 'NF' || f.nroform, f.data::date, p.qtde::numeric, p.prunit, p.qtde * p.prunit
      FROM dbfatura f JOIN dbprodfat p ON p.codfat = f.codfat
     WHERE f.codcli = $2 AND p.codprod = $1 AND f.cancel = 'N' AND f.tipofat = '1'
    UNION
    SELECT 'F' || f.codfat, f.data::date, p.qtde::numeric, p.prunit, p.qtde * p.prunit
      FROM dbfatura f JOIN dbprodfat p ON p.codfat = f.codfat
     WHERE f.codcli = $2 AND p.codprod = $1 AND f.cancel = 'N' AND f.tipofat = '3'
  ) t
 ORDER BY t.data DESC, t.coddoc DESC`;

/**
 * Reservas. No Delphi a grade lia pré-notas de balcão (dbprenota/dbitprenota),
 * fluxo sem uso desde 2009 e sem tabelas no PG. A reserva real hoje é a da
 * entrada aguardando alocação no armazém e, desde a migration 141, a reserva das
 * vendas ainda não separadas e as peças na expedição — mostradas por armazém.
 */
const SQL_RESERVAS = `
SELECT ap.arp_arm_id AS armazem, COALESCE(a.arm_descricao, '') AS descricao,
       COALESCE(ap.arp_qtest, 0) AS qtest,
       COALESCE(ap.arp_qtest_reservada, 0) + ap.arp_qtest_reserva_venda AS reservada,
       COALESCE(ap.arp_qtest_reservada, 0) AS reservada_entrada,
       ap.arp_qtest_reserva_venda AS reservada_venda,
       ap.arp_qtest_expedicao AS expedicao,
       ap.arp_qtest_livre AS expedicao_livre,
       COALESCE(ap.arp_disponivel, 0) AS disponivel
  FROM cad_armazem_produto ap
  LEFT JOIN cad_armazem a ON a.arm_id = ap.arp_arm_id
 WHERE ap.arp_codprod = $1
   AND (COALESCE(ap.arp_qtest_reservada, 0) <> 0 OR ap.arp_qtest_reserva_venda <> 0 OR ap.arp_qtest_expedicao <> 0)
 ORDER BY ap.arp_arm_id`;

/**
 * Pendências do produto. LEFT JOIN na venda: o PG ainda não tem o histórico de
 * vendas antigo (2001–2015), e com INNER JOIN essas pendências sumiriam.
 */
const SQL_PENDENCIAS_PRODUTO = `
SELECT pend.codvenda, ven.nrovenda, ${DATA('ven.data::date')} AS data, ven.tipo, pend.qtd,
       cli.nome, ven.codcli
  FROM dbpend pend
  LEFT JOIN dbvenda ven ON ven.codvenda = pend.codvenda
  LEFT JOIN dbclien cli ON cli.codcli = ven.codcli
 WHERE pend.codprod = $1
 ORDER BY ven.codcli NULLS LAST, pend.codvenda`;

const SQL_PENDENCIAS_CLIENTE = `
SELECT ven.codvenda, ven.nrovenda, ven.tipo, ${DATA('ven.data::date')} AS data,
       prod.codprod, prod.ref, mar.descr AS marca, pend.qtd
  FROM dbvenda ven
  JOIN dbpend pend ON pend.codvenda = ven.codvenda
  JOIN dbprod prod ON prod.codprod = pend.codprod
  LEFT JOIN dbmarcas mar ON mar.codmarca = prod.codmarca
 WHERE ven.codcli = $1
 ORDER BY ven.codvenda`;

const SQL_CABECALHO = `
SELECT p.codprod, p.ref, p.descr, m.descr AS marca,
       COALESCE(p.qtest, 0) AS qtest, COALESCE(p.qtdreservada, 0) AS qtdreservada,
       COALESCE(p.qtest, 0) - COALESCE(p.qtdreservada, 0) AS qtdisponivel
  FROM dbprod p LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
 WHERE p.codprod = $1`;

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const dataValida = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Método não permitido' });
  }

  const tipo = str(req.query.tipo) as Tipo;
  if (!TIPOS.includes(tipo)) {
    return res.status(400).json({ error: 'Tipo de consulta inválido' });
  }
  const codprod = str(req.query.codprod);
  const codcliBruto = str(req.query.codcli);
  // Código de cliente tem 5 dígitos (StrZero no Delphi).
  const codcli = /^\d+$/.test(codcliBruto) ? codcliBruto.padStart(5, '0') : codcliBruto;

  const precisaProduto = tipo !== 'pendencias-cliente';
  const precisaCliente = tipo === 'saidas-cliente' || tipo === 'pendencias-cliente';
  if (precisaProduto && !codprod) {
    return res.status(400).json({ error: 'Código do produto é obrigatório' });
  }
  if (precisaCliente && !codcli) {
    return res.status(400).json({ error: 'Informe o cliente' });
  }

  try {
    const produto = codprod
      ? (await queryWithReleaseFilial(req, SQL_CABECALHO, [codprod])).rows[0] ?? null
      : null;

    let cliente: { codcli: string; nome: string } | null = null;
    if (precisaCliente) {
      cliente =
        (await queryWithReleaseFilial(req, 'SELECT codcli, nome FROM dbclien WHERE codcli = $1', [codcli]))
          .rows[0] ?? null;
      if (!cliente) {
        return res.status(404).json({ error: `Cliente ${codcli} não encontrado` });
      }
    }

    let rows: any[] = [];
    switch (tipo) {
      case 'pedidos-fabrica':
        rows = (await queryWithReleaseFilial(req, SQL_PEDIDOS_FABRICA, [codprod])).rows;
        break;
      case 'entradas': {
        const dtini = str(req.query.dtini);
        const dtfim = str(req.query.dtfim);
        if (!dataValida(dtini) || !dataValida(dtfim)) {
          return res.status(400).json({ error: 'Informe o período' });
        }
        rows = (await queryWithReleaseFilial(req, SQL_ENTRADAS, [codprod, dtini, dtfim])).rows;
        break;
      }
      case 'saidas-cliente':
        rows = (await queryWithReleaseFilial(req, SQL_SAIDAS_CLIENTE, [codprod, codcli])).rows;
        break;
      case 'reservas':
        rows = (await queryWithReleaseFilial(req, SQL_RESERVAS, [codprod])).rows;
        break;
      case 'pendencias-produto':
        rows = (await queryWithReleaseFilial(req, SQL_PENDENCIAS_PRODUTO, [codprod])).rows;
        break;
      case 'pendencias-cliente':
        rows = (await queryWithReleaseFilial(req, SQL_PENDENCIAS_CLIENTE, [codcli])).rows;
        break;
    }

    return res.status(200).json({ produto, cliente, rows });
  } catch (error: any) {
    console.error(`Erro na consulta de produto (${tipo}):`, error);
    return res.status(500).json({ error: error?.message || 'Erro ao consultar' });
  }
}
