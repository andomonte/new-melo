'use client';
// Gráfico de barras com linha opcional (fluxo de caixa, realizado, faturamento mensal).
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  ChartConfig,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/chart';
import { valorCurto } from '@/components/common/dashboard/formato';

export type Serie = { chave: string; nome: string; cor: string };

const brl = (v: number) =>
  Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function GraficoBarrasLinha({
  titulo,
  descricao,
  data,
  eixoX = 'label',
  barras,
  linha,
  carregando,
  altura = 240,
}: {
  titulo: string;
  descricao?: string;
  data?: Record<string, any>[];
  eixoX?: string;
  barras: Serie[];
  linha?: Serie;
  carregando: boolean;
  altura?: number;
}) {
  const config = Object.fromEntries(
    [...barras, ...(linha ? [linha] : [])].map((s) => [
      s.chave,
      { label: s.nome, color: s.cor },
    ]),
  ) satisfies ChartConfig;
  const nomes = Object.fromEntries(
    [...barras, ...(linha ? [linha] : [])].map((s) => [s.chave, s.nome]),
  );
  return (
    <Card className="w-full h-full bg-card">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{titulo}</CardTitle>
        {descricao && (
          <CardDescription className="text-xs">{descricao}</CardDescription>
        )}
      </CardHeader>
      <CardContent>
        {carregando ? (
          <div
            className="w-full flex items-center justify-center bg-muted/50 animate-pulse rounded-lg"
            style={{ height: altura }}
          >
            <p className="text-sm text-muted-foreground">
              Carregando gráfico...
            </p>
          </div>
        ) : (
          <ChartContainer
            config={config}
            className="aspect-auto w-full"
            style={{ height: altura }}
          >
            <ComposedChart
              data={data}
              margin={{ top: 5, right: 10, left: 0, bottom: 0 }}
            >
              <CartesianGrid
                vertical={false}
                strokeDasharray="3 3"
                stroke="hsl(var(--border))"
              />
              <XAxis
                dataKey={eixoX}
                tickLine={false}
                axisLine={false}
                tickMargin={6}
                fontSize={11}
                interval={0}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={56}
                fontSize={11}
                tickFormatter={(v: number) => valorCurto(v)}
              />
              <ReferenceLine y={0} stroke="hsl(var(--border))" />
              <ChartTooltip
                cursor={false}
                content={
                  <ChartTooltipContent
                    className="bg-popover border border-border shadow-lg"
                    formatter={(value, name) => [
                      brl(Number(value)),
                      ` ${nomes[String(name)] ?? name}`,
                    ]}
                  />
                }
              />
              <ChartLegend content={<ChartLegendContent />} />
              {barras.map((b) => (
                <Bar
                  key={b.chave}
                  dataKey={b.chave}
                  fill={`var(--color-${b.chave})`}
                  radius={[4, 4, 0, 0]}
                />
              ))}
              {linha && (
                <Line
                  dataKey={linha.chave}
                  type="monotone"
                  stroke={`var(--color-${linha.chave})`}
                  strokeWidth={2}
                  dot={{ r: 3, fill: `var(--color-${linha.chave})` }}
                />
              )}
            </ComposedChart>
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  );
}
