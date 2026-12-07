// Dashboard de Compras (distribuidora): compras, pedidos em aberto, estoque, cobertura, ruptura,
// sugestão de compra, estoque parado e variação de custo.
// Escopo no servidor: sem a função CTDC, só o comprador ligado ao login; com ela, todos e escolhe o comprador.
// Dados: /api/compras/dashboard/resumo (definições em lib/compras/dashboardCompras.ts).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { DefaultButton, AuxButton } from '@/components/common/Buttons';
import SelectInput from '@/components/common/SelectPadrao';
import api from '@/components/services/api';
import {
  brl,
  num,
  pct,
  dataBR,
  Tendencia,
  CardValor,
  Barra,
  Painel,
  ListaRanking,
} from '@/components/common/dashboard/partes';
import { BotaoExportarPdf } from '@/components/common/dashboard/ExportarPdf';
import { ComprasVsVendasChart } from './ComprasVsVendasChart';

type Range =
  | 'hoje'
  | 'ultima_semana'
  | 'ultimos_30_dias'
  | 'ultimo_trimestre'
  | 'ultimo_ano'
  | 'todo_periodo';
const opcoesPeriodo = [
  { value: 'hoje', label: 'Hoje' },
  { value: 'ultima_semana', label: 'Últimos 7 dias' },
  { value: 'ultimos_30_dias', label: 'Últimos 30 dias' },
  { value: 'ultimo_trimestre', label: 'Últimos 3 meses' },
  { value: 'ultimo_ano', label: 'Últimos 12 meses' },
  { value: 'todo_periodo', label: 'Todo o período' },
];

type QtdValor = { qtd: number; valor: number };
type Produto = {
  codprod: string;
  descricao: string;
  ref: string | null;
  marca: string | null;
  curva: string;
  estoque: number;
  minimo: number;
  maximo: number;
  venda90qtd: number;
  venda90valor: number;
  pendente: number;
  ultimaCompra: string | null;
  custo: number;
  sugerido?: number;
};

interface ResumoCompras {
  escopo: {
    comprador: string | null;
    nome: string | null;
    verTodos: boolean;
    semComprador: boolean;
    compradores: { codcomprador: string; nome: string }[];
  };
  periodo?: { range: string; ini: string; fim: string };
  dataReferencia?: string;
  totais?: {
    periodo: { valor: number; notas: number; fornecedores: number };
    anterior: { valor: number; notas: number; fornecedores: number } | null;
  };
  serie?: { label: string; compras: number; cmv: number; vendas: number }[];
  fornecedores?: {
    codigo: string;
    nome: string;
    valor: number;
    notas: number;
    ultima: string;
    prazoMediano: number | null;
  }[];
  porComprador?: {
    codigo: string;
    nome: string;
    valor: number;
    notas: number;
    fornecedores: number;
  }[];
  prazo?: { entregas: number; media: number | null; mediana: number | null };
  pedidos?: {
    total: QtdValor;
    noPrazo: QtdValor;
    semPrevisao: QtdValor;
    atrasados: QtdValor;
    porIdade: { ate30: QtdValor; de31a90: QtdValor; mais90: QtdValor };
    atrasadosLista: {
      ordem: string;
      fornecedor: string;
      data: string;
      previsao: string | null;
      idade: number;
      atraso: number | null;
      pendente: number;
    }[];
  };
  estoque: {
    valor: number;
    skus: number;
    cmv90: number;
    coberturaDias: number | null;
    giroAno: number | null;
    porCurva: {
      curva: string;
      skus: number;
      valor: number;
      cmv90: number;
      coberturaDias: number | null;
    }[];
  };
  ruptura?: {
    ativosAB: number;
    zerados: number;
    semPedido: number;
    venda90Zerados: number;
    lista: Produto[];
  };
  abaixoMinimo?: {
    total: number;
    aComprar: number;
    valorSugerido: number;
    lista: Produto[];
  };
  parado?: {
    dias: number;
    total: number;
    valor: number;
    lista: {
      codprod: string;
      descricao: string;
      ref: string | null;
      marca: string | null;
      curva: string;
      estoque: number;
      valor: number;
      ultimaVenda: string | null;
      ultimaCompra: string | null;
    }[];
  };
  custo: {
    itens: number;
    subiram: number;
    cairam: number;
    variacaoPct: number | null;
    impacto: number;
    altas: {
      codprod: string;
      descricao: string;
      ref: string | null;
      marca: string | null;
      antes: number;
      agora: number;
      pct: number | null;
      quant: number;
      impacto: number;
    }[];
  };
}

