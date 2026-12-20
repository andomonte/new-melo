/**
 * Desconto à vista do item. Função pura: a mesma conta na tela da Nova Venda e no servidor.
 *
 * Como no Delphi, o preço unitário é gravado JÁ com o desconto (2 casas) e dbitvenda.desconto
 * vira só a marca 1 = "teve desconto". Assim total da venda, imposto, nota e títulos batem.
 * No orçamento (rascunho) o item guarda o preço cheio e o percentual.
 */
export const MAX_DESCONTO_VISTA = 2; // %

const round2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;

/** Percentual válido: 0 a 2. Aceita "1,5". */
export const percentualVista = (v: unknown): number => {
  const n = Number(String(v ?? '').replace('%', '').replace(',', '.').trim());
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), MAX_DESCONTO_VISTA) : 0;
};

/** Preço unitário vendido, com o desconto. */
export const precoComDescontoVista = (preco: number, pct: unknown): number => {
  const p = percentualVista(pct);
  return p > 0 ? round2((Number(preco) || 0) * (1 - p / 100)) : Number(preco) || 0;
};

export const totalItemVenda = (qtd: number, preco: number, pct: unknown): number =>
  round2((Number(qtd) || 0) * precoComDescontoVista(preco, pct));

/**
 * Maior desconto que não deixa o preço abaixo da margem mínima da tabela.
 * precoMargem null = produto sem custo; livre = permissão MPV.
 */
export function limitarDescontoVista(preco: number, pct: unknown, precoMargem: number | null, livre: boolean): number {
  const p = percentualVista(pct);
  if (p === 0 || livre || !(precoMargem && precoMargem > 0) || precoComDescontoVista(preco, p) >= precoMargem - 0.005) return p;
  if (!(preco > precoMargem)) return 0;
  return Math.max(Math.floor(((preco - precoMargem) / preco) * 10000) / 100, 0);
}
