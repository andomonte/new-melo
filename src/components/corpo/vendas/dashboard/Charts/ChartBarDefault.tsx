'use client';

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/chart';
import { valorCurto } from '@/components/common/dashboard/formato';

export const description = 'A bar chart showing commission data';

type ComissaoData = {
  month: string;
  comissao: number;
};

interface ChartBarDefaultProps {
  data?: ComissaoData[];
  isLoading?: boolean;
  error?: any;
  titulo?: string;
  descricao?: string;
  altura?: number;
}

const chartConfig = {
  comissao: {
    label: 'Comissão',
    theme: {
      light: '#347AB6',
      dark: '#60a5fa',
    },
  },
} satisfies ChartConfig;

export function ChartBarDefault({
  data,
  isLoading,
  error,
  titulo = 'Comissão por mês',
  descricao,
  altura = 230,
}: ChartBarDefaultProps) {
  const chartData = data ?? [];
  const vazio = !chartData.some((d) => d.comissao > 0);

  return (
    <Card className="w-full h-full flex flex-col bg-card">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{titulo}</CardTitle>
        {descricao && <CardDescription className="text-xs">{descricao}</CardDescription>}
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="h-[230px] w-full flex items-center justify-center">
            <div className="animate-pulse text-sm text-muted-foreground">
              Carregando...
            </div>
          </div>
        ) : error ? (
          <div className="h-[230px] w-full flex items-center justify-center">
            <div className="text-sm text-destructive">
              Erro ao carregar dados
            </div>
          </div>
        ) : vazio ? (
          <div className="h-[230px] w-full flex items-center justify-center">
            <div className="text-sm text-muted-foreground">
              Sem comissão no período
            </div>
          </div>
        ) : (
          <ChartContainer config={chartConfig} className="aspect-auto w-full" style={{ height: altura }}>
            <BarChart accessibilityLayer data={chartData}>
              <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
              <XAxis
                dataKey="month"
                tickLine={false}
                tickMargin={6}
                axisLine={false}
                interval={0}
                fontSize={10}
                tick={{ fill: 'hsl(var(--muted-foreground))' }}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                fontSize={12}
                tick={{ fill: 'hsl(var(--muted-foreground))' }}
                width={48}
                tickFormatter={(value: number) => valorCurto(value)}
              />
              <ChartTooltip
                cursor={false}
                content={
                  <ChartTooltipContent
                    className="bg-popover border border-border shadow-lg"
                    formatter={(value: number) => [
                      value.toLocaleString('pt-BR', {
                        style: 'currency',
                        currency: 'BRL',
                      }),
                      'Comissão',
                    ]}
                  />
                }
              />
              <Bar
                dataKey="comissao"
                fill="var(--color-comissao)"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ChartContainer>
        )}
      </CardContent>
    </Card>
  );
}