const dias = (v: number | null | undefined) =>
  v == null ? '—' : `${Math.round(v).toLocaleString('pt-BR')} dias`;
const CORES_CURVA: Record<string, string> = {
  A: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300',
  B: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300',
  C: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
  D: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300',
};
const Curva = ({ c }: { c: string }) => (
  <span
    className={`inline-block rounded px-1 text-[10px] font-semibold ${CORES_CURVA[c] ?? CORES_CURVA.D}`}
  >
    {c || '-'}
  </span>
);
/** Nome do produto com referência e marca em cinza. */
const NomeProduto = ({
  p,
}: {
  p: {
    codprod: string;
    descricao: string;
    ref: string | null;
    marca: string | null;
  };
}) => (
  <div className="leading-tight">
    <div>{p.descricao ?? p.codprod}</div>
    <div className="text-[10px] text-muted-foreground">
      {p.codprod}
      {p.ref ? ` · ${p.ref}` : ''}
      {p.marca ? ` · ${p.marca}` : ''}
    </div>
  </div>
);
const Vazio = ({
  carregando,
  texto,
}: {
  carregando: boolean;
  texto: string;
}) => (
  <p className="text-center py-4 text-sm text-muted-foreground">
    {carregando ? 'Carregando...' : texto}
  </p>
);

