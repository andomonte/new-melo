import type { PoolClient } from 'pg';
import { creditoVigente } from '@/lib/vendas/creditoTemporario';

/**
 * Análise financeira do cliente para o Financeiro decidir o crédito — o que o Zoom do Cliente do
 * Delphi mostra (CLIENTE.DADOS_ZOOM_CLIENTE, COMPORTAMENTO_PGTO, TITULOS_RECEBER,
 * CLIENTE_ZOOM_ESTATISTICA_COMPR) + o motivo do bloqueio (REGRAS_VENDAS.SEM_LIMITE_FINANCEIRO).
 *
 * dbreceb: valor_pgto = valor do título; valor_rec = valor recebido; rec 'S' = recebido.
 */

const ABERTO = `COALESCE(r.rec, 'N') <> 'S' AND COALESCE(r.cancel, 'N') <> 'S'`;
const n = (v: unknown) => Math.round((Number(v) || 0) * 100) / 100;

/** Motivo do bloqueio hoje: atraso (título vencido em aberto) e/ou falta de saldo para a venda. */
export async function motivoBloqueio(client: PoolClient, codcli: string, valorVenda: number) {
  const r = await client.query(
    `SELECT COALESCE(c.limite, 0) AS limite, COALESCE(c.debito, 0) AS debito, COALESCE(c.atraso, 0) AS atraso_permitido,
            c.claspgto,
            (SELECT COUNT(*) FROM dbreceb r WHERE r.codcli = c.codcli AND ${ABERTO} AND r.dt_venc < CURRENT_DATE) AS qtd_vencidos,
            (SELECT COALESCE(SUM(r.valor_pgto - COALESCE(r.valor_rec, 0)), 0) FROM dbreceb r
              WHERE r.codcli = c.codcli AND ${ABERTO} AND r.dt_venc < CURRENT_DATE) AS valor_vencido,
            (SELECT MAX(CURRENT_DATE - r.dt_venc) FROM dbreceb r
              WHERE r.codcli = c.codcli AND ${ABERTO} AND r.dt_venc < CURRENT_DATE) AS dias_atraso
       FROM dbclien c WHERE c.codcli = $1`,
    [codcli],
  );
  const c = r.rows[0];
  if (!c) return null;
  const limite = n(c.limite);
  const debito = n(c.debito);
  const saldo = n(limite - debito);
  const diasAtraso = Number(c.dias_atraso || 0);
  const atraso = Number(c.qtd_vencidos || 0) > 0;
  const faltaSaldo = n(Math.max(valorVenda - Math.max(saldo, 0), 0));
  const semSaldo = faltaSaldo > 0;
  const partes: string[] = [];
  if (atraso) partes.push(`ATRASO: ${c.qtd_vencidos} título(s) vencido(s), R$ ${n(c.valor_vencido).toFixed(2)}, há ${diasAtraso} dia(s)`);
  if (semSaldo) partes.push(`FALTA DE SALDO: saldo R$ ${saldo.toFixed(2)} para venda de R$ ${n(valorVenda).toFixed(2)} (faltam R$ ${faltaSaldo.toFixed(2)})`);
  return {
    atraso,
    semSaldo,
    motivo: atraso && semSaldo ? 'ATRASO_SALDO' : atraso ? 'ATRASO' : semSaldo ? 'SALDO' : 'NENHUM',
    descricao: partes.length ? partes.join(' + ') : 'Sem bloqueio hoje: o cliente não tem título vencido e o saldo cobre a venda.',
    limite,
    debito,
    saldo,
    faltaSaldo,
    diasAtraso,
    atrasoPermitido: Number(c.atraso_permitido || 0),
    qtdVencidos: Number(c.qtd_vencidos || 0),
    valorVencido: n(c.valor_vencido),
    classe: c.claspgto || '',
  };
}

