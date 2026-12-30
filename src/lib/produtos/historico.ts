/**
 * Histórico do produto (migration 161): o gatilho de dbprod grava em dbprod_historico quem cadastrou,
 * quando, e cada alteração de cadastro. A rota informa o usuário e a tela DENTRO da transação
 * (set_config local): conexão de pool reaproveitada não leva o usuário para outra requisição.
 */
import type { NextApiRequest } from 'next';
import type { PoolClient } from 'pg';
import { getUserFromRequest } from '@/lib/authHelper';

type Q = { query: PoolClient['query'] };

/** Chamar logo depois do BEGIN da rota que grava em dbprod. */
export async function marcarAutorHistorico(client: Q, req: NextApiRequest, origem: string) {
  const u = getUserFromRequest(req);
  const login = String(u?.login_user_login || (u as any)?.usuario || '').trim() || 'sistema';
  await client.query(`SELECT set_config('sysmelo.usuario', $1, true), set_config('sysmelo.origem', $2, true)`, [
    login.slice(0, 60),
    origem.slice(0, 80),
  ]);
}

export type LinhaHistorico = {
  id: string;
  acao: string;
  quando: string;
  usuario: string;
  nome: string | null;
  origem: string | null;
  campos: Record<string, any> | null;
};

export async function historicoProduto(client: Q, codprod: string, limite = 300): Promise<LinhaHistorico[]> {
  const r = await client.query(
    `SELECT h.id::text, h.acao, to_char(h.quando, 'DD/MM/YYYY HH24:MI:SS') quando, h.usuario,
            NULLIF(trim(l.login_user_name), '') nome, h.origem, h.campos
       FROM dbprod_historico h
       LEFT JOIN db_manaus.tb_login_user l ON upper(l.login_user_login) = upper(h.usuario)
      WHERE h.codprod = $1
      ORDER BY h.quando DESC, h.id DESC
      LIMIT $2`,
    [String(codprod).trim(), limite],
  );
  return r.rows;
}
