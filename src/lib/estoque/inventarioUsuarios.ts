// src/lib/estoque/inventarioUsuarios.ts
//
// Quem pode contar no inventário. Como no Delphi (INVENTARIO_MELO.LOGIN_INVENTARIO), é o usuário do
// sistema, e só se estiver marcado; aqui basta já estar logado. A marca fica em est_inventario_usuario, por
// filial (era CONTROLE_USUARIO_INV.NV_INV); recontar era uma lista de nomes fixa no código.

import type { NextApiRequest } from 'next';
import { getUserFromRequest } from '@/lib/authHelper';
import { acessoNovoPossuiAcao } from '@/lib/acessos/acessoNovo';
import { ErroEstacao } from '@/lib/estoque/estacaoRota';
import { escLike, type Db } from '@/lib/estoque/inventario';

export const TELA_INVENTARIO = '/estoque/inventario';

/** login: identifica a pessoa na contagem. */
export interface Contador { login: string; nome: string; podeRecontar: boolean }

/** A marca do usuário logado; null se não pode contar nesta filial. */
export async function contadorLogado(db: Db, req: NextApiRequest): Promise<Contador | null> {
  const login = getUserFromRequest(req)?.login_user_login?.trim();
  if (!login) return null;
  const m = (await db.query(
    `SELECT l.login_user_login AS login, u.pode_recontar
       FROM est_inventario_usuario u JOIN db_manaus.tb_login_user l ON UPPER(l.login_user_login) = u.login
      WHERE u.login = UPPER($1) AND u.pode_contar LIMIT 1`, [login],
  )).rows[0];
  return m ? { login: m.login, nome: m.login, podeRecontar: m.pode_recontar } : null;
}

export async function contadorDaRequisicao(db: Db, req: NextApiRequest): Promise<Contador> {
  if (!getUserFromRequest(req)?.login_user_login?.trim()) throw new ErroEstacao(401, 'SEM_LOGIN', 'Entre no sistema para contar.');
  const c = await contadorLogado(db, req);
  if (!c) {
    throw new ErroEstacao(403, 'NAO_LIBERADO',
      'Você não está liberado para contar. Peça à Diretoria em Estoque › Inventário › Quem pode contar.');
  }
  return c;
}

export const podeBloquear = (login: string) => acessoNovoPossuiAcao(login, TELA_INVENTARIO, 'bloquear');

/** Marcados na filial. sem_login: veio do Delphi e ainda não tem usuário no web. */
export async function usuariosInventario(db: Db) {
  return (await db.query(
    `SELECT u.login, u.pode_contar, u.pode_recontar, u.origem, u.atualizado_por,
            NOT EXISTS (SELECT 1 FROM db_manaus.tb_login_user l WHERE UPPER(l.login_user_login) = u.login) AS sem_login
       FROM est_inventario_usuario u ORDER BY u.pode_contar DESC, u.login`,
  )).rows;
}

/** Usuários do sistema que ainda não estão na lista. */
export async function buscarLogins(db: Db, termo: unknown) {
  return (await db.query(
    `SELECT UPPER(l.login_user_login) AS login FROM db_manaus.tb_login_user l
      WHERE UPPER(l.login_user_login) LIKE $1
        AND NOT EXISTS (SELECT 1 FROM est_inventario_usuario u WHERE u.login = UPPER(l.login_user_login))
      ORDER BY 1 LIMIT 20`,
    [`%${escLike(String(termo ?? '').trim().toUpperCase())}%`],
  )).rows.map((r) => r.login as string);
}

export async function marcarUsuario(db: Db, p: { login?: unknown; contar?: unknown; recontar?: unknown }, por: string) {
  const login = String(p.login ?? '').trim().toUpperCase();
  const existe = (await db.query(
    `SELECT 1 FROM est_inventario_usuario WHERE login = $1
     UNION ALL SELECT 1 FROM db_manaus.tb_login_user WHERE UPPER(login_user_login) = $1 LIMIT 1`, [login],
  )).rows.length > 0;
  if (!existe) throw new ErroEstacao(404, 'USUARIO_NAO_ENCONTRADO', 'Usuário não encontrado no sistema.');
  const contar = p.contar === true;
  await db.query(
    `INSERT INTO est_inventario_usuario (login, pode_contar, pode_recontar, atualizado_por) VALUES ($1, $2, $3, $4)
     ON CONFLICT (login) DO UPDATE SET pode_contar = $2, pode_recontar = $3, atualizado_por = $4, atualizado_em = now()`,
    [login, contar, contar && p.recontar === true, por.slice(0, 60)],
  );
  // a tela só aparece no menu de quem tem "ver": quem foi marcado ganha, se o perfil não der
  if (contar) {
    await db.query(
      `INSERT INTO db_manaus.acs_usuario_excecao (login, acao_id, efeito, motivo, criado_por)
       SELECT u.login, a.id, 'PERMITIR', 'Marcado para contar no inventário', $3
         FROM db_manaus.acs_usuario u, db_manaus.acs_acao a
        WHERE UPPER(u.login) = $1 AND a.tela_path = $2 AND a.chave = 'ver'
          AND NOT EXISTS (SELECT 1 FROM db_manaus.acs_usuario_excecao x WHERE x.login = u.login AND x.acao_id = a.id)
          AND NOT EXISTS (SELECT 1 FROM db_manaus.acs_usuario_perfil up JOIN db_manaus.acs_perfil_acao pa ON pa.perfil_id = up.perfil_id
                           WHERE up.login = u.login AND pa.acao_id = a.id)`,
      [login, TELA_INVENTARIO, por.slice(0, 60)],
    );
  }
  return { login };
}
