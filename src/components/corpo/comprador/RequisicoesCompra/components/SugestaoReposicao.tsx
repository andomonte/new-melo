// Sugestão da Reposição de Estoque para o produto, mostrada ao montar a requisição.
// É a mesma quantidade que o servidor grava no item ao salvar (relatório de discrepância).
import React, { useEffect, useMemo, useState } from 'react';
import { Lightbulb } from 'lucide-react';

export type Sugestao = { sugerida: number; situacao: string };

/** Busca a sugestão dos produtos (uma chamada para a lista toda; repete só quando a lista muda). */
export function useSugestoesReposicao(cods: string[]): Record<string, Sugestao> {
  const chave = useMemo(() => [...new Set(cods.map((c) => String(c || '').trim()).filter(Boolean))].sort().join(','), [cods]);
  const [mapa, setMapa] = useState<Record<string, Sugestao>>({});
  useEffect(() => {
    if (!chave) return;
    let vivo = true;
    fetch(`/api/compras/reposicao/sugestao?cods=${encodeURIComponent(chave)}`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : { sugestoes: {} }))
      .then((d) => vivo && setMapa((m) => ({ ...m, ...(d.sugestoes || {}) })))
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [chave]);
  return mapa;
}

const ROTULO: Record<string, string> = {
  'Produto faltando': 'faltando',
  'Reposição iminente': 'reposição iminente',
  'Comprar em breve': 'comprar em breve',
  'Produto sobrando': 'sobrando',
  'Produto ok': 'ok',
};

/** "Sugestão da reposição: 67 un (faltando)"; quantidade fora da faixa de ±20% fica em âmbar. */
export function SugestaoReposicao({ s, quantidade }: { s?: Sugestao; quantidade?: number }) {
  if (!s) return null;
  const q = Number(quantidade || 0);
  const fora = q > 0 && (s.sugerida <= 0 ? true : q > s.sugerida * 1.2 || q < s.sugerida * 0.8);
  return (
    <div
      className={`mt-1 inline-flex items-center gap-1 text-xs ${fora ? 'text-amber-700 dark:text-amber-400' : 'text-purple-700 dark:text-purple-300'}`}
      title="Sugestão da Reposição de Estoque no dia. Fica gravada no item para o relatório de discrepância."
    >
      <Lightbulb className="h-3 w-3" />
      Sugestão da reposição: <strong>{s.sugerida.toLocaleString('pt-BR')} un</strong> ({ROTULO[s.situacao] || s.situacao})
      {fora && q > 0 ? ' · quantidade diferente da sugestão' : ''}
    </div>
  );
}
