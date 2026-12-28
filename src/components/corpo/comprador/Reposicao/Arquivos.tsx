// Downloads da Reposição de Estoque no formato do e-mail do SAV e a Perda prevista por grupo.
import React, { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Download, Loader2 } from 'lucide-react';
import { api, inteiro, moeda, secundario } from './comum';

export const ARQUIVOS: { tipo: string; nome: string; ajuda: string }[] = [
  { tipo: 'faltando', nome: 'Produtos faltando', ajuda: 'zip com uma planilha por grupo, como no e-mail do SAV' },
  { tipo: 'sobrando', nome: 'Produtos sobrando', ajuda: 'zip com uma planilha por grupo, como no e-mail do SAV' },
  { tipo: 'breve', nome: 'Comprar em breve', ajuda: 'planilha única' },
  { tipo: 'iminente', nome: 'Reposição iminente', ajuda: 'planilha única' },
  { tipo: 'perda', nome: 'Perda prevista 30 dias', ajuda: 'PDF por grupo' },
  {
    tipo: 'discrepancia',
    nome: 'Discrepância',
    ajuda: 'planilha: comprou a mais, a menos ou não comprou (aqui, últimos 7 dias; no e-mail, o período da frequência)',
  },
];

/** Baixa por fetch para mostrar o erro do servidor em vez de abrir uma página com JSON. */
export async function baixar(url: string, nomePadrao: string) {
  const r = await fetch(url, { credentials: 'include' });
  if (!r.ok) {
    let msg = `Erro ${r.status}`;
    try {
      msg = (await r.json()).error || msg;
    } catch {
      /* resposta sem JSON */
    }
    throw new Error(msg);
  }
  const cd = r.headers.get('Content-Disposition') || '';
  const nome = /filename="([^"]+)"/.exec(cd)?.[1] || nomePadrao;
  const blob = await r.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