const DashBoardCompras = () => {
  const [range, setRange] = useState<Range>('ultimos_30_dias');
  const [comprador, setComprador] = useState('todos');
  const [dados, setDados] = useState<ResumoCompras | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const areaRef = useRef<HTMLDivElement>(null);

  const carregar = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const r = await api.get<ResumoCompras>('/api/compras/dashboard/resumo', {
        params: { range, comprador },
      });
      setDados(r.data);
    } catch (e: any) {
      setError(
        e?.response?.data?.error || 'Ocorreu um erro ao carregar os dados.',
      );
      console.error('Erro ao carregar dashboard de compras:', e);
    } finally {
      setIsLoading(false);
    }
  }, [range, comprador]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const carregando = isLoading && !dados;
  const textoPeriodo =
    opcoesPeriodo.find((o) => o.value === range)?.label ?? '';
  const periodoMin = textoPeriodo.toLowerCase();
  const t = dados?.totais;
  const est = dados?.estoque;
  const ped = dados?.pedidos;
  const rup = dados?.ruptura;
  const sug = dados?.abaixoMinimo;
  const par = dados?.parado;
  const cus = dados?.custo;
  const escopo = dados?.escopo;
  const quem = escopo?.comprador
    ? `Comprador ${escopo.nome ?? escopo.comprador}`
    : 'Todos os compradores';
  const subtitulo = dados?.dataReferencia
    ? [
        quem,
        `dados até ${dataBR(dados.dataReferencia)}`,
        range !== 'todo_periodo' && dados.periodo
          ? `período ${dataBR(dados.periodo.ini)} a ${dataBR(dados.periodo.fim)}`
          : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  const opcoesComprador = [
    { value: 'todos', label: 'Todos os compradores' },
    ...(dados?.escopo.compradores ?? []).map((c) => ({
      value: c.codcomprador,
      label: `${c.nome} (${c.codcomprador})`,
    })),
  ];

  return (
    <div className="flex flex-1 items-stretch justify-center w-full flex-col self-start bg-white dark:bg-gray-800">
      <div
        ref={areaRef}
        className="flex h-[calc(100vh-5rem)] max-w-full flex-col gap-3 overflow-y-auto p-3"
      >
        {/* Cabeçalho (fora do PDF: o PDF tem cabeçalho próprio) */}
        <div
          data-sem-pdf
          className="flex flex-wrap justify-between items-center gap-3 border-b border-gray-200 dark:border-gray-700 pb-2"
        >
          <div>
            <h1 className="text-lg font-bold text-[#347AB6] dark:text-gray-200">
              Dashboard de compras
            </h1>
            {subtitulo && (
              <p className="text-xs text-muted-foreground">{subtitulo}</p>
            )}
          </div>
          <div className="flex items-center gap-3">
            <BotaoExportarPdf
              alvo={areaRef}
              titulo="Dashboard de compras"
              subtitulo={`${subtitulo} · ${textoPeriodo}`}
              disabled={isLoading || !dados || !!escopo?.semComprador}
            />
            <DefaultButton
              type="button"
              variant="secondary"
              size="sm"
              onClick={carregar}
              disabled={isLoading}
              text="Atualizar"
              icon={
                <RefreshCw
                  className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`}
                />
              }
            />
            {escopo?.verTodos && (
              <div className="w-64">
                <SelectInput
                  name="comprador"
                  searchable
                  options={opcoesComprador}
                  defaultValue={comprador}
                  onValueChange={(v) => setComprador(String(v || 'todos'))}
                  disabled={isLoading}
                />
              </div>
            )}
            <div className="w-48">
              <SelectInput
                name="periodo"
                options={opcoesPeriodo}
                defaultValue={range}
                onValueChange={(v) => setRange(v as Range)}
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
                onClick={carregar}
                text="Tentar novamente"
                className="ml-2 h-auto bg-transparent p-0 underline hover:bg-transparent dark:bg-transparent dark:hover:bg-transparent"
              />
            </AlertDescription>
          </Alert>
        )}

        {escopo?.semComprador ? (
          <Alert className="flex-shrink-0">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              Seu login não está ligado a um comprador nesta filial, por isso
              não há números para mostrar. Peça ao administrador para informar o
              comprador no seu cadastro de usuário (Controle de Acesso &gt;
              Usuários).
            </AlertDescription>
          </Alert>
        ) : (
          <>
            {/* Cards */}
            <div className="grid w-full gap-3 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
              <CardValor
                titulo={`Compras – ${textoPeriodo}`}
                valor={brl(t?.periodo.valor ?? 0)}
                detalhe={`${num(t?.periodo.notas ?? 0)} notas · ${num(t?.periodo.fornecedores ?? 0)} fornecedores`}
                carregando={carregando}
                cor="bg-blue-50 dark:bg-blue-950/20"
              >
                <Tendencia
                  atual={t?.periodo.valor ?? 0}
                  anterior={t?.anterior?.valor}
                />
              </CardValor>
              <CardValor
                titulo="Pedidos em aberto"
                valor={brl(ped?.total.valor ?? 0)}
                detalhe={`${num(ped?.total.qtd ?? 0)} ordens · ${num(ped?.atrasados.qtd ?? 0)} com previsão vencida`}
                carregando={carregando}
                cor="bg-cyan-50 dark:bg-cyan-950/20"
              />
              <CardValor
                titulo="Estoque a custo"
                valor={brl(est?.valor ?? 0)}
                detalhe={`${num(est?.skus ?? 0)} produtos com estoque`}
                carregando={carregando}
                cor="bg-blue-50 dark:bg-blue-950/20"
              />
              <CardValor
                titulo="Cobertura do estoque"
                valor={dias(est?.coberturaDias)}
                detalhe={`giro ${est?.giroAno != null ? est.giroAno.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) : '—'}× ao ano · base: venda de 90 dias`}
                carregando={carregando}
                cor="bg-cyan-50 dark:bg-cyan-950/20"
              />
              <CardValor
                titulo="Ruptura (curvas A e B)"
                valor={`${num(rup?.zerados ?? 0)} produtos`}
                detalhe={`${pct(rup?.ativosAB ? (rup.zerados / rup.ativosAB) * 100 : 0)} dos que venderam · ${num(rup?.semPedido ?? 0)} sem pedido`}
                carregando={carregando}
                cor={
                  rup?.zerados
                    ? 'bg-red-50 dark:bg-red-950/20'
                    : 'bg-blue-50 dark:bg-blue-950/20'
                }
              />
              <CardValor
                titulo="Prazo de entrega"
                valor={dias(dados?.prazo?.mediana)}
                detalhe={`mediana · média ${dias(dados?.prazo?.media)} · ${num(dados?.prazo?.entregas ?? 0)} entregas`}
                carregando={carregando}
                cor="bg-cyan-50 dark:bg-cyan-950/20"
              />
            </div>

            {/* Compras × CMV + estoque por curva */}
            <div className="grid w-full gap-3 grid-cols-1 xl:grid-cols-3">
              <div className="xl:col-span-2">
                <ComprasVsVendasChart
                  data={dados?.serie}
                  isLoading={isLoading}
                  altura={240}
                />
              </div>
              <Painel
                titulo="Estoque por curva"
                descricao="valor a custo e cobertura (venda dos últimos 90 dias)"
              >
                {est?.porCurva.length ? (
                  <table className="w-full text-xs">
                    <thead className="text-muted-foreground">
                      <tr className="text-left">
                        <th className="py-1">Curva</th>
                        <th className="py-1 text-right">Produtos</th>
                        <th className="py-1 text-right">Valor</th>
                        <th className="py-1 text-right">% valor</th>
                        <th className="py-1 text-right">Cobertura</th>
                      </tr>
                    </thead>
                    <tbody>
                      {est.porCurva.map((c) => (
                        <tr key={c.curva} className="border-t">
                          <td className="py-1">
                            <Curva c={c.curva} />
                          </td>
                          <td className="py-1 text-right">{num(c.skus)}</td>
                          <td className="py-1 text-right">{brl(c.valor)}</td>
                          <td className="py-1 text-right">
                            {pct(est.valor ? (c.valor / est.valor) * 100 : 0)}
                          </td>
                          <td
                            className={`py-1 text-right ${c.coberturaDias != null && c.coberturaDias > 180 ? 'text-red-600' : ''}`}
                          >
                            {dias(c.coberturaDias)}
                          </td>
                        </tr>
                      ))}
                      <tr className="border-t font-medium">
                        <td className="py-1">Total</td>
                        <td className="py-1 text-right">{num(est.skus)}</td>
                        <td className="py-1 text-right">{brl(est.valor)}</td>
                        <td className="py-1 text-right">100%</td>
                        <td className="py-1 text-right">
                          {dias(est.coberturaDias)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                ) : (
                  <Vazio carregando={isLoading} texto="Sem estoque" />
                )}
                <p className="text-[10px] text-muted-foreground">
                  Cobertura = estoque a custo ÷ custo vendido por dia. Acima de
                  180 dias em vermelho.
                </p>
              </Painel>
            </div>

            {/* Fornecedores, compradores, variação de custo */}
            <div className="grid w-full gap-3 grid-cols-1 xl:grid-cols-3">
              <div className="xl:h-[380px]">
                <ListaRanking
                  titulo="Fornecedores"
                  descricao={`por valor comprado · ${periodoMin} · prazo = mediana do pedido à entrada`}
                  carregando={isLoading}
                  vazio="Nenhuma compra no período"
                  itens={(dados?.fornecedores ?? []).map((f) => ({
                    chave: f.codigo,
                    titulo: f.nome,
                    valor: f.valor,
                    extra: `${num(f.notas)} NF${f.notas === 1 ? '' : 's'}${f.prazoMediano != null ? ` · prazo ${f.prazoMediano}d` : ''}`,
                  }))}
                />
              </div>
              {escopo?.comprador || !escopo?.verTodos ? null : (
                <div className="xl:h-[380px]">
                  <ListaRanking
                    titulo="Compradores"
                    descricao={`por valor comprado · ${periodoMin} (comprador da nota)`}
                    carregando={isLoading}
                    vazio="Nenhuma compra no período"
                    itens={(dados?.porComprador ?? []).map((c) => ({
                      chave: c.codigo,
                      titulo: c.nome,
                      valor: c.valor,
                      extra: `${num(c.notas)} NFs · ${num(c.fornecedores)} forn.`,
                    }))}
                  />
                </div>
              )}
              <div
                className={`xl:h-[380px] ${escopo?.comprador || !escopo?.verTodos ? 'xl:col-span-2' : ''}`}
              >
                <Painel
                  titulo="Variação de custo"
                  descricao={`custo da entrada × custo anterior do produto · ${periodoMin}`}
                >
                  {cus && cus.itens > 0 ? (
                    <>
                      <div className="flex items-end justify-between">
                        <div>
                          <div
                            className={`text-xl font-semibold ${
                              (cus.variacaoPct ?? 0) > 0
                                ? 'text-red-600'
                                : 'text-green-600'
                            }`}
                          >
                            {(cus.variacaoPct ?? 0) > 0 ? '+' : ''}
                            {pct(cus.variacaoPct)}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            média ponderada · impacto {brl(cus.impacto)}
                          </div>
                        </div>
                        <div className="text-right text-[11px] text-muted-foreground">
                          {num(cus.subiram)} subiram · {num(cus.cairam)} caíram
                          <div>de {num(cus.itens)} itens comprados</div>
                        </div>
                      </div>
                      <div className="flex flex-col gap-1 border-t pt-2">
                        <div className="text-[11px] font-medium text-muted-foreground">
                          Maiores altas (por impacto em R$)
                        </div>
                        {cus.altas.map((a) => (
                          <div
                            key={a.codprod}
                            className="flex justify-between gap-2 text-xs"
                          >
                            <span
                              className="min-w-0 leading-tight"
                              title={a.descricao}
                            >
                              {a.descricao}
                              <span className="text-[10px] text-muted-foreground">
                                {a.ref ? ` · ${a.ref}` : ''} · {brl(a.antes)} →{' '}
                                {brl(a.agora)}
                              </span>
                            </span>
                            <span className="whitespace-nowrap text-red-600">
                              +{pct(a.pct, 0)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <Vazio
                      carregando={isLoading}
                      texto="Sem compras com custo anterior no período"
                    />
                  )}
                </Painel>
              </div>
            </div>

            {/* Ruptura + pedidos em aberto */}
            <div className="grid w-full gap-3 grid-cols-1 xl:grid-cols-3">
              <div className="xl:col-span-2 xl:h-[400px]">
                <Painel
                  titulo="Ruptura: curva A e B sem estoque"
                  descricao={
                    rup
                      ? `${num(rup.zerados)} produtos que venderam nos últimos 90 dias estão zerados (venderam ${brl(rup.venda90Zerados)} nesses 90 dias) · os 15 de maior venda`
                      : undefined
                  }
                >
                  {rup?.lista.length ? (
                    <table className="w-full text-xs">
                      <thead className="text-muted-foreground">
                        <tr className="text-left">
                          <th className="py-1">Produto</th>
                          <th className="py-1">Curva</th>
                          <th className="py-1 text-right">Venda 90 dias</th>
                          <th className="py-1 text-right">Mínimo</th>
                          <th className="py-1 text-right">Em pedido</th>
                          <th className="py-1 text-right">Última compra</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rup.lista.map((p) => (
                          <tr key={p.codprod} className="border-t align-top">
                            <td className="py-1">
                              <NomeProduto p={p} />
                            </td>
                            <td className="py-1">
                              <Curva c={p.curva} />
                            </td>
                            <td className="py-1 text-right">
                              {num(p.venda90qtd)} un.
                              <div className="text-[10px] text-muted-foreground">
                                {brl(p.venda90valor)}
                              </div>
                            </td>
                            <td className="py-1 text-right">{num(p.minimo)}</td>
                            <td
                              className={`py-1 text-right ${p.pendente ? '' : 'text-red-600 font-medium'}`}
                            >
                              {p.pendente ? num(p.pendente) : 'sem pedido'}
                            </td>
                            <td className="py-1 text-right">
                              {dataBR(p.ultimaCompra ?? undefined)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <Vazio
                      carregando={isLoading}
                      texto="Nenhum produto A ou B zerado"
                    />
                  )}
                </Painel>
              </div>
              <div className="xl:h-[400px]">
                <Painel
                  titulo="Pedidos em aberto"
                  descricao="valor pendente (pedido − atendido) por idade da ordem"
                >
                  {ped ? (
                    <>
                      {(
                        [
                          ['até 30 dias', ped.porIdade.ate30],
                          ['31 a 90 dias', ped.porIdade.de31a90],
                          ['mais de 90 dias', ped.porIdade.mais90],
                        ] as const
                      ).map(([rot, f]) => (
                        <div key={rot} className="flex flex-col gap-0.5">
                          <div className="flex justify-between text-xs">
                            <span>
                              {rot}{' '}
                              <span className="text-muted-foreground">
                                ({num(f.qtd)} ordens)
                              </span>
                            </span>
                            <span className="font-medium">{brl(f.valor)}</span>
                          </div>
                          <Barra
                            valor={
                              ped.total.valor
                                ? (f.valor / ped.total.valor) * 100
                                : 0
                            }
                          />
                        </div>
                      ))}
                      {ped.porIdade.mais90.qtd > 0 && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-400">
                          Ordens com mais de 90 dias ainda abertas costumam ser
                          pedidos já encerrados que não foram fechados no
                          sistema: vale revisar e fechar.
                        </p>
                      )}
                      <div className="flex flex-col gap-1 border-t pt-2">
                        <div className="text-[11px] font-medium text-muted-foreground">
                          Atrasados (até 90 dias), maiores valores
                        </div>
                        {ped.atrasadosLista.length ? (
                          ped.atrasadosLista.map((o) => (
                            <div
                              key={o.ordem}
                              className="flex justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="truncate" title={o.fornecedor}>
                                  {o.fornecedor}
                                </div>
                                <div className="text-[10px] text-muted-foreground">
                                  OC {o.ordem} · previsão{' '}
                                  {dataBR(o.previsao ?? undefined)} ·{' '}
                                  <span className="text-red-600">
                                    {o.atraso} dias de atraso
                                  </span>
                                </div>
                              </div>
                              <span className="whitespace-nowrap">
                                {brl(o.pendente)}
                              </span>
                            </div>
                          ))
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            Nenhum
                          </span>
                        )}
                      </div>
                    </>
                  ) : (
                    <Vazio
                      carregando={isLoading}
                      texto="Nenhum pedido em aberto"
                    />
                  )}
                </Painel>
              </div>
            </div>

            {/* Sugestão de compra + estoque parado */}
            <div className="grid w-full gap-3 grid-cols-1 xl:grid-cols-3">
              <div className="xl:col-span-2 xl:h-[420px]">
                <Painel
                  titulo="Sugestão de compra: abaixo do estoque mínimo"
                  descricao={
                    sug
                      ? `${num(sug.aComprar)} produtos (curvas A, B e C, com venda em 90 dias) · sugestão ≈ ${brl(sug.valorSugerido)} a custo · já desconta o que está em pedido`
                      : undefined
                  }
                >
                  {sug?.lista.length ? (
                    <table className="w-full text-xs">
                      <thead className="text-muted-foreground">
                        <tr className="text-left">
                          <th className="py-1">Produto</th>
                          <th className="py-1">Curva</th>
                          <th className="py-1 text-right">Estoque</th>
                          <th className="py-1 text-right">Mín / Máx</th>
                          <th className="py-1 text-right">Em pedido</th>
                          <th className="py-1 text-right">Venda 90d</th>
                          <th className="py-1 text-right">Comprar</th>
                          <th className="py-1 text-right">Custo</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sug.lista.map((p) => (
                          <tr key={p.codprod} className="border-t align-top">
                            <td className="py-1">
                              <NomeProduto p={p} />
                            </td>
                            <td className="py-1">
                              <Curva c={p.curva} />
                            </td>
                            <td
                              className={`py-1 text-right ${p.estoque <= 0 ? 'text-red-600' : ''}`}
                            >
                              {num(p.estoque)}
                            </td>
                            <td className="py-1 text-right">
                              {num(p.minimo)} /{' '}
                              {p.maximo > p.minimo ? num(p.maximo) : '—'}
                            </td>
                            <td className="py-1 text-right">
                              {num(p.pendente)}
                            </td>
                            <td className="py-1 text-right">
                              {num(p.venda90qtd)}
                            </td>
                            <td className="py-1 text-right font-semibold">
                              {num(p.sugerido ?? 0)}
                            </td>
                            <td className="py-1 text-right">
                              {brl((p.sugerido ?? 0) * p.custo)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <Vazio
                      carregando={isLoading}
                      texto="Nenhum produto abaixo do mínimo"
                    />
                  )}
                  <p className="text-[10px] text-muted-foreground">
                    Comprar = estoque máximo (ou 2× o mínimo, se não houver
                    máximo) − estoque − quantidade em pedido aberto.
                  </p>
                </Painel>
              </div>
              <div className="xl:h-[420px]">
                <Painel
                  titulo={`Estoque parado há mais de ${par?.dias ?? 180} dias`}
                  descricao={
                    par
                      ? `${num(par.total)} produtos com estoque e sem venda · ${brl(par.valor)} a custo`
                      : undefined
                  }
                >
                  {par?.lista.length ? (
                    par.lista.map((p) => (
                      <div
                        key={p.codprod}
                        className="flex justify-between gap-2 text-xs border-b pb-1"
                      >
                        <div className="min-w-0">
                          <NomeProduto p={p} />
                          <div className="text-[10px] text-muted-foreground">
                            {num(p.estoque)} un. · última venda{' '}
                            {p.ultimaVenda ? dataBR(p.ultimaVenda) : 'nunca'}
                          </div>
                        </div>
                        <span className="whitespace-nowrap font-medium">
                          {brl(p.valor)}
                        </span>
                      </div>
                    ))
                  ) : (
                    <Vazio
                      carregando={isLoading}
                      texto="Nenhum estoque parado"
                    />
                  )}
                </Painel>
              </div>
            </div>
          </>
        )}

        {isLoading && !dados && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20">
            <div className="flex items-center gap-3 rounded-lg bg-white p-6 shadow-lg dark:bg-gray-800">
              <RefreshCw className="h-5 w-5 animate-spin text-[#347AB6]" />
              <span className="text-sm font-medium">
                Carregando dashboard...
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default DashBoardCompras;
