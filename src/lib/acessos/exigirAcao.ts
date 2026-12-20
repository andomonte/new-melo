/**
 * Conferência de ação no SERVIDOR (modelo novo de acessos).
 *
 *   if (await semAcao(req, res, '/faturamento/consultaFatura', 'cancelar-nota-fiscal')) return;
 *
 * Usuário com "usar acesso novo" ligado: precisa da ação (senão 403). Os demais seguem como
 * hoje (essas rotas não conferiam nada) — só registra em log, para a transição.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { getUserFromRequest } from '@/lib/authHelper';
import { acessoNovoPossuiAcao, usaAcessoNovo } from '@/lib/acessos/acessoNovo';

export async function podeAcao(req: NextApiRequest, tela: string, chave: string): Promise<boolean> {
  const login = getUserFromRequest(req)?.login_user_login?.trim() || '';
  try {
    if (login && (await usaAcessoNovo(login))) return await acessoNovoPossuiAcao(login, tela, chave);
  } catch (e: any) {
    console.error('[acessos] falha ao conferir ação', tela, chave, e?.message);
    return false;
  }
  return true;
}

/** Responde 403 e devolve true se o usuário (do acesso novo) não tiver a ação. */
export async function semAcao(req: NextApiRequest, res: NextApiResponse, tela: string, chave: string): Promise<boolean> {
  if (await podeAcao(req, tela, chave)) return false;
  res.status(403).json({ error: 'Sem permissão para esta ação.', erro: 'Sem permissão para esta ação.', message: 'Sem permissão para esta ação.', acao: `${tela}:${chave}` });
  return true;
}

/** Como semAcao, mas basta ter UMA das ações (rotas usadas por mais de um botão). */
export async function semNenhumaAcao(req: NextApiRequest, res: NextApiResponse, tela: string, chaves: string[]): Promise<boolean> {
  for (const c of chaves) if (await podeAcao(req, tela, c)) return false;
  res.status(403).json({ error: 'Sem permissão para esta ação.', erro: 'Sem permissão para esta ação.', message: 'Sem permissão para esta ação.', acao: `${tela}:${chaves.join('|')}` });
  return true;
}

/** Como semNenhumaAcao, para rota usada por mais de uma tela: basta ter UM dos pares [tela, ação]. */
export async function semNenhumaAcaoDasTelas(req: NextApiRequest, res: NextApiResponse, pares: [string, string][]): Promise<boolean> {
  for (const [tela, chave] of pares) if (await podeAcao(req, tela, chave)) return false;
  res.status(403).json({ error: 'Sem permissão para esta ação.', erro: 'Sem permissão para esta ação.', message: 'Sem permissão para esta ação.', acao: pares.map((p) => p.join(':')).join('|') });
  return true;
}
