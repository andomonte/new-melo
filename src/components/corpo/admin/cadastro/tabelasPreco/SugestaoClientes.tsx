/**
 * Sugestão de clientes por média de compras (etapa 4 do preço de venda). Abre na tela Tabelas de Preço.
 *
 * Critérios: tabela sugerida, período (meses até uma data), média mensal mínima/máxima das vendas
 * faturadas, regularidade (meses com compra) e tabelas atuais. Lista os clientes, o usuário marca e
 * move para a tabela sugerida; "Movimentações" lista e desfaz.
 * Rota: /api/tabelas-preco/sugestao-clientes (lib/produtos/sugestaoClientesTabela.ts).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Undo2, Users } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useConfirmarSalvar } from '@/hooks/useConfirmarSalvar';

interface TabelaResumo { tipo: number; descricao: string; ativa: 'S' | 'N'; clientes: number }

const botao = 'inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed';
const primario = `${botao} bg-blue-600 text-white hover:bg-blue-700`;
const secundario = `${botao} border border-gray-300 dark:border-zinc-600 hover:bg-gray-100 dark:hover:bg-zinc-700`;
const seletor = 'h-9 w-full rounded-md border border-gray-300 bg-white px-2 text-sm dark:border-zinc-600 dark:bg-zinc-800 dark:text-gray-100';
const brl = (n: number | null | undefined) => (n == null ? '—' : Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const int = (n: number) => Number(n || 0).toLocaleString('pt-BR');
const numBR = (s: string) => (String(s).trim() === '' ? null : Number(String(s).trim().replace(/\./g, '').replace(',', '.')));
const dataBR = (s?: string | null) => (s ? s.slice(0, 10).split('-').reverse().join('/') : '—');

async function chamar(body: any) {
  const r = await fetch('/api/tabelas-preco/sugestao-clientes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error || `Erro ${r.status}`);
  return j;
}

interface Form {
  destino: string;
  meses: string;
  ate: string;
  mediaMin: string;
  mediaMax: string;
  mesesCompra: string;
  tabelasAtuais: number[];
  naoFaturadas: boolean;
}
const FORM_VAZIO: Form = { destino: '', meses: '12', ate: '', mediaMin: '30.000', mediaMax: '', mesesCompra: '', tabelasAtuais: [], naoFaturadas: false };

export default function SugestaoClientes({ aberto, onFechar, tabelas, onAplicado }: {
  aberto: boolean;
  onFechar: () => void;
  tabelas: TabelaResumo[];
  onAplicado: () => void;
}) {
  const [aba, setAba] = useState<'sugestao' | 'movimentos'>('sugestao');
  const [form, setForm] = useState<Form>(FORM_VAZIO);
  const [res, setRes] = useState<any | null>(null);
  const [resDe, setResDe] = useState('');
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [carregando, setCarregando] = useState(false);
  const [movendo, setMovendo] = useState(false);
  const [lotes, setLotes] = useState<any[] | null>(null);
  const [detalhe, setDetalhe] = useState<{ id: number; itens: any[] | null } | null>(null);
  const { pedirConfirmacao, ConfirmacaoSalvarModal } = useConfirmarSalvar();

  const criterios = useMemo(() => ({
    destino: Number(form.destino),
    meses: Number(form.meses) || 12,
    ate: form.ate || null,
    mediaMin: numBR(form.mediaMin),
    mediaMax: numBR(form.mediaMax),
    mesesComCompraMin: numBR(form.mesesCompra),
    tabelasAtuais: form.tabelasAtuais,
    incluirNaoFaturadas: form.naoFaturadas,
  }), [form]);
  const chave = JSON.stringify(criterios);
  const resValido = !!res && resDe === chave;
  const destinoTab = tabelas.find((t) => String(t.tipo) === form.destino);
  const erroForm =
    form.destino === '' ? 'Escolha a tabela sugerida.'
    : criterios.mediaMin == null && criterios.mediaMax == null ? 'Informe a média mensal mínima (ou máxima).'
    : null;

  useEffect(() => {
    if (!aberto) return;
    setAba('sugestao'); setForm(FORM_VAZIO); setRes(null); setResDe(''); setMarcados(new Set()); setLotes(null); setDetalhe(null);
  }, [aberto]);

  const carregarLotes = async () => {
    setLotes(null);
    try {
      const r = await fetch('/api/tabelas-preco/sugestao-clientes');
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error);
      setLotes(j.lotes || []);
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao listar as movimentações.');
      setLotes([]);
    }
  };
  useEffect(() => { if (aberto && aba === 'movimentos') carregarLotes(); }, [aberto, aba]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const alternarTabela = (t: number) =>
    set('tabelasAtuais', form.tabelasAtuais.includes(t) ? form.tabelasAtuais.filter((x) => x !== t) : [...form.tabelasAtuais, t]);

  const buscar = async () => {
    if (erroForm) return;
    setCarregando(true);
    try {
      const j = await chamar({ acao: 'sugerir', criterios });
      setRes(j);
      setResDe(chave);
      setMarcados(new Set());
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao buscar.');
      setRes(null);
    } finally {
      setCarregando(false);
    }
  };

  const clientes: any[] = res?.clientes || [];
  const todosMarcados = clientes.length > 0 && clientes.every((c) => marcados.has(c.codcli));
  const marcar = (cod: string) => setMarcados((m) => { const n = new Set(m); if (n.has(cod)) n.delete(cod); else n.add(cod); return n; });

  const mover = () => {
    if (!resValido || !marcados.size || !destinoTab) return;
    const inativa = destinoTab.ativa !== 'S';
    if (inativa) return toast.error(`A tabela ${destinoTab.tipo} - ${destinoTab.descricao} está inativa: ative-a antes de ligar clientes.`);
    pedirConfirmacao(() => { executarMover(); }, {
      title: 'Ligar clientes à tabela',
      message: `Mudar ${int(marcados.size)} cliente(s) para a tabela ${destinoTab.tipo} - ${destinoTab.descricao}?\n\n` +
        'As próximas vendas desses clientes passam a usar os preços e as regras dessa tabela. ' +
        'Pode ser desfeito depois em "Movimentações".',
      type: 'warning',
      confirmText: 'Sim, mudar',
      cancelText: 'Cancelar',
    });
  };

  const executarMover = async () => {
    setMovendo(true);
    try {
      // Em pacotes de 1.000 (corpo pequeno; o nginx de homologação corta POST grande): 1 movimentação por pacote.
      const todos = Array.from(marcados);
      const ids: number[] = [];
      let movidos = 0;
      for (let i = 0; i < todos.length; i += 1000) {
        const j = await chamar({ acao: 'mover', criterios, clientes: todos.slice(i, i + 1000) });
        ids.push(j.loteId);
        movidos += Number(j.movidos) || 0;
      }
      toast.success(`Movimentação #${ids.join(', #')}: ${int(movidos)} cliente(s) ligados à tabela ${criterios.destino}.`);
      onAplicado();
      await buscar();
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao mudar os clientes.');
    } finally {
      setMovendo(false);
    }
  };

  const desfazer = (l: any) => {
    pedirConfirmacao(() => { executarDesfazer(l); }, {
      title: `Desfazer a movimentação #${l.id}`,
      message: `Os ${int(l.clientes)} cliente(s) voltam para a tabela em que estavam.\n\n` +
        'Quem teve a tabela mudada depois (no cadastro do cliente ou por outra movimentação) fica como está.',
      type: 'warning',
      confirmText: 'Sim, desfazer',
      cancelText: 'Cancelar',
    });
  };
  const executarDesfazer = async (l: any) => {
    try {
      const j = await chamar({ acao: 'desfazer', loteId: l.id });
      toast.success(`Movimentação #${l.id} desfeita: ${int(j.voltados)} cliente(s) voltaram${j.ignorados ? `, ${int(j.ignorados)} mantidos (tabela mudada depois)` : ''}.`);
      onAplicado();
      carregarLotes();
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao desfazer.');
    }
  };
  const verItens = async (id: number) => {
    setDetalhe({ id, itens: null });
    try {
      const r = await fetch(`/api/tabelas-preco/sugestao-clientes?lote=${id}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error);
      setDetalhe({ id, itens: j.itens || [] });
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao carregar.');
      setDetalhe(null);
    }
  };

  const criteriosTexto = (c: any) => {
    if (!c) return '';
    const p = [`${c.meses} meses${c.ate ? ` até ${dataBR(c.ate)}` : ''}`];
    if (c.mediaMin != null) p.push(`média ≥ ${brl(c.mediaMin)}`);
    if (c.mediaMax != null) p.push(`média ≤ ${brl(c.mediaMax)}`);
    if (c.mesesComCompraMin != null) p.push(`comprou em ≥ ${c.mesesComCompraMin} meses`);
    if (c.tabelasAtuais?.length) p.push(`de ${c.tabelasAtuais.join(', ')}`);
    return p.join(' · ');
  };

  return (
    <Dialog open={aberto} onOpenChange={(o) => { if (!o && !movendo) onFechar(); }}>
      <DialogContent className="max-w-6xl max-h-[92vh] overflow-auto" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Users className="h-5 w-5" /> Sugestão de clientes por média de compras</DialogTitle>
          <DialogDescription>
            Média mensal = vendas faturadas do cliente no período ÷ nº de meses do período (mês sem compra conta como zero).
            Marque os clientes e mude a tabela de preço deles de uma vez.
          </DialogDescription>
        </DialogHeader>

        <div className="flex gap-1 border-b border-gray-200 dark:border-zinc-700">
          {(['sugestao', 'movimentos'] as const).map((a) => (
            <button key={a} type="button" disabled={movendo}
              className={`px-3 py-1.5 text-sm ${aba === a ? 'border-b-2 border-blue-600 font-semibold text-blue-700' : 'text-gray-500'}`}
              onClick={() => { setAba(a); setDetalhe(null); }}>
              {a === 'sugestao' ? 'Sugestão' : 'Movimentações'}
            </button>
          ))}
        </div>

        {aba === 'sugestao' ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
              <div className="col-span-2">
                <Label className="text-xs">Tabela sugerida (destino)</Label>
                <select className={seletor} value={form.destino} onChange={(e) => set('destino', e.target.value)}>
                  <option value="">Escolha…</option>
                  {tabelas.map((t) => <option key={t.tipo} value={t.tipo}>{t.tipo} - {t.descricao}{t.ativa !== 'S' ? ' (inativa)' : ''}</option>)}
                </select>
                {destinoTab && destinoTab.ativa !== 'S' && <p className="mt-0.5 text-[11px] text-red-600">Tabela inativa: ative-a antes de ligar clientes.</p>}
              </div>
              <div>
                <Label className="text-xs">Período (meses)</Label>
                <Input className="h-9" value={form.meses} onChange={(e) => set('meses', e.target.value.replace(/\D/g, ''))} />
              </div>
              <div>
                <Label className="text-xs">Até (vazio = hoje)</Label>
                <Input className="h-9" type="date" value={form.ate} onChange={(e) => set('ate', e.target.value)} />
              </div>
              <div>
                <Label className="text-xs">Média mensal mínima (R$)</Label>
                <Input className="h-9" value={form.mediaMin} onChange={(e) => set('mediaMin', e.target.value)} />
              </div>
              <div>
                <Label className="text-xs">Média mensal máxima (R$)</Label>
                <Input className="h-9" value={form.mediaMax} onChange={(e) => set('mediaMax', e.target.value)} placeholder="sem limite" />
              </div>
              <div>
                <Label className="text-xs">Comprou em pelo menos (meses)</Label>
                <Input className="h-9" value={form.mesesCompra} onChange={(e) => set('mesesCompra', e.target.value.replace(/\D/g, ''))} placeholder="qualquer" />
              </div>
              <div className="col-span-2 md:col-span-4">
                <Label className="text-xs">Só clientes que hoje estão nas tabelas (nenhuma marcada = todas)</Label>
                <div className="mt-1 flex flex-wrap gap-1">
                  {tabelas.filter((t) => String(t.tipo) !== form.destino).map((t) => (
                    <button key={t.tipo} type="button" onClick={() => alternarTabela(t.tipo)}
                      className={`rounded border px-2 py-0.5 text-xs ${form.tabelasAtuais.includes(t.tipo) ? 'border-blue-500 bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200' : 'border-gray-300 text-gray-600 dark:border-zinc-600 dark:text-gray-300'}`}>
                      {t.tipo} - {t.descricao}
                    </button>
                  ))}
                </div>
              </div>
              <label className="col-span-2 flex items-end gap-2 pb-1 text-xs">
                <input type="checkbox" checked={form.naoFaturadas} onChange={(e) => set('naoFaturadas', e.target.checked)} />
                Somar também vendas ainda não faturadas
              </label>
            </div>

            {erroForm && form.destino !== '' && (
              <p className="rounded border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-800">{erroForm}</p>
            )}

            {res && (
              <div className={resValido ? '' : 'opacity-60'}>
                {!resValido && <p className="mb-1 text-xs text-amber-700">Os critérios mudaram: clique em Buscar de novo.</p>}
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>
                    <b>{int(clientes.length)}</b> cliente(s) fora da tabela {form.destino} — período {dataBR(res.periodo?.ini)} a {dataBR(res.periodo?.fim)}
                    {res.maisQueLimite ? ` (mostrando os ${int(res.limite)} de maior média; refine os critérios)` : ''}
                  </span>
                  <span className="text-xs text-gray-600">{int(marcados.size)} marcado(s)</span>
                </div>
                {clientes.length === 0 ? (
                  <p className="py-6 text-center text-sm text-gray-500">Nenhum cliente com esses critérios.</p>
                ) : (
                  <div className="max-h-[45vh] overflow-auto rounded border border-gray-200 dark:border-zinc-700">
                    <table className="min-w-full text-xs">
                      <thead className="sticky top-0 bg-gray-100 dark:bg-zinc-800">
                        <tr>
                          <th className="px-2 py-1">
                            <input type="checkbox" checked={todosMarcados} title="Marcar todos"
                              onChange={() => setMarcados(todosMarcados ? new Set() : new Set(clientes.map((c) => c.codcli)))} />
                          </th>
                          <th className="px-2 py-1 text-left">Cliente</th>
                          <th className="px-2 py-1 text-left">Cidade</th>
                          <th className="px-2 py-1 text-left">Tabela hoje</th>
                          <th className="px-2 py-1 text-left">Vendedor</th>
                          <th className="px-2 py-1 text-right">Total no período</th>
                          <th className="px-2 py-1 text-right">Média mensal</th>
                          <th className="px-2 py-1 text-right">Meses c/ compra</th>
                          <th className="px-2 py-1 text-right">Vendas</th>
                          <th className="px-2 py-1 text-center">Última compra</th>
                        </tr>
                      </thead>
                      <tbody>
                        {clientes.map((c) => (
                          <tr key={c.codcli} className={`cursor-pointer border-t border-gray-100 dark:border-zinc-800 ${marcados.has(c.codcli) ? 'bg-blue-50 dark:bg-blue-950/30' : ''}`} onClick={() => marcar(c.codcli)}>
                            <td className="px-2 py-0.5 text-center"><input type="checkbox" readOnly checked={marcados.has(c.codcli)} /></td>
                            <td className="px-2 py-0.5" title={c.razao}><span className="font-mono text-gray-500">{c.codcli}</span> {c.nome}</td>
                            <td className="px-2 py-0.5">{c.cidade}</td>
                            <td className="px-2 py-0.5">{c.tabela}</td>
                            <td className="max-w-[160px] truncate px-2 py-0.5">{c.vendedor}</td>
                            <td className="px-2 py-0.5 text-right tabular-nums">{brl(c.total)}</td>
                            <td className="px-2 py-0.5 text-right font-semibold tabular-nums">{brl(c.media)}</td>
                            <td className="px-2 py-0.5 text-right tabular-nums">{c.meses_compra}</td>
                            <td className="px-2 py-0.5 text-right tabular-nums">{int(c.vendas)}</td>
                            <td className="px-2 py-0.5 text-center">{dataBR(c.ultima)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : detalhe ? (
          <div className="space-y-2">
            <button className={secundario} onClick={() => setDetalhe(null)}>← Voltar</button>
            {detalhe.itens === null ? (
              <div className="flex items-center gap-2 py-6 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Carregando…</div>
            ) : (
              <div className="max-h-[55vh] overflow-auto">
                <table className="min-w-full text-xs">
                  <thead className="sticky top-0 bg-gray-100 dark:bg-zinc-800">
                    <tr>
                      <th className="px-2 py-1 text-left">Cliente</th>
                      <th className="px-2 py-1 text-center">Tabela anterior</th>
                      <th className="px-2 py-1 text-center">Tabela gravada</th>
                      <th className="px-2 py-1 text-center">Tabela hoje</th>
                      <th className="px-2 py-1 text-right">Média mensal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detalhe.itens.map((i) => (
                      <tr key={i.codcli} className="border-t border-gray-100 dark:border-zinc-800">
                        <td className="px-2 py-0.5"><span className="font-mono text-gray-500">{i.codcli}</span> {i.nome}</td>
                        <td className="px-2 py-0.5 text-center">{i.prvenda_anterior ?? '—'}</td>
                        <td className="px-2 py-0.5 text-center">{i.prvenda_nova}</td>
                        <td className={`px-2 py-0.5 text-center ${i.prvenda_hoje !== i.prvenda_nova ? 'text-amber-700' : ''}`}>{i.prvenda_hoje ?? '—'}</td>
                        <td className="px-2 py-0.5 text-right tabular-nums">{brl(i.media_mensal == null ? null : Number(i.media_mensal))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <div className="max-h-[60vh] overflow-auto">
            {lotes === null ? (
              <div className="flex items-center gap-2 py-6 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Carregando…</div>
            ) : lotes.length === 0 ? (
              <p className="py-6 text-center text-sm text-gray-500">Nenhuma movimentação.</p>
            ) : (
              <table className="min-w-full text-xs">
                <thead className="sticky top-0 bg-gray-100 dark:bg-zinc-800">
                  <tr>
                    <th className="px-2 py-1 text-left">#</th>
                    <th className="px-2 py-1 text-left">Quando / quem</th>
                    <th className="px-2 py-1 text-left">Para a tabela</th>
                    <th className="px-2 py-1 text-left">Critérios</th>
                    <th className="px-2 py-1 text-right">Clientes</th>
                    <th className="px-2 py-1 text-left">Situação</th>
                    <th className="px-2 py-1" />
                  </tr>
                </thead>
                <tbody>
                  {lotes.map((l) => (
                    <tr key={l.id} className="border-t border-gray-100 dark:border-zinc-800">
                      <td className="px-2 py-1">{l.id}</td>
                      <td className="px-2 py-1">{new Date(l.criado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} · {l.usuario}</td>
                      <td className="px-2 py-1">{l.destino} {String(l.destino_descr ?? '').trim()}</td>
                      <td className="max-w-[300px] truncate px-2 py-1" title={criteriosTexto(l.criterios)}>{criteriosTexto(l.criterios)}</td>
                      <td className="px-2 py-1 text-right tabular-nums">
                        <button className="text-blue-700 underline" onClick={() => verItens(l.id)}>{int(l.clientes)}</button>
                      </td>
                      <td className="px-2 py-1">
                        {l.situacao === 'desfeito'
                          ? `desfeita ${l.desfeito_em ? new Date(l.desfeito_em).toLocaleDateString('pt-BR') : ''} · ${l.desfeito_por ?? ''}`
                          : 'aplicada'}
                      </td>
                      <td className="px-2 py-1 text-right">
                        {l.situacao !== 'desfeito' && (
                          <button className={secundario} onClick={() => desfazer(l)} title="Voltar os clientes para a tabela anterior">
                            <Undo2 className="h-3.5 w-3.5" /> Desfazer
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        <DialogFooter>
          <button className={secundario} onClick={onFechar} disabled={movendo}>Fechar</button>
          {aba === 'sugestao' && (
            <>
              <button className={secundario} onClick={buscar} disabled={carregando || movendo || !!erroForm} title={erroForm ?? undefined}>
                {carregando && <Loader2 className="h-4 w-4 animate-spin" />} Buscar
              </button>
              <button className={primario} onClick={mover} disabled={!resValido || !marcados.size || movendo}>
                {movendo && <Loader2 className="h-4 w-4 animate-spin" />}
                Mudar {marcados.size ? int(marcados.size) : ''} para a tabela {form.destino || '…'}
              </button>
            </>
          )}
        </DialogFooter>
        {ConfirmacaoSalvarModal}
      </DialogContent>
    </Dialog>
  );
}
