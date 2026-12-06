import { useEffect, useState } from 'react';
import { regraPadrao, type RegraTabela } from '@/lib/vendas/regraPreco';

/**
 * Regra (Editar preço + margens) da tabela de preço do cliente, lida do cadastro
 * (/api/tabelas-preco). Carrega uma vez por página; sem resposta, usa a regra padrão.
 */
let cache: Promise<Map<number, RegraTabela>> | null = null;

function carregar(): Promise<Map<number, RegraTabela>> {
  if (!cache) {
    cache = fetch('/api/tabelas-preco')
      .then((r) => (r.ok ? r.json() : { tabelas: [] }))
      .then((j) => new Map<number, RegraTabela>(
        (j?.tabelas ?? []).map((t: any) => [Number(t.tipo), {
          tipo: Number(t.tipo),
          descricao: t.descricao,
          editar_preco: t.editar_preco === 'S' ? 'S' : 'N',
          margem_nacional: Number(t.margem_nacional),
          margem_importado: Number(t.margem_importado),
        }]),
      ))
      .catch(() => {
        cache = null;
        return new Map<number, RegraTabela>();
      });
  }
  return cache;
}

export function useRegraTabelaPreco(tipo: string | number | null | undefined): RegraTabela {
  const t = Number(String(tipo ?? '0').trim()) || 0;
  const [regras, setRegras] = useState<Map<number, RegraTabela> | null>(null);
  useEffect(() => {
    let vivo = true;
    carregar().then((m) => { if (vivo) setRegras(m); });
    return () => { vivo = false; };
  }, []);
  return regras?.get(t) ?? regraPadrao(t);
}
