// Formatação curta para eixos de gráfico: 12.500.000 → "12,5 mi", 150.000 → "150 mil".
export function valorCurto(v: number): string {
  const a = Math.abs(v || 0);
  const f = (x: number) => x.toLocaleString('pt-BR', { maximumFractionDigits: x < 10 ? 1 : 0 });
  if (a >= 1e6) return `${f(v / 1e6)} mi`;
  if (a >= 1e3) return `${f(v / 1e3)} mil`;
  return f(v);
}
