// src/lib/faturamento/suframa.ts
//
// Desconto de ICMS SUFRAMA no faturamento, fiel ao Oracle FATURAMENTOS (package body,
// trecho "Desconto de ICMS SUFRAMA"):
//
//   if (vDescontoSuframa = 'S') and (substr(strib,1,1) not in ('1','2','6','7')) then
//     TotalicmsDesconto := round(qtd * prunit * Validar_ICMS / 100, 2);
//     baseicms := 0; totalicms := 0;
//     CFOP := '6110';
//
// A função PG calcular_imposto_item já zera o ICMS e reduz o totalproduto quando o
// desconto se aplica, mas não devolve o CFOP 6110 nem o valor desonerado. Este ajuste
// completa o item com os dois, para a fatura (dbprodfat) e para o XML (vICMSDeson).

const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

export const CFOP_SUFRAMA = '6110';

/** Mesma condição do Oracle: flag marcada e origem do produto fora de 1, 2, 6 e 7.
 *  strib nulo/vazio = condição falsa (no Oracle, NOT IN com nulo não é verdadeiro). */
export function suframaAplica(flagSuframa: string | null | undefined, strib: string | null | undefined): boolean {
  if (String(flagSuframa ?? 'N').toUpperCase() !== 'S') return false;
  const origem = String(strib ?? '').trim().charAt(0);
  if (!origem) return false;
  return !['1', '2', '6', '7'].includes(origem);
}

/**
 * Devolve o CFOP e o ICMS desonerado do item já calculado por calcular_imposto_item.
 * O desonerado é a diferença entre o total cheio (qtd × prunit) e o total reduzido que
 * a função devolveu, para que total cheio − desonerado = totalproduto, ao centavo.
 * Quando o desconto não se aplica, devolve o CFOP da função e o desonerado informado.
 */
export function ajusteSuframa(
  r: { cfop?: any; totalproduto?: any },
  qtd: number,
  prunit: number,
  flagSuframa: string | null | undefined,
  strib: string | null | undefined,
  desoneradoAtual = 0,
): { cfop: string; totalicmsdesconto: number } {
  if (!suframaAplica(flagSuframa, strib)) {
    return { cfop: r.cfop, totalicmsdesconto: Number(desoneradoAtual) || 0 };
  }
  const cheio = r2(Number(qtd) * Number(prunit));
  const reduzido = Number(r.totalproduto ?? cheio);
  return { cfop: CFOP_SUFRAMA, totalicmsdesconto: Math.max(0, r2(cheio - reduzido)) };
}
