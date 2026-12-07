// Peças visuais comuns aos dashboards (Vendas, Compras): formatação, cards, painéis e listas ordenadas.
import React from 'react';
import { Minus, TrendingDown, TrendingUp } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export const brl = (v: number) =>
  (v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const num = (v: number) => (v ?? 0).toLocaleString('pt-BR');
export const pct = (v: number | null | undefined, casas = 1) =>
  v == null ? '—' : `${v.toLocaleString('pt-BR', { maximumFractionDigits: casas })}%`;
// data 'YYYY-MM-DD' → 'DD/MM/YYYY' sem passar por Date (evita cair no dia anterior)
export const dataBR = (d?: string) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');
export const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const nomeMes = (d?: string) => (d ? MESES[Number(d.slice(5, 7)) - 1] : '');

export function variacao(atual: number, anterior: number | undefined | null) {
  if (anterior == null) return null;
  if (!anterior) return atual ? { pct: null, sobe: true } : { pct: 0, sobe: null };
  const p = ((atual - anterior) / anterior) * 100;
  return { pct: p, sobe: Math.abs(p) < 0.05 ? null : p > 0 };
}

export function Tendencia({ atual, anterior, pontos }: { atual: number; anterior?: number | null; pontos?: boolean }) {
  // pontos: compara diferença em pontos percentuais (para margem), não variação relativa
  let v = variacao(atual, anterior);
  if (pontos && anterior != null) {
    const d = atual - anterior;
    v = { pct: d, sobe: Math.abs(d) < 0.05 ? null : d > 0 };
  }
  if (!v) return null;
  const Icone = v.sobe === null ? Minus : v.sobe ? TrendingUp : TrendingDown;
  const cor =
    v.sobe === null
      ? 'text-muted-foreground'
      : v.sobe
        ? 'text-green-600 dark:text-green-400'
        : 'text-red-600 dark:text-red-400';
  return (
    <span className={`flex items-center gap-1 text-xs whitespace-nowrap ${cor}`}>
      <Icone className="h-4 w-4" />
      {v.pct === null
        ? 'sem base anterior'
        : `${v.pct > 0 ? '+' : ''}${v.pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}${pontos ? ' p.p.' : '%'}`}
    </span>
  );
}

export function CardValor({
  titulo,
  valor,
  detalhe,
  carregando,
  cor,
  children,
}: {
  titulo: string;
  valor: string;
  detalhe?: string;
  carregando: boolean;
  cor: string;
  children?: React.ReactNode;
}) {
  return (
    <Card className={`w-full ${cor}`}>
      <CardContent className="flex flex-col gap-0.5 p-3">
        <span className="text-xs font-medium text-muted-foreground">{titulo}</span>
        {carregando ? (
          <div className="h-6 w-28 animate-pulse rounded-md bg-muted" />
        ) : (
          <div className="text-xl font-semibold text-foreground">{valor}</div>
        )}
        <div className="flex items-center justify-between gap-2 min-h-[1rem]">
          <span className="text-[11px] text-muted-foreground truncate" title={detalhe}>
            {!carregando && detalhe}
          </span>
          {!carregando && children}
        </div>
      </CardContent>
    </Card>
  );
}

/** Barra de progresso simples (0–100%; verde quando chega a 100%). */
export function Barra({ valor, cor = 'bg-[#347AB6]' }: { valor: number; cor?: string }) {
  const w = Math.max(0, Math.min(100, valor));
  return (
    <div className="h-2 w-full rounded bg-muted">
      <div className={`h-2 rounded ${valor >= 100 ? 'bg-green-600' : cor}`} style={{ width: `${w}%` }} />
    </div>
  );
}

export function Painel({
  titulo,
  descricao,
  acao,
  children,
}: {
  titulo: string;
  descricao?: string;
  acao?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Card className="w-full h-full bg-card flex flex-col">
      <CardHeader className="pb-2 flex flex-row items-start justify-between space-y-0 gap-2">
        <div>
          <CardTitle className="text-base">{titulo}</CardTitle>
          {descricao && <CardDescription className="text-xs">{descricao}</CardDescription>}
        </div>
        {acao}
      </CardHeader>
      <CardContent className="flex-1 flex flex-col gap-2 overflow-y-auto">{children}</CardContent>
    </Card>
  );
}

export type ItemRanking = { chave: string; titulo: string; sub?: string; valor: number; extra?: string };

/** Lista ordenada com barra proporcional ao maior valor; o nome aparece inteiro (quebra linha). */
export function ListaRanking({
  titulo,
  descricao,
  itens,
  carregando,
  vazio,
}: {
  titulo: string;
  descricao?: string;
  itens: ItemRanking[];
  carregando: boolean;
  vazio: string;
}) {
  const max = Math.max(...itens.map((i) => i.valor), 0) || 1;
  const total = itens.reduce((t, i) => t + i.valor, 0) || 1;
  return (
    <Painel titulo={titulo} descricao={descricao}>
      {carregando ? (
        Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-7 w-full bg-muted rounded animate-pulse" />
        ))
      ) : itens.length ? (
        itens.map((it, i) => (
          <div key={it.chave} className="flex flex-col gap-0.5">
            <div className="flex items-start justify-between gap-2 text-xs">
              <span className="text-foreground leading-tight" title={it.titulo}>
                <span className="text-muted-foreground mr-1">{i + 1}.</span>
                {it.titulo}
                {it.sub && <span className="text-muted-foreground"> · {it.sub}</span>}
              </span>
              <span className="whitespace-nowrap font-medium">{brl(it.valor)}</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="h-1.5 flex-1 rounded bg-muted">
                <div className="h-1.5 rounded bg-[#347AB6]" style={{ width: `${(it.valor / max) * 100}%` }} />
              </div>
              <span className="text-[10px] text-muted-foreground whitespace-nowrap min-w-[7rem] text-right">
                {it.extra ?? pct((it.valor / total) * 100)}
              </span>
            </div>
          </div>
        ))
      ) : (
        <p className="text-center py-4 text-sm text-muted-foreground">{vazio}</p>
      )}
    </Painel>
  );
}
