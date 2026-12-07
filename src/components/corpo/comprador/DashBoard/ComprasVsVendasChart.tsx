'use client';
// Compras (notas de entrada) × custo das vendas (CMV), mês a mês.
// Comprar acima do CMV por vários meses = estoque crescendo; abaixo = estoque baixando.
import { Bar, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from 'recharts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  ChartConfig,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/chart';
import { valorCurto } from '@/components/common/dashboard/formato';

const chartConfig = {
  compras: { label: 'Compras', theme: { light: '#347AB6', dark: '#60a5fa' } },
  cmv: { label: 'Custo das vendas', theme: { light: '#1f2937', dark: '#e5e7eb' } },
} satisfies ChartConfig;

export function ComprasVsVendasChart({
  data,
  isLoading,
  altura = 240,
}: {
  data?: { label: string; compras: number; cmv: number }[];
  isLoading: boolean;
  altura?: number;
}) {
  const totalCompras = (data ?? []).reduce((t, x) => t + x.compras, 0);
  const totalCmv = (data ?? []).reduce((t, x) => t + x.cmv, 0);
  const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
  return (
    <Card className="w-full h-full bg-card">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Compras × custo das vendas</CardTitle>
        <CardDescription className="text-xs">
          Últimos 12 meses · comprado {brl(totalCompras)} · custo do que foi vendido {brl(totalCmv)}
          {totalCmv > 0 && ` · relação ${(totalCompras / totalCmv).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="w-full flex items-center justify-center bg-muted/50 animate-pulse rounded-lg" style={{ height: altura }}>
            <p className="text-sm text-muted-foreground">Carregando gráfico...</p>
          </div>
        ) : (
          <ChartContainer config={chartConfig} className="aspect-auto w-full" style={{ height: altura }}>
            <ComposedChart data={data} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={6} fontSize={11} interval={0} />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={56}
                fontSize={11}
                tickFormatter={(v: number) => valorCurto(v)}
              />
              <ChartTooltip
                cursor={false}
                content={
                  <ChartTooltipContent
                    className="bg-popover border border-border shadow-lg"
                    formatter={(value, name) => [
                      Number(value).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }),
                      name === 'compras' ? ' Compras' : ' Custo das vendas',
                    ]}
                  />
                }
              />
              <ChartLegend content={<ChartLegendContent />} />
              <Bar dataKey="compras" fill="var(--color-compras)" radius={[4, 4, 0, 0]} />
              <Line
                dataKey="cmv"
                type="monotone"
                stroke="var(--color-cmv)"
                strokeWidth={2}
                strokeDasharray="5 5"
                dot={{ r: 3, fill: 'var(--color-cmv)' }}
              />
            </ComposedChart>
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  );
}
