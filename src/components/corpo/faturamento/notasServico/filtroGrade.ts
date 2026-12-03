/**
 * Filtro por coluna e ordenação EM MEMÓRIA para as grades DataTablePadrao das Notas de Serviço
 * (Prestadas, Tomadas e notas do portal). As APIs devolvem todas as linhas do filtro do servidor
 * (até 1.000); aqui aplicam-se os mesmos operadores das outras telas:
 * começa, contém, igual, diferente, maior, maior_igual, menor, menor_igual, nulo, nao_nulo, termina.
 */

export type Filtro = { campo: string; tipo: string; valor: string };
export type Ordem = { col: string; dir: 'asc' | 'desc' } | null;

export interface ConfigGrade<T> {
  /** Valor bruto da coluna: número para colunas numéricas, 'aaaa-mm-dd' para datas, texto nas demais. */
  valor: (t: T, campo: string) => any;
  numericas?: string[];
  datas?: string[];
  /** Colunas de CNPJ/CPF: aceitam busca com ou sem pontuação. */
  documentos?: string[];
  /** Colunas tratadas fora daqui (ex.: dropdown de situação, seleção). */
  ignorar?: string[];
}

export const norm = (s: any) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const moeda = (v: any) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v || 0));
const dataBR = (s: string) => {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
};
const docFmt = (s: string) => {
  const d = String(s || '').replace(/\D/g, '');
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return s || '';
};

/** "1.234,56", "1234,56", "1234.56" ou "R$ 1.234,56" → número. */
export const numeroBR = (s: string) => {
  const t = String(s || '').replace(/[R$\s]/g, '');
  if (!t) return null;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : null;
};

/** "dd/mm/aaaa" ou "aaaa-mm-dd" completos → "aaaa-mm-dd"; parcial → null. */
export const dataFiltro = (s: string) => {
  const t = String(s || '').trim();
  let m = t.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? t : null;
};

function comparar(a: number | string, b: number | string, tipo: string) {
  switch (tipo) {
    case 'igual': return a === b;
    case 'diferente': return a !== b;
    case 'maior': return a > b;
    case 'maior_igual': return a >= b;
    case 'menor': return a < b;
    case 'menor_igual': return a <= b;
    default: return null; // operador de texto
  }
}

export function passaFiltro<T>(t: T, f: Filtro, cfg: ConfigGrade<T>) {
  const bruto = cfg.valor(t, f.campo);
  const vazio = bruto == null || String(bruto).trim() === '';
  if (f.tipo === 'nulo') return vazio;
  if (f.tipo === 'nao_nulo') return !vazio;
  const v = String(f.valor ?? '').trim();
  if (!v) return true;
  const numerica = !!cfg.numericas?.includes(f.campo);
  const data = !!cfg.datas?.includes(f.campo);
  const documento = !!cfg.documentos?.includes(f.campo);

  if (numerica) {
    const b = numeroBR(v);
    const r = b == null ? null : comparar(Math.round(Number(bruto) * 100), Math.round(b * 100), f.tipo);
    if (r != null) return r;
  }
  if (data) {
    const b = dataFiltro(v);
    const r = b ? comparar(String(bruto).slice(0, 10), b, f.tipo) : null;
    if (r != null) return r;
  }

  // Texto: compara com o valor como aparece na grade e também cru (data ISO, número, CNPJ só dígitos).
  const alvos = [norm(bruto)];
  if (data) alvos.push(norm(dataBR(bruto)));
  if (numerica) alvos.push(norm(moeda(bruto)), norm(Number(bruto).toFixed(2).replace('.', ',')));
  if (documento) alvos.push(norm(docFmt(bruto)));
  const q = norm(v);
  const qDig = q.replace(/\D/g, '');
  if (documento && qDig && qDig === q.replace(/[.\-/\s]/g, '')) alvos[0] = String(bruto).replace(/\D/g, '');
  const ok = (a: string) => {
    switch (f.tipo) {
      case 'começa': return a.startsWith(q);
      case 'termina': return a.endsWith(q);
      case 'igual': return a === q;
      case 'diferente': return a !== q;
      case 'maior': return a.localeCompare(q, 'pt-BR') > 0;
      case 'maior_igual': return a.localeCompare(q, 'pt-BR') >= 0;
      case 'menor': return a.localeCompare(q, 'pt-BR') < 0;
      case 'menor_igual': return a.localeCompare(q, 'pt-BR') <= 0;
      default: return a.includes(q); // contém
    }
  };
  return f.tipo === 'diferente' ? alvos.every(ok) : alvos.some(ok);
}

/** Aplica os filtros ativos e a ordenação. */
export function filtrarOrdenar<T>(lista: T[], filtros: Filtro[], ordem: Ordem, cfg: ConfigGrade<T>): T[] {
  const ignorar = cfg.ignorar || [];
  const ativos = filtros.filter((f) => !ignorar.includes(f.campo) && f.campo !== 'check'
    && (['nulo', 'nao_nulo'].includes(f.tipo) || String(f.valor ?? '').trim() !== ''));
  let r = ativos.length ? lista.filter((t) => ativos.every((f) => passaFiltro(t, f, cfg))) : lista;
  if (ordem) {
    const { col, dir } = ordem;
    r = [...r].sort((a, b) => {
      const x = cfg.valor(a, col);
      const y = cfg.valor(b, col);
      const c = typeof x === 'number' && typeof y === 'number'
        ? x - y : String(x ?? '').localeCompare(String(y ?? ''), 'pt-BR', { numeric: true, sensitivity: 'base' });
      return dir === 'asc' ? c : -c;
    });
  }
  return r;
}

/** Paginação local para o `meta` do DataTablePadrao. */
export function paginar<T>(lista: T[], pagina: number, porPagina: number) {
  const lastPage = Math.max(1, Math.ceil(lista.length / porPagina));
  const currentPage = Math.min(pagina, lastPage);
  return {
    meta: { total: lista.length, lastPage, currentPage, perPage: porPagina },
    itens: lista.slice((currentPage - 1) * porPagina, currentPage * porPagina),
  };
}
