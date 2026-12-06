import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Send, X } from 'lucide-react';

export interface SolicitacaoCredito {
  id: number;
  codcli: string;
  situacao: 'PENDENTE' | 'APROVADA' | 'RECUSADA' | 'UTILIZADA' | 'CANCELADA';
  valor_solicitado: number;
  valor_aprovado: number | null;
  validade: string | null;
  resposta: string | null;
  analisado_por: string | null;
  usuario: string | null;
  criado_em: string;
  draft_id: string | null;
  vigente: boolean;
  libera_atraso: boolean;
}

export type MotivoCredito = 'ATRASO' | 'SALDO' | 'ATRASO_SALDO';

interface Props {
  open: boolean;
  onClose: () => void;
  codcli: string;
  nomeCliente: string;
  totalVenda: number;
  saldoCliente: number;
  diasAtraso: number;
  limiteAtraso: number;
  motivo: MotivoCredito;
  formaPagamento: string;
  prazo: string;
  codvend: string | null;
  pendente: SolicitacaoCredito | null;
  /** Salva a venda como orçamento e devolve o número do rascunho. */
  salvarOrcamento: () => Promise<{ ok: boolean; draft_id?: string; erro?: string }>;
  onCriada: () => void;
  /** OK depois de enviar: fecha a venda e volta para a Central de Vendas. */
  onConcluido?: () => void;
}