export function MenuArquivos({ comprador }: { comprador: string }) {
  const [aberto, setAberto] = useState(false);
  const [baixando, setBaixando] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setAberto(false);
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [aberto]);

  const pegar = async (tipo: string, nome: string) => {
    setBaixando(tipo);
    try {
      const p = new URLSearchParams({ tipo });
      if (comprador) p.set('comprador', comprador);
      await baixar(`/api/compras/reposicao/arquivo?${p}`, nome);
      setAberto(false);
    } catch (e: any) {
      toast.error(`Não foi possível baixar: ${e.message}`);
    } finally {
      setBaixando(null);
    }
  };

  return (
    <div className="relative" ref={ref}>
      <button className={secundario} onClick={() => setAberto((x) => !x)} title="Baixar as planilhas e o PDF do e-mail">
        <Download className="h-4 w-4" /> Baixar
      </button>
      {aberto && (
        <div className="absolute right-0 z-30 mt-1 w-72 rounded-md border border-gray-200 bg-white py-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-800">
          {ARQUIVOS.map((a) => (
            <button
              key={a.tipo}
              className="flex w-full items-start gap-2 px-3 py-1.5 text-left text-sm hover:bg-blue-50 disabled:opacity-50 dark:hover:bg-zinc-700"
              disabled={!!baixando}
              onClick={() => pegar(a.tipo, a.nome)}
            >
              {baixando === a.tipo ? <Loader2 className="mt-0.5 h-4 w-4 animate-spin" /> : <Download className="mt-0.5 h-4 w-4 text-gray-400" />}
              <span>
                <span className="block font-medium">{a.nome}</span>
                <span className="block text-xs text-gray-500 dark:text-gray-400">{a.ajuda}</span>
              </span>
            </button>
          ))}
          {comprador ? null : (
            <div className="border-t border-gray-100 px-3 pt-1 text-[11px] text-gray-400 dark:border-zinc-700">
              Sem comprador escolhido: arquivos com todos os grupos que você pode ver.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

type PerdaGrupo = { codgpp: string | null; grupo: string; demanda: number; vendas: number; perdas: number; itens_falta: number };

/** Quadro "Perda prevista 30 dias" por grupo: barra proporcional à perda; clique filtra o grupo. */
export function QuadroPerda({
  comprador,
  situacao,
  versao,
  grupoAtivo,
  onGrupo,
}: {
  comprador: string;
  /** situação do cartão escolhido: a perda considera só os produtos dela */
  situacao?: string;
  versao: number;
  grupoAtivo: string | null;
  onGrupo: (g: { codigo: string; nome: string } | null) => void;
}) {
  const [grupos, setGrupos] = useState<PerdaGrupo[] | null>(null);
  useEffect(() => {
    let vivo = true;
    const p = new URLSearchParams();
    if (comprador) p.set('comprador', comprador);
    if (situacao) p.set('situacao', situacao);
    api<{ grupos: PerdaGrupo[] }>(`/api/compras/reposicao/perda?${p}`)
      .then((r) => vivo && setGrupos(r.grupos))
      .catch((e) => vivo && (setGrupos([]), toast.error(e.message)));
    return () => {
      vivo = false;
    };
  }, [comprador, situacao, versao]);

  const comPerda = (grupos || []).filter((g) => g.perdas > 0);
  const total = comPerda.reduce((s, g) => s + g.perdas, 0);
  const demanda = (grupos || []).reduce((s, g) => s + g.demanda, 0);
  const max = comPerda[0]?.perdas || 1;

  return (
    <div className="min-w-0 rounded-md border border-red-200 dark:border-red-900/60">
      <div
        className="border-b border-red-100 px-2 py-1 text-xs font-semibold text-red-700 dark:border-red-900/60 dark:text-red-300"
        title="Venda prevista para os próximos 30 dias que o estoque atual mais o que chega em até 30 dias não cobre. O PDF do e-mail segue a regra do SAV, que não desconta o que chega."
      >
        Perda prevista 30 dias: {moeda(total)}
        <span className="font-normal text-gray-400">
          {' '}
          ({demanda > 0 ? `${Math.round((total * 100) / demanda)}% da demanda` : 'sem demanda'} · já desconta o que chega em 30 dias · clique para filtrar)
        </span>
      </div>
      <div className="max-h-24 overflow-y-auto">
        {grupos === null ? (
          <div className="flex items-center gap-1 px-2 py-2 text-xs text-gray-400">
            <Loader2 className="h-3 w-3 animate-spin" /> calculando…
          </div>
        ) : (
          <table className="w-full text-xs">
            <tbody>
              {comPerda.map((g) => {
                const ativo = !!g.codgpp && grupoAtivo === g.codgpp;
                return (
                  <tr
                    key={g.codgpp ?? g.grupo}
                    className={`cursor-pointer border-b border-gray-100 hover:bg-red-50 dark:border-zinc-800 dark:hover:bg-zinc-800 ${ativo ? 'bg-red-100 dark:bg-zinc-700' : ''}`}
                    title={`Demanda ${moeda(g.demanda)} · vendas possíveis ${moeda(g.vendas)} · ${inteiro(g.itens_falta)} produto(s) sem estoque para a demanda`}
                    onClick={() => g.codgpp && onGrupo(ativo ? null : { codigo: g.codgpp, nome: g.grupo })}
                  >
                    <td className="max-w-[120px] truncate px-2 py-0.5" title={g.grupo}>
                      {g.grupo}
                    </td>
                    <td className="w-1/3 px-1">
                      <div className="h-2 rounded bg-red-400/80" style={{ width: `${Math.max(2, (g.perdas * 100) / max)}%` }} />
                    </td>
                    <td className="px-2 text-right tabular-nums">{moeda(g.perdas)}</td>
                  </tr>
                );
              })}
              {!comPerda.length && (
                <tr>
                  <td className="px-2 py-2 text-gray-400">Sem perda prevista.</td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
