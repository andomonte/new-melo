import type { NextApiRequest } from 'next';
import { getUserFromRequest } from '@/lib/authHelper';
import { usuarioPossuiTela } from '@/lib/permissoes';
import { acessoNovoPossuiAcao, usaAcessoNovo } from '@/lib/acessos/acessoNovo';


export const PATH_TABELAS_PRECO = '/admin/cadastros/tabelasPreco';

export const loginDaRequisicao = (req: NextApiRequest) =>
  getUserFromRequest(req)?.login_user_login?.trim() || '';

/** Acesso novo: a ação do catálogo. Modelo atual: ter a tela. */
export async function podeNaTelaTabelasPreco(req: NextApiRequest, chave: 'incluir' | 'editar'): Promise<boolean> {
  const login = loginDaRequisicao(req);
  if (!login) return false;
  if (await usaAcessoNovo(login)) return acessoNovoPossuiAcao(login, PATH_TABELAS_PRECO, chave);
  return usuarioPossuiTela(req, PATH_TABELAS_PRECO);
}
