// Relatório de discrepância da Reposição de Estoque: comprou a mais, a menos ou não comprou o sugerido
// no período. É o mesmo conteúdo da planilha do e-mail. Regras: src/lib/compras/reposicao/discrepancia.ts.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Download, Info, Loader2, Scale } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api, inteiro, moeda, secundario, SeloSituacao } from './comum';
import { baixar } from './Arquivos';

type Caso = 'A_MAIS' | 'A_MENOS' | 'NAO_COMPROU' | 'DENTRO' | 'AGUARDANDO';
type Linha = {
  caso: Caso; codprod: string; ref: string | null; descr: string | null; marca: string | null; grupo: string | null;
  codcomprador: string | null; comprador: string | null; codresponsavel: string | null; responsavel: string | null;
  data: string | null; situacao: string | null;
  data_sugestao: string | null; ordem: string | null;
  sugerida: number; comprada: number; diferenca: number; pct: number | null; custo: number; valor: number;
  requisicao: string | null; fornecedor: string | null; origem: string | null; dias_sugerido: number | null;
  justificativa: string | null;
};
type Relatorio = {
  de: string; ate: string; pct: number; valorMinimo: number; diasFoto: number; itensComparados: number;
  resumo: Record<Caso, { itens: number; valor: number }>; linhas: Linha[];
};

const CASOS: { caso: Caso; nome: string; ajuda: string; cor: string; ativo: string }[] = [
  { caso: 'A_MAIS', nome: 'Comprou a mais', ajuda: 'acima do sugerido ou com sugestão zero', cor: 'border-amber-300 text-amber-800 dark:text-amber-300', ativo: 'bg-amber-50 ring-2 ring-amber-400 dark:bg-amber-900/20' },
  { caso: 'A_MENOS', nome: 'Comprou a menos', ajuda: 'abaixo do sugerido', cor: 'border-orange-300 text-orange-800 dark:text-orange-300', ativo: 'bg-orange-50 ring-2 ring-orange-400 dark:bg-orange-900/20' },
  { caso: 'NAO_COMPROU', nome: 'Não comprou', ajuda: 'sugerido o período todo, sem requisição', cor: 'border-red-300 text-red-800 dark:text-red-300', ativo: 'bg-red-50 ring-2 ring-red-400 dark:bg-red-900/20' },
  { caso: 'DENTRO', nome: 'Dentro da faixa', ajuda: 'comprado perto do sugerido', cor: 'border-green-300 text-green-800 dark:text-green-300', ativo: 'bg-green-50 ring-2 ring-green-400 dark:bg-green-900/20' },
  { caso: 'AGUARDANDO', nome: 'Aguardando ordem', ajuda: 'requisição ainda sem ordem (não conta)', cor: 'border-gray-300 text-gray-700 dark:text-gray-300', ativo: 'bg-gray-100 ring-2 ring-gray-400 dark:bg-zinc-800' },
];

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const br = (s: string) => s.split('-').reverse().join('/');

/** Atalhos de período com base no dia de hoje (do navegador). */
function periodo(tipo: string): { de: string; ate: string } {
  const h = new Date();
  const y = h.getFullYear(), m = h.getMonth(), d = h.getDate();
  if (tipo === 'mes') return { de: iso(new Date(y, m - 1, 1)), ate: iso(new Date(y, m, 0)) };
  if (tipo === 'quinzena') return d >= 16 ? { de: iso(new Date(y, m, 1)), ate: iso(new Date(y, m, 15)) } : { de: iso(new Date(y, m - 1, 16)), ate: iso(new Date(y, m, 0)) };
  if (tipo === 'mes_atual') return { de: iso(new Date(y, m, 1)), ate: iso(h) };
  return { de: iso(new Date(y, m, d - 7)), ate: iso(new Date(y, m, d - 1)) };
}
const ATALHOS = [
  { k: 'semana', nome: 'Últimos 7 dias' },
  { k: 'quinzena', nome: 'Quinzena anterior' },
  { k: 'mes', nome: 'Mês anterior' },
  { k: 'mes_atual', nome: 'Mês atual' },
];

const entrada = 'h-8 rounded border border-gray-300 px-2 text-sm dark:border-zinc-600 dark:bg-zinc-800';

