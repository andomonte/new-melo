/**
 * Relatórios › Gerenciais — mesma ordem e nomes do menu do Delphi (UniPrincipal, &Relatórios ›
 * Gerenciais). Análise de cada um em docs/relatorios-delphi/ (PLANO-RELATORIOS.md, itens 8–54).
 * Arquivo SEM código de servidor: usado pelo menu e pela migration das telas.
 * Rota de cada relatório: /relatorios/gerenciais/<slug>.
 */
export type GrupoRelatorio =
  | 'Vendas' | 'Faturamento' | 'Vendedores e Comissão' | 'Extratos de Produto' | 'Estoque' | 'Compras' | 'Marcas';

/** Ordem dos grupos no menu Relatórios (06/12/2026). */
export const GRUPOS_RELATORIOS: GrupoRelatorio[] = [
  'Vendas', 'Faturamento', 'Vendedores e Comissão', 'Extratos de Produto', 'Estoque', 'Compras', 'Marcas',
];

/**
 * grupo: em que grupo do menu Relatórios aparece (dentro do grupo, a ordem do Delphi).
 * oculto: fora do menu (decisão de 06/12/2026): sem movimento nem no Delphi; comissão já coberta
 * pela tela Financeiro › Contas a Pagar › Comissão de Vendedor; 2º Vendedor com carteira
 * (dbclivend) abandonada desde 2019. A tela e a
 * permissão continuam existindo; só não aparece no menu.
 */
export interface ItemCatalogo { slug: string; titulo: string; grupo: GrupoRelatorio; oculto?: boolean }

export const RELATORIOS_GERENCIAIS: ItemCatalogo[] = [
  { slug: 'cautelasAberto', titulo: 'Cautelas em Aberto', grupo: 'Estoque' },
  { slug: 'extratoItens', titulo: 'Extrato de Itens', grupo: 'Extratos de Produto' },
  { slug: 'extratoRaioX', titulo: 'Extrato Produto - Raio-X', grupo: 'Extratos de Produto' },
  { slug: 'extratoItemNF', titulo: 'Extrato de Item de Nota Fiscal', grupo: 'Extratos de Produto' },
  { slug: 'extratoDetalhado', titulo: 'Extrato Detalhado', grupo: 'Extratos de Produto' },
  { slug: 'faturasSemTitulos', titulo: 'Faturas sem Títulos de Cobrança', grupo: 'Faturamento' },
  { slug: 'listagemVendas', titulo: 'Listagem de Vendas', grupo: 'Vendas' },
  { slug: 'produtosNE', titulo: 'Produtos para N.E.', grupo: 'Estoque' },
  { slug: 'pendenciaProdutos', titulo: 'Pendência de Produtos', grupo: 'Estoque' },
  { slug: 'produtosPromocao', titulo: 'Produtos em Promoção', grupo: 'Estoque' },
  { slug: 'resumoDoctosGrupoMarca', titulo: 'Resumo Doctos Grupo/Marca', grupo: 'Faturamento' },
  { slug: 'produtoSemDemanda', titulo: 'Produto sem Demanda', grupo: 'Estoque' },
  { slug: 'rankingVendedores', titulo: 'Ranking de Vendedores', grupo: 'Vendedores e Comissão' },
  { slug: 'comissaoGerencial', titulo: 'Comissão por Vendedor - Gerencial', grupo: 'Vendedores e Comissão', oculto: true },
  { slug: 'comissaoFinanceiro', titulo: 'Comissão por Vendedor - Financeiro', grupo: 'Vendedores e Comissão', oculto: true },
  { slug: 'comissaoCliente', titulo: 'Relação para Comissão por Cliente', grupo: 'Vendedores e Comissão', oculto: true },
  { slug: 'notasSemCobranca', titulo: 'Relatório de Notas sem Cobrança', grupo: 'Faturamento' },
  { slug: 'listagemVendasDiaria', titulo: 'Listagem de Vendas - Diária', grupo: 'Vendas' },
  { slug: 'resumoDocumentos', titulo: 'Resumo de Documentos', grupo: 'Faturamento' },
  { slug: 'vendasTelemarketing', titulo: 'Vendas Telemarketing por Vendedor', grupo: 'Vendas' },
  { slug: 'metasPerfil', titulo: 'Metas de Venda por Perfil', grupo: 'Vendedores e Comissão', oculto: true },
  { slug: 'metasCliente', titulo: 'Metas de Venda por Cliente', grupo: 'Vendedores e Comissão', oculto: true },
  { slug: 'acompanhamentoVendas', titulo: 'Acompanhamento de Vendas', grupo: 'Vendas' },
  { slug: 'analiseFaturamento', titulo: 'Análise de Faturamento', grupo: 'Faturamento' },
  { slug: 'analiseDetalhadaFaturamento', titulo: 'Análise Detalhada do Faturamento', grupo: 'Faturamento' },
  { slug: 'analiseFaturamentoTele', titulo: 'Análise de Faturamento - Telemarketing', grupo: 'Faturamento' },
  { slug: 'analiseVendas', titulo: 'Análise de Vendas', grupo: 'Vendas' },
  { slug: 'cmv', titulo: 'Custo de Mercadoria Vendida', grupo: 'Faturamento' },
  { slug: 'vendasDesbloqueadas', titulo: 'Vendas Desbloqueadas', grupo: 'Vendas' },
  { slug: 'faturamento2Vendedor', titulo: 'Faturamento do 2º Vendedor nos Grupos', grupo: 'Vendedores e Comissão', oculto: true },
  { slug: 'analiseCompraVendas', titulo: 'Análise de Compra e Vendas', grupo: 'Compras' },
  { slug: 'projecaoCompra', titulo: 'Análise de Projeção de Compra', grupo: 'Compras' },
  { slug: 'pedidosPorComprador', titulo: 'Pedidos/Entradas por Comprador', grupo: 'Compras' },
  { slug: 'comprasOrigemAB', titulo: 'Compras por Origem AB', grupo: 'Compras', oculto: true },
  { slug: 'curvaAbc', titulo: 'Curva ABC', grupo: 'Estoque' },
  { slug: 'projetarVendas', titulo: 'Projetar Vendas', grupo: 'Vendas', oculto: true },
  { slug: 'estoqueSuprido', titulo: 'Estoque Suprido', grupo: 'Estoque' },
  { slug: 'saidaProdutoVendedor', titulo: 'Saída de Produto por Vendedor', grupo: 'Vendedores e Comissão' },
  { slug: 'estoqueSaturado', titulo: 'Estoque Saturado', grupo: 'Estoque' },
  { slug: 'estoqueCritico', titulo: 'Estoque Crítico', grupo: 'Estoque' },
  { slug: 'produtosSemEntrada', titulo: 'Produtos que ainda não deram entrada', grupo: 'Compras' },
  { slug: 'licitacoes', titulo: 'Licitações', grupo: 'Vendas', oculto: true },
  { slug: 'produtosFagNF', titulo: 'Produtos por FAG e NF (DI)', grupo: 'Compras' },
  { slug: 'acompanhamentoSony', titulo: 'Acompanhamento SONY', grupo: 'Marcas', oculto: true },
  { slug: 'acompanhamentoHBuster', titulo: 'Acompanhamento HBuster', grupo: 'Marcas', oculto: true },
  { slug: 'acompanhamentoSachs', titulo: 'Acompanhamento SACHS', grupo: 'Marcas', oculto: true },
  { slug: 'produtosClientesFags', titulo: 'Produtos por Clientes e FAGs', grupo: 'Vendas' },
];

export const hrefGerencial = (slug: string) => `/relatorios/gerenciais/${slug}`;
