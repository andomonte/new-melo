// /api/compras/reposicao/excecoes — exceções de parâmetros por produto, fornecedor e grupo (migration 151).
// GET  → { excecoes, usarExcecoes, podeAlterar }
// POST { id?, tipo, codigo, prazo?, pct_sobra?, pct_falta?, valor_minimo?, dias_iminente?, dias_breve?, ativo, observacao? }
// DELETE ?id=   — alterar pede a função de parâmetros (RPPA). Valem no próximo cálculo, se "usar exceções" estiver ligado.
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPool } from '@/lib/pg';
import * as t from '@/lib/compras/reposicao/tela';
import { ErroExcecao, excluirExcecao, listarExcecoes, salvarExcecao } from '@/lib/compras/reposicao/excecoes';
import { erro } from '@/lib/compras/reposicao/rotas';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const e = await t.escopo(req);
    if (!e) return res.status(403).json({ error: 'Sem acesso à Reposição de Estoque.' });
    const pool = getPgPool();
    if (req.method === 'GET') {
      const [excecoes, par] = await Promise.all([
        listarExcecoes(pool, t.FILIAL_POSICAO),
        pool.query(`SELECT usar_excecoes FROM db_manaus.cmp_reposicao_parametro WHERE filial = $1`, [t.FILIAL_POSICAO]),
      ]);
      return res.status(200).json({ excecoes, usarExcecoes: par.rows[0]?.usar_excecoes === true, podeAlterar: e.podeParametros });
    }
    if (!e.podeParametros) return res.status(403).json({ error: 'Alterar exceções pede a função de parâmetros da reposição (RPPA).' });
    if (req.method === 'POST') {
      const id = await salvarExcecao(pool, t.FILIAL_POSICAO, e.login, req.body || {});
      return res.status(200).json({ ok: true, id });
    }
    if (req.method === 'DELETE') {
      await excluirExcecao(pool, t.FILIAL_POSICAO, Number(req.query.id));
      return res.status(200).json({ ok: true });
    }
    res.setHeader('Allow', 'GET, POST, DELETE');
    return res.status(405).json({ error: 'Método não permitido' });
  } catch (x: any) {
    if (x instanceof ErroExcecao) return res.status(400).json({ error: x.message });
    return erro(res, x);
  }
}
