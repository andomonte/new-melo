/**
 * Preços em lote (etapa 3 do preço de venda). Abre na tela Tabelas de Preço.
 *
 * Origem → destino com ajuste (%), filtros (grupo, marca, referências, faixa de preço e margem da
 * origem), "substituir os que já têm preço". Pré-visualizar mostra quantos serão criados/alterados e
 * uma amostra; Aplicar grava em partes com progresso; "Lotes aplicados" lista e desfaz.
 * Rota: /api/tabelas-preco/lote (lib/produtos/precosEmLote.ts).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Layers, Loader2, Undo2, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useConfirmarSalvar } from '@/hooks/useConfirmarSalvar';

interface TabelaResumo {
  tipo: number;
  descricao: string;
  clientes: number;
  produtos: number;
}
interface Opcao { cod: string; descr: string }

const botao = 'inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed';
const primario = `${botao} bg-blue-600 text-white hover:bg-blue-700`;
const secundario = `${botao} border border-gray-300 dark:border-zinc-600 hover:bg-gray-100 dark:hover:bg-zinc-700`;
const seletor = 'h-9 w-full rounded-md border border-gray-300 bg-white px-2 text-sm dark:border-zinc-600 dark:bg-zinc-800 dark:text-gray-100';
const brl = (n: number | null | undefined) => (n == null ? '—' : Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const pct = (n: number | null | undefined) => (n == null ? '—' : `${Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`);
const int = (n: number) => Number(n || 0).toLocaleString('pt-BR');
const numBR = (s: string) => (String(s).trim() === '' ? null : Number(String(s).trim().replace(/\./g, '').replace(',', '.')));
const MAX_REFS = 1000; // corpo da requisição pequeno (o nginx de homologação corta POST grande)

async function chamar(body: any) {
  const r = await fetch('/api/tabelas-preco/lote', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error || `Erro ${r.status}`);
  return j;
}

/** Seleção múltipla com busca (grupos / marcas). */
function MultiBusca({ rotulo, opcoes, valor, onChange }: { rotulo: string; opcoes: Opcao[]; valor: string[]; onChange: (v: string[]) => void }) {
  const [busca, setBusca] = useState('');
  const [aberto, setAberto] = useState(false);
  const mapa = useMemo(() => new Map(opcoes.map((o) => [o.cod, o.descr])), [opcoes]);
  const filtradas = useMemo(() => {
    const t = busca.trim().toUpperCase();
    return opcoes.filter((o) => !valor.includes(o.cod) && (!t || o.cod.includes(t) || o.descr.toUpperCase().includes(t))).slice(0, 50);
  }, [busca, opcoes, valor]);
  return (
    <div className="relative">
      <Label className="text-xs">{rotulo}</Label>
      <Input
        value={busca}
        placeholder={valor.length ? 'Adicionar…' : 'Todos — digite para escolher'}
        onChange={(e) => { setBusca(e.target.value); setAberto(true); }}
        onFocus={() => setAberto(true)}
        onBlur={() => setTimeout(() => setAberto(false), 150)}
        className="h-9"
      />
      {aberto && filtradas.length > 0 && (
        <div className="absolute z-50 mt-1 max-h-56 w-full overflow-auto rounded-md border border-gray-200 bg-white shadow dark:border-zinc-700 dark:bg-zinc-800">
          {filtradas.map((o) => (
            <button
              key={o.cod}
              type="button"
              className="block w-full px-2 py-1 text-left text-xs hover:bg-blue-50 dark:hover:bg-zinc-700"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => { onChange([...valor, o.cod]); setBusca(''); }}
            >
              <span className="font-mono text-gray-500">{o.cod}</span> {o.descr}
            </button>
          ))}
        </div>
      )}
      {valor.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1">
          {valor.map((c) => (
            <span key={c} className="inline-flex items-center gap-1 rounded bg-blue-100 px-1.5 py-0.5 text-[11px] text-blue-800 dark:bg-blue-900/40 dark:text-blue-200">
              {c} {mapa.get(c) ?? ''}
              <button type="button" onClick={() => onChange(valor.filter((x) => x !== c))}><X className="h-3 w-3" /></button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

interface Form {
  origem: string;
  destino: string;
  ajuste: string;
  substituir: boolean;
  grupos: string[];
  marcas: string[];
  refs: string;
  precoMin: string;
  precoMax: string;
  margemMin: string;
  margemMax: string;
  inativos: boolean;
}
const FORM_VAZIO: Form = {
  origem: '', destino: '', ajuste: '0', substituir: false, grupos: [], marcas: [], refs: '',
  precoMin: '', precoMax: '', margemMin: '', margemMax: '', inativos: false,
};

export default function PrecosEmLote({ aberto, onFechar, tabelas, onAplicado }: {
  aberto: boolean;
  onFechar: () => void;
  tabelas: TabelaResumo[];
  onAplicado: () => void;
}) {
  const [aba, setAba] = useState<'novo' | 'lotes'>('novo');
  const [form, setForm] = useState<Form>(FORM_VAZIO);
  const [opcoes, setOpcoes] = useState<{ grupos: Opcao[]; marcas: Opcao[] }>({ grupos: [], marcas: [] });
  const [previa, setPrevia] = useState<any | null>(null);
  const [previaDe, setPreviaDe] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [progresso, setProgresso] = useState<{ feitos: number; total: number; criados: number; alterados: number; semCusto: number; fim?: boolean; loteId?: number; interrompido?: boolean } | null>(null);
  const [lotes, setLotes] = useState<any[] | null>(null);
  const cancelar = useRef(false);
  const { pedirConfirmacao, ConfirmacaoSalvarModal } = useConfirmarSalvar();

  const refs = useMemo(() => form.refs.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean), [form.refs]);
  const mesmaTabela = form.origem !== '' && form.origem === form.destino;
  const pedido = useMemo(() => ({
    origem: Number(form.origem),
    destino: Number(form.destino),
    ajustePct: numBR(form.ajuste) ?? 0,
    substituir: mesmaTabela || form.substituir,
    filtros: {
      grupos: form.grupos, marcas: form.marcas, refs: refs.slice(0, MAX_REFS),
      precoMin: numBR(form.precoMin), precoMax: numBR(form.precoMax),
      margemMin: numBR(form.margemMin), margemMax: numBR(form.margemMax),
      incluirInativos: form.inativos,
    },
  }), [form, refs, mesmaTabela]);
  const chavePedido = JSON.stringify(pedido);
  const previaValida = !!previa && previaDe === chavePedido;
  // Validação na própria tela (antes de chamar o servidor)
  const ajusteNum = numBR(form.ajuste);
  const erroForm =
    form.origem === '' || form.destino === '' ? 'Escolha a tabela de origem e a de destino.'
    : ajusteNum == null || !Number.isFinite(ajusteNum) ? 'Ajuste (%) inválido.'
    : ajusteNum <= -100 ? 'O ajuste precisa ser maior que -100%.'
    : mesmaTabela && ajusteNum === 0 ? 'Origem e destino iguais é reajuste da própria tabela: informe o ajuste (%), ex.: 5 ou -3.'
    : !mesmaTabela && !form.substituir && Number(form.destino) < 8
      ? 'Nas tabelas 0–7 o lote só altera preços existentes: marque "Substituir os preços que já existem".'
    : null;
  const rodando = !!progresso && !progresso.fim;

  useEffect(() => {
    if (!aberto) return;
    // Cada abertura começa limpa (origem, destino, ajuste, filtros, prévia e progresso).
    setAba('novo'); setForm(FORM_VAZIO); setPrevia(null); setPreviaDe(''); setProgresso(null); setLotes(null);
    cancelar.current = false;
    if (!opcoes.grupos.length) {
      fetch('/api/tabelas-preco/lote?opcoes=1').then((r) => (r.ok ? r.json() : null)).then((j) => j && setOpcoes(j)).catch(() => undefined);
    }
  }, [aberto]); // eslint-disable-line react-hooks/exhaustive-deps

  const carregarLotes = async () => {
    setLotes(null);
    try {
      const r = await fetch('/api/tabelas-preco/lote');
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error);
      setLotes(j.lotes || []);
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao listar os lotes.');
      setLotes([]);
    }
  };
  useEffect(() => { if (aberto && aba === 'lotes') carregarLotes(); }, [aberto, aba]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const destinoTab = tabelas.find((t) => String(t.tipo) === form.destino);

  const preVisualizar = async () => {
    if (erroForm) return;
    if (refs.length > MAX_REFS) toast.warning(`Só as primeiras ${MAX_REFS} referências serão usadas.`);
    setCarregando(true);
    try {
      const j = await chamar({ acao: 'previa', pedido });
      setPrevia(j);
      setPreviaDe(chavePedido);
    } catch (e: any) {
      toast.error(e?.message || 'Erro na pré-visualização.');
      setPrevia(null);
    } finally {
      setCarregando(false);
    }
  };

  const aplicar = () => {
    if (!previaValida || !previa) return;
    const n = previa.alterar + previa.criar;
    const aviso = destinoTab && destinoTab.clientes > 0
      ? `\n\nA tabela ${destinoTab.tipo} ${destinoTab.descricao} está em uso por ${int(destinoTab.clientes)} cliente(s): o preço muda na hora para as vendas.`
      : '';
    pedirConfirmacao(() => { executarLote(n); }, {
      title: 'Aplicar preços em lote',
      message: `Gravar ${int(n)} preço(s) na tabela ${previa.destino.tipo} ${previa.destino.descricao}?\n` +
        `${int(previa.alterar)} alterados, ${int(previa.criar)} criados.${aviso}\n\nO lote pode ser desfeito depois em "Lotes aplicados".`,
      type: destinoTab && destinoTab.clientes > 0 ? 'warning' : 'info',
      confirmText: 'Sim, aplicar',
      cancelText: 'Cancelar',
    });
  };

  const executarLote = async (n: number) => {
    cancelar.current = false;
    const est = { feitos: 0, total: n, criados: 0, alterados: 0, semCusto: 0 } as NonNullable<typeof progresso>;
    setProgresso({ ...est });
    try {
      let r = await chamar({ acao: 'aplicar', pedido });
      const loteId = r.loteId;
      est.loteId = loteId;
      est.total = r.total ?? n;
      for (;;) {
        est.feitos += r.processados; est.criados += r.criados; est.alterados += r.alterados; est.semCusto += r.semCusto;
        setProgresso({ ...est });
        if (!r.proximo) break;
        if (cancelar.current) { est.interrompido = true; break; }
        r = await chamar({ acao: 'aplicar', loteId, depois: r.proximo });
      }
      est.fim = true;
      setProgresso({ ...est });
      setPrevia(null);
      onAplicado();
      if (est.interrompido) toast.warning(`Lote #${loteId} interrompido: ${int(est.criados + est.alterados)} preço(s) gravados. Pode desfazer em "Lotes aplicados".`);
      else toast.success(`Lote #${loteId}: ${int(est.alterados)} alterados, ${int(est.criados)} criados.`);
    } catch (e: any) {
      est.fim = true;
      est.interrompido = true;
      setProgresso({ ...est });
      toast.error(e?.message || 'Erro ao aplicar o lote.');
      onAplicado();
    }
  };

  const desfazer = (l: any) => {
    pedirConfirmacao(() => { executarDesfazer(l); }, {
      title: `Desfazer o lote #${l.id}`,
      message: `Tabela ${l.destino} ${String(l.destino_descr ?? '').trim()}: os preços voltam ao valor anterior.\n\n` +
        'Produtos cujo preço mudou depois do lote (entrada de nota, Análise de Margem, outro lote) ficam como estão.',
      type: 'warning',
      confirmText: 'Sim, desfazer',
      cancelText: 'Cancelar',
    });
  };

  const executarDesfazer = async (l: any) => {
    try {
      const j = await chamar({ acao: 'desfazer', loteId: l.id });
      toast.success(`Lote #${l.id} desfeito: ${int(j.voltados)} preço(s) voltaram${j.ignorados ? `, ${int(j.ignorados)} mantidos (alterados depois)` : ''}.`);
      onAplicado();
      carregarLotes();
    } catch (e: any) {
      toast.error(e?.message || 'Erro ao desfazer.');
    }
  };

  const resumoFiltros = (f: any) => {
    if (!f) return '';
    const p: string[] = [];
    if (f.grupos?.length) p.push(`grupos ${f.grupos.join(', ')}`);
    if (f.marcas?.length) p.push(`marcas ${f.marcas.join(', ')}`);
    if (f.refs?.length) p.push(`${f.refs.length} ref.`);
    if (f.precoMin != null || f.precoMax != null) p.push(`preço ${f.precoMin ?? '…'}–${f.precoMax ?? '…'}`);
    if (f.margemMin != null || f.margemMax != null) p.push(`margem ${f.margemMin ?? '…'}–${f.margemMax ?? '…'}%`);
    if (f.incluirInativos) p.push('com inativos');
    return p.join(' · ') || 'todos os produtos';
  };

  const opcoesTabela = tabelas.map((t) => <option key={t.tipo} value={t.tipo}>{t.tipo} - {t.descricao}</option>);

  return (
    <Dialog open={aberto} onOpenChange={(o) => { if (!o && !rodando) onFechar(); }}>
      <DialogContent
        className="max-w-5xl max-h-[92vh] overflow-auto"
        // Só fecha pelos botões: clique fora (inclusive em avisos por cima) não perde os filtros.
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => { if (rodando) e.preventDefault(); }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Layers className="h-5 w-5" /> Preços em lote</DialogTitle>
          <DialogDescription>
            Grava na tabela de destino o preço da origem com ajuste (%), para os produtos dos filtros. Origem igual ao destino = reajuste da própria tabela.
          </DialogDescription>
        </DialogHeader>

        <div className="flex gap-1 border-b border-gray-200 dark:border-zinc-700">
          {(['novo', 'lotes'] as const).map((a) => (
            <button key={a} type="button" disabled={rodando}
              className={`px-3 py-1.5 text-sm ${aba === a ? 'border-b-2 border-blue-600 font-semibold text-blue-700' : 'text-gray-500'}`}
              onClick={() => setAba(a)}>
              {a === 'novo' ? 'Novo lote' : 'Lotes aplicados'}
            </button>
          ))}
        </div>

        {aba === 'novo' ? (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
              <div>
                <Label className="text-xs">Tabela de origem</Label>
                <select className={seletor} value={form.origem} onChange={(e) => set('origem', e.target.value)} disabled={rodando}>
                  <option value="">Escolha…</option>{opcoesTabela}
                </select>
              </div>
              <div>
                <Label className="text-xs">Tabela de destino</Label>
                <select className={seletor} value={form.destino} onChange={(e) => set('destino', e.target.value)} disabled={rodando}>
                  <option value="">Escolha…</option>{opcoesTabela}
                </select>
                {destinoTab && destinoTab.clientes > 0 && (
                  <p className="mt-0.5 text-[11px] text-amber-700">Em uso por {int(destinoTab.clientes)} cliente(s).</p>
                )}
              </div>
              <div>
                <Label className="text-xs">Ajuste sobre a origem (%)</Label>
                <Input className="h-9" value={form.ajuste} onChange={(e) => set('ajuste', e.target.value)} disabled={rodando} placeholder="ex.: -5 ou 3,5" />
              </div>
              <div className="flex items-end">
                <label className="flex items-start gap-2 text-xs">
                  <input type="checkbox" className="mt-0.5" checked={mesmaTabela || form.substituir} disabled={mesmaTabela || rodando}
                    onChange={(e) => set('substituir', e.target.checked)} />
                  <span>Substituir os preços que <b>já existem</b> no destino{mesmaTabela ? ' (reajuste: sempre)' : ''}</span>
                </label>
              </div>
            </div>

            {erroForm && (form.origem !== '' || form.destino !== '') && (
              <p className="rounded border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-800">{erroForm}</p>
            )}

            <div className="rounded-md border border-gray-200 p-3 dark:border-zinc-700">
              <p className="mb-2 text-xs font-semibold text-gray-600 dark:text-gray-300">Filtros (vazio = todos os produtos com preço na origem)</p>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <MultiBusca rotulo="Grupos de produto" opcoes={opcoes.grupos} valor={form.grupos} onChange={(v) => set('grupos', v)} />
                <MultiBusca rotulo="Marcas" opcoes={opcoes.marcas} valor={form.marcas} onChange={(v) => set('marcas', v)} />
                <div>
                  <Label className="text-xs">Referências ou códigos (um por linha, ou separados por vírgula)</Label>
                  <textarea className="h-20 w-full rounded-md border border-gray-300 bg-white p-2 font-mono text-xs dark:border-zinc-600 dark:bg-zinc-800"
                    value={form.refs} onChange={(e) => set('refs', e.target.value)} disabled={rodando} />
                  {refs.length > 0 && (
                    <p className={`text-[11px] ${refs.length > MAX_REFS ? 'text-red-600' : 'text-gray-500'}`}>
                      {int(refs.length)} referência(s){refs.length > MAX_REFS ? ` — máximo ${MAX_REFS} por lote` : ''}
                    </p>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div><Label className="text-xs">Preço na origem: de</Label><Input className="h-9" value={form.precoMin} onChange={(e) => set('precoMin', e.target.value)} /></div>
                  <div><Label className="text-xs">até</Label><Input className="h-9" value={form.precoMax} onChange={(e) => set('precoMax', e.target.value)} /></div>
                  <div><Label className="text-xs">Margem na origem (%): de</Label><Input className="h-9" value={form.margemMin} onChange={(e) => set('margemMin', e.target.value)} /></div>
                  <div><Label className="text-xs">até</Label><Input className="h-9" value={form.margemMax} onChange={(e) => set('margemMax', e.target.value)} /></div>
                  <label className="col-span-2 flex items-center gap-2 text-xs">
                    <input type="checkbox" checked={form.inativos} onChange={(e) => set('inativos', e.target.checked)} /> Incluir produtos inativos
                  </label>
                </div>
              </div>
            </div>

            {previa && (
              <div className={`rounded-md border p-3 text-sm ${previaValida ? 'border-blue-200 bg-blue-50/50 dark:border-blue-900' : 'border-gray-200 opacity-60'}`}>
                {!previaValida && <p className="mb-1 text-xs text-amber-700">Os campos mudaram: pré-visualize de novo antes de aplicar.</p>}
                <p>
                  <b>{int(previa.total)}</b> produto(s) com preço em <b>{previa.origem.tipo} {previa.origem.descricao}</b> nos filtros →{' '}
                  <b>{previa.destino.tipo} {previa.destino.descricao}</b>, ajuste {pct(previa.ajuste)}:
                </p>
                <ul className="ml-4 list-disc text-xs">
                  <li><b className="text-blue-700">{int(previa.alterar)}</b> preço(s) alterados</li>
                  <li><b className="text-green-700">{int(previa.criar)}</b> preço(s) criados</li>
                  {previa.manter > 0 && <li>{int(previa.manter)} já têm preço no destino e ficam como estão (substituir desligado)</li>}
                  {previa.semLinha > 0 && (
                    <li className="text-amber-700">
                      {int(previa.semLinha)} não têm preço na tabela {previa.destino.tipo} e <b>não são criados</b>: nas tabelas 0–7 os impostos
                      dependem da tabela — cadastre pela Formação de Preço.
                    </li>
                  )}
                  {previa.refsNaoEncontradas?.length > 0 && (
                    <li className="text-red-600">Referências não encontradas: {previa.refsNaoEncontradas.slice(0, 30).join(', ')}{previa.refsNaoEncontradas.length > 30 ? '…' : ''}</li>
                  )}
                </ul>
                {previa.amostra.length > 0 && (
                  <div className="mt-2 max-h-64 overflow-auto">
                    <table className="min-w-full text-xs">
                      <thead className="sticky top-0 bg-gray-100 dark:bg-zinc-800">
                        <tr>
                          <th className="px-2 py-1 text-left">Ref.</th>
                          <th className="px-2 py-1 text-left">Produto</th>
                          <th className="px-2 py-1 text-right">Origem</th>
                          <th className="px-2 py-1 text-right">Destino hoje</th>
                          <th className="px-2 py-1 text-right">Novo</th>
                          <th className="px-2 py-1 text-right">Margem hoje</th>
                          <th className="px-2 py-1 text-right">Margem nova</th>
                          <th className="px-2 py-1 text-center">Ação</th>
                        </tr>
                      </thead>
                      <tbody>
                        {previa.amostra.map((a: any) => (
                          <tr key={a.codprod} className="border-t border-gray-100 dark:border-zinc-800">
                            <td className="px-2 py-0.5 font-mono">{a.ref || a.codprod}</td>
                            <td className="max-w-[260px] truncate px-2 py-0.5">{a.descr}</td>
                            <td className="px-2 py-0.5 text-right tabular-nums">{brl(a.precoOrigem)}</td>
                            <td className="px-2 py-0.5 text-right tabular-nums">{brl(a.precoAtual)}</td>
                            <td className="px-2 py-0.5 text-right font-semibold tabular-nums">{brl(a.precoNovo)}</td>
                            <td className="px-2 py-0.5 text-right tabular-nums">{pct(a.margemAtual)}</td>
                            <td className={`px-2 py-0.5 text-right tabular-nums ${a.semCusto ? 'text-gray-400' : ''}`} title={a.semCusto ? 'Produto sem custo: margem mantida' : undefined}>
                              {pct(a.margemNova)}
                            </td>
                            <td className="px-2 py-0.5 text-center">{a.acao === 'U' ? 'altera' : 'cria'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {previa.alterar + previa.criar > previa.amostra.length && (
                      <p className="mt-1 text-[11px] text-gray-500">Amostra dos primeiros {previa.amostra.length}.</p>
                    )}
                  </div>
                )}
              </div>
            )}

            {progresso && (
              <div className="rounded-md border border-gray-200 p-3 text-sm dark:border-zinc-700">
                <div className="mb-1 flex justify-between text-xs">
                  <span>{progresso.loteId ? `Lote #${progresso.loteId}` : 'Iniciando…'} — {int(progresso.feitos)} de {int(progresso.total)}</span>
                  <span>{int(progresso.alterados)} alterados · {int(progresso.criados)} criados{progresso.semCusto ? ` · ${int(progresso.semCusto)} sem custo (margem mantida)` : ''}</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded bg-gray-200 dark:bg-zinc-700">
                  <div className="h-2 bg-blue-600 transition-all" style={{ width: `${progresso.total ? Math.min(100, (progresso.feitos / progresso.total) * 100) : 0}%` }} />
                </div>
                {progresso.fim && (
                  <p className={`mt-1 text-xs ${progresso.interrompido ? 'text-amber-700' : 'text-green-700'}`}>
                    {progresso.interrompido ? 'Interrompido. O que já foi gravado pode ser desfeito em "Lotes aplicados".' : 'Concluído.'}
                  </p>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="max-h-[60vh] overflow-auto">
            {lotes === null ? (
              <div className="flex items-center gap-2 py-6 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Carregando…</div>
            ) : lotes.length === 0 ? (
              <p className="py-6 text-center text-sm text-gray-500">Nenhum lote aplicado.</p>
            ) : (
              <table className="min-w-full text-xs">
                <thead className="sticky top-0 bg-gray-100 dark:bg-zinc-800">
                  <tr>
                    <th className="px-2 py-1 text-left">#</th>
                    <th className="px-2 py-1 text-left">Quando / quem</th>
                    <th className="px-2 py-1 text-left">Origem → destino</th>
                    <th className="px-2 py-1 text-right">Ajuste</th>
                    <th className="px-2 py-1 text-left">Filtros</th>
                    <th className="px-2 py-1 text-right">Alterados</th>
                    <th className="px-2 py-1 text-right">Criados</th>
                    <th className="px-2 py-1 text-left">Situação</th>
                    <th className="px-2 py-1" />
                  </tr>
                </thead>
                <tbody>
                  {lotes.map((l) => (
                    <tr key={l.id} className="border-t border-gray-100 dark:border-zinc-800">
                      <td className="px-2 py-1">{l.id}</td>
                      <td className="px-2 py-1">{new Date(l.criado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} · {l.usuario}</td>
                      <td className="px-2 py-1">{l.origem} {String(l.origem_descr ?? '').trim()} → {l.destino} {String(l.destino_descr ?? '').trim()}</td>
                      <td className="px-2 py-1 text-right">{pct(Number(l.ajuste_pct))}</td>
                      <td className="max-w-[220px] truncate px-2 py-1" title={resumoFiltros(l.filtros)}>{resumoFiltros(l.filtros)}{l.substituir ? ' · substitui' : ''}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{int(l.alterados)}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{int(l.criados)}</td>
                      <td className="px-2 py-1">
                        {l.situacao === 'desfeito'
                          ? `desfeito ${l.desfeito_em ? new Date(l.desfeito_em).toLocaleDateString('pt-BR') : ''} · ${l.desfeito_por ?? ''}`
                          : l.situacao === 'andamento' ? 'interrompido / em andamento' : 'concluído'}
                      </td>
                      <td className="px-2 py-1 text-right">
                        {l.situacao !== 'desfeito' && (
                          <button className={secundario} onClick={() => desfazer(l)} title="Voltar os preços anteriores">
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
          {aba === 'novo' ? (
            <>
              {rodando ? (
                <button className={secundario} onClick={() => { cancelar.current = true; }}>Interromper</button>
              ) : (
                <button className={secundario} onClick={onFechar}>Fechar</button>
              )}
              <button className={secundario} onClick={preVisualizar} disabled={carregando || rodando || !!erroForm} title={erroForm ?? undefined}>
                {carregando && <Loader2 className="h-4 w-4 animate-spin" />} Pré-visualizar
              </button>
              <button className={primario} onClick={aplicar} disabled={!previaValida || rodando || !previa || previa.alterar + previa.criar === 0}>
                {rodando && <Loader2 className="h-4 w-4 animate-spin" />} Aplicar
              </button>
            </>
          ) : (
            <button className={secundario} onClick={onFechar}>Fechar</button>
          )}
        </DialogFooter>
        {ConfirmacaoSalvarModal}
      </DialogContent>
    </Dialog>
  );
}
