// Dashboard Financeiro: cada setor vê só a sua parte, a gerência vê tudo e o consolidado.
//   FDGE ver tudo (gerência) · FDCR contas a receber · FDCP contas a pagar · FDCX caixa · FDFT faturamento
// O escopo é decidido no servidor: a API só calcula e devolve as partes liberadas para o login.
// Dados: /api/financeiro/dashboard/resumo (definições em lib/financeiro/dashboardFinanceiro.ts).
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
  Painel,
  ListaRanking,
} from '@/components/common/dashboard/partes';
import { BotaoExportarPdf } from '@/components/common/dashboard/ExportarPdf';
import { MESES_CURTOS } from '@/lib/dashboard/periodo';
import { GraficoBarrasLinha } from './GraficoBarrasLinha';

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
];

type Faixa = { chave: string; nome: string; valor: number; titulos: number };
type Prazos = { atrasoMedio: number | null; emDiaPct: number | null };

interface Resumo {
  escopo: {
    gerente: boolean;
    receber: boolean;
    pagar: boolean;
    caixa: boolean;
    faturamento: boolean;
    semAcesso: boolean;
  };
  periodo?: { range: string; ini: string; fim: string };
  dataReferencia?: string;
  receber?: {
    carteira: {
      total: number;
      titulos: number;
      vencido: number;
      aVencer: number;
      titulosVencidos: number;
      clientesVencidos: number;
      vencidoMaisAno: number;
      venceHoje: number;
      prox7: number;
      prox30: number;
      inadimplenciaPct: number | null;
      inadimplenciaRecentePct: number | null;
    };
    faixas: Faixa[];
    devedores: {
      codcli: string;
      nome: string;
      valor: number;
      titulos: number;
      maiorAtraso: number;
    }[];
    recebido: { valor: number; baixas: number; anterior: number | null };
    porForma: { forma: string; valor: number; baixas: number }[];
    prazos: Prazos & { pmr: number | null };
  } | null;
  pagar?: {
    aberto: {
      total: number;
      titulos: number;
      vencido: number;
      aVencer: number;
      titulosVencidos: number;
      vencidoMaisAno: number;
      venceHoje: number;
      prox7: number;
      prox30: number;
    };
    faixas: Faixa[];
    credores: {
      codigo: string;
      nome: string;
      valor: number;
      titulos: number;
      vencido: number;
      proximo: string | null;
    }[];
    pago: {
      valor: number;
      pagamentos: number;
      anterior: number | null;
      transferencias: number;
    };
    porForma: { forma: string; valor: number; pagamentos: number }[];
    porConta: { conta: string; valor: number; pagamentos: number }[];
    prazos: Prazos & { pmp: number | null };
    agenda: {
      codigo: string;
      credor: string;
      nf: string | null;
      vencimento: string;
      valor: number;
      dias: number;
    }[];
  } | null;
  caixa?: {
    abertas: {
      id: string;
      operador: string;
      conta: string;
      abertoEm: string;
      diasAberto: number;
      fundoTroco: number;
      dinheiroEsperado: number;
      recebido: number;
    }[];
    recebido: { valor: number; qtd: number };
    porForma: { forma: string; valor: number }[];
    sangrias: { valor: number; qtd: number };
    suprimentos: { valor: number; qtd: number };
    fechamentos: {
      fechadas: number;
      comQuebra: number;
      faltas: number;
      sobras: number;
      forcados: number;
    };
    quebras: {
      id: string;
      operador: string;
      fechadoEm: string;
      esperado: number;
      informado: number;
      quebra: number;
      forcado: boolean;
    }[];
  } | null;
  faturamento?: {
    periodo: {
      valor: number;
      notas: number;
      clientes: number;
      ticket: number;
      canceladas: { valor: number; notas: number };
      outrasSaidas: number;
    };
    anterior: { valor: number; notas: number; ticket: number } | null;
    hoje: { valor: number; notas: number };
    porTipo: { tipo: string; valor: number; notas: number }[];
    impostos: {
      icms: number;
      st: number;
      ipi: number;
      pis: number;
      cofins: number;
      fcp: number;
    };
    serie: { mes: string; valor: number; notas: number; cancelado: number }[];
  } | null;
  consolidado?: {
    projecao: {
      semana: number;
      ini: string;
      fim: string;
      entradas: number;
      saidas: number;
      saldo: number;
      acumulado: number;
    }[];
    realizado: { mes: string; recebido: number; pago: number; saldo: number }[];
  } | null;
  indicadores?: {
    capitalGiro: number;
    cobertura30: number | null;
    cicloFinanceiro: number | null;
    vencidoLiquido: number;
  } | null;
}

