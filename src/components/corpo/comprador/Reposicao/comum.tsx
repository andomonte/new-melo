// Tipos, formatos e peças pequenas da tela Reposição de Estoque (ver lib/compras/reposicao/tela.ts).
import React from 'react';

export type Situacao = 'Produto faltando' | 'Reposição iminente' | 'Comprar em breve' | 'Produto sobrando' | 'Produto ok';

export const ABAS: { situacao: Situacao; nome: string; cor: string; fundo: string; descricao: string }[] = [
  {
    situacao: 'Produto faltando',
    nome: 'Faltando',
    cor: 'text-red-700 dark:text-red-400',
    fundo: 'border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/40',
    descricao: 'Posição abaixo do necessário: comprar agora',
  },
  {
    situacao: 'Reposição iminente',
    nome: 'Iminente',
    cor: 'text-orange-700 dark:text-orange-400',
    fundo: 'border-orange-300 bg-orange-50 dark:border-orange-900 dark:bg-orange-950/40',
    descricao: 'Comprar nos próximos dias para não faltar',
  },
  {
    situacao: 'Comprar em breve',
    nome: 'Comprar em breve',
    cor: 'text-amber-700 dark:text-amber-400',
    fundo: 'border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40',
    descricao: 'Compra prevista para as próximas semanas',
  },
  {
    situacao: 'Produto sobrando',
    nome: 'Sobrando',
    cor: 'text-sky-700 dark:text-sky-400',
    fundo: 'border-sky-300 bg-sky-50 dark:border-sky-900 dark:bg-sky-950/40',
    descricao: 'Posição acima do necessário: cancelar pedido ou promover',
  },
];

export const COMPRAVEIS: string[] = ['Produto faltando', 'Reposição iminente', 'Comprar em breve'];

/** Linha da lista (API /api/compras/reposicao/lista). */
export type Linha = {
  codprod: string;
  ref: string | null;
  descr: string | null;
  marca: string | null;
  grupo: string | null;
  segmento: string | null;
  situacao: Situacao;
  estoque: number;
  pendente: number;
  chegando30: number;
  prazo: number;
  media3: number;
  media12: number;
  necessidade: number;
  posicao: number;
  compra: number;
  espera: number;
  cobertura: number;
  consumo_ciclo: number;
  preco: string;
  custo: string;
  unidades: number;
  valor_venda: string;
  valor_custo: string;
  impacto: string;
  exposicao: string | null;
  vendas: number[];
  metodo: string;
  variacao: number;
  internacional: boolean;
  instante: string;
  multiplo: number;
  inf: string;
  unimed: string | null;
  dias_falta: number;
  falta_chegada: number;
  perda_chegada: string;
  /** comprador dono do grupo do produto (dbgpprod.codcomprador) */
  grupo_comprador: string | null;
  /** soma dos equivalentes (mesmo grupo de equivalência); só informa, não entra no cálculo */
  equiv: {
    n: number; estoque: number; media3: number; parados: number; estoque_parado: number; top: string | null; top_media3: number;
  } | null;
  fornecedor: string | null;
  fornecedor_nome: string | null;
  fornecedor_origem: 'entrada' | 'requisição' | null;
  em_aberto: string | null;
  bloqueio: string | null;
  sugerido: number;
  mensagem: string;
};

/** Item marcado para requisição. */
export type ItemSel = {
  codprod: string;
  descr: string;
  ref: string;
  situacao: string;
  compra: number;
  sugerido: number;
  qtd: number;
  multiplo: number;
  custo: number;
  prazo: number;
  fornecedor: string | null;
  fornecedor_nome: string | null;
  fornecedor_origem: string | null;
  /** comprador dono do grupo: difere do comprador da requisição na compra cruzada */
  grupo_comprador: string | null;
  /** quantidade fora da faixa da sugestão exige justificativa (migration 159) */
  justificativa?: string;
};

export const paraSelecao = (r: Linha): ItemSel => ({
  codprod: r.codprod,
  descr: r.descr || '',
  ref: r.ref || '',
  situacao: r.situacao,
  compra: Number(r.compra || 0),
  sugerido: Number(r.sugerido || 0),
  qtd: Number(r.sugerido || r.compra || 0),
  multiplo: Number(r.multiplo || 1),
  custo: Number(r.custo || 0),
  prazo: Number(r.prazo || 0),
  fornecedor: r.fornecedor,
  fornecedor_nome: r.fornecedor_nome,
  fornecedor_origem: r.fornecedor_origem,
  grupo_comprador: r.grupo_comprador ?? null,
});

