/**
 * Manuais do menu Ajuda. Para incluir um módulo: criar src/lib/ajuda/<slug>/ (conteudo.js, img/ e
 * o PDF), acrescentar aqui e em src/lib/ajuda/manuais.ts.
 *
 * Não há permissão própria em tb_telas: vê a ajuda do módulo quem tem alguma tela dele.
 */
export type ModuloAjuda = { slug: string; nome: string; prefixos: string[]; exceto?: string[] };

// Ficam em /vendas/, mas no menu são do Estoque (Expedição de Vendas).
const EXPEDICAO = ['/vendas/operacional/', '/vendas/separacao', '/vendas/conferencia', '/vendas/conferidos'];

export const MODULOS_AJUDA: ModuloAjuda[] = [
  { slug: 'compras', nome: 'Compras', prefixos: ['/compras/', '/comprador/', '/admin/financeiro/transferencia'], exceto: ['/compras/devolucao'] },
  {
    slug: 'estoque',
    nome: 'Estoque',
    prefixos: ['/admin/estoque', '/estoque/', '/entrada/recebimento', '/alocacao', ...EXPEDICAO],
  },
  {
    slug: 'financeiro',
    nome: 'Financeiro',
    prefixos: [
      '/admin/financeiro/', '/financeiro/', '/faturamento/', '/admin/cadastros/creditoTemporario', '/admin/previstoRecebido',
      '/admin/fluxoCaixa', '/admin/caixaDiario', '/compras/devolucao',
    ],
    exceto: ['/admin/financeiro/transferencia'],
  },
  { slug: 'vendas', nome: 'Vendas', prefixos: ['/vendas/'], exceto: EXPEDICAO },
];

export const hrefAjuda = (slug: string) => `/ajuda/${slug}`;

/** Caminhos de ajuda liberados para quem tem estas telas. */
export const ajudasLiberadas = (telas: string[]): string[] =>
  MODULOS_AJUDA.filter((m) =>
    telas.some((t) => m.prefixos.some((p) => t.startsWith(p)) && !m.exceto?.some((p) => t.startsWith(p))),
  ).map((m) => hrefAjuda(m.slug));
