// GET /api/acessos/efetivo?login=<login>&filial=<nome ou código>
//
// Se o usuário está com "usar acesso novo" ligado (acs_usuario.usa_acesso_novo), devolve o
// acesso efetivo do modelo novo no formato que o login já usa (permissoes, funcoes) e a lista
// de ações. Senão, { ativo: false } e o login segue o modelo atual.
import type { NextApiRequest, NextApiResponse } from 'next';
import { acessoEfetivo, usaAcessoNovo } from '@/lib/acessos/acessoNovo';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método não permitido' });
  const login = String(req.query.login ?? '').trim();
  const filial = req.query.filial != null ? String(req.query.filial) : null;
  if (!login) return res.status(400).json({ error: 'Parâmetro login é obrigatório' });
  try {
    if (!(await usaAcessoNovo(login))) return res.status(200).json({ ativo: false });
    return res.status(200).json(await acessoEfetivo(login, filial));
  } catch (e: any) {
    console.error('[acessos/efetivo]', e?.message);
    // Na fase de teste, uma falha aqui faz o login cair no modelo atual (o de hoje), para não
    // travar o usuário. Quando o modelo antigo for aposentado, isto passa a negar.
    return res.status(500).json({ error: 'Erro ao calcular o acesso', details: e?.message });
  }
}
