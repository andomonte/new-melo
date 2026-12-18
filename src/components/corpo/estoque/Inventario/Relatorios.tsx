/** Aba Relatórios do inventário. Definições e SQL em src/lib/estoque/inventarioRelatorios.ts. */
import React from 'react';
import RelatorioPadrao from '@/components/corpo/relatorios/RelatorioPadrao';

const LISTA = [
  { slug: 'inventariados', nome: 'Inventariados' },
  { slug: 'naoInventariados', nome: 'Não inventariados' },
  { slug: 'divergencias', nome: 'Divergências' },
  { slug: 'resultado', nome: 'Resultado do inventário' },
  { slug: 'folha', nome: 'Folha de contagem' },
];
/** iniciais: filtros já escolhidos (o relatório roda ao abrir). */
export interface RelatorioAberto { slug: string; iniciais?: Record<string, string> }

const Relatorios: React.FC<{ aberto: RelatorioAberto; aoEscolher: (r: RelatorioAberto) => void }> = ({ aberto, aoEscolher }) => (
  <div className="flex min-h-0 flex-1 flex-col">
    <div className="flex flex-none gap-2 overflow-x-auto px-4 pt-3">
      {LISTA.map((r) => (
        <button key={r.slug} type="button" aria-pressed={aberto.slug === r.slug} onClick={() => aoEscolher({ slug: r.slug })}
          className={`whitespace-nowrap rounded-full border px-3 py-1 text-sm ${aberto.slug === r.slug
            ? 'border-blue-600 bg-blue-50 font-semibold text-blue-700 dark:bg-blue-950/40 dark:text-blue-200'
            : 'border-gray-300 text-gray-700 hover:bg-gray-100 dark:border-zinc-600 dark:text-gray-200 dark:hover:bg-zinc-800'}`}>
          {r.nome}
        </button>
      ))}
    </div>
    <div className="min-h-0 flex-1">
      <RelatorioPadrao slug={aberto.slug} iniciais={aberto.iniciais} api="/api/estoque/inventario-relatorios"
        apiLookup="/api/estoque/inventario-relatorios/lookup" />
    </div>
  </div>
);
export default Relatorios;