/** Por que a linha não pode ir para a requisição (null = pode). */
export const impedimento = (r: Pick<Linha, 'situacao' | 'compra' | 'bloqueio' | 'em_aberto'>): string | null => {
  if (!COMPRAVEIS.includes(r.situacao)) return 'Só produtos faltando, iminentes ou para comprar em breve';
  if (r.bloqueio) return r.bloqueio;
  if (r.em_aberto) return `Já em pedido aberto: ${r.em_aberto}`;
  if (!(Number(r.compra) > 0)) return 'Nada a comprar';
  return null;
};

export const moeda = (v: unknown, casas = 2) =>
  Number(v || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: casas,
    maximumFractionDigits: casas,
  });
export const inteiro = (v: unknown) => Math.trunc(Number(v || 0)).toLocaleString('pt-BR');

/** 'AAAA-MM-DD HH:MM:SS' (horário de Manaus, sem fuso) → 'DD/MM/AAAA HH:MM'. Não usar new Date(). */
export const dataHora = (s?: string | null) => {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  if (!m) return '-';
  return `${m[3]}/${m[2]}/${m[1]}${m[4] ? ` ${m[4]}:${m[5]}` : ''}`;
};
export const data = (s?: string | null) => dataHora(s).slice(0, 10);

/** hoje (Manaus) + n dias, em DD/MM/AAAA */
export const hojeMais = (n: number) => {
  const [a, m, d] = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Manaus' }).split('-').map(Number);
  const x = new Date(Date.UTC(a, m - 1, d + n));
  return `${String(x.getUTCDate()).padStart(2, '0')}/${String(x.getUTCMonth() + 1).padStart(2, '0')}/${x.getUTCFullYear()}`;
};

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
/** Rótulo do mês i do histórico (0 = mês do cálculo) a partir do instante 'AAAA-MM-...'. */
export const rotuloMes = (instante: string, i: number) => {
  const m = String(instante || '').match(/^(\d{4})-(\d{2})/);
  if (!m) return String(i);
  const n = Number(m[1]) * 12 + Number(m[2]) - 1 - i;
  return `${MESES[((n % 12) + 12) % 12]}/${String(Math.floor(n / 12)).slice(2)}`;
};

/** Mini gráfico dos 16 meses (mais antigo à esquerda; o último é o mês corrente, parcial). */
export function Historico({ vendas, instante }: { vendas: number[]; instante: string }) {
  const v = [...(vendas || [])].reverse();
  const max = Math.max(1, ...v);
  const titulo = v.map((q, i) => `${rotuloMes(instante, v.length - 1 - i)}: ${inteiro(q)}`).join('\n');
  return (
    <svg width={v.length * 5} height={22} className="inline-block align-middle" aria-label="Vendas por mês">
      <title>{titulo}</title>
      {v.map((q, i) => {
        const h = q > 0 ? Math.max(2, Math.round((q / max) * 20)) : 1;
        return (
          <rect
            key={i}
            x={i * 5}
            y={22 - h}
            width={4}
            height={h}
            className={i === v.length - 1 ? 'fill-gray-300 dark:fill-zinc-600' : q > 0 ? 'fill-blue-500' : 'fill-gray-200 dark:fill-zinc-700'}
          />
        );
      })}
    </svg>
  );
}

export function SeloSituacao({ situacao }: { situacao: string }) {
  const a = ABAS.find((x) => x.situacao === situacao);
  return (
    <span className={`whitespace-nowrap rounded border px-2 py-0.5 text-xs font-medium ${a ? `${a.fundo} ${a.cor}` : 'border-green-300 bg-green-50 text-green-700'}`}>
      {a?.nome ?? 'Ok'}
    </span>
  );
}

export const botao =
  'inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50';
export const primario = `${botao} bg-blue-600 text-white hover:bg-blue-700`;
export const secundario = `${botao} border border-gray-300 hover:bg-gray-100 dark:border-zinc-600 dark:hover:bg-zinc-700`;

export async function api<T = any>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json', ...(init?.headers || {}) } : init?.headers,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error || `Erro ${r.status}`);
  return j as T;
}

/** timestamptz (ISO com fuso, vindo da API) → 'DD/MM/AAAA HH:MM' em Manaus. */
export const dataHoraTz = (s?: string | null) =>
  s ? new Date(s).toLocaleString('pt-BR', { timeZone: 'America/Manaus', dateStyle: 'short', timeStyle: 'short' }) : '-';
