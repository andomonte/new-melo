// src/lib/estoque/estacaoRota.ts
//
// Base das rotas das estações do depósito (Devolução, Inventário): filial, conexão, identificação
// da pessoa e transação. Devolução: matrícula + código (dbfunc_estoque). Inventário: usuário
// logado no sistema (src/lib/estoque/inventarioUsuarios.ts).

import type { NextApiRequest, NextApiResponse } from 'next';
import type { PoolClient } from 'pg';
import { parseCookies } from 'nookies';
import { poolDaFilial } from '@/lib/estacaoDb';
import { autenticarSeparador } from '@/lib/separacao/estacaoAuth';

/** Erro de regra: a mensagem vai para a tela. */
export class ErroEstacao extends Error {
  constructor(public status: number, public code: string, message: string, public dados?: unknown) {
    super(message);
  }
}

export interface Funcionario { matricula: string; nome: string }

type Acao<P> = (db: PoolClient, pessoa: P, body: any, req: NextApiRequest) => Promise<unknown>;

/** Rota com matrícula + código. */
export const rotaEstacao = (acao: Acao<Funcionario>) => rotaComPessoa(async (client, body) => {
  const auth = await autenticarSeparador(client, body.matricula, body.codigo);
  if (!auth.ok) throw new ErroEstacao(auth.status, auth.code, auth.error);
  if (auth.primeiroAcesso) return { responder: { code: 'PRIMEIRO_ACESSO', matricula: auth.matricula, nome: auth.nome } };
  return { pessoa: { matricula: auth.matricula, nome: auth.nome } };
}, acao);

/** Rota da estação: filial, conexão, pessoa e transação. responder: encerra com esta resposta, sem a ação. */
export function rotaComPessoa<P extends { nome: string }>(
  identificar: (db: PoolClient, body: any, req: NextApiRequest) => Promise<{ pessoa: P } | { responder: unknown }>,
  acao: Acao<P>,
) {
  return async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });
    const filial = String(req.body?.filial || parseCookies({ req }).filial_melo || 'MANAUS');
    let client: PoolClient | null = null;
    try {
      client = await poolDaFilial(filial).connect();
      const quem = await identificar(client, req.body || {}, req);
      if ('responder' in quem) return res.status(200).json(quem.responder);
      await client.query('BEGIN');
      const data = await acao(client, quem.pessoa, req.body || {}, req);
      await client.query('COMMIT');
      return res.status(200).json({ nome: quem.pessoa.nome, data });
    } catch (e: any) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      if (e instanceof ErroEstacao) return res.status(e.status).json({ error: e.message, code: e.code, dados: e.dados });
      console.error('Erro na estação do depósito:', e);
      return res.status(500).json({ error: 'Erro interno do servidor', code: 'INTERNAL_ERROR' });
    } finally {
      if (client) client.release();
    }
  };
}
