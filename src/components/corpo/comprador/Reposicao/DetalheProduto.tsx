// Detalhe de um produto na Reposição de Estoque: vendas e previsão, pedidos em aberto,
// como a sugestão foi calculada e o botão Recalcular (só este produto, com os dados de agora).
import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, RefreshCw, ShoppingCart } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  api, data, dataHora, impedimento, inteiro, moeda, primario, rotuloMes, secundario, SeloSituacao, type Linha,
} from './comum';

type Detalhe = {
  produto: Linha & {
    d30: number; d60: number; d90: number; d120: number; d150: number; d180: number; demanda_prazo: number;
    comprador_nome: string | null; codcomprador: string | null;
  };
  pedidos: {
    tipo: 'OC' | 'REQ'; doc: string | null; req_id: string; credor: string; fornecedor: string | null;
    data: string; prevista: string | null; pedida: number; entregue: number; saldo: number; status: string;
  }[];
  equivalentes?: {
    codprod: string; ref: string | null; descr: string | null; marca: string | null; estoque: number; pendente: number;
    media3: number; media12: number; cobertura: string | null; preco: string | null; situacao: string | null; inf: string;
  }[];
};

export default function DetalheProduto({
  codprod,
  parametros,
  podeGerar,
  selecionado,
  onFechar,
  onSelecionar,
  onRecalculado,
}: {
  codprod: string | null;
  parametros: any;
  podeGerar: boolean;
  selecionado: boolean;
  onFechar: () => void;
  onSelecionar: (l: Linha) => void;
  onRecalculado: () => void;
}) {
  const [d, setD] = useState<Detalhe | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [recalculando, setRecalculando] = useState(false);

  const carregar = useCallback(async (cod: string) => {
    setCarregando(true);
    try {
      setD(await api<Detalhe>(`/api/compras/reposicao/produto?codprod=${encodeURIComponent(cod)}`));
    } catch (e: any) {
      toast.error(e.message);
      setD(null);
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    setD(null);
    if (codprod) carregar(codprod);
  }, [codprod, carregar]);

  const recalcular = async () => {
    if (!codprod) return;
    setRecalculando(true);
    try {
      setD(await api<Detalhe>('/api/compras/reposicao/produto', { method: 'POST', body: JSON.stringify({ codprod }) }));
      toast.success('Produto recalculado com os dados de agora.');
      onRecalculado();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setRecalculando(false);
    }
  };

  const p = d?.produto;
  // gráfico: 16 meses (antigo → atual) + 6 meses de previsão (diferenças dos acumulados d30..d180)
  const grafico = p
    ? [
        ...[...p.vendas].reverse().map((q, i) => ({
          mes: rotuloMes(p.instante, p.vendas.length - 1 - i),
          qtd: q,
          tipo: i === p.vendas.length - 1 ? 'parcial' : 'venda',
        })),
        ...[p.d30, p.d60, p.d90, p.d120, p.d150, p.d180].map((v, i, a) => ({
          mes: `+${(i + 1) * 30}d`,
          qtd: Math.max(0, v - (i ? a[i - 1] : 0)),
          tipo: 'previsao',
        })),
      ]
    : [];
  const imp = p ? impedimento(p) : null;
  const geral = parametros || {};
  // param_origem: só vem quando alguma exceção atingiu o produto (migration 151); senão tudo é do geral
  const po: Record<string, { v: number; o: string }> | null = (p as any)?.param_origem || null;
  const par: Record<string, any> = po ? { ...geral, ...Object.fromEntries(Object.entries(po).map(([k, x]) => [k, x.v])) } : geral;
  const nomeOrigem = (o: string) =>
    o === 'GERAL' ? 'geral' : o.replace(/^PRODUTO /, 'produto ').replace(/^FORNECEDOR /, 'fornecedor ').replace(/^GRUPO /, 'grupo ');

  return (
    <Dialog open={!!codprod} onOpenChange={(o) => !o && onFechar()}>
      <DialogContent className="max-h-[92vh] max-w-5xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            {p ? (
              <>
                <span>{p.codprod}</span>
                <span className="font-normal">{p.descr}</span>
                <SeloSituacao situacao={p.situacao} />
              </>
            ) : (
              codprod
            )}
          </DialogTitle>
          <DialogDescription>
            {p
              ? `Ref. ${p.ref || '-'} · ${p.marca || '-'} · ${p.grupo || '-'} · ${p.segmento || '-'} · comprador ${p.comprador_nome || p.codcomprador || '-'} · calculado em ${dataHora(p.instante)}`
              : 'Carregando…'}
          </DialogDescription>
        </DialogHeader>

        {carregando && !p && (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        )}

        {p && (
          <div className="space-y-4 text-sm">
            <div className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200">
              {p.mensagem}
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              {[
                ['Estoque', inteiro(p.estoque)],
                ['Em pedido', inteiro(p.pendente)],
                ['Chega em 30 dias', inteiro(p.chegando30)],
                ['Posição (estoque + pedido)', inteiro(p.posicao)],
                ['Necessidade', inteiro(p.necessidade)],
                ['Compra sugerida', `${inteiro(p.compra)}${p.multiplo > 1 ? ` (múltiplo ${p.multiplo} → ${inteiro(p.sugerido)})` : ''}`],
                ['Prazo de reposição', `${p.prazo} dias (${p.internacional ? 'importado' : 'nacional'})`],
                ['Estoque dura', `${inteiro(p.cobertura)} dias`],
                ['Comprar em', p.compra > 0 ? `${p.espera} dias` : '-'],
                ['Média 3 meses', inteiro(p.media3)],
                ['Preço médio de venda', moeda(p.preco)],
                ['Custo de compra', moeda(p.custo)],
              ].map(([k, v]) => (
                <div key={k} className="rounded-md border border-gray-200 px-2 py-1.5 dark:border-zinc-700">
                  <div className="text-[11px] text-gray-500 dark:text-gray-400">{k}</div>
                  <div className="font-semibold tabular-nums">{v}</div>
                </div>
              ))}
            </div>

            <div>
              <div className="mb-1 text-xs font-medium text-gray-600 dark:text-gray-300">
                Vendas dos últimos 16 meses (cinza: mês corrente, parcial) e previsão dos próximos 180 dias (laranja)
              </div>
              <div className="h-56 w-full">
                <ResponsiveContainer>
                  <BarChart data={grafico} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" opacity={0.4} />
                    <XAxis dataKey="mes" tick={{ fontSize: 10 }} interval={0} angle={-35} textAnchor="end" height={40} />
                    <YAxis tick={{ fontSize: 10 }} width={48} tickFormatter={(v) => inteiro(v)} />
                    <Tooltip
                      formatter={(v: any, _n: any, it: any) => [
                        `${inteiro(v)} un`,
                        it?.payload?.tipo === 'previsao' ? 'Previsão' : it?.payload?.tipo === 'parcial' ? 'Venda (parcial)' : 'Venda',
                      ]}
                    />
                    <Bar dataKey="qtd" radius={[2, 2, 0, 0]}>
                      {grafico.map((g, i) => (
                        <Cell key={i} fill={g.tipo === 'previsao' ? '#f97316' : g.tipo === 'parcial' ? '#9ca3af' : '#3b82f6'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div>
              <div className="mb-1 text-xs font-medium text-gray-600 dark:text-gray-300">Como a sugestão foi calculada</div>
              <ol className="list-decimal space-y-1 pl-5 text-gray-700 dark:text-gray-300">
                <li>
                  Vendas faturadas por mês nos últimos 16 meses. Médias: 3 meses {inteiro(p.media3)} un, 12 meses{' '}
                  {inteiro(p.media12)} un. Preço médio de venda {moeda(p.preco)}.
                </li>
                <li>
                  Previsão pelo método <b>{p.metodo === 'SAZONAL' ? 'sazonal' : 'recente'}</b>:{' '}
                  {p.metodo === 'SAZONAL'
                    ? `repete o mesmo período do ano passado, corrigido pela variação dos últimos meses (${(p.variacao * 100).toFixed(0)}%, limitada a ±30%).`
                    : 'ritmo dos últimos 12 meses (sem base no ano passado, ou variação acima de +100% / abaixo de −50%).'}{' '}
                  Próximos 30 dias: {inteiro(p.d30)} un; 90 dias: {inteiro(p.d90)} un; 180 dias: {inteiro(p.d180)} un.
                </li>
                <li>
                  Prazo de reposição: {p.prazo} dias ({p.internacional ? 'importado' : 'nacional'}). O estoque de{' '}
                  {inteiro(p.estoque)} un dura {inteiro(p.cobertura)} dias; comprar em{' '}
                  {Math.max(0, Math.round(p.cobertura - p.prazo))} dias (estoque que dura − prazo).
                </li>
                <li>
                  Consumo do ciclo após a chegada: {inteiro(p.consumo_ciclo)} un. Compra = consumo − em pedido (
                  {inteiro(p.pendente)}) = <b>{inteiro(p.compra)} un</b>.
                </li>
                <li>
                  Posição {inteiro(p.posicao)} (estoque + pedido) contra necessidade {inteiro(p.necessidade)}{' '}
                  {p.estoque > p.demanda_prazo ? `(demanda do prazo, ${inteiro(p.demanda_prazo)} un)` : '(estoque + consumo do ciclo)'}:
                  acima de {par.pct_sobra ?? 120}% é sobra, abaixo de {par.pct_falta ?? 80}% é falta (quando a diferença vale mais
                  de {moeda(par.valor_minimo ?? 400)}); comprar em até {par.dias_iminente ?? 3} dias é iminente, até{' '}
                  {par.dias_breve ?? 10} dias é comprar em breve.
                </li>
                <li>
                  Parâmetros usados:{' '}
                  {po ? (
                    <>
                      {[
                        ['prazo', 'prazo', ' dias'],
                        ['pct_sobra', 'sobra', '%'],
                        ['pct_falta', 'falta', '%'],
                        ['valor_minimo', 'valor mínimo', ''],
                        ['dias_iminente', 'iminente', ' dias'],
                        ['dias_breve', 'em breve', ' dias'],
                      ].map(([k, nome, un], i) => (
                        <span key={k}>
                          {i ? ' · ' : ''}
                          {nome} {k === 'valor_minimo' ? moeda(po[k]?.v) : `${inteiro(po[k]?.v)}${un}`}{' '}
                          <span className={po[k]?.o === 'GERAL' ? 'text-gray-500' : 'font-semibold text-blue-700 dark:text-blue-300'}>
                            ({nomeOrigem(po[k]?.o || 'GERAL')})
                          </span>
                        </span>
                      ))}
                      .
                    </>
                  ) : (
                    'todos do geral (nenhuma exceção atinge este produto ou a chave "usar exceções" está desligada).'
                  )}
                </li>
              </ol>
            </div>

            <div>
              <div className="mb-1 text-xs font-medium text-gray-600 dark:text-gray-300">Pedidos em aberto</div>
              {d!.pedidos.length === 0 ? (
                <div className="text-gray-500">Nenhuma requisição ou ordem de compra em aberto.</div>
              ) : (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b text-left text-gray-500 dark:border-zinc-700">
                      <th className="py-1">Documento</th>
                      <th>Fornecedor</th>
                      <th>Data</th>
                      <th>Previsão</th>
                      <th className="text-right">Pedida</th>
                      <th className="text-right">Entregue</th>
                      <th className="text-right">Saldo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d!.pedidos.map((x, i) => (
                      <tr key={i} className="border-b dark:border-zinc-800">
                        <td className="py-1">{x.tipo === 'OC' ? `OC ${x.doc} (req. ${x.req_id})` : `REQ ${x.req_id} (${x.status})`}</td>
                        <td>{x.credor} {x.fornecedor}</td>
                        <td>{data(x.data)}</td>
                        <td>{data(x.prevista)}</td>
                        <td className="text-right tabular-nums">{inteiro(x.pedida)}</td>
                        <td className="text-right tabular-nums">{inteiro(x.entregue)}</td>
                        <td className="text-right tabular-nums">{inteiro(x.saldo)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div>
              <div className="mb-1 text-xs font-medium text-gray-600 dark:text-gray-300">
                Equivalentes (mesmo grupo de equivalência; só informa, não muda o cálculo)
              </div>
              {!d!.equivalentes?.length ? (
                <div className="text-xs text-gray-400">Produto sem equivalentes no cadastro.</div>
              ) : (
                <div className="max-h-56 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-white text-gray-500 dark:bg-zinc-900">
                      <tr className="border-b dark:border-zinc-700">
                        <th className="py-1 text-left">Referência</th>
                        <th className="text-left">Marca</th>
                        <th className="text-right">Estoque</th>
                        <th className="text-right">Em pedido</th>
                        <th className="text-right">Média 3m</th>
                        <th className="text-right">Média 12m</th>
                        <th className="text-right">Cobertura</th>
                        <th className="text-right">Preço venda</th>
                        <th className="pl-2 text-left">Situação</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(() => {
                        const lista = d!.equivalentes!;
                        const maior = Math.max(Number(p.media3) || 0, ...lista.map((x) => x.media3));
                        return lista.map((x) => {
                          const parado = x.estoque > 0 && x.media3 === 0;
                          const campeao = maior > 0 && x.media3 === maior;
                          return (
                            <tr key={x.codprod} className={`border-b dark:border-zinc-800 ${parado ? 'bg-amber-50 dark:bg-amber-950/30' : ''}`}>
                              <td className="py-1" title={`${x.codprod} ${x.descr || ''}`}>
                                {x.ref || x.codprod}
                                {campeao && <span className="ml-1 rounded bg-blue-100 px-1 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200">mais vende</span>}
                                {parado && <span className="ml-1 rounded bg-amber-100 px-1 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">parado</span>}
                                {x.inf === 'D' && <span className="ml-1 text-gray-400">(desativado)</span>}
                              </td>
                              <td>{x.marca}</td>
                              <td className="text-right tabular-nums">{inteiro(x.estoque)}</td>
                              <td className="text-right tabular-nums">{x.pendente ? inteiro(x.pendente) : '-'}</td>
                              <td className="text-right tabular-nums">{inteiro(x.media3)}</td>
                              <td className="text-right tabular-nums">{inteiro(x.media12)}</td>
                              <td className="text-right tabular-nums">
                                {x.cobertura == null ? '-' : Number(x.cobertura) >= 30000 ? '30.000+' : inteiro(Math.floor(Number(x.cobertura)))}
                              </td>
                              <td className="text-right tabular-nums">{x.preco == null ? '-' : moeda(x.preco)}</td>
                              <td className="pl-2">{x.situacao ? <SeloSituacao situacao={x.situacao} /> : '-'}</td>
                            </tr>
                          );
                        });
                      })()}
                    </tbody>
                  </table>
                  <div className="mt-1 text-[11px] text-gray-500">
                    Este produto: estoque {inteiro(p.estoque)}, média 3m {inteiro(p.media3)}, preço {moeda(p.preco)}.
                  </div>
                </div>
              )}
            </div>

            <div className="text-xs text-gray-500">
              Fornecedor sugerido:{' '}
              {p.fornecedor ? `${p.fornecedor} ${p.fornecedor_nome || ''} (última ${p.fornecedor_origem})` : 'nenhum (sem entrada nem requisição)'}
            </div>

            <div className="flex flex-wrap justify-end gap-2 border-t pt-3 dark:border-zinc-700">
              <button className={secundario} onClick={recalcular} disabled={recalculando}>
                {recalculando ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Recalcular agora
              </button>
              {podeGerar && (
                <button
                  className={primario}
                  disabled={!!imp || selecionado}
                  title={imp || (selecionado ? 'Já marcado para requisição' : '')}
                  onClick={() => {
                    onSelecionar(p);
                    onFechar();
                  }}
                >
                  <ShoppingCart className="h-4 w-4" /> {selecionado ? 'Já marcado' : 'Marcar para requisição'}
                </button>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
