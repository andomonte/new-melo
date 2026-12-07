// Períodos dos dashboards (datas 'YYYY-MM-DD', fuso de Manaus).
export type Range = 'hoje' | 'ultima_semana' | 'ultimos_30_dias' | 'ultimo_trimestre' | 'ultimo_ano' | 'todo_periodo';
export type Grao = 'day' | 'month' | 'year';

export const MESES_CURTOS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const DIA = 86400000;

/** Data "de hoje" em Manaus (UTC-4, sem horário de verão). */
export function hojeManaus(): string {
  return new Date(Date.now() - 4 * 3600000).toISOString().slice(0, 10);
}
export const addDias = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * DIA).toISOString().slice(0, 10);
export function addMeses(d: string, n: number): string {
  const [a, m] = d.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 10);
}
export const inicioMes = (d: string) => `${d.slice(0, 7)}-01`;
export const diasEntre = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DIA);

/** Período atual [ini, fim) e o anterior de mesmo tamanho; grão da série. */
export function periodo(range: Range, hoje: string) {
  const amanha = addDias(hoje, 1);
  switch (range) {
    case 'hoje':
      return { ini: hoje, fim: amanha, antIni: addDias(hoje, -1), antFim: hoje, grao: 'day' as Grao };
    case 'ultima_semana':
      return { ini: addDias(hoje, -6), fim: amanha, antIni: addDias(hoje, -13), antFim: addDias(hoje, -6), grao: 'day' as Grao };
    case 'ultimo_trimestre': {
      const ini = addMeses(inicioMes(hoje), -2);
      return { ini, fim: amanha, antIni: addMeses(ini, -3), antFim: ini, grao: 'month' as Grao };
    }
    case 'ultimo_ano': {
      const ini = addMeses(inicioMes(hoje), -11);
      return { ini, fim: amanha, antIni: addMeses(ini, -12), antFim: ini, grao: 'month' as Grao };
    }
    case 'todo_periodo':
      return { ini: '1990-01-01', fim: amanha, antIni: null, antFim: null, grao: 'year' as Grao };
    default:
      return { ini: addDias(hoje, -29), fim: amanha, antIni: addDias(hoje, -59), antFim: addDias(hoje, -29), grao: 'day' as Grao };
  }
}

export function rotulo(chave: string, grao: Grao): string {
  if (grao === 'year') return chave.slice(0, 4);
  if (grao === 'month') return `${MESES_CURTOS[Number(chave.slice(5, 7)) - 1]}/${chave.slice(2, 4)}`;
  return `${chave.slice(8, 10)}/${chave.slice(5, 7)}`;
}

/** Baldes da série, do início ao fim (exclusivo), inclusive os vazios. */
export function baldes(ini: string, fim: string, grao: 'day' | 'month'): string[] {
  const out: string[] = [];
  let d = grao === 'month' ? inicioMes(ini) : ini;
  while (d < fim) {
    out.push(d);
    d = grao === 'month' ? addMeses(d, 1) : addDias(d, 1);
  }
  return out;
}
