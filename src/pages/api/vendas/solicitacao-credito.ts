import type { NextApiRequest, NextApiResponse } from 'next';
import type { PoolClient } from 'pg';
import { getPgPool, getPgPoolFilial } from '@/lib/pg';
import { getUserFromRequest } from '@/lib/authHelper';
import { podeLiberarCredito } from '@/lib/vendas/creditoTemporario';
import { analiseCreditoCliente } from '@/lib/vendas/analiseCreditoCliente';
import {
  aprovarSolicitacao, cancelarSolicitacao, contarPendentes, criarSolicitacao, listarSolicitacoes,
  recusarSolicitacao, situacaoCliente, solicitacaoInstalada, ValidacaoSolicitacaoCredito,
} from '@/lib/vendas/solicitacaoCredito';

/**
 * Solicitação de crédito da venda (lib/vendas/solicitacaoCredito.ts, migration 116).
 *
 * GET  ?codcli=X               → { solicitacao }   situação do cliente (tela de venda)
 * GET  ?pendentes=1            → { total }         aviso do topo (0 para quem não libera crédito)
 * GET  ?situacao=PENDENTE|…    → { itens }         lista do Financeiro
 * GET  ?analise=ID             → { analise }       análise financeira do cliente (Financeiro)
 * POST { acao: 'criar', … }                          vendedor pede o crédito
 * POST { acao: 'aprovar', id, valor, validade, modo, resposta }   (Financeiro)
 * POST { acao: 'recusar', id, resposta }                          (Financeiro)
 * POST { acao: 'cancelar', id }                                   (quem pediu ou Financeiro)
 * Financeiro = CLI_FIN ou CLI_FIN_RES (igual à tela Crédito Temporário do Delphi).
 * A solicitação vira UTILIZADA no finalizarVenda, quando a venda consome o crédito.
 */

async function codusrDoLogin(login: string): Promise<string> {
  try {
    const r = await getPgPool().query(
      'SELECT codusr FROM db_manaus.tb_login_user WHERE upper(login_user_login) = upper($1) LIMIT 1',
      [login],
    );
    const c = r.rows[0]?.codusr;
    return c !== null && c !== undefined ? String(c) : 'SYS';
  } catch {
    return 'SYS';
  }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', ['GET', 'POST']);
    return res.status(405).json({ error: 'Método não permitido' });
  }
  const login = getUserFromRequest(req)?.login_user_login?.trim() || '';
  if (!login) return res.status(401).json({ error: 'Usuário não identificado.' });

  let client: PoolClient | undefined;
  try {
    const pool = await getPgPoolFilial(req);
    client = await pool.connect();
    if (!(await solicitacaoInstalada(client))) {
      if (req.method === 'GET') return res.status(200).json({ solicitacao: null, total: 0, itens: [] });
      return res.status(400).json({ error: 'Solicitação de crédito ainda não instalada nesta filial (migration 116).' });
    }

    if (req.method === 'GET') {
      if (req.query.codcli) {
        return res.status(200).json({ solicitacao: await situacaoCliente(client, String(req.query.codcli)) });
      }
      const financeiro = await podeLiberarCredito(req);
      if (req.query.pendentes) {
        return res.status(200).json({ total: financeiro ? await contarPendentes(client) : 0 });
      }
      if (!financeiro) return res.status(403).json({ error: 'Sem permissão para analisar solicitações de crédito.' });
      if (req.query.analise) {
        const id = Number(req.query.analise);
        const sol = await client.query('SELECT codcli, valor_venda FROM vda_solicitacao_credito WHERE id = $1', [id]);
        if (!sol.rows.length) return res.status(404).json({ error: 'Solicitação não encontrada.' });
        return res.status(200).json({
          analise: await analiseCreditoCliente(client, sol.rows[0].codcli, Number(sol.rows[0].valor_venda || 0)),
        });
      }
      return res.status(200).json({ itens: await listarSolicitacoes(client, String(req.query.situacao || '')) });
    }

    const body = req.body || {};
    switch (body.acao) {
      case 'criar':
        return res.status(201).json(await criarSolicitacao(client, body, login));
      case 'cancelar':
        return res.status(200).json(
          await cancelarSolicitacao(client, Number(body.id), login, await podeLiberarCredito(req)),
        );
      case 'aprovar':
      case 'recusar': {
        if (!(await podeLiberarCredito(req))) {
          return res.status(403).json({ error: 'Sem permissão para liberar crédito (função CLI_FIN ou CLI_FIN_RES).' });
        }
        if (body.acao === 'recusar') {
          return res.status(200).json(await recusarSolicitacao(client, Number(body.id), String(body.resposta || ''), login));
        }
        return res.status(200).json(
          await aprovarSolicitacao(
            client,
            { id: Number(body.id), valor: Number(body.valor), validade: String(body.validade || ''), modo: body.modo, resposta: body.resposta },
            login,
            await codusrDoLogin(login),
          ),
        );
      }
      default:
        return res.status(400).json({ error: 'Ação inválida.' });
    }
  } catch (error) {
    if (error instanceof ValidacaoSolicitacaoCredito) return res.status(400).json({ error: error.message });
    console.error('Erro na solicitação de crédito:', error);
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Erro na solicitação de crédito.' });
  } finally {
    client?.release();
  }
}
