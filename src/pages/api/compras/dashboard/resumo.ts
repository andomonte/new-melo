// GET /api/compras/dashboard/resumo?range=ultimos_30_dias[&comprador=001]
// Tudo do Dashboard de Compras numa chamada (filial do cookie filial_melo).
// Regras e definições em lib/compras/dashboardCompras.ts.
// ESCOPO decidido no servidor (como no Dashboard de Vendas):
//  - comprador = tb_user_perfil.codcomprador do login na filial (Controle de Acesso > Usuários);
//  - função CTDC → vê todos e pode escolher o comprador (?comprador=); sem ela → só o próprio,
//    o ?comprador= é ignorado; sem comprador ligado ao login → não há números.
import type { NextApiRequest, NextApiResponse } from 'next';
import { parseCookies } from 'nookies';
import { getPgPool, getPgPoolFilial } from '@/lib/pg';
import { getUserFromRequest } from '@/lib/authHelper';
import { usuarioPossuiFuncao } from '@/lib/permissoes';
import { hojeManaus, periodo, type Range } from '@/lib/dashboard/periodo';
import * as d from '@/lib/compras/dashboardCompras';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Método não permitido' });
  }
  const login = getUserFromRequest(req)?.login_user_login?.trim() || '';
  if (!login) return res.status(401).json({ error: 'Sessão expirada. Entre novamente.' });

  const range = String(req.query.range || 'ultimos_30_dias') as Range;
  const pedido = String(req.query.comprador || '').trim();
  const filialNome = parseCookies({ req }).filial_melo || '';

  try {
    const verTodos = await usuarioPossuiFuncao(req, 'CTDC');
    const meu: string | null = (await getPgPool().query(
      `SELECT NULLIF(trim(codcomprador), '') AS codcomprador FROM db_manaus.tb_user_perfil
        WHERE user_login_id = $1 AND upper(trim(nome_filial)) = upper(trim($2)) LIMIT 1`,
      [login, filialNome],
    )).rows[0]?.codcomprador ?? null;
    // sem "ver todos": sempre o próprio comprador; com: o escolhido ou todos (null)
    const comprador: string | null = verTodos ? (pedido && pedido !== 'todos' ? pedido : null) : meu;

    const pool = await getPgPoolFilial(req);
    if (!verTodos && !meu) {
      return res.status(200).json({ escopo: { comprador: null, nome: null, verTodos, semComprador: true, compradores: [] } });
    }
    const hoje = hojeManaus();
    const p = periodo(range, hoje);
    const ctx: d.CtxCompras = { pool, hoje, ini: p.ini, fim: p.fim, antIni: p.antIni, antFim: p.antFim, comprador };

    const [
      compradores, totais, serie, fornecedores, porComprador, prazo, pedidos, estoque,
      ruptura, abaixoMinimo, parado, custo,
    ] = await Promise.all([
      // lista para o seletor (só quem vê todos); com o próprio comprador, só o nome dele
      pool.query(
        `SELECT c.codcomprador, trim(c.nome) nome FROM dbcompradores c
          WHERE ${verTodos
            ? `EXISTS (SELECT 1 FROM dbent e WHERE e.codcomprador = c.codcomprador
                          AND e.dtent >= (now() - interval '12 months')::date)`
            : 'c.codcomprador = $1'}
          ORDER BY 2`,
        verTodos ? [] : [comprador],
      ),
      d.totaisCompras(ctx),
      d.serieComprasVendas(ctx),
      d.topFornecedores(ctx),
      comprador || !verTodos ? Promise.resolve([]) : d.porComprador(ctx),
      d.prazoEntrega(ctx),
      d.pedidosAbertos(ctx),
      d.estoque(ctx),
      d.ruptura(ctx),
      d.abaixoMinimo(ctx),
      d.estoqueParado(ctx),
      d.variacaoCusto(ctx),
    ]);

    const nomeComprador = comprador
      ? compradores.rows.find((c) => c.codcomprador === comprador)?.nome ?? comprador
      : null;

    return res.status(200).json({
      escopo: {
        comprador, nome: nomeComprador, verTodos, semComprador: false,
        compradores: verTodos ? compradores.rows : [],
      },
      periodo: { range, ini: p.ini, fim: new Date(Date.parse(`${p.fim}T00:00:00Z`) - 86400000).toISOString().slice(0, 10) },
      dataReferencia: hoje,
      totais,
      serie,
      fornecedores,
      porComprador,
      prazo,
      pedidos,
      estoque,
      ruptura,
      abaixoMinimo,
      parado,
      custo,
    });
  } catch (e: any) {
    console.error('[dashboard compras] erro:', e);
    return res.status(500).json({ error: 'Erro ao carregar o dashboard de compras.', detalhes: e.message });
  }
}
