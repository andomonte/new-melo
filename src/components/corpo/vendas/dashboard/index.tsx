// Dashboard de Vendas.
// Os dados vêm de /api/vendas/dashboard/resumo, que decide o escopo no servidor:
//  - sem a função VTDV (ou DBV): só os números do vendedor ligado ao login;
//  - com VTDV/DBV: todos os vendedores, com escolha do vendedor e ranking de vendedores;
//  - VCOM: comissão; VMRG: margem bruta; VMET: cadastro de metas (decisões da diretoria).
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { AlertCircle, RefreshCw, Target } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { DefaultButton, AuxButton } from '@/components/common/Buttons';
import SelectInput from '@/components/common/SelectPadrao';
import api from '@/components/services/api';
import type { DateRange } from '@/data/vendas/dashboard';
import { VendasChart } from './Charts/VendasChart';
import { ChartBarDefault } from './Charts/ChartBarDefault';
import { ModalMetas } from './ModalMetas';
import { BotaoExportarPdf } from '@/components/common/dashboard/ExportarPdf';

const dateRangeOptions = [
  { value: 'hoje', label: 'Hoje' },
  { value: 'ultima_semana', label: 'Últimos 7 dias' },
  { value: 'ultimos_30_dias', label: 'Últimos 30 dias' },
  { value: 'ultimo_trimestre', label: 'Últimos 3 meses' },
  { value: 'ultimo_ano', label: 'Últimos 12 meses' },
  { value: 'todo_periodo', label: 'Todo o período' },
];

type Totais = { valor: number; vendas: number; clientes: number; ticket: number };
type QtdValor = { qtd: number; valor: number };
type MetaMes = {
  meta: number;
  realizado: number;
  pct: number | null;
  porVendedor: { codvend: string; nome: string; meta: number; realizado: number; pct: number | null }[];
};

interface Resumo {
  escopo: {
    codvend: string | null;
    nome: string | null;
    verTodos: boolean;
    verComissao: boolean;
    verMargem: boolean;
    podeMetas: boolean;
    semVendedor: boolean;
    vendedores: { codvend: string; nome: string }[];
  };
  periodo?: { range: string; ini: string; fim: string };
  cards: {
    hoje: number;
    mes: number;
    mesAnterior: number;
    ano: number;
    periodo: Totais;
    anterior: Totais | null;
    dataReferencia: string;
  } | null;
  serie: { label: string; totalVendas: number; totalVendasAnterior?: number }[];
  topProdutos: { codprod: string; productName: string; ref?: string; quantitySold: number; totalRevenue: number }[];
  topClientes: { codcli: string; nomeCliente: string; totalVendas: number; totalPedidos: number }[];
  comissao: {
    porMes: { month: string; comissao: number; base: number }[];
    mesAtual: number;
    mesAnterior: number;
    ranking: { codvend: string; nome: string; comissao: number; base: number }[];
    rankingMes: string;
    observacao: string;
  } | null;
  margem?: {
    periodo: { venda: number; custo: number; pct: number | null };
    anterior: { venda: number; custo: number; pct: number | null } | null;
    cobertura: number;
  } | null;
  rankingVendedores?: { codvend: string; nome: string; valor: number; vendas: number; clientes: number; margem: number | null }[];
  porMarca?: { nome: string; valor: number; margem: number | null }[];
  porGrupo?: { nome: string; valor: number; margem: number | null }[];
  pedidos?: {
    faturada: QtdValor;
    aberta: QtdValor;
    bloqueada: QtdValor;
    cancelada: QtdValor;
    naoFaturadas90: {
      total: number;
      valor: number;
      maisAntigas: { codvenda: string; cliente: string; dia: string; situacao: string; valor: number }[];
    };
  };
  semCompra?: {
    dias: number;
    total: number;
    valor12m: number;
    clientes: { codcli: string; nome: string; valor12m: number; vendas12m: number; ultima: string; diasSemComprar: number }[];
  };
  positivacao?: { base: 'carteira' | 'ativos'; total: number; mes: number; anterior: number };
  metas?: {
    mes: string;
    atual: MetaMes & { diasMes: number; diasDecorridos: number; projecao: number };
    anterior: MetaMes;
  };
}

import {
  brl,
  num,
  pct,
  dataBR,
  nomeMes,
  Tendencia,
  CardValor,
  Barra,
  Painel,
  ListaRanking,
} from '@/components/common/dashboard/partes';

