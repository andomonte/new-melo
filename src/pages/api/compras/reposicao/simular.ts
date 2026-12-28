// POST /api/compras/reposicao/simular { ids?: number[], proposta?: {tipo, codigo, prazo?, ...} }
// Simula as exceções (todas as ativas, as escolhidas ou uma proposta ainda não gravada) contra o geral, no
// instante da posição atual. Não grava nada. Pede a função de parâmetros (RPPA).
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPool } from '@/lib/pg';
import * as t from '@/lib/compras/reposicao/tela';
import { carregarExcecoes, ErroExcecao, validarExcecao } from '@/lib/compras/reposicao/excecoes';
import { simularExcecoes } from '@/lib/compras/reposicao/simulacao';
import { erro } from '@/lib/compras/reposicao/rotas';

export const config = { maxDuration: 300 };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Método não permitido' });
  }
  try {
    const e = await t.escopo(req);
    if (!e) return res.status(403).json({ error: 'Sem acesso à Reposição de Estoque.' });
    if (!e.podeParametros) return res.status(403).json({ error: 'Simular pede a função de parâmetros da reposição (RPPA).' });
    const pool = getPgPool();
    const b = req.body || {};
    let lista;
    if (b.proposta) lista = [await validarExcecao(pool, b.proposta)];
    else {
      const todas = await carregarExcecoes(pool, t.FILIAL_POSICAO, false);
      const ids: number[] = Array.isArray(b.ids) ? b.ids.map(Number) : [];
      lista = ids.length ? todas.filter((x) => ids.includes(Number(x.id))) : todas.filter((x) => x.ativo);
    }
    return res.status(200).json(await simularExcecoes(pool, t.FILIAL_POSICAO, lista));
  } catch (x: any) {
    if (x instanceof ErroExcecao) return res.status(400).json({ error: x.message });
    return erro(res, x);
  }
}
