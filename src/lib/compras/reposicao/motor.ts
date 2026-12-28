// Motor da Reposição de Estoque — porte linha a linha da referência Python do módulo 4223 do SAV
// ("Relatório 4223 - Reposição de Estoque - Manaus", páginas 10 a 16). Os testes das páginas 9, 17 e 18
// estão em __tests__/motor.test.ts e precisam passar sem tolerância (só a cobertura extrapolada tem 1e-9).
//
// Fidelidade numérica, como a especificação exige:
//  - previsão em ponto flutuante de 64 bits, na mesma ordem de operações (o number do JS = float do Python);
//  - round() do Python arredonda empate para o par (2,5 → 2): arredPar();
//  - valores em reais em decimal exato com empate para longe de zero (ROUND_HALF_UP do Decimal):
//    aqui BigInt com 8 casas (Dec), arred() e divArred();
//  - instantes "ingênuos" (sem fuso), como datetime do Python: um Date cujo valor em UTC é a hora local de
//    Manaus. Nunca usar getHours()/getDate() locais aqui — só os getUTC*.
//
// Diferença só de desempenho: a cobertura procura o 1º dia j em 1..360 com arredPar(F(j)) >= E. Quando
// nenhuma venda mensal é negativa, F é não decrescente e a busca é binária (mesmo resultado); senão, dia a dia.

// ───────────── decimal exato (valor × 10^8) ─────────────
export type Dec = bigint;
const ESC = 8;
// sem literais 10n e sem ** com BigInt (o tsconfig tem target ES2015)
const B0 = BigInt(0);
const B1 = BigInt(1);
const B2 = BigInt(2);
const pot = (n: number) => BigInt('1' + '0'.repeat(n));
const UM = pot(ESC);
const abs = (x: bigint) => (x < B0 ? -x : x);
const sinal = (x: bigint) => (x < B0 ? -B1 : B1);

/** valor(x) da referência: Decimal(str(x)), ausente = 0. */
export function valor(x: string | number | bigint | null | undefined): Dec {
  if (x == null) return B0;
  if (typeof x === 'bigint') return x * UM; // inteiro
  let s = typeof x === 'number' ? numeroParaTexto(x) : String(x).trim();
  if (!s) return B0;
  let neg = false;
  if (s[0] === '-' || s[0] === '+') {
    neg = s[0] === '-';
    s = s.slice(1);
  }
  const [int, frac = ''] = s.split('.');
  let v = BigInt(int || '0') * UM + BigInt((frac + '0'.repeat(ESC)).slice(0, ESC) || '0');
  // mais de 8 casas: arredonda (não acontece com preços de venda)
  if (frac.length > ESC && Number(frac[ESC]) >= 5) v += B1;
  return neg ? -v : v;
}
function numeroParaTexto(x: number): string {
  // str(float) do Python e String(number) do JS dão a mesma representação mais curta; evita notação 1e-7
  const s = String(x);
  return /e/i.test(s) ? x.toFixed(ESC + 2) : s;
}
/** financeiro(x, casas): arredonda com empate para longe de zero. */
export function arred(d: Dec, casas = 0): Dec {
  const f = pot(ESC - casas);
  let q = d / f;
  const r = d % f;
  if (abs(r) * B2 >= f) q += sinal(d);
  return q * f;
}
/** financeiro(a / b, casas) com a divisão exata. */
export function divArred(a: Dec, b: Dec, casas = 0): Dec {
  const num = a * pot(casas);
  let q = num / b;
  const r = num % b;
  if (abs(r) * B2 >= abs(b)) q += sinal(num) * sinal(b);
  return q * pot(ESC - casas);
}
export const decInt = (n: number): Dec => BigInt(n) * UM;
export const mulInt = (n: number, d: Dec): Dec => BigInt(n) * d;
export function decNum(d: Dec): number {
  return Number(decTexto(d));
}
export function decTexto(d: Dec): string {
  const neg = d < B0;
  const a = abs(d);
  const int = a / UM;
  const frac = (a % UM).toString().padStart(ESC, '0').replace(/0+$/, '');
  return `${neg ? '-' : ''}${int}${frac ? '.' + frac : ''}`;
}

