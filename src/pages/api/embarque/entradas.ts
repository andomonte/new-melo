/**
 * /api/embarque/entradas
 * GET  ?embId=&melo=[&nrocon=]  → situação para gerar (pedido, totais das notas) e, com nrocon,
 *                                 o conhecimento já cadastrado para a transportadora do pedido.
 * POST { embId, melo, custo?, conhecimento?, username? } → gera uma entrada por nota.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { parseCookies } from 'nookies';
import { getPgPoolFilial } from '@/lib/pg';
import { resolverCodusrDelphi, MSG_SEM_CODIGO_DELPHI } from '@/lib/usuario/codusrDelphi';
import { EmbarqueErro } from '@/lib/compras/embarque';
import { buscarConhecimento, gerarEntradasEmbarque } from '@/lib/compras/embarqueEntradas';
import { semAcao } from '@/lib/acessos/exigirAcao';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  // Modelo novo de acessos: quem está no acesso novo precisa da ação (os demais: como hoje).
  if (req.method !== 'GET' && (await semAcao(req, res, '/compras/entrada-xml/embarque', 'gerar-entradas'))) return;

  const pool = await getPgPoolFilial(req);
  const embId = Number(req.method === 'GET' ? req.query.embId : req.body?.embId);
  const melo = Number(req.method === 'GET' ? req.query.melo : req.body?.melo);
  if (!embId || !melo) return res.status(400).json({ success: false, message: 'Informe o embarque' });

  if (req.method === 'GET') {
    try {
      const ped = (await pool.query(
        `SELECT p.codreq, p.codtransp, t.nome AS nome_transp, p.custofin, p.desconto, p.acrescimo, p.verba_tmk,
                p.desconto_icms, p.desconto_st, p.zerar_ipi, p.zerar_st, e.exec,
                (SELECT COALESCE(SUM(totalnf), 0) FROM dbxml_embarque_fatura f WHERE f.emb_id = e.emb_id AND f.melo = e.melo) AS total_notas,
                (SELECT COUNT(*)::int FROM dbxml_embarque_fatura f WHERE f.emb_id = e.emb_id AND f.melo = e.melo) AS notas
           FROM dbxml_embarque e
           LEFT JOIN dbxml_embarque_pedido p ON p.emb_id = e.emb_id AND p.melo = e.melo
           LEFT JOIN dbtransp t ON t.codtransp = p.codtransp
          WHERE e.emb_id = $1 AND e.melo = $2`,
        [embId, melo],
      )).rows[0];
      if (!ped) return res.status(404).json({ success: false, message: 'Embarque não encontrado' });
      let conhecimento = null;
      if (req.query.nrocon && ped.codtransp) {
        conhecimento = await buscarConhecimento(pool, ped.codtransp, String(req.query.nrocon));
      }
      return res.status(200).json({ success: true, data: { ...ped, conhecimento } });
    } catch (e: any) {
      console.error('Erro ao consultar entradas do embarque:', e);
      return res.status(500).json({ success: false, message: e?.message || 'Erro ao consultar' });
    }
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', ['GET', 'POST']);
    return res.status(405).json({ success: false, message: 'Método não permitido' });
  }

  const cookies = parseCookies({ req });
  const { custo, conhecimento, username } = req.body || {};
  const client = await pool.connect();
  try {
    const usr = await resolverCodusrDelphi(req, client, username || cookies.userName).catch(() => ({ login: '', codusr: null }));
    if (!usr.codusr) return res.status(400).json({ success: false, message: MSG_SEM_CODIGO_DELPHI });
    const usuario = { usuario: String(usr.login || username || cookies.userName || 'Sistema').substring(0, 100), codusr: usr.codusr };

    await client.query('BEGIN');
    const r = await gerarEntradasEmbarque(client, { embId, melo, usuario, custo: custo || null, conhecimento: conhecimento?.nrocon ? conhecimento : null });
    await client.query('COMMIT');
    const geradas = r.entradas.filter((x) => x.codent);
    return res.status(200).json({
      success: true,
      data: r,
      message:
        `${geradas.length} entrada(s) gerada(s)` +
        (r.entradas.length > geradas.length ? `, ${r.entradas.length - geradas.length} nota(s) já lançada(s)` : '') +
        (r.ordemFechada ? `. Ordem ${r.ordem} fechada.` : '.'),
    });
  } catch (e: any) {
    await client.query('ROLLBACK').catch(() => {});
    if (e instanceof EmbarqueErro) return res.status(e.status).json({ success: false, message: e.message });
    console.error('Erro ao gerar entradas do embarque:', e);
    return res.status(500).json({ success: false, message: e?.message || 'Erro ao gerar as entradas' });
  } finally {
    client.release();
  }
}