const dias = (v: number | null | undefined) =>
  v == null ? '—' : `${Math.round(v).toLocaleString('pt-BR')} dias`;
const mesCurto = (d: string) =>
  `${MESES_CURTOS[Number(d.slice(5, 7)) - 1]}/${d.slice(2, 4)}`;
const diaMes = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** Título de setor, dentro da faixa (assim não fica sozinho no fim de uma página do PDF). */
const TituloSetor = ({
  titulo,
  detalhe,
}: {
  titulo: string;
  detalhe?: string;
}) => (
  <div className="flex items-baseline gap-2 border-b border-gray-200 dark:border-gray-700 pb-1 mb-2">
    <h2 className="text-sm font-semibold uppercase tracking-wide text-[#347AB6] dark:text-blue-300">
      {titulo}
    </h2>
    {detalhe && (
      <span className="text-[11px] text-muted-foreground">{detalhe}</span>
    )}
  </div>
);

/** Vencimentos por faixa (aging): barra proporcional; a vencer em azul, atrasos do âmbar ao vermelho. */
const CORES_FAIXA: Record<string, string> = {
  avencer: 'bg-[#347AB6]',
  d1_30: 'bg-amber-400',
  d31_60: 'bg-orange-400',
  d61_90: 'bg-orange-500',
  d91_180: 'bg-red-500',
  d181_365: 'bg-red-600',
  mais365: 'bg-red-800',
};
function Aging({
  titulo,
  descricao,
  faixas,
  carregando,
}: {
  titulo: string;
  descricao: string;
  faixas?: Faixa[];
  carregando: boolean;
}) {
  const total = (faixas ?? []).reduce((t, f) => t + f.valor, 0) || 1;
  const max = Math.max(...(faixas ?? []).map((f) => f.valor), 0) || 1;
  return (
    <Painel titulo={titulo} descricao={descricao}>
      {carregando || !faixas
        ? Array.from({ length: 7 }).map((_, i) => (
            <div
              key={i}
              className="h-6 w-full bg-muted rounded animate-pulse"
            />
          ))
        : faixas.map((f) => (
            <div key={f.chave} className="flex flex-col gap-0.5">
              <div className="flex justify-between gap-2 text-xs">
                <span>
                  {f.nome}
                  {f.chave !== 'avencer' && (
                    <span className="text-muted-foreground"> de atraso</span>
                  )}
                </span>
                <span className="font-medium whitespace-nowrap">
                  {brl(f.valor)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <div className="h-1.5 flex-1 rounded bg-muted">
                  <div
                    className={`h-1.5 rounded ${CORES_FAIXA[f.chave]}`}
                    style={{ width: `${(f.valor / max) * 100}%` }}
                  />
                </div>
                <span className="text-[10px] text-muted-foreground whitespace-nowrap min-w-[7rem] text-right">
                  {pct((f.valor / total) * 100)} · {num(f.titulos)} títulos
                </span>
              </div>
            </div>
          ))}
    </Painel>
  );
}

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
const th = 'px-2 py-1 text-left font-medium text-muted-foreground';
const td = 'px-2 py-1';

const DashboardFinanceiro = () => {
  const [range, setRange] = useState<Range>('ultimos_30_dias');
  const [dados, setDados] = useState<Resumo | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const areaRef = useRef<HTMLDivElement>(null);

  const carregar = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const r = await api.get<Resumo>('/api/financeiro/dashboard/resumo', {
        params: { range },
      });
      setDados(r.data);
    } catch (e: any) {
      setError(
        e?.response?.data?.error || 'Ocorreu um erro ao carregar os dados.',
      );
      console.error('Erro ao carregar dashboard financeiro:', e);
    } finally {
      setIsLoading(false);
    }
  }, [range]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const carregando = isLoading && !dados;
  const textoPeriodo =
    opcoesPeriodo.find((o) => o.value === range)?.label ?? '';
  const periodoMin = textoPeriodo.toLowerCase();
  const esc = dados?.escopo;
  const rec = dados?.receber;
  const pag = dados?.pagar;
  const cx = dados?.caixa;
  const fat = dados?.faturamento;
  const con = dados?.consolidado;
  const ind = dados?.indicadores;

  const setores = esc
    ? esc.gerente
      ? 'Visão da gerência (todos os setores)'
      : [
          esc.receber && 'contas a receber',
          esc.pagar && 'contas a pagar',
          esc.caixa && 'caixa',
          esc.faturamento && 'faturamento',
        ]
          .filter(Boolean)
          .join(', ')
          .replace(/^./, (c) => c.toUpperCase())
    : '';
  const subtitulo = dados?.dataReferencia
    ? [
        setores,
        `dados até ${dataBR(dados.dataReferencia)}`,
        dados.periodo
          ? `período ${dataBR(dados.periodo.ini)} a ${dataBR(dados.periodo.fim)}`
          : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  // mostra a parte enquanto carrega pela 1ª vez se o escopo ainda não veio (esqueleto) ou se é liberada
  const ver = (k: keyof Resumo['escopo']) => (esc ? !!esc[k] : false);
  const geracao = rec && pag ? rec.recebido.valor - pag.pago.valor : 0;
  const geracaoAnt =
    rec?.recebido.anterior != null && pag?.pago.anterior != null
      ? rec.recebido.anterior - pag.pago.anterior
      : null;
  const totalImpostos = fat
    ? fat.impostos.icms +
      fat.impostos.st +
      fat.impostos.ipi +
      fat.impostos.pis +
      fat.impostos.cofins +
      fat.impostos.fcp
    : 0;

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
              Dashboard financeiro
            </h1>
            {subtitulo && (
              <p className="text-xs text-muted-foreground">{subtitulo}</p>
            )}
          </div>
          <div className="flex items-center gap-3">
            <BotaoExportarPdf
              alvo={areaRef}
              titulo="Dashboard financeiro"
              subtitulo={`${subtitulo} · ${textoPeriodo}`}
              disabled={isLoading || !dados || !!esc?.semAcesso}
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

        {carregando && (
          <div className="grid w-full gap-3 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <CardValor
                key={i}
                titulo=""
                valor=""
                carregando
                cor="bg-blue-50 dark:bg-blue-950/20"
              />
            ))}
          </div>
        )}

        {esc?.semAcesso && (
          <Alert className="flex-shrink-0">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              Seu login não tem nenhum setor do Dashboard Financeiro liberado.
              Peça ao administrador uma das funções em Controle de Acesso: ver
              tudo (gerência), contas a receber, contas a pagar, caixa ou
              faturamento.
            </AlertDescription>
          </Alert>
        )}

        {/* ───────────── Visão geral (gerência) ───────────── */}
        {ver('gerente') && rec && pag && (
          <div>
            <TituloSetor
              titulo="Visão geral"
              detalhe="caixa realizado no período e posição de hoje"
            />
            <div className="grid w-full gap-3 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
              <CardValor
                titulo={`Recebido – ${textoPeriodo}`}
                valor={brl(rec.recebido.valor)}
                detalhe={`${num(rec.recebido.baixas)} baixas`}
                carregando={false}
                cor="bg-green-50 dark:bg-green-950/20"
              >
                <Tendencia
                  atual={rec.recebido.valor}
                  anterior={rec.recebido.anterior}
                />
              </CardValor>
              <CardValor
                titulo={`Pago – ${textoPeriodo}`}
                valor={brl(pag.pago.valor)}
                detalhe={`${num(pag.pago.pagamentos)} pagamentos · sem transferências`}
                carregando={false}
                cor="bg-red-50 dark:bg-red-950/20"
              >
                <Tendencia
                  atual={pag.pago.valor}
                  anterior={pag.pago.anterior}
                />
              </CardValor>
              <CardValor
                titulo="Geração de caixa"
                valor={brl(geracao)}
                detalhe="recebido − pago no período"
                carregando={false}
                cor={
                  geracao < 0
                    ? 'bg-red-50 dark:bg-red-950/20'
                    : 'bg-green-50 dark:bg-green-950/20'
                }
              >
                {geracaoAnt != null && (
                  <span className="text-[11px] text-muted-foreground whitespace-nowrap">
                    antes {brl(geracaoAnt)}
                  </span>
                )}
              </CardValor>
              <CardValor
                titulo="Capital de giro (títulos)"
                valor={brl(ind?.capitalGiro ?? 0)}
                detalhe="a receber − a pagar em aberto"
                carregando={false}
                cor={
                  (ind?.capitalGiro ?? 0) < 0
                    ? 'bg-amber-50 dark:bg-amber-950/20'
                    : 'bg-blue-50 dark:bg-blue-950/20'
                }
              />
              <CardValor
                titulo="Cobertura 30 dias"
                valor={pct(ind?.cobertura30, 0)}
                detalhe={`receber ${brl(rec.carteira.prox30)} ÷ pagar ${brl(pag.aberto.prox30)}`}
                carregando={false}
                cor={
                  ind?.cobertura30 != null && ind.cobertura30 < 100
                    ? 'bg-red-50 dark:bg-red-950/20'
                    : 'bg-blue-50 dark:bg-blue-950/20'
                }
              />
              <CardValor
                titulo="Ciclo financeiro"
                valor={dias(ind?.cicloFinanceiro)}
                detalhe={`PMR ${dias(rec.prazos.pmr)} − PMP ${dias(pag.prazos.pmp)}`}
                carregando={false}
                cor="bg-blue-50 dark:bg-blue-950/20"
              />
            </div>
          </div>
        )}
        {ver('gerente') && con && (
          <div className="grid w-full gap-3 grid-cols-1 xl:grid-cols-2">
            <GraficoBarrasLinha
              titulo="Fluxo de caixa projetado – 13 semanas"
              descricao={`Títulos em aberto por vencimento; a linha é a geração acumulada (sem saldo bancário). Vencidos fora: a receber ${brl(rec?.carteira.vencido ?? 0)}, a pagar ${brl(pag?.aberto.vencido ?? 0)}.`}
              data={con.projecao.map((s) => ({
                ...s,
                label: diaMes(s.ini),
                saidas: -s.saidas,
              }))}
              barras={[
                { chave: 'entradas', nome: 'A receber', cor: '#16a34a' },
                { chave: 'saidas', nome: 'A pagar', cor: '#dc2626' },
              ]}
              linha={{ chave: 'acumulado', nome: 'Acumulado', cor: '#347AB6' }}
              carregando={false}
            />
            <GraficoBarrasLinha
              titulo="Realizado – últimos 12 meses"
              descricao="Recebimentos (baixas) × pagamentos, sem transferências entre contas; a linha é o saldo do mês."
              data={con.realizado.map((m) => ({
                ...m,
                label: mesCurto(m.mes),
              }))}
              barras={[
                { chave: 'recebido', nome: 'Recebido', cor: '#16a34a' },
                { chave: 'pago', nome: 'Pago', cor: '#dc2626' },
              ]}
              linha={{ chave: 'saldo', nome: 'Saldo', cor: '#347AB6' }}
              carregando={false}
            />
          </div>
        )}

        {/* ───────────── Contas a receber ───────────── */}
        {ver('receber') && rec && (
          <div>
            <TituloSetor
              titulo="Contas a receber"
              detalhe="posição de hoje; recebimentos no período"
            />
            <div className="grid w-full gap-3 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
              <CardValor
                titulo="Carteira em aberto"
                valor={brl(rec.carteira.total)}
                detalhe={`${num(rec.carteira.titulos)} títulos · a vencer ${brl(rec.carteira.aVencer)}`}
                carregando={false}
                cor="bg-blue-50 dark:bg-blue-950/20"
              />
              <CardValor
                titulo="Vencido"
                valor={brl(rec.carteira.vencido)}
                detalhe={`${num(rec.carteira.clientesVencidos)} clientes · ${brl(rec.carteira.vencidoMaisAno)} há mais de 1 ano`}
                carregando={false}
                cor="bg-red-50 dark:bg-red-950/20"
              />
              <CardValor
                titulo="Inadimplência"
                valor={pct(rec.carteira.inadimplenciaPct)}
                detalhe={`${pct(rec.carteira.inadimplenciaRecentePct)} sem os vencidos há mais de 1 ano`}
                carregando={false}
                cor="bg-amber-50 dark:bg-amber-950/20"
              />
              <CardValor
                titulo="A receber – próximos 7 dias"
                valor={brl(rec.carteira.prox7)}
                detalhe={`hoje ${brl(rec.carteira.venceHoje)} · 30 dias ${brl(rec.carteira.prox30)}`}
                carregando={false}
                cor="bg-blue-50 dark:bg-blue-950/20"
              />
              <CardValor
                titulo={`Recebido – ${textoPeriodo}`}
                valor={brl(rec.recebido.valor)}
                detalhe={`${num(rec.recebido.baixas)} baixas`}
                carregando={false}
                cor="bg-green-50 dark:bg-green-950/20"
              >
                <Tendencia
                  atual={rec.recebido.valor}
                  anterior={rec.recebido.anterior}
                />
              </CardValor>
              <CardValor
                titulo="Prazo médio de recebimento"
                valor={dias(rec.prazos.pmr)}
                detalhe={`${pct(rec.prazos.emDiaPct, 0)} recebido em dia · atraso médio ${dias(rec.prazos.atrasoMedio)}`}
                carregando={false}
                cor="bg-blue-50 dark:bg-blue-950/20"
              />
            </div>
          </div>
        )}
        {ver('receber') && rec && (
          <div className="grid w-full gap-3 grid-cols-1 md:grid-cols-2 xl:grid-cols-3 xl:[&>*]:h-[22rem]">
            <Aging
              titulo="Vencimentos por faixa"
              descricao="Saldo em aberto pelos dias de atraso"
              faixas={rec.faixas}
              carregando={false}
            />
            <ListaRanking
              titulo="Maiores devedores"
              descricao="Saldo vencido por cliente"
              itens={rec.devedores.map((d) => ({
                chave: d.codcli,
                titulo: d.nome,
                sub: d.codcli,
                valor: d.valor,
                extra: `${num(d.titulos)} títulos · até ${num(d.maiorAtraso)} dias`,
              }))}
              carregando={false}
              vazio="Nenhum cliente com título vencido."
            />
            <ListaRanking
              titulo="Recebimentos por forma"
              descricao={`Baixas – ${periodoMin}`}
              itens={rec.porForma.map((f) => ({
                chave: f.forma,
                titulo: f.forma,
                valor: f.valor,
              }))}
              carregando={false}
              vazio="Nenhum recebimento no período."
            />
          </div>
        )}

        {/* ───────────── Contas a pagar ───────────── */}
        {ver('pagar') && pag && (
          <div>
            <TituloSetor
              titulo="Contas a pagar"
              detalhe="posição de hoje; pagamentos no período"
            />
            <div className="grid w-full gap-3 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
              <CardValor
                titulo="Em aberto"
                valor={brl(pag.aberto.total)}
                detalhe={`${num(pag.aberto.titulos)} títulos · a vencer ${brl(pag.aberto.aVencer)}`}
                carregando={false}
                cor="bg-blue-50 dark:bg-blue-950/20"
              />
              <CardValor
                titulo="Vencido"
                valor={brl(pag.aberto.vencido)}
                detalhe={`${num(pag.aberto.titulosVencidos)} títulos · ${brl(pag.aberto.vencidoMaisAno)} há mais de 1 ano`}
                carregando={false}
                cor="bg-red-50 dark:bg-red-950/20"
              />
              <CardValor
                titulo="A pagar – próximos 7 dias"
                valor={brl(pag.aberto.prox7)}
                detalhe={`hoje ${brl(pag.aberto.venceHoje)}`}
                carregando={false}
                cor="bg-amber-50 dark:bg-amber-950/20"
              />
              <CardValor
                titulo="A pagar – próximos 30 dias"
                valor={brl(pag.aberto.prox30)}
                detalhe="títulos a vencer"
                carregando={false}
                cor="bg-blue-50 dark:bg-blue-950/20"
              />
              <CardValor
                titulo={`Pago – ${textoPeriodo}`}
                valor={brl(pag.pago.valor)}
                detalhe={`${num(pag.pago.pagamentos)} pagamentos · transferências à parte ${brl(pag.pago.transferencias)}`}
                carregando={false}
                cor="bg-green-50 dark:bg-green-950/20"
              >
                <Tendencia
                  atual={pag.pago.valor}
                  anterior={pag.pago.anterior}
                />
              </CardValor>
              <CardValor
                titulo="Prazo médio de pagamento"
                valor={dias(pag.prazos.pmp)}
                detalhe={`${pct(pag.prazos.emDiaPct, 0)} pago em dia · atraso médio ${dias(pag.prazos.atrasoMedio)}`}
                carregando={false}
                cor="bg-blue-50 dark:bg-blue-950/20"
              />
            </div>
          </div>
        )}
        {ver('pagar') && pag && (
          <div className="grid w-full gap-3 grid-cols-1 md:grid-cols-2 xl:grid-cols-4 xl:[&>*]:h-[22rem]">
            <Aging
              titulo="Vencimentos por faixa"
              descricao="Saldo em aberto pelos dias de atraso"
              faixas={pag.faixas}
              carregando={false}
            />
            <Painel
              titulo="Agenda de pagamentos"
              descricao="Vencidos há até 30 dias e os que vencem em 7 dias"
            >
              {pag.agenda.length ? (
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-card">
                    <tr>
                      <th className={th}>Venc.</th>
                      <th className={th}>Credor</th>
                      <th className={`${th} text-right`}>Valor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pag.agenda.map((a) => (
                      <tr key={a.codigo} className="border-t border-border">
                        <td
                          className={`${td} whitespace-nowrap ${a.dias > 0 ? 'text-red-600 dark:text-red-400' : ''}`}
                        >
                          {diaMes(a.vencimento)}
                        </td>
                        <td className={`${td} leading-tight`}>
                          {a.credor}
                          {a.nf && (
                            <span className="text-muted-foreground">
                              {' '}
                              · NF {a.nf}
                            </span>
                          )}
                        </td>
                        <td className={`${td} text-right whitespace-nowrap`}>
                          {brl(a.valor)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <Vazio
                  carregando={false}
                  texto="Nada vencendo nos próximos dias."
                />
              )}
            </Painel>
            <ListaRanking
              titulo="Despesas por conta financeira"
              descricao={`Pagamentos – ${periodoMin}`}
              itens={pag.porConta.map((c) => ({
                chave: c.conta,
                titulo: c.conta,
                valor: c.valor,
              }))}
              carregando={false}
              vazio="Nenhum pagamento no período."
            />
            <ListaRanking
              titulo="Maiores credores"
              descricao="Saldo em aberto por credor"
              itens={pag.credores.map((c) => ({
                chave: c.codigo,
                titulo: c.nome,
                sub: c.codigo,
                valor: c.valor,
                extra:
                  c.vencido > 0
                    ? `vencido ${brl(c.vencido)}`
                    : `próximo ${dataBR(c.proximo ?? '')}`,
              }))}
              carregando={false}
              vazio="Nenhum título em aberto."
            />
          </div>
        )}

        {/* ───────────── Caixa ───────────── */}
        {ver('caixa') && cx === null && dados && (
          <Alert className="flex-shrink-0">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              O caixa do sistema web ainda não está em uso nesta filial.
            </AlertDescription>
          </Alert>
        )}
        {ver('caixa') && cx && (
          <div>
            <TituloSetor
              titulo="Caixa"
              detalhe="caixas do sistema web; abertos agora e movimento no período"
            />
            <div className="grid w-full gap-3 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
              <CardValor
                titulo="Caixas abertos"
                valor={num(cx.abertas.length)}
                detalhe={`${num(cx.abertas.filter((a) => a.diasAberto >= 1).length)} abertos desde outro dia`}
                carregando={false}
                cor={
                  cx.abertas.some((a) => a.diasAberto >= 1)
                    ? 'bg-amber-50 dark:bg-amber-950/20'
                    : 'bg-blue-50 dark:bg-blue-950/20'
                }
              />
              <CardValor
                titulo={`Recebido no caixa – ${textoPeriodo}`}
                valor={brl(cx.recebido.valor)}
                detalhe={`${num(cx.recebido.qtd)} recebimentos`}
                carregando={false}
                cor="bg-green-50 dark:bg-green-950/20"
              />
              <CardValor
                titulo="Sangrias"
                valor={brl(cx.sangrias.valor)}
                detalhe={`${num(cx.sangrias.qtd)} retiradas`}
                carregando={false}
                cor="bg-blue-50 dark:bg-blue-950/20"
              />
              <CardValor
                titulo="Suprimentos"
                valor={brl(cx.suprimentos.valor)}
                detalhe={`${num(cx.suprimentos.qtd)} reforços de troco`}
                carregando={false}
                cor="bg-blue-50 dark:bg-blue-950/20"
              />
              <CardValor
                titulo="Caixas fechados"
                valor={num(cx.fechamentos.fechadas)}
                detalhe={`${num(cx.fechamentos.comQuebra)} com quebra · ${num(cx.fechamentos.forcados)} forçados`}
                carregando={false}
                cor="bg-blue-50 dark:bg-blue-950/20"
              />
              <CardValor
                titulo="Quebra de caixa"
                valor={brl(cx.fechamentos.faltas + cx.fechamentos.sobras)}
                detalhe={`faltas ${brl(cx.fechamentos.faltas)} · sobras ${brl(cx.fechamentos.sobras)}`}
                carregando={false}
                cor={
                  cx.fechamentos.faltas < 0
                    ? 'bg-red-50 dark:bg-red-950/20'
                    : 'bg-blue-50 dark:bg-blue-950/20'
                }
              />
            </div>
          </div>
        )}
        {ver('caixa') && cx && (
          <div className="grid w-full gap-3 grid-cols-1 md:grid-cols-2 xl:grid-cols-3 xl:[&>*]:h-[20rem]">
            <Painel
              titulo="Caixas abertos agora"
              descricao="Dinheiro esperado na gaveta = troco + entradas − sangrias"
            >
              {cx.abertas.length ? (
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-card">
                    <tr>
                      <th className={th}>Operador</th>
                      <th className={th}>Aberto em</th>
                      <th className={`${th} text-right`}>Dinheiro</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cx.abertas.map((a) => (
                      <tr key={a.id} className="border-t border-border">
                        <td className={td}>
                          {a.operador}
                          <span className="text-muted-foreground">
                            {' '}
                            · conta {a.conta}
                          </span>
                        </td>
                        <td
                          className={`${td} whitespace-nowrap ${a.diasAberto >= 1 ? 'text-amber-600 dark:text-amber-400' : ''}`}
                        >
                          {dataBR(a.abertoEm.slice(0, 10))}{' '}
                          {a.abertoEm.slice(11)}
                          {a.diasAberto >= 1 && ` (${num(a.diasAberto)} d)`}
                        </td>
                        <td className={`${td} text-right whitespace-nowrap`}>
                          {brl(a.dinheiroEsperado)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <Vazio carregando={false} texto="Nenhum caixa aberto." />
              )}
            </Painel>
            <ListaRanking
              titulo="Recebido no caixa por forma"
              descricao={`Recebimentos – ${periodoMin}`}
              itens={cx.porForma.map((f) => ({
                chave: f.forma,
                titulo: f.forma,
                valor: f.valor,
              }))}
              carregando={false}
              vazio="Nenhum recebimento no caixa no período."
            />
            <Painel
              titulo="Fechamentos com quebra"
              descricao="Maiores diferenças entre o esperado e o contado"
            >
              {cx.quebras.length ? (
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-card">
                    <tr>
                      <th className={th}>Fechado</th>
                      <th className={th}>Operador</th>
                      <th className={`${th} text-right`}>Quebra</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cx.quebras.map((q) => (
                      <tr key={q.id} className="border-t border-border">
                        <td className={`${td} whitespace-nowrap`}>
                          {dataBR(q.fechadoEm)}
                        </td>
                        <td className={td}>
                          {q.operador}
                          {q.forcado && (
                            <span className="text-muted-foreground">
                              {' '}
                              · forçado
                            </span>
                          )}
                        </td>
                        <td
                          className={`${td} text-right whitespace-nowrap ${q.quebra < 0 ? 'text-red-600 dark:text-red-400' : 'text-green-600 dark:text-green-400'}`}
                        >
                          {brl(q.quebra)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <Vazio carregando={false} texto="Nenhuma quebra no período." />
              )}
            </Painel>
          </div>
        )}

        {/* ───────────── Faturamento ───────────── */}
        {ver('faturamento') && fat && (
          <div>
            <TituloSetor
              titulo="Faturamento"
              detalhe="notas de venda a clientes (sem transferências e remessas)"
            />
            <div className="grid w-full gap-3 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
              <CardValor
                titulo={`Faturado – ${textoPeriodo}`}
                valor={brl(fat.periodo.valor)}
                detalhe={`${num(fat.periodo.notas)} notas · ${num(fat.periodo.clientes)} clientes`}
                carregando={false}
                cor="bg-blue-50 dark:bg-blue-950/20"
              >
                <Tendencia
                  atual={fat.periodo.valor}
                  anterior={fat.anterior?.valor}
                />
              </CardValor>
              <CardValor
                titulo="Faturado hoje"
                valor={brl(fat.hoje.valor)}
                detalhe={`${num(fat.hoje.notas)} notas`}
                carregando={false}
                cor="bg-blue-50 dark:bg-blue-950/20"
              />
              <CardValor
                titulo="Ticket médio por nota"
                valor={brl(fat.periodo.ticket)}
                detalhe={
                  fat.anterior ? `antes ${brl(fat.anterior.ticket)}` : ''
                }
                carregando={false}
                cor="bg-blue-50 dark:bg-blue-950/20"
              >
                <Tendencia
                  atual={fat.periodo.ticket}
                  anterior={fat.anterior?.ticket}
                />
              </CardValor>
              <CardValor
                titulo="Notas canceladas"
                valor={brl(fat.periodo.canceladas.valor)}
                detalhe={`${num(fat.periodo.canceladas.notas)} notas no período`}
                carregando={false}
                cor={
                  fat.periodo.canceladas.notas
                    ? 'bg-amber-50 dark:bg-amber-950/20'
                    : 'bg-blue-50 dark:bg-blue-950/20'
                }
              />
              <CardValor
                titulo="Impostos destacados"
                valor={brl(totalImpostos)}
                detalhe={`${pct(fat.periodo.valor ? (totalImpostos / fat.periodo.valor) * 100 : null)} do faturado`}
                carregando={false}
                cor="bg-blue-50 dark:bg-blue-950/20"
              />
              <CardValor
                titulo="Outras saídas"
                valor={brl(fat.periodo.outrasSaidas)}
                detalhe="transferências, remessas e doc. interno"
                carregando={false}
                cor="bg-blue-50 dark:bg-blue-950/20"
              />
            </div>
          </div>
        )}
        {ver('faturamento') && fat && (
          <div className="grid w-full gap-3 grid-cols-1 xl:grid-cols-3">
            <div className="xl:col-span-2">
              <GraficoBarrasLinha
                titulo="Faturamento – últimos 12 meses"
                descricao="Notas de venda a clientes; a linha é o valor das notas canceladas no mês."
                data={fat.serie.map((s) => ({ ...s, label: mesCurto(s.mes) }))}
                barras={[{ chave: 'valor', nome: 'Faturado', cor: '#347AB6' }]}
                linha={{
                  chave: 'cancelado',
                  nome: 'Cancelado',
                  cor: '#dc2626',
                }}
                carregando={false}
              />
            </div>
            <Painel
              titulo="Por documento e impostos"
              descricao={`Faturado – ${periodoMin}`}
            >
              <table className="w-full text-xs">
                <tbody>
                  {fat.porTipo.map((t) => (
                    <tr key={t.tipo} className="border-b border-border">
                      <td className={td}>{t.tipo}</td>
                      <td className={`${td} text-right text-muted-foreground`}>
                        {num(t.notas)} notas
                      </td>
                      <td className={`${td} text-right whitespace-nowrap`}>
                        {brl(t.valor)}
                      </td>
                    </tr>
                  ))}
                  {(
                    [
                      ['ICMS', fat.impostos.icms],
                      ['ICMS ST', fat.impostos.st],
                      ['IPI', fat.impostos.ipi],
                      ['PIS', fat.impostos.pis],
                      ['COFINS', fat.impostos.cofins],
                      ['FCP', fat.impostos.fcp],
                    ] as [string, number][]
                  ).map(([nome, v], i) => (
                    <tr
                      key={nome}
                      className={i === 0 ? 'border-t-2 border-border' : ''}
                    >
                      <td className={`${td} text-muted-foreground`} colSpan={2}>
                        {nome}
                      </td>
                      <td className={`${td} text-right whitespace-nowrap`}>
                        {brl(v)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Painel>
          </div>
        )}
      </div>
    </div>
  );
};

export default DashboardFinanceiro;
