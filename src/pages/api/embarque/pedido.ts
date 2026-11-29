/**
 * /api/embarque/pedido
 * GET  ?embId=&melo=   → candidatos (fornecedor/transportadora), rascunho salvo, compradores e situação.
 * POST { acao: 'salvar', embId, melo, codcredor, codtransp, codcomprador } → grava o rascunho
 *      (devolve `problemas` do cadastro, sem gravar, quando houver).
 * POST { acao: 'validar', tipo: 'fornecedor'|'transportadora', codigo } → problemas do cadastro.
 * POST { acao: 'gerar', embId, melo } → requisição EM aprovada + ordem de compra.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { parseCookies } from 'nookies';
import { getPgPoolFilial } from '@/lib/pg';
import { resolverCodusrDelphi } from '@/lib/usuario/codusrDelphi';
import { EmbarqueErro } from '@/lib/compras/embarque';
import { consultarPedido, gerarPedidoEmbarque, salvarDadosPedido, validarCadastro } from '@/lib/compras/embarquePedido';
import { semAcao } from '@/lib/acessos/exigirAcao';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  // Modelo novo de acessos: quem está no acesso novo precisa da ação (os demais: como hoje).
  // Só o "gerar" exige ação própria; salvar/validar o rascunho seguem como hoje.
  if (req.method === 'POST' && req.body?.acao === 'gerar' && (await semAcao(req, res, '/compras/entrada-xml/embarque', 'gerar-pedido'))) return;

  const pool = await getPgPoolFilial(req);

  if (req.method === 'GET') {
    const embId = Number(req.query.embId);
    const melo = Number(req.query.melo);
    if (!embId || !melo) return res.status(400).json({ success: false, message: 'Informe o embarque' });
    try {
      const dados = await consultarPedido(pool, embId, melo);
      const compradores = (await pool.query(`SELECT codcomprador AS codigo, nome FROM dbcompradores ORDER BY nome`)).rows;
      return res.status(200).json({ success: true, data: { ...dados, compradores } });
    } catch (e: any) {
      if (e instanceof EmbarqueErro) return res.status(e.status).json({ success: false, message: e.message });
      console.error('Erro ao consultar pedido do embarque:', e);
      return res.status(500).json({ success: false, message: e?.message || 'Erro ao consultar o pedido' });
    }
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', ['GET', 'POST']);
    return res.status(405).json({ success: false, message: 'Método não permitido' });
  }

  const { acao, username } = req.body || {};
  const embId = Number(req.body?.embId);
  const melo = Number(req.body?.melo);

  if (acao === 'validar') {
    const { tipo, codigo } = req.body || {};
    if (!['fornecedor', 'transportadora'].includes(tipo) || !codigo) {
      return res.status(400).json({ success: false, message: 'Informe o tipo e o código' });
    }
    try {
      const problemas = await validarCadastro(pool, tipo, String(codigo).trim());
      return res.status(200).json({ success: true, problemas });
    } catch (e: any) {
      return res.status(500).json({ success: false, message: e?.message || 'Erro ao validar o cadastro' });
    }
  }

  if (!embId || !melo) return res.status(400).json({ success: false, message: 'Informe o embarque' });
  const cookies = parseCookies({ req });
  const client = await pool.connect();
  try {
    const usr = await resolverCodusrDelphi(req, client, username || cookies.userName).catch(() => ({ login: '', codusr: null }));
    const usuario = { usuario: String(usr.login || username || cookies.userName || 'Sistema').substring(0, 100), codusr: usr.codusr };

    await client.query('BEGIN');
    if (acao === 'salvar') {
      const { codcredor, codtransp, codcomprador } = req.body || {};
      const r = await salvarDadosPedido(client, {
        embId, melo,
        codcredor: String(codcredor || '').trim(),
        codtransp: String(codtransp || '').trim(),
        codcomprador: String(codcomprador || '').trim(),
      });
      if (!r.salvo) {
        await client.query('ROLLBACK');
        return res.status(200).json({ success: false, problemas: r.problemas, message: 'Há pendências no cadastro.' });
      }
      await client.query('COMMIT');
      return res.status(200).json({ success: true, message: 'Dados do pedido salvos. Já é possível gerar o pedido.' });
    }
    if (acao === 'gerar') {
      const r = await gerarPedidoEmbarque(client, { embId, melo, usuario });
      await client.query('COMMIT');
      return res.status(200).json({
        success: true,
        data: r,
        message: `Ordem de compra ${r.orcId} gerada (requisição ${r.reqId}, ${r.itens} item(ns)).`,
      });
    }
    throw new EmbarqueErro('Ação inválida.');
  } catch (e: any) {
    await client.query('ROLLBACK').catch(() => {});
    if (e instanceof EmbarqueErro) return res.status(e.status).json({ success: false, message: e.message });
    console.error('Erro no pedido do embarque:', e);
    return res.status(500).json({ success: false, message: e?.message || 'Erro no pedido do embarque' });
  } finally {
    client.release();
  }
}
