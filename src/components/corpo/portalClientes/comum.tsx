// Portal Clientes (lado da Melo) — chamadas e classes comuns às duas telas.
import type { ReactNode } from 'react';

export async function chamar<T = any>(url: string, metodo: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET', corpo?: unknown): Promise<T> {
  const r = await fetch(url, {
    method: metodo,
    headers: corpo !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d?.error || 'Não foi possível concluir. Tente de novo.');
  return d as T;
}

export const brl = (v: number) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const CARTAO = 'rounded-xl border border-gray-200 bg-white dark:border-zinc-700 dark:bg-zinc-800';
export const MUDO = 'text-gray-600 dark:text-gray-400';
export const CAMPO =
  'w-full rounded-lg border border-gray-300 bg-white normal-case px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#2f4972] dark:border-zinc-600 dark:bg-zinc-900 dark:text-gray-100';
export const ROTULO = 'flex min-w-0 flex-col gap-1 text-xs font-semibold text-gray-700 dark:text-gray-300';
export const BOTAO =
  'inline-flex items-center justify-center rounded-lg bg-[#2f4972] px-4 py-2 text-sm font-semibold text-white hover:bg-[#233858] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2f4972] disabled:cursor-not-allowed disabled:opacity-50';
export const BOTAO_CLARO =
  'inline-flex items-center justify-center rounded-lg border border-[#2f4972] bg-white px-4 py-2 text-sm font-semibold text-[#2f4972] hover:bg-[#e9eef6] disabled:cursor-not-allowed disabled:opacity-50 dark:border-blue-400 dark:bg-transparent dark:text-blue-400 dark:hover:bg-blue-950';
export const BOTAO_PERIGO =
  'inline-flex items-center justify-center rounded-lg border border-red-700 bg-white px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-red-500 dark:bg-transparent dark:text-red-400 dark:hover:bg-red-950';

const CORES = {
  verde: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300',
  ambar: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-300',
  vermelho: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300',
  azul: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300',
  cinza: 'bg-gray-200 text-gray-800 dark:bg-zinc-700 dark:text-gray-300',
};
export type Cor = keyof typeof CORES;
export const Tag = ({ cor, children }: { cor: Cor; children: ReactNode }) => (
  <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${CORES[cor]}`}>{children}</span>
);

export const Erro = ({ children }: { children: ReactNode }) => (
  <div role="alert" className="mb-4 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200">{children}</div>
);
