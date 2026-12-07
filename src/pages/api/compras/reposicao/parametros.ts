// PUT  /api/compras/reposicao/parametros { prazo_nacional, ..., meses_preco } → grava (função RPPA)
// POST /api/compras/reposicao/parametros — recalcula a filial EM PARTES, conduzido pela tela:
//   { etapa: 'iniciar' }                         → { execucaoId, faixas: [{ de, ate, produtos }] }
//   { etapa: 'parte', execucaoId, de, ate }      → calcula a faixa e grava no lote
//   { etapa: 'concluir', execucaoId }            → troca a posição da filial numa transação
//   { etapa: 'cancelar', execucaoId, motivo }    → descarta o lote (a posição anterior fica)
// Na Vercel a função congela ao responder: cálculo em segundo plano não termina (migration 130).
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPool } from '@/lib/pg';
import * as t from '@/lib/compras/reposicao/tela';
import {
  calcularParte, cancelarCalculoEmPartes, concluirCalculoEmPartes, iniciarCalculoEmPartes,
} from '@/lib/compras/reposicao/posicao';
import { erro } from '@/lib/compras/reposicao/rotas';

const codigo = (s: unknown) => {
  const x = String(s ?? '').trim();
  return /^\w{1,20}$/.test(x) ? x : null;
};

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
    const b = req.body || {};
    const execucaoId = Number(b.execucaoId) || 0;
    switch (b.etapa) {
      case 'iniciar':
        return res.status(200).json(await iniciarCalculoEmPartes(pool, t.FILIAL_POSICAO, e.login));
      case 'parte': {
        const de = codigo(b.de);
        const ate = codigo(b.ate);
        if (!execucaoId || !de || !ate) return res.status(400).json({ error: 'Faixa inválida.' });
        return res.status(200).json(await calcularParte(pool, execucaoId, de, ate));
      }
      case 'concluir':
        if (!execucaoId) return res.status(400).json({ error: 'Informe o cálculo.' });
        return res.status(200).json(await concluirCalculoEmPartes(pool, execucaoId));
      case 'cancelar':
        if (!execucaoId) return res.status(400).json({ error: 'Informe o cálculo.' });
        await cancelarCalculoEmPartes(pool, execucaoId, String(b.motivo || 'Cancelado pela tela').slice(0, 500));
        return res.status(200).json({ ok: true });
      default:
        return res.status(400).json({ error: 'Etapa inválida.' });
    }
  } catch (x: any) {
    // erros de regra do cálculo (já em andamento, não encontrado) voltam como 400
    if (x instanceof Error && /andamento|não encontrado|Nenhum produto|parâmetros/i.test(x.message)) {
      return res.status(400).json({ error: x.message });
    }
    return erro(res, x);
  }
}
