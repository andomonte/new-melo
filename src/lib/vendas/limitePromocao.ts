/**
 * Limites de quantidade da promoção. Função pura: a mesma conta na tela da Nova Venda e no servidor.
 *   mínimo ...... abaixo dele a promoção não vale (preço de tabela).
 *   maxItem ..... quanto ainda pode sair deste item.
 *   restante .... quanto ainda pode sair da promoção inteira ("Qtd Tot" e "Qtd/Cli"), somando os itens.
 */
export interface LimitePromocao {
  minimo: number;
  maxItem: number | null;
  restante: number | null;
}

const menor = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.min(a, b));
const un = (n: number) => `${n.toLocaleString('pt-BR')} un.`;

/** Máximo deste item agora; `outros` = o que a mesma venda já leva de outros itens da promoção. */
export const maximoPromocao = (l: LimitePromocao, outros = 0): number | null =>
  menor(l.maxItem, l.restante === null ? null : Math.max(0, l.restante - outros));

/** null = quantidade dentro da promoção. */
export function foraDoLimite(l: LimitePromocao, qtd: number, outros = 0): { tipo: 'minimo' | 'maximo'; maximo: number | null; texto: string } | null {
  const maximo = maximoPromocao(l, outros);
  if (qtd < l.minimo) return { tipo: 'minimo', maximo, texto: `A promoção vale a partir de ${un(l.minimo)}` };
  if (maximo !== null && qtd > maximo) {
    const soma = outros > 0 && l.restante !== null && maximo === Math.max(0, l.restante - outros);
    return {
      tipo: 'maximo',
      maximo,
      texto: maximo <= 0
        ? 'O limite de quantidade da promoção já foi usado.'
        : `A promoção permite até ${un(maximo)} deste item${soma ? ` (limite de ${un(l.restante!)} somando os itens)` : ''}.`,
    };
  }
  return null;
}

/** Lê os limites que a API manda junto com a promoção (item da Nova Venda). */
export function limiteDaPromocao(p: any): LimitePromocao {
  const n = (v: any) => (v === null || v === undefined || v === '' ? null : Number(v));
  return { minimo: Math.max(1, n(p?.minimo) ?? n(p?.qtde_minima_item) ?? 1), maxItem: n(p?.max_item), restante: n(p?.restante) };
}

/** "de 3 a 10 un." | "a partir de 3 un." | "até 10 un." | "" */
export function faixaPromocao(l: LimitePromocao): string {
  const max = maximoPromocao(l);
  if (max !== null) return l.minimo > 1 ? `de ${l.minimo} a ${un(max)}` : `até ${un(max)}`;
  return l.minimo > 1 ? `a partir de ${un(l.minimo)}` : '';
}
