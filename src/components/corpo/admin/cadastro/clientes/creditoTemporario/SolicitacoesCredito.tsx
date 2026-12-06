import React, { useCallback, useEffect, useState } from 'react';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Check, Loader2, RefreshCw, Search, X } from 'lucide-react';
import { AnaliseCreditoPainel, type AnaliseCredito } from './AnaliseCreditoPainel';
import { useToast } from '@/hooks/use-toast';

/** Evento que o aviso do topo escuta para recontar as pendentes. */
export const EVENTO_SOLICITACAO_CREDITO = 'solicitacaoCredito:atualizar';

interface Solicitacao {
  id: number;
  codcli: string;
  cliente_nome: string | null;
  draft_id: string | null;
  valor_venda: number;
  valor_solicitado: number;
  saldo_cliente: number | null;
  dias_atraso: number | null;
  motivo: 'ATRASO' | 'SALDO' | 'ATRASO_SALDO';
  forma_pagamento: string | null;
  prazo: string | null;
  obs: string | null;
  codvend: string | null;
  vendedor_nome: string | null;
  usuario: string | null;
  criado_em: string;
  situacao: string;
  valor_aprovado: number | null;
  validade: string | null;
  resposta: string | null;
  analisado_por: string | null;
  analisado_em: string | null;
  codvenda: string | null;
  limite_cliente: number;
  debito_cliente: number;
  atraso_hoje: number;
  saldo_hoje: number;
}

