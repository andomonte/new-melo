// src/lib/usuario/codusrDelphi.ts
//
// Código do usuário no Delphi (dbusuario.codusr, varchar 4) do usuário logado.
// O Delphi grava esse código no log de ações (DBACAO) — ex.: FATURAMENTOS.GERAR_FATURAM
// faz inc_acao_usr(codusr,'INCLUIR','DBFATURA','COD:'||codfat), e é por ali que se sabe
// quem criou a fatura.
//
// Resolução: Código Delphi do perfil (tb_user_perfil.codusr_delphi, login + filial — central)
//   → dbusuario_delphi da filial com o mesmo nome do login → null.
// Usuário novo que não existe no Delphi recebe um código do sistema web (W001…), criado na tela
// Perfis e Usuários e gravado só em tb_user_perfil — nunca em dbusuario_delphi (que é cópia do Oracle).

import type { NextApiRequest } from 'next';
import { getPgPool, filialDaRequisicao } from '@/lib/pg';
import { getUserFromRequest } from '@/lib/authHelper';

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };

export interface UsuarioDelphi {
  login: string;
  codusr: string | null;
}

export async function resolverCodusrDelphi(
  req: NextApiRequest,
  dbFilial: Db,
  loginFallback?: string | null,
): Promise<UsuarioDelphi> {
  const login = (getUserFromRequest(req)?.login_user_login || loginFallback || '').trim();
  if (!login) return { login: '', codusr: null };
  return { login, codusr: await codusrPorLogin(login, dbFilial, filialDaRequisicao(req)) };
}

/**
 * Mesmo critério do resolverCodusrDelphi, para quem só tem o login (caixa, baixa, conciliação):
 *   tb_user_perfil.codusr_delphi (central; inclui os códigos W do sistema web)
 *   → dbusuario_delphi da filial pelo nome → dbusuario pelo nome (como era antes) → null.
 */
export async function codusrPorLogin(login: string, dbFilial?: Db | null, nomeFilial?: string | null): Promise<string | null> {
  const l = String(login || '').trim();
  if (!l) return null;
  try {
    const r = await getPgPool().query(
      `SELECT codusr_delphi FROM db_manaus.tb_user_perfil
        WHERE UPPER(user_login_id) = UPPER($1) AND NULLIF(btrim(codusr_delphi), '') IS NOT NULL
        ORDER BY (UPPER(nome_filial) = UPPER(COALESCE($2, ''))) DESC, codigo_filial
        LIMIT 1`,
      [l, nomeFilial ?? null],
    );
    const cod = String(r.rows[0]?.codusr_delphi ?? '').trim();
    if (cod) return cod.substring(0, 4);
  } catch {
    /* segue para o fallback por nome */
  }
  const db = dbFilial ?? getPgPool();
  for (const sql of [
    `SELECT codusr FROM dbusuario_delphi WHERE UPPER(btrim(nomeusr)) = UPPER($1) LIMIT 1`,
    `SELECT codusr FROM dbusuario WHERE UPPER(btrim(nomeusr)) = UPPER($1) LIMIT 1`,
  ]) {
    try {
      const r = await db.query(sql, [l]);
      const cod = String(r.rows[0]?.codusr ?? '').trim();
      if (cod) return cod.substring(0, 4);
    } catch {
      /* tabela ausente nesta filial */
    }
  }
  return null;
}

/**
 * Nome de quem tem o código: usuário do Delphi (dbusuario_delphi/dbusuario) ou, para os códigos
 * criados no sistema web (W001…), o nome do login que tem esse código.
 */
export async function nomeDoCodusr(db: Db, codusr: string | null | undefined): Promise<string | null> {
  const cod = String(codusr ?? '').trim();
  if (!cod) return null;
  for (const sql of [
    `SELECT nomeusr AS nome FROM dbusuario_delphi WHERE btrim(codusr) = $1 LIMIT 1`,
    `SELECT nomeusr AS nome FROM dbusuario WHERE btrim(codusr) = $1 LIMIT 1`,
  ]) {
    try {
      const n = String((await db.query(sql, [cod])).rows[0]?.nome ?? '').trim();
      if (n) return n;
    } catch {
      /* tabela ausente nesta filial */
    }
  }
  try {
    const r = await getPgPool().query(
      `SELECT COALESCE(NULLIF(btrim(u.login_user_name), ''), u.login_user_login) AS nome
         FROM db_manaus.tb_user_perfil p
         JOIN db_manaus.tb_login_user u ON UPPER(u.login_user_login) = UPPER(p.user_login_id)
        WHERE btrim(p.codusr_delphi) = $1 LIMIT 1`, [cod]);
    return String(r.rows[0]?.nome ?? '').trim() || null;
  } catch {
    return null;
  }
}

export const MSG_SEM_CODIGO_DELPHI =
  'Usuário sem Código Delphi nesta filial. Cadastre-o em Controle de Acesso > Usuários (campo Código Delphi).';
