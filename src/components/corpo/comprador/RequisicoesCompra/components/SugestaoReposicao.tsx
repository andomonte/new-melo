// Sugestão da Reposição de Estoque para o produto, mostrada ao montar a requisição.
// É a mesma quantidade que o servidor grava no item ao salvar (relatório de discrepância).
// Migration 159: quantidade fora da faixa (pct da discrepância, padrão 10%) exige justificativa por
// item, e ao incluir o item a tela avisa se há equivalentes em "Produto sobrando".
import React, { useEffect, useMemo, useState } from 'react';
import { Lightbulb } from 'lucide-react';
import {
  MAX_JUSTIFICATIVA,
  MIN_JUSTIFICATIVA,
  PCT_PADRAO,
  foraDaSugestao,
  justificativaValida,
  textoFaixa,
} from '@/lib/compras/reposicao/faixaSugestao';

export type Sugestao = { sugerida: number; situacao: string; multiplo?: number; pct?: number };
export type EquivalenteSobrando = {
  codprod: string;
  ref: string | null;
  descr: string | null;
  marca: string | null;
  estoque: number;
  sobra: number;
};

const LOTE_COD = 300;

/** Busca a sugestão dos produtos (uma chamada para a lista toda; repete só quando a lista muda). */
export function useSugestoesReposicao(cods: string[]): Record<string, Sugestao> {
  const chave = useMemo(() => [...new Set(cods.map((c) => String(c || '').trim()).filter(Boolean))].sort().join(','), [cods]);
  const [mapa, setMapa] = useState<Record<string, Sugestao>>({});
  useEffect(() => {
    if (!chave) return;
    let vivo = true;
    fetch(`/api/compras/reposicao/sugestao?cods=${encodeURIComponent(chave)}`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : { sugestoes: {} }))
      .then((d) => {
        if (!vivo) return;
        const pct = Number.isFinite(Number(d.pct)) ? Number(d.pct) : PCT_PADRAO;
        const novos: Record<string, Sugestao> = {};
        for (const [k, v] of Object.entries<any>(d.sugestoes || {})) novos[k] = { ...v, pct };
        setMapa((m) => ({ ...m, ...novos }));
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [chave]);
  return mapa;
}

/** Equivalentes em "Produto sobrando" por produto (só os que têm). Falha na consulta = sem alerta. */
export async function buscarEquivalentesSobrando(cods: string[]): Promise<Record<string, EquivalenteSobrando[]>> {
  const lista = [...new Set(cods.map((c) => String(c || '').trim()).filter(Boolean))];
  const saida: Record<string, EquivalenteSobrando[]> = {};
  for (let i = 0; i < lista.length; i += LOTE_COD) {
    const parte = lista.slice(i, i + LOTE_COD).join(',');
    try {
      const r = await fetch(`/api/compras/reposicao/sugestao?equiv=1&cods=${encodeURIComponent(parte)}`, {
        credentials: 'include',
      });
      if (!r.ok) continue;
      const d = await r.json();
      for (const [k, v] of Object.entries<any>(d.equivalentes || {})) if (Array.isArray(v) && v.length) saida[k] = v;
    } catch {
      /* sem alerta */
    }
  }
  return saida;
}

const fmt = (n: number) => Number(n || 0).toLocaleString('pt-BR');

/** Uma linha por equivalente: "REF · MARCA — sobra 120 un (estoque 300)". */
export function linhasEquivalentes(eqs: EquivalenteSobrando[]): string[] {
  return eqs.map(
    (e) => `${e.ref || e.codprod}${e.marca ? ` · ${e.marca}` : ''} — sobra ${fmt(e.sobra)} un (estoque ${fmt(e.estoque)})`,
  );
}

/** Mensagem do alerta de equivalentes com sobra, para um ou vários produtos. */
export function mensagemEquivalentes(
  porProduto: Record<string, EquivalenteSobrando[]>,
  nomeDe: (cod: string) => string = (c) => c,
  maxProdutos = 6,
): string {
  const cods = Object.keys(porProduto);
  const partes = cods.slice(0, maxProdutos).map((c) => `${nomeDe(c)}:\n  ${linhasEquivalentes(porProduto[c]).join('\n  ')}`);
  if (cods.length > maxProdutos) partes.push(`… e mais ${cods.length - maxProdutos} produto(s).`);
  return partes.join('\n');
}

/** A quantidade precisa de justificativa? (produto sem sugestão da reposição: não) */
export function precisaJustificar(s: Sugestao | undefined, quantidade: number): boolean {
  if (!s) return false;
  return foraDaSugestao(Number(quantidade || 0), s.sugerida, Number(s.multiplo || 1), s.pct ?? PCT_PADRAO);
}

const ROTULO: Record<string, string> = {
  'Produto faltando': 'faltando',
  'Reposição iminente': 'reposição iminente',
  'Comprar em breve': 'comprar em breve',
  'Produto sobrando': 'sobrando',
  'Produto ok': 'ok',
};

/** "Sugestão da reposição: 67 un (faltando)"; fora da faixa da discrepância fica em âmbar. */
export function SugestaoReposicao({ s, quantidade }: { s?: Sugestao; quantidade?: number }) {
  if (!s) return null;
  const q = Number(quantidade || 0);
  const fora = precisaJustificar(s, q);
  const pct = s.pct ?? PCT_PADRAO;
  return (
    <div
      className={`mt-1 inline-flex items-center gap-1 text-xs ${fora ? 'text-amber-700 dark:text-amber-400' : 'text-purple-700 dark:text-purple-300'}`}
      title={`Sugestão da Reposição de Estoque no dia. Fica gravada no item para o relatório de discrepância. Faixa sem justificativa: ${textoFaixa(s.sugerida, Number(s.multiplo || 1), pct)} (±${pct}%).`}
    >
      <Lightbulb className="h-3 w-3" />
      Sugestão da reposição: <strong>{s.sugerida.toLocaleString('pt-BR')} un</strong> ({ROTULO[s.situacao] || s.situacao})
      {fora && q > 0 ? ` · fora da faixa de ${pct}%: justifique` : ''}
    </div>
  );
}

/** Campo da justificativa do item (aparece só quando a quantidade sai da faixa). */
export function CampoJustificativa({
  valor,
  onChange,
  disabled,
  className = '',
}: {
  valor?: string | null;
  onChange: (v: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  const ok = justificativaValida(valor);
  return (
    <input
      type="text"
      value={valor || ''}
      maxLength={MAX_JUSTIFICATIVA}
      disabled={disabled}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      onChange={(e) => onChange(e.target.value)}
      placeholder={`Justificativa da quantidade (mín. ${MIN_JUSTIFICATIVA} letras)`}
      title="Obrigatória: a quantidade está fora da faixa da sugestão da reposição"
      className={`h-7 w-full rounded border px-2 text-xs text-gray-900 dark:bg-zinc-800 dark:text-gray-100 ${
        ok ? 'border-gray-300 dark:border-zinc-600' : 'border-amber-500 bg-amber-50 dark:bg-amber-900/20'
      } ${className}`}
    />
  );
}