const brl = (v: number | null | undefined) =>
  Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dataHora = (v: string | null) => {
  if (!v) return '-';
  const d = new Date(v);
  return isNaN(d.getTime()) ? '-' : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
};
// validade vem como 'YYYY-MM-DD' (texto): não passar por new Date (fuso).
const dataBR = (v: string | null) => (v ? v.slice(0, 10).split('-').reverse().join('/') : '-');
const isoMaisDias = (dias: number) => {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
};
const digitosParaCent = (t: string) => {
  const d = String(t ?? '').replace(/\D/g, '');
  return d ? parseInt(d, 10) : 0;
};
const centParaBRL = (c: number) => (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const MOTIVO: Record<string, string> = { ATRASO: 'Atraso', SALDO: 'Sem saldo', ATRASO_SALDO: 'Atraso + sem saldo' };
const COR_SITUACAO: Record<string, string> = {
  PENDENTE: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200',
  APROVADA: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  RECUSADA: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
  UTILIZADA: 'bg-gray-200 text-gray-800 dark:bg-zinc-700 dark:text-gray-200',
  CANCELADA: 'bg-gray-100 text-gray-500 dark:bg-zinc-800 dark:text-gray-400',
};

const FILTROS = [
  { v: 'PENDENTE', l: 'Pendentes' },
  { v: '', l: 'Últimos 30 dias' },
  { v: 'APROVADA', l: 'Aprovadas' },
  { v: 'RECUSADA', l: 'Recusadas' },
  { v: 'UTILIZADA', l: 'Utilizadas' },
  { v: 'CANCELADA', l: 'Canceladas' },
];

export function SolicitacoesCredito() {
  const { toast } = useToast();
  const [filtro, setFiltro] = useState('PENDENTE');
  const [itens, setItens] = useState<Solicitacao[]>([]);
  const [loading, setLoading] = useState(false);
  const [erroLista, setErroLista] = useState('');

  const [analise, setAnalise] = useState<{ s: Solicitacao; acao: 'aprovar' | 'recusar' } | null>(null);
  const [valorCent, setValorCent] = useState(0);
  const [modo, setModo] = useState<'TOTAL' | 'DIFERENCA'>('TOTAL');
  const [validade, setValidade] = useState(isoMaisDias(0));
  const [resposta, setResposta] = useState('');
  const [erroForm, setErroForm] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [dadosAnalise, setDadosAnalise] = useState<AnaliseCredito | null>(null);
  const [carregandoAnalise, setCarregandoAnalise] = useState(false);
  const [erroAnalise, setErroAnalise] = useState('');

  const carregar = useCallback(async () => {
    setLoading(true);
    setErroLista('');
    try {
      const r = await fetch(`/api/vendas/solicitacao-credito?situacao=${encodeURIComponent(filtro)}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d?.error || 'Erro ao listar');
      setItens(d.itens || []);
    } catch (e: any) {
      setItens([]);
      setErroLista(e?.message || 'Erro ao listar as solicitações.');
    } finally {
      setLoading(false);
    }
  }, [filtro]);

  useEffect(() => { carregar(); }, [carregar]);

  // Atualiza sozinho a cada 60 s (chegam novas pendentes)
  useEffect(() => {
    const t = setInterval(() => { if (!analise) carregar(); }, 60000);
    return () => clearInterval(t);
  }, [carregar, analise]);

  // Falta de saldo de HOJE (da análise); sem ela, a do momento do pedido.
  const faltaDe = (s: Solicitacao, a: AnaliseCredito | null = dadosAnalise) =>
    a ? a.motivo.faltaSaldo : Math.max(Number(s.valor_venda || 0) - Math.max(Number(s.saldo_hoje ?? s.saldo_cliente ?? 0), 0), 0);
  const valorDoModo = (s: Solicitacao, m: 'TOTAL' | 'DIFERENCA') =>
    Math.round((m === 'TOTAL' ? Number(s.valor_venda || 0) : faltaDe(s)) * 100);

  const abrir = (s: Solicitacao, acao: 'aprovar' | 'recusar') => {
    setAnalise({ s, acao });
    setDadosAnalise(null);
    setErroAnalise('');
    setCarregandoAnalise(true);
    fetch(`/api/vendas/solicitacao-credito?analise=${s.id}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d?.error || 'Erro ao carregar a análise.');
        setDadosAnalise(d.analise || null);
      })
      .catch((e) => setErroAnalise(e?.message || 'Erro ao carregar a análise.'))
      .finally(() => setCarregandoAnalise(false));
    setModo('TOTAL'); // como o Financeiro faz hoje no Delphi
    setValorCent(valorDoModo(s, 'TOTAL'));
    setValidade(isoMaisDias(0)); // como no Delphi: em geral vale só no dia
    setResposta('');
    setErroForm('');
  };

  const confirmar = async (acao: 'aprovar' | 'recusar') => {
    if (!analise) return;
    const { s } = analise;
    setAnalise({ s, acao });
    if (acao === 'recusar' && !resposta.trim()) { setErroForm('Informe o motivo da recusa (o vendedor verá esta resposta).'); return; }
    if (acao === 'aprovar') {
      if (valorCent <= 0 && !(modo === 'DIFERENCA' && (dadosAnalise?.motivo.atraso || Number(s.atraso_hoje || 0) > 0))) { setErroForm('Informe o valor aprovado.'); return; }
      if (!validade || validade < isoMaisDias(0)) { setErroForm('A validade não pode ser anterior a hoje.'); return; }
      if (validade > isoMaisDias(90)) { setErroForm('A validade pode ser de no máximo 90 dias.'); return; }
    }
    setErroForm('');
    setEnviando(true);
    try {
      const r = await fetch('/api/vendas/solicitacao-credito', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(acao === 'aprovar'
          ? { acao, id: s.id, valor: valorCent / 100, validade, modo, resposta: resposta.trim() || null }
          : { acao, id: s.id, resposta: resposta.trim() }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setErroForm(d?.error || 'Falha ao gravar.'); return; }
      toast({
        title: acao === 'aprovar' ? `Solicitação nº ${s.id} aprovada` : `Solicitação nº ${s.id} recusada`,
        description: acao === 'aprovar'
          ? `Crédito temporário de R$ ${centParaBRL(valorCent)} (${modo === 'TOTAL' ? 'valor total' : 'só o que falta'}) para ${s.codcli}, válido até o fim do dia ${dataBR(validade)}.`
          : 'O vendedor verá o motivo na tela de venda.',
      });
      setAnalise(null);
      window.dispatchEvent(new CustomEvent(EVENTO_SOLICITACAO_CREDITO));
      carregar();
    } catch (e: any) {
      setErroForm(e?.message || 'Erro ao gravar.');
    } finally {
      setEnviando(false);
    }
  };

  const s = analise?.s;
  const faltaAtual = s ? faltaDe(s) : 0;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {FILTROS.map((f) => (
          <button
            key={f.v || 'todas'}
            onClick={() => setFiltro(f.v)}
            className={`px-3 py-1 rounded-full text-xs font-semibold border ${filtro === f.v
              ? 'bg-[#347AB6] text-white border-[#347AB6]'
              : 'bg-white dark:bg-zinc-900 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-zinc-600 hover:bg-gray-50'}`}
          >
            {f.l}
          </button>
        ))}
        <Button variant="outline" size="sm" onClick={carregar} disabled={loading} className="ml-auto h-8">
          {loading ? <Loader2 size={14} className="animate-spin mr-1" /> : <RefreshCw size={14} className="mr-1" />} Atualizar
        </Button>
      </div>

      {erroLista ? <div className="text-sm text-red-600 font-semibold">{erroLista}</div> : null}

      <div className="border border-gray-200 dark:border-zinc-700 rounded-md overflow-auto">
        <Table>
          <TableHeader>
            <TableRow className="text-xs">
              <TableHead className="w-14">Nº</TableHead>
              <TableHead>Pedido em</TableHead>
              <TableHead>Cliente</TableHead>
              <TableHead>Vendedor / usuário</TableHead>
              <TableHead>Motivo</TableHead>
              <TableHead className="text-right">Venda</TableHead>
              <TableHead className="text-right">Saldo</TableHead>
              <TableHead className="text-right">Atraso</TableHead>
              <TableHead className="text-right">Solicitado</TableHead>
              <TableHead>Situação</TableHead>
              <TableHead className="text-right w-44">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {!loading && itens.length === 0 ? (
              <TableRow><TableCell colSpan={11} className="text-center text-sm text-gray-500 py-6">Nenhuma solicitação.</TableCell></TableRow>
            ) : null}
            {itens.map((it) => (
              <TableRow key={it.id} className="text-xs align-top">
                <TableCell className="font-semibold">{it.id}</TableCell>
                <TableCell className="whitespace-nowrap">{dataHora(it.criado_em)}</TableCell>
                <TableCell>
                  <div className="font-semibold">{it.codcli} - {it.cliente_nome || ''}</div>
                  {it.forma_pagamento || it.prazo ? <div className="text-gray-500">{[it.forma_pagamento, it.prazo].filter(Boolean).join(' · ')}</div> : null}
                  {it.draft_id ? <div className="text-gray-500">Orçamento {it.draft_id}</div> : null}
                  {it.obs ? <div className="text-gray-700 dark:text-gray-300 italic mt-0.5">“{it.obs}”</div> : null}
                </TableCell>
                <TableCell>
                  <div>{it.codvend ? `${it.codvend} - ${it.vendedor_nome || ''}` : '-'}</div>
                  <div className="text-gray-500">{it.usuario || ''}</div>
                </TableCell>
                <TableCell>{MOTIVO[it.motivo] || it.motivo}</TableCell>
                <TableCell className="text-right whitespace-nowrap">{brl(it.valor_venda)}</TableCell>
                <TableCell className={`text-right whitespace-nowrap ${Number(it.saldo_hoje || 0) < it.valor_venda ? 'text-red-600 font-semibold' : ''}`} title="Saldo de hoje (limite − débito)">{brl(it.saldo_hoje)}</TableCell>
                <TableCell className={`text-right ${Number(it.atraso_hoje || 0) > 0 ? 'text-red-600 font-semibold' : ''}`} title="Maior atraso de hoje">{it.atraso_hoje ?? 0} d</TableCell>
                <TableCell className="text-right whitespace-nowrap font-semibold">{brl(it.valor_solicitado)}</TableCell>
                <TableCell>
                  <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${COR_SITUACAO[it.situacao] || ''}`}>{it.situacao}</span>
                  {it.situacao === 'APROVADA' || it.situacao === 'UTILIZADA' ? (
                    <div className="text-gray-500 mt-0.5">R$ {brl(it.valor_aprovado)} até {dataBR(it.validade)}</div>
                  ) : null}
                  {it.codvenda ? <div className="text-gray-500">Venda {it.codvenda}</div> : null}
                  {it.resposta ? <div className="text-gray-600 dark:text-gray-400 mt-0.5">{it.resposta}</div> : null}
                  {it.analisado_por ? <div className="text-gray-400">{it.analisado_por} · {dataHora(it.analisado_em)}</div> : null}
                </TableCell>
                <TableCell className="text-right">
                  <Button size="sm" className={`h-7 ${it.situacao === 'PENDENTE' ? 'bg-[#347AB6] hover:bg-[#2b6699] text-white' : ''}`}
                    variant={it.situacao === 'PENDENTE' ? 'default' : 'outline'} onClick={() => abrir(it, 'aprovar')}>
                    <Search size={13} className="mr-1" /> {it.situacao === 'PENDENTE' ? 'Analisar' : 'Ver análise'}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!analise} onOpenChange={(o) => { if (!o && !enviando) setAnalise(null); }}>
        <DialogContent className="max-w-6xl max-h-[94vh] overflow-y-auto" onInteractOutside={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>Análise de crédito — solicitação nº {s?.id}</DialogTitle>
            <DialogDescription>
              {s ? `${s.codcli} - ${s.cliente_nome || ''} · venda R$ ${brl(s.valor_venda)}${s.forma_pagamento ? ` · ${s.forma_pagamento}` : ''}${s.prazo ? ` ${s.prazo}` : ''} · pedido por ${s.usuario || '-'}${s.vendedor_nome ? ` (vendedor ${s.codvend} - ${s.vendedor_nome})` : ''} em ${dataHora(s.criado_em)}` : ''}
            </DialogDescription>
          </DialogHeader>
          {s?.obs ? <div className="text-xs italic text-gray-700 dark:text-gray-300">Vendedor: “{s.obs}”</div> : null}

          <AnaliseCreditoPainel dados={dadosAnalise} carregando={carregandoAnalise} erro={erroAnalise} valorVenda={Number(s?.valor_venda || 0)} />

          {s && s.situacao !== 'PENDENTE' ? (
            <div className="text-xs p-2 rounded-md bg-gray-50 dark:bg-zinc-900 border">
              Solicitação <b>{s.situacao.toLowerCase()}</b>
              {s.valor_aprovado !== null ? ` — R$ ${brl(s.valor_aprovado)} até ${dataBR(s.validade)}` : ''}
              {s.analisado_por ? ` por ${s.analisado_por} em ${dataHora(s.analisado_em)}` : ''}
              {s.resposta ? `: ${s.resposta}` : ''}
            </div>
          ) : null}

          {s && s.situacao === 'PENDENTE' ? (
            <div className="border-t border-gray-200 dark:border-zinc-700 pt-3 flex flex-col gap-3">
              <div className="text-sm font-semibold">Decisão</div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {(['TOTAL', 'DIFERENCA'] as const).map((m) => (
                  <label key={m} className={`flex items-start gap-2 p-2 rounded-md border cursor-pointer text-xs ${modo === m ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20' : 'border-gray-200 dark:border-zinc-700'}`}>
                    <input type="radio" name="modoAprovar" checked={modo === m} disabled={enviando}
                      onChange={() => { setModo(m); setValorCent(valorDoModo(s, m)); setErroForm(''); }} className="mt-0.5" />
                    <span>
                      <span className="font-semibold">
                        {m === 'TOTAL' ? `Valor total da venda — R$ ${brl(s.valor_venda)}` : `Só o que falta — R$ ${brl(faltaAtual)}`}
                      </span>
                      <span className="block text-gray-500">
                        {m === 'TOTAL'
                          ? 'Como hoje: o crédito sozinho cobre a venda (libera mesmo com atraso) e não usa o saldo normal.'
                          : `Soma com o saldo normal e libera o atraso; a venda consome só a parte acima do saldo.${faltaAtual === 0 ? ' Com 0, só libera o atraso.' : ''}`}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-start">
                <div>
                  <Label className="text-xs">Valor aprovado (R$)</Label>
                  <Input
                    value={centParaBRL(valorCent)}
                    onChange={(e) => { setValorCent(digitosParaCent(e.target.value)); setErroForm(''); }}
                    className="h-9 font-semibold"
                    disabled={enviando}
                  />
                </div>
                <div>
                  <Label className="text-xs">Válido até (fim do dia)</Label>
                  <Input type="date" value={validade} min={isoMaisDias(0)} max={isoMaisDias(90)}
                    onChange={(e) => { setValidade(e.target.value); setErroForm(''); }} className="h-9" disabled={enviando} />
                </div>
                <div className="md:col-span-2">
                  <Label className="text-xs">Resposta ao vendedor (obrigatória para recusar)</Label>
                  <textarea
                    value={resposta}
                    onChange={(e) => { setResposta(e.target.value.slice(0, 500)); setErroForm(''); }}
                    rows={2}
                    disabled={enviando}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-zinc-600 rounded-md bg-white dark:bg-zinc-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
                  />
                </div>
              </div>
            </div>
          ) : null}

          {erroForm ? <div className="text-sm font-semibold text-red-600">{erroForm}</div> : null}

          <DialogFooter>
            <Button variant="outline" onClick={() => setAnalise(null)} disabled={enviando}>{s?.situacao === 'PENDENTE' ? 'Cancelar' : 'Fechar'}</Button>
            {s?.situacao === 'PENDENTE' ? (
              <>
                <Button variant="outline" onClick={() => confirmar('recusar')} disabled={enviando}
                  className="text-red-600 border-red-300 hover:bg-red-50">
                  {enviando && analise?.acao === 'recusar' ? <Loader2 size={14} className="animate-spin mr-1" /> : <X size={14} className="mr-1" />}
                  Recusar
                </Button>
                <Button onClick={() => confirmar('aprovar')} disabled={enviando || carregandoAnalise}
                  className="bg-green-600 hover:bg-green-700 text-white">
                  {enviando && analise?.acao === 'aprovar' ? <Loader2 size={14} className="animate-spin mr-1" /> : <Check size={14} className="mr-1" />}
                  Aprovar
                </Button>
              </>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
