// PUT  /api/compras/reposicao/parametros { prazo_nacional, ..., meses_preco } → grava (função RPPA)
// POST /api/compras/reposicao/parametros { recalcular: true } → recalcula a filial em segundo plano
//      (~1 min); a tela acompanha pela última execução do painel.
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPool } from '@/lib/pg';
import * as t from '@/lib/compras/reposicao/tela';
import { calcularPosicao } from '@/lib/compras/reposicao/posicao';
import { erro } from '@/lib/compras/reposicao/rotas';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'PUT' && req.method !== 'POST') {
    res.setHeader('Allow', 'PUT, POST');
    return res.status(405).json({ error: 'Método não permitido' });
  }
  try {
    const e = await t.escopo(req, '');
    if (!e) return res.status(403).json({ error: 'Sem acesso à Reposição de Estoque.' });
    if (!e.podeParametros) return res.status(403).json({ error: 'Sem permissão para alterar parâmetros (função RPPA).' });
    const pool = getPgPool();
    if (req.method === 'PUT') {
      const v = await t.salvarParametros(pool, e.login, req.body || {});
      return res.status(200).json({ ok: true, parametros: v });
    }
    const rodando = await pool.query(
      `SELECT id FROM db_manaus.cmp_reposicao_execucao
        WHERE filial = $1 AND codprod IS NULL AND finalizado_em IS NULL AND iniciado_em > now() - interval '15 minutes'`,
      [t.FILIAL_POSICAO],
    );
    if (rodando.rows.length) return res.status(409).json({ error: 'Já há um cálculo em andamento.' });
    // não espera: o cálculo da filial leva perto de 1 minuto
    calcularPosicao(pool, { filial: t.FILIAL_POSICAO, usuario: e.login }).catch((x) =>
      console.error('[reposicao] recálculo da filial falhou', x?.message),
    );
    return res.status(202).json({ ok: true });
  } catch (x) {
    return erro(res, x);
  }
}