// ───────────── utilidades ─────────────
/** round() do Python para float: empate vai para o par. */
export function arredPar(x: number): number {
  const f = Math.floor(x);
  const dif = x - f;
  if (dif > 0.5) return f + 1;
  if (dif < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}
const DIA_MS = 86400000;
/** Instante "ingênuo" (hora local), como datetime do Python. Mês de 1 a 12. */
export function instante(ano: number, mes: number, dia: number, h = 0, mi = 0, s = 0): Date {
  return new Date(Date.UTC(ano, mes - 1, dia, h, mi, s));
}
const somaDias = (t: Date, dias: number) => new Date(t.getTime() + dias * DIA_MS);
const diasNoMes = (ano: number, mes1a12: number) => new Date(Date.UTC(ano, mes1a12, 0)).getUTCDate();
/** Data civil 'YYYY-MM-DD' ou Date → {ano, mes, dia}. */
type DataCivil = { ano: number; mes: number; dia: number };
function civil(d: Date | string): DataCivil {
  if (typeof d === 'string') {
    const [a, m, x] = d.slice(0, 10).split('-').map(Number);
    return { ano: a, mes: m, dia: x };
  }
  return { ano: d.getUTCFullYear(), mes: d.getUTCMonth() + 1, dia: d.getUTCDate() };
}

// ───────────── entradas ─────────────
export type Venda = [competencia: Date | string, quantidade: number | null, preco: string | number | null];
export type Pedido = [pedida: number | null, entregue: number | null, prevista: Date | null, ultimo: Date | null];
export type Item = {
  codigo: string;
  estoque: number | null;
  origem: string | null;
  vendas: Venda[];
  pedidos: Pedido[];
  segmento?: string | null;
  marca?: string | null;
  grupo?: string | null;
};
export type Parametros = {
  prazoNacional: number;
  prazoInternacional: number;
  pctSobra: number; // 120
  pctFalta: number; // 80
  valorMinimo: Dec; // 400
  diasIminente: number; // 3
  diasBreve: number; // 10
};
export const PARAMETROS_SAV: Parametros = {
  prazoNacional: 45,
  prazoInternacional: 150,
  pctSobra: 120,
  pctFalta: 80,
  valorMinimo: decInt(400),
  diasIminente: 3,
  diasBreve: 10,
};

// ───────────── página 11: vendas e preço ─────────────
function ultimoDia(d: DataCivil) {
  return diasNoMes(d.ano, d.mes);
}
export function indiceMes(hoje: DataCivil, mes: DataCivil): number {
  const meses = (hoje.ano - mes.ano) * 12 + hoje.mes - mes.mes;
  if (hoje.dia === mes.dia) return meses;
  if (hoje.dia === ultimoDia(hoje) && mes.dia === ultimoDia(mes)) return meses;
  return Math.trunc(meses + (hoje.dia - mes.dia) / 31);
}
export function prepararVendas(agora: Date, vendas: Venda[]): { m: number[]; p: Dec } {
  const maiores = new Map<number, number>();
  let total = 0;
  let receita: Dec = B0;
  const hoje = civil(agora);
  for (const [mes, qtd, preco] of vendas) {
    const i = indiceMes(hoje, civil(mes));
    const q = Math.trunc(Number(qtd ?? 0));
    if (i >= 0 && i < 16) maiores.set(i, Math.max(maiores.has(i) ? maiores.get(i)! : q, q));
    total += q;
    receita += mulInt(q, valor(preco));
  }
  const m = Array.from({ length: 16 }, (_, i) => maiores.get(i) ?? 0);
  const p = total > 0 ? divArred(receita, decInt(total), 2) : B0;
  return { m, p };
}

// ───────────── página 12: pedidos ─────────────
/** Produto importado (prazo internacional): com pedidos, só 'S' maiúsculo; sem linhas, aceita minúscula. */
export function ehInternacional(origem: string | null, temPedidos: boolean): boolean {
  const marca = origem || '';
  return temPedidos ? marca === 'S' : marca.toUpperCase() === 'S';
}

export function prepararPedidos(
  agora: Date,
  origem: string | null,
  pedidos: Pedido[],
  par: Parametros = PARAMETROS_SAV,
): { L: number; P: number; R30: number } {
  // Sem linhas, a marca de origem do cadastro aceita minúsculas.
  const internacional = ehInternacional(origem, pedidos.length > 0);
  const L = internacional ? par.prazoInternacional : par.prazoNacional;
  let P = 0;
  let R30 = 0;
  const fim = somaDias(agora, 30).getTime();
  const t = agora.getTime();
  for (const [pedida, entregue, prevista, ultimo] of pedidos) {
    const saldo = (pedida || 0) - (entregue || 0);
    P += saldo;
    if (prevista != null && t < prevista.getTime() && prevista.getTime() < fim) {
      R30 += saldo;
    } else if (ultimo != null) {
      const estimada = somaDias(ultimo, L).getTime();
      if (somaDias(agora, -L).getTime() < estimada && estimada < fim) R30 += saldo;
    }
  }
  return { L, P, R30 };
}

// ───────────── páginas 12 e 13: previsão ─────────────
export type Previsao = ((d: number) => number) & { metodo: 'RECENTE' | 'SAZONAL'; variacao: number; naoNegativa: boolean };

export function criarPrevisao(agora: Date, mensais: number[]): Previsao {
  const ano = agora.getUTCFullYear();
  const mes = agora.getUTCMonth() + 1;
  const inicio = Date.UTC(ano, mes - 1, 1);
  // timedelta.total_seconds() / 86400, nas mesmas duas divisões
  const e = (agora.getTime() - inicio) / 1000 / 86400;
  if (e === 0) throw new Error('Informe um instante posterior ao início do mês');
  const dias: number[] = [];
  for (let i = 0; i < 16; i++) {
    const n = ano * 12 + mes - 1 - i;
    dias.push(diasNoMes(Math.floor(n / 12), (n % 12) + 1));
  }
  const vendas = mensais.map((v) => Number(v));
  vendas[0] = (vendas[0] / e) * dias[0];

  const janela = (d: number, primeiro: number, ultimo: number): number => {
    const passo = primeiro < ultimo ? 1 : -1;
    let soma = 0.0;
    for (let i = primeiro; passo === 1 ? i <= ultimo : i >= ultimo; i += passo) {
      if (d <= 0) break;
      let disponiveis = dias[i];
      if (i === primeiro) disponiveis = passo === 1 ? e : Math.max(0, dias[i] - e);
      const usar = Math.min(d, disponiveis);
      soma += (vendas[i] / dias[i]) * usar;
      d -= usar;
    }
    return soma;
  };
  const pares = [0, 1, 2].filter((i) => vendas[i] > 0 && vendas[i + 12] > 0);
  let variacao = 0.0;
  if (pares.length) {
    // sum() do Python começa em 0 (int) e soma na ordem
    let recente = 0;
    let passado = 0;
    for (const i of pares) recente += vendas[i];
    for (const i of pares) passado += vendas[i + 12];
    variacao = recente / passado - 1;
  }
  const naoNegativa = vendas.every((v) => v >= 0);
  const semBase = janela(90, 12, 15) <= 0;
  if (semBase || variacao >= 1 || variacao <= -0.5) {
    const f = ((d: number) => janela(d, 0, 11)) as Previsao;
    return Object.assign(f, { metodo: 'RECENTE' as const, variacao, naoNegativa });
  }
  const ajuste = Math.min(0.3, Math.max(-0.3, variacao));
  const sazonal = ((d: number) => {
    const base = janela(d, 12, 1);
    return base + base * ajuste;
  }) as Previsao;
  // com ajuste negativo, base + base × ajuste pode oscilar na última casa: busca dia a dia, como na referência
  return Object.assign(sazonal, { metodo: 'SAZONAL' as const, variacao, naoNegativa: naoNegativa && ajuste >= 0 });
}

// ───────────── página 14: prazo, lote e situação ─────────────
export type Plano = {
  C: number;
  W: number;
  V: number;
  Q: number;
  DL: number;
  horizontes: Record<30 | 60 | 90 | 120 | 150 | 180, number>;
};

export function planejar(F: (d: number) => number, E: number, L: number, P: number, monotona = false): Plano {
  let C = 0;
  if (E > 0) {
    let achou = 0;
    let demanda = 0;
    if (monotona) {
      // F não decrescente ⇒ arredPar(F(j)) não decrescente: 1º j com arredPar(F(j)) >= E por busca binária
      demanda = arredPar(F(360));
      if (demanda >= E) {
        let lo = 1;
        let hi = 360;
        while (lo < hi) {
          const meio = (lo + hi) >> 1;
          if (arredPar(F(meio)) >= E) hi = meio;
          else lo = meio + 1;
        }
        achou = lo;
      }
    } else {
      for (let j = 1; j <= 360; j++) {
        demanda = arredPar(F(j));
        if (demanda >= E) {
          achou = j;
          break;
        }
      }
    }
    if (achou) C = achou;
    else {
      const taxa = demanda / 360;
      C = taxa !== 0 ? Math.min(30000, E / taxa) : 30000;
    }
  }
  const estender = (h: number) => (h < 360 ? F(h) : h * (F(360) / 360));
  const W = Math.max(0, C - L);
  const A = L + W;
  const V = Math.max(0, arredPar(estender(L + A) - estender(A)));
  const Q = Math.max(0, V - P);
  const horizontes = {
    30: arredPar(F(30)),
    60: arredPar(F(60)),
    90: arredPar(F(90)),
    120: arredPar(F(120)),
    150: arredPar(F(150)),
    180: arredPar(F(180)),
  };
  return { C, W: Q > 0 ? W : 0, V, Q, DL: arredPar(F(L)), horizontes };
}

export type Situacao = 'Produto sobrando' | 'Produto faltando' | 'Reposição iminente' | 'Comprar em breve' | 'Produto ok';

export function classificar(
  H: number,
  N: number,
  preco: string | number | Dec,
  W: number,
  par: Parametros = PARAMETROS_SAV,
): [Situacao, Dec] {
  const p = typeof preco === 'bigint' ? preco : valor(preco);
  const sobra = arred(mulInt(H - N, p));
  const falta = arred(mulInt(N - H, p));
  // 5H > 6N e 5H < 4N da referência, para 120% e 80%: 100H > 120N, 100H < 80N (inteiros, exato)
  if (100 * H > par.pctSobra * N && (p === B0 || sobra > par.valorMinimo)) return ['Produto sobrando', sobra];
  if (100 * H < par.pctFalta * N && (p === B0 || falta > par.valorMinimo)) return ['Produto faltando', falta];
  if (W <= par.diasIminente) return ['Reposição iminente', B0];
  if (W <= par.diasBreve) return ['Comprar em breve', B0];
  return ['Produto ok', B0];
}

/** Situação, impacto e exposição a partir do plano (parte central de calcular()). */
export function decidir(E: number, P: number, p: Dec, plano: Plano, par: Parametros = PARAMETROS_SAV) {
  const { V, W, Q, DL } = plano;
  const H = E + P;
  const N = E > DL ? DL : E + V;
  const [situacao, impacto] = classificar(H, N, p, W, par);
  let exposicao: Dec | null = null;
  if (p > B0) {
    if (situacao === 'Produto sobrando' || situacao === 'Produto faltando') exposicao = impacto;
    else if (W <= par.diasBreve && Q > 0) exposicao = arred(mulInt(Q, p));
    else exposicao = B0;
  }
  return { H, N, situacao, impacto, exposicao };
}

// ───────────── página 15: linha de compra ─────────────
export type Resultado = Plano & {
  codigo: string;
  E: number;
  P: number;
  R30: number;
  L: number;
  M: number[];
  p: Dec;
  H: number;
  N: number;
  situacao: Situacao;
  impacto: Dec;
  exposicao: Dec | null;
  compra_valor: Dec;
  consumo_valor: Dec;
  vendas_un: number;
  vendas_valor: Dec;
  perdas_valor: Dec;
  media3: Dec;
  media12: Dec;
  metodo: 'RECENTE' | 'SAZONAL';
  variacao: number;
  segmento?: string | null;
  marca?: string | null;
  grupo?: string | null;
};

export function calcular(item: Item, agora: Date, par: Parametros = PARAMETROS_SAV): Resultado {
  const { m: M, p } = prepararVendas(agora, item.vendas);
  const { L, P, R30 } = prepararPedidos(agora, item.origem, item.pedidos, par);
  const E = Math.trunc(Number(item.estoque || 0));
  const F = criarPrevisao(agora, M);
  const plano = planejar(F, E, L, P, F.naoNegativa);
  const { H, N, situacao, impacto, exposicao } = decidir(E, P, p, plano, par);
  const D30 = plano.horizontes[30];
  const possivel = D30 > 0 ? Math.min(D30, E + R30) : 0;
  const fisico = D30 > 0 ? Math.min(D30, E) : 0;
  const preco4 = arred(p, 4);
  const soma = (a: number[]) => a.reduce((t, x) => t + x, 0);
  return {
    codigo: item.codigo,
    E,
    P,
    R30,
    L,
    M,
    p,
    H,
    N,
    situacao,
    impacto,
    exposicao,
    compra_valor: mulInt(plano.Q, p),
    consumo_valor: mulInt(D30, p),
    vendas_un: possivel,
    // financeiro(x, 4) × preco4: x é inteiro, então já está em 4 casas
    vendas_valor: (arred(decInt(possivel), 4) * preco4) / UM,
    perdas_valor: ((arred(decInt(D30), 4) - arred(decInt(fisico), 4)) * preco4) / UM,
    media3: divArred(decInt(soma(M.slice(1, 4))), decInt(3), 0),
    media12: divArred(decInt(soma(M.slice(1, 13))), decInt(12), 0),
    metodo: F.metodo,
    variacao: F.variacao,
    ...plano,
    segmento: item.segmento,
    marca: item.marca,
    grupo: item.grupo,
  };
}

// ───────────── página 16: ação e totais ─────────────
export type Acao = {
  situacao: Situacao;
  cancelar?: number;
  promover?: number;
  possivel_novo?: boolean;
  solicitar?: number;
  zerado?: boolean;
  percentual?: Dec | string;
  valor_na_mensagem?: Dec | '??';
  pendente?: number;
  comprar_em_dias?: number;
  consumo_apos?: number;
  cobertura_compra?: number;
};

export function acao(r: Pick<Resultado, 'situacao' | 'H' | 'N' | 'P' | 'p' | 'impacto' | 'W' | 'V' | 'L'>): Acao {
  const { situacao: s, H, N, P } = r;
  const a: Acao = { situacao: s };
  if (s === 'Produto sobrando') {
    const sobra = H - N;
    const cancelar = Math.min(sobra, Math.max(0, P));
    Object.assign(a, { cancelar, promover: sobra - cancelar, possivel_novo: P > 0 && r.p === B0 });
  }
  if (s === 'Produto faltando') Object.assign(a, { solicitar: N - H, zerado: P <= 0 && H === 0 });
  if (s === 'Produto faltando' || s === 'Produto sobrando') {
    // financeiro(abs(H/N − 1) × 100) = |H − N| × 100 / N, arredondado
    if (N > 0) a.percentual = divArred(decInt(Math.abs(H - N) * 100), decInt(N), 0);
    else a.percentual = s === 'Produto sobrando' ? 'mais de 100.000' : '100';
    a.valor_na_mensagem = r.p !== B0 ? r.impacto : '??';
    if (P > 0) a.pendente = P;
  }
  if (s === 'Produto faltando' || s === 'Reposição iminente' || s === 'Comprar em breve') {
    Object.assign(a, { comprar_em_dias: r.W, consumo_apos: r.V, cobertura_compra: r.L });
  }
  return a;
}

export type Grupo = { itens: number; estoque: number; compra: number; exposicao: Dec | null };
export function agrupar<T extends { E: number; Q: number; exposicao: Dec | null }>(
  linhas: T[],
  chaves: (keyof T)[],
): Map<string, Grupo> {
  const grupos = new Map<string, Grupo>();
  for (const r of linhas) {
    const chave = JSON.stringify(chaves.map((c) => r[c] ?? null));
    let g = grupos.get(chave);
    if (!g) grupos.set(chave, (g = { itens: 0, estoque: 0, compra: 0, exposicao: null }));
    g.itens += 1; // entrada com uma linha por código
    g.estoque += r.E;
    g.compra += r.Q;
    if (r.exposicao !== null) g.exposicao = (g.exposicao ?? B0) + r.exposicao;
  }
  return grupos;
}