export default function Discrepancias({ aberto, comprador, onFechar }: { aberto: boolean; comprador: string; onFechar: () => void }) {
  const [per, setPer] = useState(() => periodo('semana'));
  const [rel, setRel] = useState<Relatorio | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [baixando, setBaixando] = useState(false);
  const [caso, setCaso] = useState<Caso | null>(null);
  const [busca, setBusca] = useState('');

  const qs = useCallback(() => {
    const p = new URLSearchParams({ de: per.de, ate: per.ate });
    if (comprador) p.set('comprador', comprador);
    return p;
  }, [per, comprador]);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      setRel(await api<Relatorio>(`/api/compras/reposicao/discrepancia?${qs()}`));
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setCarregando(false);
    }
  }, [qs]);

  useEffect(() => {
    if (aberto) carregar();
  }, [aberto, carregar]);

  const linhas = useMemo(() => {
    if (!rel) return [];
    const b = busca.trim().toUpperCase();
    return rel.linhas
      .filter((l) => (caso ? l.caso === caso : !['DENTRO', 'AGUARDANDO'].includes(l.caso)))
      .filter((l) => !b || [l.ref, l.codprod, l.descr, l.marca, l.comprador, l.responsavel, l.requisicao, l.fornecedor, l.justificativa].some((x) => String(x || '').toUpperCase().includes(b)))
      .sort((a, b2) => Math.abs(b2.valor) - Math.abs(a.valor));
  }, [rel, caso, busca]);

  const pegarPlanilha = async () => {
    setBaixando(true);
    try {
      const p = qs();
      p.set('formato', 'xlsx');
      await baixar(`/api/compras/reposicao/discrepancia?${p}`, 'Discrepancia.xlsx');
    } catch (e: any) {
      toast.error(`Não foi possível baixar: ${e.message}`);
    } finally {
      setBaixando(false);
    }
  };

  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && onFechar()}>
      <DialogContent className="flex max-h-[94vh] max-w-[96vw] flex-col overflow-hidden xl:max-w-7xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Scale className="h-5 w-5" /> Discrepância da reposição
          </DialogTitle>
          <DialogDescription>
            Compara o que o comprador pediu com a sugestão da reposição no dia em que montou a requisição. Conta só depois que a requisição vira
            ordem de compra (período = data da ordem). Só entram itens com a sugestão gravada (requisições do web). É o mesmo conteúdo da
            planilha do e-mail.
          </DialogDescription>
        </DialogHeader>

        {/* período */}
        <div className="flex shrink-0 flex-wrap items-end gap-2">
          {ATALHOS.map((a) => (
            <button key={a.k} className={`${secundario} h-8 text-xs`} onClick={() => setPer(periodo(a.k))}>
              {a.nome}
            </button>
          ))}
          <label className="text-xs">
            <div className="text-gray-500">De</div>
            <input type="date" className={entrada} value={per.de} onChange={(e) => e.target.value && setPer((p) => ({ ...p, de: e.target.value }))} />
          </label>
          <label className="text-xs">
            <div className="text-gray-500">Até</div>
            <input type="date" className={entrada} value={per.ate} onChange={(e) => e.target.value && setPer((p) => ({ ...p, ate: e.target.value }))} />
          </label>
          <input className={`${entrada} w-64`} placeholder="Referência, produto, comprador, requisição…" value={busca} onChange={(e) => setBusca(e.target.value)} />
          <div className="ml-auto flex items-center gap-2">
            {carregando && <Loader2 className="h-4 w-4 animate-spin text-gray-400" />}
            <button className={`${secundario} h-8`} onClick={pegarPlanilha} disabled={baixando || !rel}>
              {baixando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Baixar planilha
            </button>
          </div>
        </div>

        {rel && (
          <>
            {/* cartões */}
            <div className="grid shrink-0 grid-cols-2 gap-2 lg:grid-cols-5">
              {CASOS.map((c) => {
                const r = rel.resumo[c.caso];
                return (
                  <button
                    key={c.caso}
                    onClick={() => setCaso((x) => (x === c.caso ? null : c.caso))}
                    className={`rounded-md border px-3 py-2 text-left ${c.cor} ${caso === c.caso ? c.ativo : 'hover:bg-gray-50 dark:hover:bg-zinc-800'}`}
                  >
                    <div className="flex items-baseline justify-between">
                      <span className="text-sm font-semibold">{c.nome}</span>
                      <span className="text-lg font-bold">{inteiro(r.itens)}</span>
                    </div>
                    <div className="flex justify-between gap-2 text-[11px] text-gray-500 dark:text-gray-400">
                      <span className="min-w-0">{c.ajuda}</span>
                      {!['DENTRO', 'AGUARDANDO'].includes(c.caso) && <span className="shrink-0 whitespace-nowrap font-medium">{moeda(r.valor)}</span>}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex shrink-0 items-start gap-1 text-[11px] text-gray-500 dark:text-gray-400">
              <Info className="mt-0.5 h-3 w-3 shrink-0" />
              <span>
                {br(rel.de)} a {br(rel.ate)} · limites: {rel.pct}% acima ou abaixo do sugerido e diferença acima de {moeda(rel.valorMinimo)} pelo
                custo (Parâmetros) · {inteiro(rel.itensComparados)} item(ns) com ordem de compra no período ·{' '}
                {rel.diasFoto
                  ? `"não comprou" com base em ${rel.diasFoto} dia(s) de foto da reposição no período`
                  : '"não comprou" sem dados: nenhuma foto da reposição no período (a foto é gravada a cada cálculo completo)'}
                . Lista: {caso ? CASOS.find((c) => c.caso === caso)?.nome : 'todas as discrepâncias'} · {inteiro(linhas.length)} linha(s).
              </span>
            </div>

            {/* grade */}
            <div className="min-h-[200px] flex-1 overflow-auto rounded border border-gray-200 dark:border-zinc-700">
              <table className="w-full text-xs">
                <thead className="sticky top-0 z-10 bg-gray-100 text-left dark:bg-zinc-800">
                  <tr>
                    {['Caso', 'Referência', 'Descrição', 'Marca', 'Comprador', 'Responsável do grupo', 'Data', 'Situação no dia', 'Sugerido', 'Comprado', 'Diferença', '% sug.', 'Dif. (R$)', 'Requisição', 'Ordem', 'Fornecedor', 'Justificativa'].map((h) => (
                      <th key={h} className={`whitespace-nowrap px-2 py-1.5 font-semibold ${['Sugerido', 'Comprado', 'Diferença', '% sug.', 'Dif. (R$)'].includes(h) ? 'text-right' : ''}`}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {linhas.map((l, i) => {
                    const c = CASOS.find((x) => x.caso === l.caso)!;
                    return (
                      <tr key={`${l.caso}-${l.codprod}-${l.requisicao}-${i}`} className="border-t border-gray-100 hover:bg-blue-50/50 dark:border-zinc-800 dark:hover:bg-zinc-800">
                        <td className={`whitespace-nowrap px-2 py-1 font-medium ${c.cor.split(' ').filter((x) => x.startsWith('text-') || x.startsWith('dark:text-')).join(' ')}`}>{c.nome}</td>
                        <td className="whitespace-nowrap px-2 py-1" title={`Código ${l.codprod}`}>
                          {l.ref || l.codprod}
                        </td>
                        <td className="max-w-[260px] truncate px-2 py-1" title={l.descr || ''}>
                          {l.descr}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1">{l.marca}</td>
                        <td className="whitespace-nowrap px-2 py-1">{[l.codcomprador, l.comprador].filter(Boolean).join(' - ')}</td>
                        <td
                          className={`whitespace-nowrap px-2 py-1 ${l.codresponsavel && l.codresponsavel !== l.codcomprador ? 'font-medium text-amber-700 dark:text-amber-400' : 'text-gray-500'}`}
                          title={l.codresponsavel && l.codresponsavel !== l.codcomprador ? 'Compra cruzada: o grupo é de outro comprador' : ''}
                        >
                          {[l.codresponsavel, l.responsavel].filter(Boolean).join(' - ')}
                        </td>
                        <td
                          className="whitespace-nowrap px-2 py-1"
                          title={
                            l.caso === 'NAO_COMPROU'
                              ? `Sugerido em ${l.dias_sugerido} dia(s) de foto; data = última foto`
                              : l.ordem
                                ? `Data da ordem · sugestão de ${l.data_sugestao}`
                                : 'Dia em que o item entrou na requisição'
                          }
                        >
                          {l.data}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1">{l.situacao ? <SeloSituacao situacao={l.situacao} /> : '-'}</td>
                        <td className="px-2 py-1 text-right">{inteiro(l.sugerida)}</td>
                        <td className="px-2 py-1 text-right">{inteiro(l.comprada)}</td>
                        <td className={`px-2 py-1 text-right ${l.diferenca > 0 ? 'text-amber-700' : l.diferenca < 0 ? 'text-red-700' : ''}`}>
                          {l.diferenca > 0 ? '+' : ''}
                          {inteiro(l.diferenca)}
                        </td>
                        <td className="px-2 py-1 text-right">{l.pct === null ? '-' : `${inteiro(l.pct)}%`}</td>
                        <td className="whitespace-nowrap px-2 py-1 text-right">{moeda(l.valor)}</td>
                        <td className="whitespace-nowrap px-2 py-1">{l.requisicao || '-'}</td>
                        <td className="whitespace-nowrap px-2 py-1">{l.ordem || '-'}</td>
                        <td className="max-w-[200px] truncate px-2 py-1" title={l.fornecedor || ''}>
                          {l.fornecedor || '-'}
                        </td>
                        <td className="max-w-[260px] truncate px-2 py-1" title={l.justificativa || ''}>
                          {l.justificativa || '-'}
                        </td>
                      </tr>
                    );
                  })}
                  {!linhas.length && (
                    <tr>
                      <td colSpan={17} className="px-2 py-8 text-center text-sm text-gray-400">
                        {carregando ? 'carregando…' : 'Nenhuma linha neste período.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
        {!rel && carregando && (
          <div className="flex items-center gap-2 p-6 text-sm text-gray-500">
            <Loader2 className="h-4 w-4 animate-spin" /> carregando…
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
