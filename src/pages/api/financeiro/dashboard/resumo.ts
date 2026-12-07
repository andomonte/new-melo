// GET /api/financeiro/dashboard/resumo?range=ultimos_30_dias
// Dashboard Financeiro numa chamada (filial do cookie filial_melo). Definições em lib/financeiro/dashboardFinanceiro.ts.
// ESCOPO decidido no servidor, por setor (migration 127):
//   FDGE ver tudo (gerência) → todos os setores + consolidado (fluxo de caixa, capital de giro, ciclo)
//   FDCR contas a receber · FDCP contas a pagar · FDCX caixa · FDFT faturamento
// Só as partes liberadas são calculadas e devolvidas; sem nenhuma → escopo.semAcesso.
import type { NextApiRequest, NextApiResponse } from 'next';
import { parseCookies } from 'nookies';
import { getPgPool, getPgPoolFilial } from '@/lib/pg';
import { getUserFromRequest } from '@/lib/authHelper';
import { usuarioPossuiFuncao } from '@/lib/permissoes';
import {
  addDias,
  hojeManaus,
  periodo,
  type Range,
} from '@/lib/dashboard/periodo';
import * as d from '@/lib/financeiro/dashboardFinanceiro';

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Método não permitido' });
  }
  const login = getUserFromRequest(req)?.login_user_login?.trim() || '';
  if (!login)
    return res.status(401).json({ error: 'Sessão expirada. Entre novamente.' });

  const range = String(req.query.range || 'ultimos_30_dias') as Range;
  const filialNome = parseCookies({ req }).filial_melo || '';

  try {
    const [ge, cr, cp, cx, ft] = await Promise.all(
      ['FDGE', 'FDCR', 'FDCP', 'FDCX', 'FDFT'].map((s) =>
        usuarioPossuiFuncao(req, s),
      ),
    );
    const escopo = {
      gerente: ge,
      receber: ge || cr,
      pagar: ge || cp,
      caixa: ge || cx,
      faturamento: ge || ft,
      semAcesso: false,
    };
    escopo.semAcesso =
      !escopo.receber && !escopo.pagar && !escopo.caixa && !escopo.faturamento;
    if (escopo.semAcesso) return res.status(200).json({ escopo });

    const hoje = hojeManaus();
    const p = periodo(range, hoje);
    const ctx: d.CtxFin = {
      pool: await getPgPoolFilial(req),
      central: getPgPool(),
      hoje,
      ini: p.ini,
      fim: p.fim,
      antIni: p.antIni,
      antFim: p.antFim,
      filialNome,
    };
    const nada = Promise.resolve(null);
    const [receber, pagar, caixa, faturamento, consolidado] = await Promise.all(
      [
        escopo.receber ? d.receber(ctx) : nada,
        escopo.pagar ? d.pagar(ctx) : nada,
        escopo.caixa ? d.caixa(ctx) : nada,
        escopo.faturamento ? d.faturamento(ctx) : nada,
        escopo.gerente ? d.consolidado(ctx) : nada,
      ],
    );

    // indicadores da gerência: capital de giro operacional e ciclo financeiro (PMR − PMP)
    const indicadores =
      escopo.gerente && receber && pagar
        ? {
            capitalGiro: receber.carteira.total - pagar.aberto.total,
            cobertura30:
              pagar.aberto.prox30 > 0
                ? (receber.carteira.prox30 / pagar.aberto.prox30) * 100
                : null,
            cicloFinanceiro:
              receber.prazos.pmr != null && pagar.prazos.pmp != null
                ? receber.prazos.pmr - pagar.prazos.pmp
                : null,
            vencidoLiquido: receber.carteira.vencido - pagar.aberto.vencido,
          }
        : null;

    return res.status(200).json({
      escopo,
      periodo: { range, ini: p.ini, fim: addDias(p.fim, -1) },
      dataReferencia: hoje,
      receber,
      pagar,
      caixa,
      faturamento,
      consolidado,
      indicadores,
    });
  } catch (e: any) {
    console.error('[dashboard financeiro] erro:', e);
    return res
      .status(500)
      .json({
        error: 'Erro ao carregar o dashboard financeiro.',
        detalhes: e.message,
      });
  }
}
