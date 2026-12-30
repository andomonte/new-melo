/**
 * Faixa da sugestão da Reposição de Estoque (migration 159). Sem dependência de servidor: a tela usa
 * para pedir a justificativa e o servidor usa para recusar o item sem ela.
 *
 * Fora da faixa = quantidade abaixo de sugestão × (1 − pct) ou acima de sugestão × (1 + pct), com
 * o mesmo pct da discrepância (cmp_reposicao_parametro.pct_discrepancia, padrão 10%). Arredondar para
 * cima até o múltiplo de compra não conta como fora. Sugestão 0 (produto ok ou sobrando): qualquer
 * compra está fora.
 */
export const MIN_JUSTIFICATIVA = 5;
export const MAX_JUSTIFICATIVA = 500;
export const PCT_PADRAO = 10;

export function arredondarMultiplo(qtd: number, multiplo: number) {
  if (!(qtd > 0)) return 0;
  const m = multiplo > 1 ? Math.trunc(multiplo) : 1;
  return Math.ceil(qtd / m) * m;
}

export function foraDaSugestao(qtd: number, sugerida: number, multiplo: number, pct: number = PCT_PADRAO): boolean {
  const q = Number(qtd) || 0;
  if (!(q > 0)) return false;
  const s = Math.max(0, Number(sugerida) || 0);
  if (s <= 0) return true;
  const p = Number.isFinite(Number(pct)) ? Number(pct) : PCT_PADRAO;
  const min = s * (1 - p / 100);
  const max = Math.max(s * (1 + p / 100), arredondarMultiplo(s, multiplo));
  return q < min - 1e-9 || q > max + 1e-9;
}

export function justificativaValida(t: unknown): boolean {
  return String(t ?? '').trim().length >= MIN_JUSTIFICATIVA;
}

export function limparJustificativa(t: unknown): string | null {
  const s = String(t ?? '').trim().replace(/\s+/g, ' ');
  return s ? s.slice(0, MAX_JUSTIFICATIVA) : null;
}

/** Texto curto da faixa aceita, para a tela: "90 a 110 un". */
export function textoFaixa(sugerida: number, multiplo: number, pct: number = PCT_PADRAO): string {
  const s = Math.max(0, Number(sugerida) || 0);
  if (s <= 0) return 'sugestão 0';
  const min = Math.ceil(s * (1 - pct / 100));
  const max = Math.floor(Math.max(s * (1 + pct / 100), arredondarMultiplo(s, multiplo)));
  return `${min.toLocaleString('pt-BR')} a ${max.toLocaleString('pt-BR')} un`;
}
