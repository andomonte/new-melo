/**
 * Estoque › Transferência por Referência (porte do Delphi frmTransferenciadeReferencia).
 *
 * GET  → { armazens, transferencias } — armazéns ativos e as últimas transferências.
 * POST { codprodOrigem, codprodDestino, qtd, armId, username? } → executa:
 *   1) numa transação: venda + baixa do origem, documento interno, faturas 5949/1949
 *      (lib/estoque/transferenciaReferencia.ts);
 *   2) depois do COMMIT: NF-e de saída, NF-e de entrada e a entrada do destino
 *      (lib/estoque/transferenciaReferenciaFluxo.ts). Se uma NF-e falhar, a transferência fica
 *      na etapa e pode ser retomada (POST .../continuar) ou desfeita (POST .../desfazer).
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { parseCookies } from 'nookies';
import { getPgPoolFilial } from '@/lib/pg';
import { iniciarTransferencia } from '@/lib/estoque/transferenciaReferencia';
import { continuarTransferencia } from '@/lib/estoque/transferenciaReferenciaFluxo';
import { conferirCertificadoTransf } from '@/lib/fiscal/nfeTransfReferencia';
import { resolverCodusrDelphi, MSG_SEM_CODIGO_DELPHI } from '@/lib/usuario/codusrDelphi';
import { semAcao } from '@/lib/acessos/exigirAcao';

const TELA_TRANSF_REF = '/estoque/transferencia-referencia';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (await semAcao(req, res, TELA_TRANSF_REF, 'ver')) return;
  if (req.method === 'GET') return listar(req, res);
  if (req.method === 'POST') return executar(req, res);
  return res.status(405).json({ message: 'Método não permitido' });
}

async function listar(req: NextApiRequest, res: NextApiResponse) {
  const pool = await getPgPoolFilial(req);
  try {
    const armazens = (await pool.query(
      `SELECT arm_id, arm_descricao FROM cad_armazem WHERE COALESCE(arm_status,'A') = 'A' ORDER BY arm_id`,
    )).rows;
    const transferencias = (await pool.query(
      `SELECT t.id, to_char(t.criado_em, 'DD/MM/YYYY HH24:MI') AS criado_em, t.usuario, t.qtd, t.arm_id,
              a.arm_descricao, t.codprod_origem, po.ref AS ref_origem, po.descr AS descr_origem,
              t.codprod_destino, pd.ref AS ref_destino, pd.descr AS descr_destino,
              t.prunit_origem, t.prunit_destino, t.codvenda, t.codint, t.codent,
              t.codfat_saida, t.codfat_entrada, t.status, t.mensagem,
              (SELECT nrodoc_fiscal FROM dbfat_nfe n WHERE n.codfat = t.codfat_saida
                ORDER BY (n.status IN ('100','C')) DESC LIMIT 1) AS nf_saida,
              (SELECT nrodoc_fiscal FROM dbfat_nfe n WHERE n.codfat = t.codfat_entrada
                ORDER BY (n.status IN ('100','C')) DESC LIMIT 1) AS nf_entrada,
              to_char(t.desfeita_em, 'DD/MM/YYYY HH24:MI') AS desfeita_em, t.desfeita_por, t.motivo_desfazer
         FROM est_transf_referencia t
         LEFT JOIN dbprod po ON po.codprod = t.codprod_origem
         LEFT JOIN dbprod pd ON pd.codprod = t.codprod_destino
         LEFT JOIN cad_armazem a ON a.arm_id = t.arm_id
        ORDER BY t.id DESC
        LIMIT 200`,
    )).rows;
    return res.status(200).json({ armazens, transferencias });
  } catch (e: any) {
    console.error('Erro ao listar transferências por referência:', e);
    return res.status(500).json({ message: e?.message || 'Erro ao listar' });
  }
}

async function executar(req: NextApiRequest, res: NextApiResponse) {
  const { codprodOrigem, codprodDestino, qtd, armId, username } = req.body || {};
  const cookies = parseCookies({ req });
  const pool = await getPgPoolFilial(req);
  const client = await pool.connect();
  let id = 0;
  let schema = 'db_manaus';
  let usr: { login: string; codusr: string | null } = { login: '', codusr: null };
  try {
    schema = (await client.query(`SELECT current_schema() AS s`)).rows[0]?.s || schema;
    usr = await resolverCodusrDelphi(req, client, String(username || cookies.userName || ''));
    if (!usr.codusr) {
      client.release();
      return res.status(400).json({ message: MSG_SEM_CODIGO_DELPHI });
    }
    try {
      await conferirCertificadoTransf(client);
    } catch (e: any) {
      client.release();
      return res.status(400).json({ message: `Nada foi gravado: ${e?.message || e}` });
    }
    await client.query('BEGIN');
    id = await iniciarTransferencia(client, {
      codprodOrigem: String(codprodOrigem || '').trim(),
      codprodDestino: String(codprodDestino || '').trim(),
      qtd: Number(qtd),
      armId: Number(armId) || 1001,
      codusr: usr.codusr,
      usuario: usr.login || String(username || ''),
      schema,
    });
    await client.query('COMMIT');
  } catch (e: any) {
    await client.query('ROLLBACK').catch(() => {});
    client.release();
    console.error('Erro na transferência por referência:', e);
    return res.status(400).json({ message: e?.message || 'Erro na transferência' });
  }

  try {
    const r = await continuarTransferencia(client, id, { schema, usuario: usr.login, codusr: usr.codusr });
    return res.status(200).json({ success: true, ...r });
  } catch (e: any) {
    console.error('Erro ao concluir a transferência por referência:', e);
    return res.status(200).json({
      success: true, id, status: 'PENDENTE', concluida: false,
      mensagem: `Transferência ${id} gravada, mas não concluída: ${e?.message || e}. Use "Continuar".`,
    });
  } finally {
    client.release();
  }
}