const brl = (v: number) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const parseValor = (s: string) => Number(String(s).replace(/\./g, '').replace(',', '.'));
const fmtValor = (v: number) => (Math.round(v * 100) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const TEXTO_MOTIVO: Record<MotivoCredito, string> = {
  ATRASO: 'Atraso acima do permitido',
  SALDO: 'Sem saldo para a venda a prazo',
  ATRASO_SALDO: 'Atraso acima do permitido e sem saldo para a venda a prazo',
};

export default function ModalSolicitarCredito(p: Props) {
  const faltaSaldo = Math.max(p.totalVenda - Math.max(p.saldoCliente, 0), 0);
  const sugerido = p.motivo === 'ATRASO' ? p.totalVenda : faltaSaldo || p.totalVenda;

  const [valor, setValor] = useState('');
  const [obs, setObs] = useState('');
  const [erro, setErro] = useState('');
  const [etapa, setEtapa] = useState<'form' | 'salvando' | 'ok'>('form');
  const [msgOk, setMsgOk] = useState('');

  useEffect(() => {
    if (!p.open) return;
    setValor(fmtValor(sugerido));
    setObs('');
    setErro('');
    setEtapa('form');
    setMsgOk('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.open]);

  if (!p.open) return null;

  const enviar = async () => {
    const v = parseValor(valor);
    if (!(v > 0)) { setErro('Informe o valor do crédito.'); return; }
    setErro('');
    setEtapa('salvando');
    try {
      const orc = await p.salvarOrcamento();
      if (!orc.ok || !orc.draft_id) { setEtapa('form'); setErro(orc.erro || 'Não foi possível salvar o orçamento.'); return; }
      const resp = await fetch('/api/vendas/solicitacao-credito', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          acao: 'criar',
          codcli: p.codcli,
          draft_id: orc.draft_id,
          valor_venda: p.totalVenda,
          valor_solicitado: v,
          saldo_cliente: p.saldoCliente,
          dias_atraso: p.diasAtraso,
          motivo: p.motivo,
          forma_pagamento: p.formaPagamento || null,
          prazo: p.prazo || null,
          obs: obs.trim() || null,
          codvend: p.codvend,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) { setEtapa('form'); setErro(data?.error || 'Falha ao enviar a solicitação.'); return; }
      setMsgOk(`Orçamento nº ${orc.draft_id} salvo e solicitação nº ${data.id} enviada ao Financeiro.`
        + (data.substituidas ? '\nA solicitação pendente anterior deste cliente foi substituída.' : '')
        + '\nNa Central de Vendas ele aparece como “Aguardando crédito”. Quando o Financeiro aprovar, abra o orçamento e finalize a venda.');
      setEtapa('ok');
      p.onCriada();
    } catch (e: any) {
      setEtapa('form');
      setErro(e?.message || 'Erro ao enviar a solicitação.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/40" />
      <div className="relative z-10 w-[94%] max-w-lg rounded-xl bg-white dark:bg-zinc-800 p-5 shadow-xl border border-slate-200 dark:border-zinc-700">
        <div className="flex items-center justify-between mb-3">
          <div className="font-semibold text-gray-900 dark:text-white text-lg">Solicitar crédito ao Financeiro</div>
          {etapa !== 'salvando' ? (
            <button onClick={etapa === 'ok' ? (p.onConcluido || p.onClose) : p.onClose} className="text-gray-500 hover:text-gray-800 dark:hover:text-white" aria-label="Fechar"><X size={18} /></button>
          ) : null}
        </div>

        {etapa === 'ok' ? (
          <>
            <div className="flex items-start gap-2 p-3 rounded-md bg-green-50 dark:bg-green-900/30 border border-green-200 dark:border-green-800 mb-4">
              <CheckCircle2 size={18} className="text-green-600 shrink-0 mt-0.5" />
              <span className="text-sm text-green-800 dark:text-green-200 whitespace-pre-line">{msgOk}</span>
            </div>
            <div className="flex justify-end">
              <button onClick={p.onConcluido || p.onClose} autoFocus className="px-4 py-2 rounded-md bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700">OK</button>
            </div>
          </>
        ) : (
          <>
            <div className="text-sm text-gray-700 dark:text-gray-300 space-y-1 mb-3">
              <div><span className="font-semibold">Cliente:</span> {p.codcli} - {p.nomeCliente}</div>
              <div><span className="font-semibold">Motivo:</span> {TEXTO_MOTIVO[p.motivo]}</div>
              <div className="grid grid-cols-3 gap-2 pt-1">
                <div className="rounded-md bg-gray-50 dark:bg-zinc-900 p-2"><div className="text-[11px] text-gray-500">Venda</div><div className="font-bold">{brl(p.totalVenda)}</div></div>
                <div className="rounded-md bg-gray-50 dark:bg-zinc-900 p-2"><div className="text-[11px] text-gray-500">Saldo do cliente</div><div className={`font-bold ${p.saldoCliente < p.totalVenda ? 'text-red-600' : ''}`}>{brl(p.saldoCliente)}</div></div>
                <div className="rounded-md bg-gray-50 dark:bg-zinc-900 p-2"><div className="text-[11px] text-gray-500">Dias de atraso</div><div className={`font-bold ${p.diasAtraso > p.limiteAtraso ? 'text-red-600' : ''}`}>{p.diasAtraso} <span className="text-[11px] font-normal text-gray-500">(permitido {p.limiteAtraso})</span></div></div>
              </div>
            </div>

            {p.pendente ? (
              <div className="flex items-start gap-2 p-2 mb-3 rounded-md bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                Já existe a solicitação nº {p.pendente.id} pendente ({brl(p.pendente.valor_solicitado)}). Ao enviar esta, a anterior será substituída.
              </div>
            ) : null}

            <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">Valor do crédito solicitado (R$)</label>
            <input
              value={valor}
              onChange={(e) => { setValor(e.target.value.replace(/[^\d.,]/g, '')); setErro(''); }}
              onBlur={() => { const v = parseValor(valor); if (v > 0) setValor(fmtValor(v)); }}
              disabled={etapa === 'salvando'}
              className="w-full h-9 px-3 border border-gray-300 dark:border-zinc-600 rounded-md bg-white dark:bg-zinc-900 dark:text-white text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-400"
            />
            <div className="text-[11px] text-gray-500 mt-1 mb-3">
              {p.motivo === 'ATRASO'
                ? 'O saldo cobre a venda; o pedido é para liberar o atraso nesta venda.'
                : `Falta ${brl(faltaSaldo)} de saldo para esta venda a prazo.`}
            </div>

            <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">Observação para o Financeiro</label>
            <textarea
              value={obs}
              onChange={(e) => setObs(e.target.value.slice(0, 500))}
              disabled={etapa === 'salvando'}
              rows={3}
              placeholder="Ex.: cliente vai quitar o título vencido na sexta"
              className="w-full px-3 py-2 border border-gray-300 dark:border-zinc-600 rounded-md bg-white dark:bg-zinc-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
            />

            {erro ? <div className="mt-2 text-sm font-semibold text-red-600">{erro}</div> : null}

            <div className="text-[11px] text-gray-500 mt-2">A venda fica salva como orçamento até o Financeiro responder.</div>

            <div className="flex justify-end gap-2 mt-4">
              <button onClick={p.onClose} disabled={etapa === 'salvando'}
                className="px-4 py-2 rounded-md bg-gray-200 dark:bg-zinc-700 text-gray-800 dark:text-gray-200 text-sm font-semibold hover:bg-gray-300 disabled:opacity-50">
                Cancelar
              </button>
              <button onClick={enviar} disabled={etapa === 'salvando'}
                className="px-4 py-2 rounded-md bg-red-600 text-white text-sm font-semibold hover:bg-red-700 disabled:opacity-60 inline-flex items-center gap-2">
                {etapa === 'salvando' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                Salvar orçamento e solicitar
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
