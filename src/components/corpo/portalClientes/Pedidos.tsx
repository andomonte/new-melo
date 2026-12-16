/**
 * Portal Clientes › Pedidos do Portal. Cada pedido do portal já é uma venda normal: aqui a Melo
 * acompanha, reimprime o pré-pedido e pede crédito. Regras em src/lib/portal/interno.ts.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { RefreshCw } from 'lucide-react';
import { mostrarAlerta } from '@/components/common/AlertaCentralGlobal';
import { useConfirmarSalvar } from '@/hooks/useConfirmarSalvar';
import { BOTAO, BOTAO_CLARO, brl, CARTAO, chamar, Erro, MUDO, Tag, type Cor } from './comum';

interface Pedido {
  id: number;
  numero: string;
  codvenda: string | null;
  codcli: string;
  cliente: string;
  data: string;
  total: number;
  pagamento: string | null;
  observacao: string | null;
  mensagem: string | null;
  motivoBloqueio: string | null;
  cancelar: boolean;
  vendedor: string | null;
  codvend: string | null;
  impresso: boolean;
  etapa: number | null; // null = não virou venda, -1 cancelada, 0 bloqueada, 1 liberada, 2 separação, 3+ faturada
  situacao: string;
  itens: { codprod: string; nome: string; qtd: number; preco: number }[];
}

const API = '/api/portal-interno/pedidos';
const CORES: Cor[] = ['vermelho', 'azul', 'ambar', 'verde'];
const corDe = (p: Pedido): Cor => (p.etapa === null || p.etapa < 0 ? 'cinza' : CORES[Math.min(p.etapa, 3)]);

function Passos({ p }: { p: Pedido }) {
  const e = p.etapa ?? -1;
  const impresso = p.impresso || e > 1;
  const passos = [
    { nome: 'Venda criada pelo portal', feito: !!p.codvenda, texto: p.codvenda ? `Venda ${p.codvenda}` : p.mensagem || '' },
    { nome: e === 0 ? 'Bloqueada por atraso' : 'Liberada', feito: e > 0, texto: e === 0 ? 'Aguardando o Financeiro' : '' },
    { nome: 'Pré-pedido na fila de impressão', feito: e > 0 && impresso, texto: e <= 0 ? '' : impresso ? 'Impresso' : 'Aguardando impressão' },
    { nome: 'Separação', feito: e >= 2, texto: e === 2 ? 'Em andamento' : '' },
    { nome: 'Faturamento', feito: e >= 3, texto: e >= 3 ? p.situacao : '' },
  ];
  return (
    <ol className="space-y-3">
      {passos.map((x, i) => (
        <li key={x.nome} className="flex gap-3 text-sm">
          <span
            className={`flex h-6 w-6 flex-none items-center justify-center rounded-full text-xs font-bold ${
              x.feito ? 'bg-[#2f4972] text-white' : 'bg-gray-200 text-gray-600 dark:bg-zinc-700 dark:text-gray-300'
            }`}
          >
            {x.feito ? '✓' : i + 1}
          </span>
          <span>
            <b className={x.feito ? '' : 'font-medium'}>{x.nome}</b>
            {x.texto && <span className={`block text-xs ${MUDO}`}>{x.texto}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

export default function PedidosDoPortal() {
  const router = useRouter();
  const [lista, setLista] = useState<Pedido[] | null>(null);
  const [erro, setErro] = useState('');
  const [id, setId] = useState<number | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const { pedirConfirmacao, ConfirmacaoSalvarModal } = useConfirmarSalvar();

  const carregar = useCallback(async () => {
    try {
      setLista((await chamar<{ pedidos: Pedido[] }>(API)).pedidos);
      setErro('');
    } catch (e: any) {
      setErro(e.message);
    }
  }, []);
  useEffect(() => {
    carregar();
  }, [carregar]);

  const p = lista?.find((x) => x.id === id) ?? lista?.[0] ?? null;

  const fazer = async (acao: () => Promise<unknown>, ok: string) => {
    setOcupado(true);
    try {
      await acao();
      mostrarAlerta({ titulo: 'Pronto', mensagem: ok });
      await carregar();
    } catch (e: any) {
      mostrarAlerta({ tipo: 'danger', titulo: 'Não foi possível', mensagem: e.message });
    }
    setOcupado(false);
  };

  const pedirCredito = (x: Pedido) =>
    pedirConfirmacao(
      () =>
        fazer(
          () =>
            chamar('/api/vendas/solicitacao-credito', 'POST', {
              acao: 'criar',
              codcli: x.codcli,
              valor_venda: x.total,
              valor_solicitado: x.total,
              motivo: 'ATRASO',
              forma_pagamento: x.pagamento,
              obs: `Pedido do portal ${x.numero}, venda ${x.codvenda}`,
              codvend: x.codvend,
            }),
          'A solicitação foi enviada ao Financeiro.',
        ),
      { title: 'Solicitar crédito', message: `Pedir ao Financeiro a liberação de ${brl(x.total)} para ${x.cliente}?`, confirmText: 'Solicitar' },
    );

  const reimprimir = (x: Pedido) =>
    pedirConfirmacao(() => fazer(() => chamar(API, 'POST', { id: x.id }), 'O pré-pedido voltou para a fila de impressão.'), {
      title: 'Reimprimir pré-pedido',
      message: `Imprimir de novo o pré-pedido da venda ${x.codvenda}?`,
      confirmText: 'Reimprimir',
    });

  return (
    <div className="h-full overflow-y-auto bg-[#f6f8fa] p-4 text-gray-900 dark:bg-zinc-900 dark:text-gray-100 md:p-6">
      {ConfirmacaoSalvarModal}
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h1 className="text-2xl font-extrabold tracking-tight text-[#2f4972] dark:text-blue-300">Pedidos do Portal</h1>
          <p className={`text-sm ${MUDO}`}>
            Cada pedido do portal já é uma venda: usa o preço e o crédito do cadastro, reserva o estoque e vai para o vendedor do cliente.
          </p>
        </div>
        <button type="button" className={BOTAO_CLARO} onClick={carregar}>
          <RefreshCw size={15} className="mr-2" /> Atualizar
        </button>
      </div>
      {erro && <Erro>{erro}</Erro>}
      {!lista && !erro && <p className={`p-8 text-center ${MUDO}`}>Carregando…</p>}
      {lista?.length === 0 && (
        <p className={`${CARTAO} p-10 text-center text-sm ${MUDO}`}>Nenhum pedido pelo portal ainda. Convide clientes em Acessos e Convites.</p>
      )}
      {!!lista?.length && (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(340px,1fr)]">
          <section className={`${CARTAO} overflow-x-auto`}>
            <table className="w-full min-w-[620px] text-sm">
              <thead>
                <tr className={`bg-gray-50 text-left text-xs dark:bg-zinc-900 ${MUDO}`}>
                  <th className="px-4 py-3">Pedido / venda</th>
                  <th className="px-4 py-3">Cliente</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3">Situação</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((x) => (
                  <tr
                    key={x.id}
                    onClick={() => setId(x.id)}
                    className={`cursor-pointer border-t border-gray-100 dark:border-zinc-700 ${
                      x.id === p?.id ? 'bg-[#e9eef6] dark:bg-blue-950' : 'hover:bg-gray-50 dark:hover:bg-zinc-700/40'
                    }`}
                  >
                    <td className="px-4 py-3">
                      <button type="button" className="font-bold hover:underline" aria-current={x.id === p?.id}>{x.numero}</button>
                      <span className={`block text-xs ${MUDO}`}>{x.codvenda ? `Venda ${x.codvenda}` : 'Sem venda'} · {x.data}</span>
                    </td>
                    <td className="px-4 py-3">
                      {x.cliente}
                      <span className={`block text-xs ${MUDO}`}>{x.codcli}{x.vendedor ? ` · ${x.vendedor}` : ''}</span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{brl(x.total)}</td>
                    <td className="px-4 py-3">
                      <Tag cor={corDe(x)}>{x.situacao}</Tag>
                      {x.cancelar && x.etapa !== -1 && <span className="mt-1 block"><Tag cor="ambar">Pediu cancelamento</Tag></span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          {p && (
            <section className={`${CARTAO} space-y-4 p-5`}>
              <div>
                <h2 className="text-lg font-bold">{p.numero}{p.codvenda ? ` · venda ${p.codvenda}` : ''}</h2>
                <p className={`text-sm ${MUDO}`}>{[p.cliente, brl(p.total), p.pagamento].filter(Boolean).join(' · ')}</p>
              </div>
              {p.cancelar && p.etapa !== -1 && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
                  O cliente pediu o cancelamento. Combine com ele e, se for o caso, cancele pela Central de Vendas.
                </div>
              )}
              {p.etapa === 0 && (
                <Erro>
                  <b>Venda bloqueada.</b> {p.motivoBloqueio || 'O cliente tem título vencido.'} Solicite o crédito ao Financeiro e libere a venda na Central de Vendas.
                </Erro>
              )}
              <Passos p={p} />
              {p.observacao && <p className="rounded-lg bg-gray-50 p-3 text-sm dark:bg-zinc-900"><b>Observação do cliente:</b> {p.observacao}</p>}
              <ul className="divide-y divide-gray-100 text-sm dark:divide-zinc-700">
                {p.itens.map((i) => (
                  <li key={i.codprod} className="flex justify-between gap-3 py-2">
                    <span>{i.qtd} × {i.nome} <span className={`text-xs ${MUDO}`}>({i.codprod})</span></span>
                    <span className="whitespace-nowrap tabular-nums">{brl(i.qtd * i.preco)}</span>
                  </li>
                ))}
              </ul>
              {p.codvenda && (
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={BOTAO} onClick={() => router.push(`/vendas/centralVendasV2?venda=${p.codvenda}`)}>Abrir a venda</button>
                  {p.etapa === 0 && (
                    <button type="button" className={BOTAO_CLARO} disabled={ocupado} onClick={() => pedirCredito(p)}>Solicitar crédito ao Financeiro</button>
                  )}
                  {p.etapa !== null && p.etapa > 0 && p.etapa < 3 && (
                    <button type="button" className={BOTAO_CLARO} disabled={ocupado} onClick={() => reimprimir(p)}>Reimprimir pré-pedido</button>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