const SITUACAO: Record<string, string> = {
  aberta: 'não faturada',
  bloqueada: 'bloqueada',
  faturada: 'faturada',
  cancelada: 'cancelada',
};

const VendasDashboard = () => {
  const [range, setRange] = useState<DateRange>('ultimos_30_dias');
  const [vendedor, setVendedor] = useState<string>('todos');
  const [dados, setDados] = useState<Resumo | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [metasAberto, setMetasAberto] = useState(false);
  const areaRef = useRef<HTMLDivElement>(null);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const r = await api.get<Resumo>('/api/vendas/dashboard/resumo', {
        params: { range, codvend: vendedor },
      });
      setDados(r.data);
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Ocorreu um erro ao carregar os dados.');
      console.error('Erro ao carregar dados do dashboard:', err);
    } finally {
      setIsLoading(false);
    }
  }, [range, vendedor]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const escopo = dados?.escopo;
  const cards = dados?.cards;
  const anterior = cards?.anterior;
  const carregando = isLoading && !dados;
  const textoPeriodo = dateRangeOptions.find((o) => o.value === range)?.label ?? '';
  const periodoMin = textoPeriodo.toLowerCase();
  const quem = escopo
    ? escopo.codvend
      ? `${escopo.nome ?? escopo.codvend} (${escopo.codvend})`
      : 'Todos os vendedores'
    : '';
  const subtitulo = [
    quem,
    cards?.dataReferencia ? `dados até ${dataBR(cards.dataReferencia)}` : '',
    dados?.periodo && range !== 'todo_periodo'
      ? `período ${dataBR(dados.periodo.ini)} a ${dataBR(dados.periodo.fim)}`
      : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const verMargem = !!dados?.margem;
  const mg = (m: number | null) => (verMargem && m != null ? ` · mg ${pct(m)}` : '');

  const opcoesVendedor = [
    { value: 'todos', label: 'Todos os vendedores' },
    ...(escopo?.vendedores ?? []).map((v) => ({
      value: v.codvend,
      label: `${v.nome} (${v.codvend})`,
    })),
  ];

  const metas = dados?.metas;
  const pos = dados?.positivacao;
  const ped = dados?.pedidos;
  const sem = dados?.semCompra;
  const mostraRankingVend = !!escopo?.verTodos && !escopo?.codvend;

  // ---- painéis da grade de 3 colunas (a ordem define a posição)
  const paineis: { chave: string; el: React.ReactNode }[] = [];
  if (mostraRankingVend) {
    paineis.push({
      chave: 'vend',
      el: (
        <ListaRanking
          titulo="Vendedores"
          descricao={`por valor vendido · ${periodoMin}`}
          carregando={isLoading}
          vazio="Nenhuma venda no período"
          itens={(dados?.rankingVendedores ?? []).map((v) => ({
            chave: v.codvend ?? v.nome,
            titulo: v.nome,
            valor: v.valor,
            extra: `${num(v.vendas)} vendas · ${num(v.clientes)} cli.${mg(v.margem)}`,
          }))}
        />
      ),
    });
  }
  paineis.push(
    {
      chave: 'prod',
      el: (
        <ListaRanking
          titulo="Produtos mais vendidos"
          descricao={`por valor vendido · ${periodoMin}`}
          carregando={isLoading}
          vazio="Nenhuma venda no período"
          itens={(dados?.topProdutos ?? []).map((p) => ({
            chave: p.codprod,
            titulo: p.productName ?? p.codprod,
            sub: p.ref || undefined,
            valor: p.totalRevenue,
            extra: `${num(p.quantitySold)} un.`,
          }))}
        />
      ),
    },
    {
      chave: 'marca',
      el: (
        <ListaRanking
          titulo="Vendas por marca"
          descricao={`participação no valor vendido · ${periodoMin}`}
          carregando={isLoading}
          vazio="Nenhuma venda no período"
          itens={(dados?.porMarca ?? []).map((m) => ({
            chave: m.nome,
            titulo: m.nome,
            valor: m.valor,
            extra: `${pct((m.valor / (cards?.periodo.valor || 1)) * 100)}${mg(m.margem)}`,
          }))}
        />
      ),
    },
    {
      chave: 'grupo',
      el: (
        <ListaRanking
          titulo="Vendas por grupo de produto"
          descricao={`participação no valor vendido · ${periodoMin}`}
          carregando={isLoading}
          vazio="Nenhuma venda no período"
          itens={(dados?.porGrupo ?? []).map((g) => ({
            chave: g.nome,
            titulo: g.nome,
            valor: g.valor,
            extra: `${pct((g.valor / (cards?.periodo.valor || 1)) * 100)}${mg(g.margem)}`,
          }))}
        />
      ),
    },
  );
  if (dados?.comissao) {
    const com = dados.comissao;
    paineis.push(
      {
        chave: 'comgraf',
        el: (
          <ChartBarDefault
            data={com.porMes}
            isLoading={isLoading}
            error={error}
            titulo="Comissão por mês"
            descricao="Últimos 12 meses, sobre o faturado (mesma regra do relatório)"
            altura={250}
          />
        ),
      },
      {
        chave: 'comres',
        el: (
          <Painel titulo="Comissão" descricao={escopo?.codvend ? quem : 'todos os vendedores'}>
            <div className="flex items-end justify-between">
              <div>
                <div className="text-[11px] text-muted-foreground">Mês atual (até hoje)</div>
                <div className="text-xl font-semibold">{brl(com.mesAtual)}</div>
              </div>
              <div className="text-right">
                <div className="text-[11px] text-muted-foreground">Mês anterior</div>
                <div className="text-sm">{brl(com.mesAnterior)}</div>
              </div>
            </div>
            {com.ranking.length > 0 && (
              <div className="flex flex-col gap-1 border-t pt-2">
                <div className="text-[11px] font-medium text-muted-foreground">
                  Maiores comissões · {com.rankingMes}
                </div>
                {com.ranking.map((r, i) => (
                  <div key={r.codvend} className="flex justify-between text-xs">
                    <span className="truncate max-w-[60%]" title={r.nome}>
                      {i + 1}. {r.nome ?? r.codvend}
                    </span>
                    <span>{brl(r.comissao)}</span>
                  </div>
                ))}
              </div>
            )}
          </Painel>
        ),
      },
    );
  }

  return (
    <div className="flex flex-1 items-stretch justify-center w-full flex-col self-start bg-white dark:bg-gray-800">
      <div ref={areaRef} className="flex h-[calc(100vh-5rem)] max-w-full flex-col gap-3 overflow-y-auto p-3">
        {/* Cabeçalho */}
        <div data-sem-pdf className="flex flex-wrap justify-between items-center gap-3 border-b border-gray-200 dark:border-gray-700 pb-2">
          <div>
            <h1 className="text-lg font-bold text-[#347AB6] dark:text-gray-200">Dashboard de vendas</h1>
            {escopo && !escopo.semVendedor && (
              <p className="text-xs text-muted-foreground">{subtitulo}</p>
            )}
          </div>
          <div className="flex items-center gap-3">
            <BotaoExportarPdf
              alvo={areaRef}
              titulo="Dashboard de vendas"
              subtitulo={`${subtitulo} · ${textoPeriodo}`}
              disabled={isLoading || !dados || !!escopo?.semVendedor}
            />
            {escopo?.podeMetas && (
              <DefaultButton
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setMetasAberto(true)}
                text="Metas"
                icon={<Target className="h-4 w-4" />}
              />
            )}
            <DefaultButton
              type="button"
              variant="secondary"
              size="sm"
              onClick={loadData}
              disabled={isLoading}
              text="Atualizar"
              icon={<RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />}
            />
            {escopo?.verTodos && (
              <div className="w-64">
                <SelectInput
                  name="vendedor"
                  searchable
                  options={opcoesVendedor}
                  defaultValue={vendedor}
                  onValueChange={(v) => setVendedor(String(v || 'todos'))}
                  disabled={isLoading}
                />
              </div>
            )}
            <div className="w-48">
              <SelectInput
                name="dateRange"
                options={dateRangeOptions}
                defaultValue={range}
                onValueChange={(v) => setRange(v as DateRange)}
                disabled={isLoading}
              />
            </div>
          </div>
        </div>

        {error && !isLoading && (
          <Alert variant="destructive" className="flex-shrink-0">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              {error}{' '}
              <AuxButton
                type="button"
                variant="secondary"
                size="sm"
                onClick={loadData}
                text="Tentar novamente"
                className="ml-2 h-auto bg-transparent p-0 underline hover:bg-transparent dark:bg-transparent dark:hover:bg-transparent"
              />
            </AlertDescription>
          </Alert>
        )}

        {escopo?.semVendedor ? (
          <Alert className="flex-shrink-0">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              Seu login não está ligado a um vendedor nesta filial, por isso não há números para mostrar. Peça ao
              administrador para informar o vendedor no seu perfil de acesso.
            </AlertDescription>
          </Alert>
        ) : (
          <>
            {/* Cards */}
            <div className={`grid w-full gap-3 grid-cols-2 ${verMargem ? 'xl:grid-cols-5' : 'xl:grid-cols-4'}`}>
              <CardValor
                titulo={`Vendas – ${textoPeriodo}`}
                valor={brl(cards?.periodo.valor ?? 0)}
                detalhe={anterior ? `anterior: ${brl(anterior.valor)}` : undefined}
                carregando={carregando}
                cor="bg-blue-50 dark:bg-blue-950/20"
              >
                <Tendencia atual={cards?.periodo.valor ?? 0} anterior={anterior?.valor} />
              </CardValor>
              <CardValor
                titulo="Nº de vendas / clientes"
                valor={`${num(cards?.periodo.vendas ?? 0)} / ${num(cards?.periodo.clientes ?? 0)}`}
                detalhe={anterior ? `anterior: ${num(anterior.vendas)} / ${num(anterior.clientes)}` : undefined}
                carregando={carregando}
                cor="bg-cyan-50 dark:bg-cyan-950/20"
              >
                <Tendencia atual={cards?.periodo.vendas ?? 0} anterior={anterior?.vendas} />
              </CardValor>
              <CardValor
                titulo="Ticket médio"
                valor={brl(cards?.periodo.ticket ?? 0)}
                detalhe={anterior ? `anterior: ${brl(anterior.ticket)}` : undefined}
                carregando={carregando}
                cor="bg-blue-50 dark:bg-blue-950/20"
              >
                <Tendencia atual={cards?.periodo.ticket ?? 0} anterior={anterior?.ticket} />
              </CardValor>
              {dados?.margem && (
                <CardValor
                  titulo="Margem bruta"
                  valor={pct(dados.margem.periodo.pct)}
                  detalhe={`${brl(dados.margem.periodo.venda - dados.margem.periodo.custo)} sobre custo de compra${
                    dados.margem.cobertura < 0.95 ? ` · ${pct(dados.margem.cobertura * 100, 0)} dos itens com custo` : ''
                  }`}
                  carregando={carregando}
                  cor="bg-cyan-50 dark:bg-cyan-950/20"
                >
                  {dados.margem.anterior?.pct != null && dados.margem.periodo.pct != null && (
                    <Tendencia atual={dados.margem.periodo.pct} anterior={dados.margem.anterior.pct} pontos />
                  )}
                </CardValor>
              )}
              <CardValor
                titulo="Hoje"
                valor={brl(cards?.hoje ?? 0)}
                detalhe={`mês ${brl(cards?.mes ?? 0)} · ano ${brl(cards?.ano ?? 0)}`}
                carregando={carregando}
                cor={verMargem ? 'bg-blue-50 dark:bg-blue-950/20' : 'bg-cyan-50 dark:bg-cyan-950/20'}
              />
            </div>

            {/* Meta, positivação e situação das vendas */}
            <div className="grid w-full gap-3 grid-cols-1 xl:grid-cols-3">
              <Painel
                titulo={`Meta de ${nomeMes(metas?.mes)}`}
                descricao={
                  metas && metas.atual.meta > 0
                    ? `${metas.atual.diasDecorridos} de ${metas.atual.diasMes} dias corridos`
                    : undefined
                }
                acao={
                  escopo?.podeMetas ? (
                    <button type="button" className="text-xs text-[#347AB6] underline" onClick={() => setMetasAberto(true)}>
                      cadastrar
                    </button>
                  ) : undefined
                }
              >
                {!metas ? null : metas.atual.meta > 0 ? (
                  <>
                    <div className="flex items-end justify-between">
                      <div>
                        <div className="text-xl font-semibold">{pct(metas.atual.pct)}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {brl(metas.atual.realizado)} de {brl(metas.atual.meta)}
                        </div>
                      </div>
                      <div className="text-right text-[11px] text-muted-foreground">
                        projeção no ritmo atual
                        <div
                          className={`text-sm font-medium ${
                            metas.atual.projecao >= metas.atual.meta ? 'text-green-600' : 'text-red-600'
                          }`}
                        >
                          {brl(metas.atual.projecao)}
                        </div>
                      </div>
                    </div>
                    <Barra valor={metas.atual.pct ?? 0} />
                    {metas.atual.realizado < metas.atual.meta && (
                      <div className="text-[11px] text-muted-foreground">
                        Faltam {brl(metas.atual.meta - metas.atual.realizado)}
                        {metas.atual.diasMes > metas.atual.diasDecorridos &&
                          ` · ${brl(
                            (metas.atual.meta - metas.atual.realizado) /
                              (metas.atual.diasMes - metas.atual.diasDecorridos + 1),
                          )} por dia até o fim do mês`}
                      </div>
                    )}
                    {!escopo?.codvend && metas.atual.porVendedor.length > 1 && (
                      <div className="flex flex-col gap-1 border-t pt-2">
                        {metas.atual.porVendedor.map((v) => (
                          <div key={v.codvend} className="flex items-center gap-2 text-[11px]">
                            <span className="w-28 truncate" title={v.nome}>
                              {v.nome}
                            </span>
                            <div className="flex-1">
                              <Barra valor={v.pct ?? 0} />
                            </div>
                            <span className="w-12 text-right">{pct(v.pct, 0)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="text-sm text-muted-foreground">
                    Sem meta cadastrada para o mês.
                    {metas.anterior.meta > 0 && (
                      <div className="text-[11px] mt-1">
                        Mês anterior: {brl(metas.anterior.realizado)} de {brl(metas.anterior.meta)} (
                        {pct(metas.anterior.pct)})
                      </div>
                    )}
                  </div>
                )}
              </Painel>

              <Painel
                titulo="Positivação"
                descricao={
                  pos?.base === 'carteira'
                    ? 'clientes da carteira do vendedor que compraram no mês'
                    : 'clientes ativos (compraram nos últimos 12 meses) que compraram no mês'
                }
              >
                {pos && (
                  <>
                    <div className="flex items-end justify-between">
                      <div>
                        <div className="text-xl font-semibold">
                          {num(pos.mes)}{' '}
                          <span className="text-sm font-normal text-muted-foreground">de {num(pos.total)}</span>
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {pct(pos.total ? (pos.mes / pos.total) * 100 : 0)} no mês atual
                        </div>
                      </div>
                      <div className="text-right text-[11px] text-muted-foreground">
                        mês anterior
                        <div className="text-sm text-foreground">
                          {num(pos.anterior)} ({pct(pos.total ? (pos.anterior / pos.total) * 100 : 0)})
                        </div>
                      </div>
                    </div>
                    <Barra valor={pos.total ? (pos.mes / pos.total) * 100 : 0} />
                    {sem && sem.total > 0 && (
                      <div className="text-[11px] text-muted-foreground">
                        {num(sem.total)} clientes sem comprar há mais de {sem.dias} dias (lista abaixo)
                      </div>
                    )}
                  </>
                )}
              </Painel>

              <Painel titulo="Situação das vendas" descricao={`vendas lançadas · ${periodoMin}`}>
                {ped && (
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {(['faturada', 'aberta', 'bloqueada', 'cancelada'] as const).map((k) => (
                      <div
                        key={k}
                        className={`rounded border p-2 ${k === 'cancelada' && ped.cancelada.qtd ? 'border-red-200' : ''}`}
                      >
                        <div className="text-[11px] text-muted-foreground">
                          {k === 'aberta' ? 'Não faturadas' : `${SITUACAO[k].charAt(0).toUpperCase()}${SITUACAO[k].slice(1)}s`}
                        </div>
                        <div className="text-base font-semibold">{num(ped[k].qtd)}</div>
                        <div className="text-[11px] text-muted-foreground">{brl(ped[k].valor)}</div>
                      </div>
                    ))}
                    <div className="col-span-2 text-[11px] text-muted-foreground">
                      Taxa de cancelamento:{' '}
                      {pct(
                        (ped.cancelada.qtd /
                          (ped.cancelada.qtd + ped.faturada.qtd + ped.aberta.qtd + ped.bloqueada.qtd || 1)) *
                          100,
                      )}
                    </div>
                  </div>
                )}
              </Painel>
            </div>

            {/* Evolução + clientes */}
            <div className="grid w-full gap-3 grid-cols-1 xl:grid-cols-3">
              <div className="xl:col-span-2">
                <VendasChart
                  data={dados?.serie}
                  isLoading={isLoading}
                  error={error}
                  selectedDateRange={range}
                  altura={230}
                />
              </div>
              <div className="xl:h-[330px]">
                <ListaRanking
                  titulo="Principais clientes"
                  descricao={`por valor vendido · ${periodoMin}`}
                  carregando={isLoading}
                  vazio="Nenhuma venda no período"
                  itens={(dados?.topClientes ?? []).map((c) => ({
                    chave: c.codcli,
                    titulo: c.nomeCliente ?? c.codcli,
                    valor: c.totalVendas,
                    extra: `${num(c.totalPedidos)} venda${c.totalPedidos === 1 ? '' : 's'}`,
                  }))}
                />
              </div>
            </div>

            {/* Vendedores, produtos, marcas, grupos e comissão */}
            <div className="grid w-full gap-3 grid-cols-1 xl:grid-cols-3">
              {paineis.map((p) => (
                <div key={p.chave} className="xl:h-[360px]">
                  {p.el}
                </div>
              ))}
            </div>

            {/* Clientes sem compra + vendas não faturadas */}
            <div className="grid w-full gap-3 grid-cols-1 xl:grid-cols-3">
              <div className="xl:col-span-2 xl:h-[380px]">
                <Painel
                  titulo={`Clientes sem comprar há mais de ${sem?.dias ?? 60} dias`}
                  descricao={
                    sem
                      ? `${num(sem.total)} clientes que compraram${
                          escopo?.codvend ? ' deste vendedor' : ''
                        } nos últimos 12 meses (${brl(sem.valor12m)}) · os 15 de maior valor`
                      : undefined
                  }
                >
                  {sem?.clientes.length ? (
                    <table className="w-full text-xs">
                      <thead className="text-muted-foreground">
                        <tr className="text-left">
                          <th className="py-1">Cliente</th>
                          <th className="py-1 text-right">Última compra</th>
                          <th className="py-1 text-right">Dias</th>
                          <th className="py-1 text-right">Comprou em 12 meses</th>
                          <th className="py-1 text-right">Vendas</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sem.clientes.map((c) => (
                          <tr key={c.codcli} className="border-t">
                            <td className="py-1">
                              {c.nome ?? c.codcli} <span className="text-muted-foreground">({c.codcli})</span>
                            </td>
                            <td className="py-1 text-right">{dataBR(c.ultima)}</td>
                            <td
                              className={`py-1 text-right ${c.diasSemComprar > 120 ? 'text-red-600' : 'text-amber-600'}`}
                            >
                              {num(c.diasSemComprar)}
                            </td>
                            <td className="py-1 text-right">{brl(c.valor12m)}</td>
                            <td className="py-1 text-right">{num(c.vendas12m)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <p className="text-center py-4 text-sm text-muted-foreground">
                      {isLoading ? 'Carregando...' : 'Nenhum cliente parado'}
                    </p>
                  )}
                </Painel>
              </div>
              <div className="xl:h-[380px]">
                <Painel
                  titulo="Vendas não faturadas"
                  descricao={
                    ped
                      ? `${num(ped.naoFaturadas90.total)} nos últimos 90 dias · ${brl(ped.naoFaturadas90.valor)} · mais antigas primeiro`
                      : undefined
                  }
                >
                  {ped?.naoFaturadas90.maisAntigas.length ? (
                    ped.naoFaturadas90.maisAntigas.map((v) => (
                      <div key={v.codvenda} className="flex justify-between gap-2 text-xs border-b pb-1">
                        <div className="min-w-0">
                          <div className="truncate" title={v.cliente}>
                            {v.cliente}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {v.codvenda} · {dataBR(v.dia)} · {SITUACAO[v.situacao] ?? v.situacao}
                          </div>
                        </div>
                        <span className="whitespace-nowrap">{brl(v.valor)}</span>
                      </div>
                    ))
                  ) : (
                    <p className="text-center py-4 text-sm text-muted-foreground">
                      {isLoading ? 'Carregando...' : 'Nenhuma venda pendente'}
                    </p>
                  )}
                </Painel>
              </div>
            </div>
          </>
        )}

        {escopo?.podeMetas && (
          <ModalMetas
            aberto={metasAberto}
            aoFechar={() => setMetasAberto(false)}
            aoSalvar={loadData}
            mesInicial={(cards?.dataReferencia ?? new Date().toISOString()).slice(0, 7)}
          />
        )}

        {isLoading && !dados && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20">
            <div className="flex items-center gap-3 rounded-lg bg-white p-6 shadow-lg dark:bg-gray-800">
              <RefreshCw className="h-5 w-5 animate-spin text-[#347AB6]" />
              <span className="text-sm font-medium">Carregando dashboard...</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default VendasDashboard;