export async function analiseCreditoCliente(client: PoolClient, codcli: string, valorVenda: number) {
  const cod = String(codcli || '').trim();
  const motivo = await motivoBloqueio(client, cod, valorVenda);
  if (!motivo) return null;

  const cad = await client.query(
    `SELECT c.codcli, c.nome, c.nomefant, c.cpfcgc, c.claspgto, c.status, c.tipo, c.uf,
            to_char(c.datacad, 'YYYY-MM-DD') AS datacad, c.obs
       FROM dbclien c WHERE c.codcli = $1`,
    [cod],
  ).catch(async () => client.query(
    `SELECT c.codcli, c.nome, c.nomefant, c.cpfcgc, c.claspgto, c.status, c.tipo, c.uf,
            to_char(c.datacad, 'YYYY-MM-DD') AS datacad, NULL AS obs
       FROM dbclien c WHERE c.codcli = $1`,
    [cod],
  ));

  // Contas a receber em aberto: vencidas e a vencer
  const resumo = await client.query(
    `SELECT COUNT(*) AS qtd_abertos,
            COALESCE(SUM(r.valor_pgto - COALESCE(r.valor_rec, 0)), 0) AS total_aberto,
            COUNT(*) FILTER (WHERE r.dt_venc < CURRENT_DATE) AS qtd_vencidos,
            COALESCE(SUM(r.valor_pgto - COALESCE(r.valor_rec, 0)) FILTER (WHERE r.dt_venc < CURRENT_DATE), 0) AS vencido,
            COUNT(*) FILTER (WHERE r.dt_venc >= CURRENT_DATE) AS qtd_a_vencer,
            COALESCE(SUM(r.valor_pgto - COALESCE(r.valor_rec, 0)) FILTER (WHERE r.dt_venc >= CURRENT_DATE), 0) AS a_vencer,
            MAX(CURRENT_DATE - r.dt_venc) FILTER (WHERE r.dt_venc < CURRENT_DATE) AS maior_atraso,
            ROUND(AVG(CURRENT_DATE - r.dt_venc) FILTER (WHERE r.dt_venc < CURRENT_DATE)) AS atraso_medio
       FROM dbreceb r WHERE r.codcli = $1 AND ${ABERTO}`,
    [cod],
  );

  const titulos = await client.query(
    `SELECT r.cod_receb, COALESCE(NULLIF(r.nro_doc, ''), r.cod_fat, r.cod_receb) AS documento, r.cod_conta,
            to_char(r.dt_emissao, 'YYYY-MM-DD') AS emissao, to_char(r.dt_venc, 'YYYY-MM-DD') AS vencimento,
            r.valor_pgto AS valor, COALESCE(r.valor_rec, 0) AS recebido,
            GREATEST(CURRENT_DATE - r.dt_venc, 0) AS dias_atraso
       FROM dbreceb r WHERE r.codcli = $1 AND ${ABERTO}
      ORDER BY r.dt_venc ASC
      LIMIT 100`,
    [cod],
  );

  // Comportamento de pagamento (títulos recebidos) — 3, 6 e 12 meses, como no Delphi
  const comport = await client.query(
    `SELECT m.meses,
            COUNT(r.*) AS titulos,
            COALESCE(SUM(r.valor_rec), 0) AS valor,
            COUNT(r.*) FILTER (WHERE r.dt_pgto <= r.dt_venc) AS em_dia,
            ROUND(AVG(GREATEST(r.dt_pgto - r.dt_venc, 0))) AS atraso_medio,
            MAX(GREATEST(r.dt_pgto - r.dt_venc, 0)) AS maior_atraso
       FROM (VALUES (3), (6), (12)) AS m(meses)
       LEFT JOIN dbreceb r
         ON r.codcli = $1 AND r.rec = 'S' AND COALESCE(r.cancel, 'N') <> 'S' AND r.dt_pgto IS NOT NULL
        AND r.dt_pgto >= CURRENT_DATE - (m.meses || ' months')::interval
      GROUP BY m.meses ORDER BY m.meses`,
    [cod],
  );

  // Compras (dbvenda não cancelada)
  const VENDA_OK = `v.codcli = $1 AND COALESCE(v.cancel, 'N') <> 'S' AND COALESCE(v.status, '') <> 'C'`;
  const compras = await client.query(
    `SELECT
       (SELECT json_build_object('codvenda', v.codvenda, 'nf', v.nronf, 'data', to_char(v.data, 'YYYY-MM-DD'), 'total', v.total)
          FROM dbvenda v WHERE ${VENDA_OK} ORDER BY v.data DESC, v.codvenda DESC LIMIT 1) AS ultima,
       (SELECT json_build_object('codvenda', v.codvenda, 'nf', v.nronf, 'data', to_char(v.data, 'YYYY-MM-DD'), 'total', v.total)
          FROM dbvenda v WHERE ${VENDA_OK} AND v.data >= CURRENT_DATE - interval '12 months' ORDER BY v.total DESC LIMIT 1) AS maior_12m,
       (SELECT json_build_object('mes', to_char(date_trunc('month', v.data), 'MM/YYYY'), 'total', SUM(v.total))
          FROM dbvenda v WHERE ${VENDA_OK} AND v.data >= CURRENT_DATE - interval '12 months'
         GROUP BY date_trunc('month', v.data) ORDER BY SUM(v.total) DESC LIMIT 1) AS maior_mes_12m,
       (SELECT COALESCE(SUM(v.total), 0) FROM dbvenda v WHERE ${VENDA_OK} AND v.data >= CURRENT_DATE - interval '12 months') AS total_12m,
       (SELECT COUNT(*) FROM dbvenda v WHERE ${VENDA_OK} AND v.data >= CURRENT_DATE - interval '12 months') AS qtd_12m`,
    [cod],
  );
  const ultimas = await client.query(
    `SELECT v.codvenda, v.nronf, to_char(v.data, 'YYYY-MM-DD') AS data, v.total, v.status,
            NULLIF(btrim(v.obsfat), '') AS forma
       FROM dbvenda v WHERE ${VENDA_OK}
      ORDER BY v.data DESC, v.codvenda DESC LIMIT 10`,
    [cod],
  );

  // Créditos temporários anteriores e solicitações anteriores do cliente
  const creditos = await client.query(
    `SELECT to_char(t.data, 'YYYY-MM-DD') AS data, to_char(t.datavencimento, 'YYYY-MM-DD') AS vencimento,
            COALESCE(t.limite, 0) AS limite, COALESCE(t.limite_usado, 0) AS usado, t.status,
            COALESCE(t.modo, 'TOTAL') AS modo
       FROM dbclien_creditotmp t WHERE t.codcli = $1
      ORDER BY t.data DESC LIMIT 10`,
    [cod],
  );

  const ab = resumo.rows[0] || {};
  const cp = compras.rows[0] || {};
  const comportamento = comport.rows.map((x) => {
    const t = Number(x.titulos || 0);
    const emDia = Number(x.em_dia || 0);
    return {
      meses: Number(x.meses),
      titulos: t,
      valor: n(x.valor),
      emDia,
      pctEmDia: t ? Math.round((emDia / t) * 1000) / 10 : null,
      atrasoMedio: x.atraso_medio === null ? null : Number(x.atraso_medio),
      maiorAtraso: x.maior_atraso === null ? null : Number(x.maior_atraso),
    };
  });
  const totais = (o: any) => (o ? { ...o, total: n(o.total) } : null);

  return {
    cliente: cad.rows[0] || null,
    motivo,
    creditoAtual: await creditoVigente(client, cod),
    aberto: {
      qtd: Number(ab.qtd_abertos || 0),
      total: n(ab.total_aberto),
      qtdVencidos: Number(ab.qtd_vencidos || 0),
      vencido: n(ab.vencido),
      qtdAVencer: Number(ab.qtd_a_vencer || 0),
      aVencer: n(ab.a_vencer),
      maiorAtraso: Number(ab.maior_atraso || 0),
      atrasoMedio: Number(ab.atraso_medio || 0),
    },
    titulos: titulos.rows.map((t) => ({
      ...t,
      valor: n(t.valor),
      recebido: n(t.recebido),
      saldo: n(Number(t.valor) - Number(t.recebido)),
      dias_atraso: Number(t.dias_atraso || 0),
    })),
    comportamento,
    compras: {
      ultima: totais(cp.ultima),
      maior12m: totais(cp.maior_12m),
      maiorMes12m: totais(cp.maior_mes_12m),
      total12m: n(cp.total_12m),
      qtd12m: Number(cp.qtd_12m || 0),
    },
    ultimasCompras: ultimas.rows.map((v) => ({ ...v, total: n(v.total) })),
    creditosAnteriores: creditos.rows.map((c) => ({ ...c, limite: n(c.limite), usado: n(c.usado) })),
  };
}
