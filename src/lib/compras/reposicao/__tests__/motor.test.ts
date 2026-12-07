// Testes da especificação do SAV (Relatório 4223), páginas 9, 17 e 18, com os mesmos números.
import { describe, it, expect } from '@jest/globals';
import {
  acao,
  arredPar,
  agrupar,
  calcular,
  classificar,
  criarPrevisao,
  decidir,
  decNum,
  instante,
  planejar,
  prepararPedidos,
  prepararVendas,
  valor,
  type Item,
} from '../motor';

const t = instante(2026, 4, 11, 0, 0);
const dia = (n: number) => new Date(t.getTime() + n * 86400000);
const F5 = (d: number) => 5 * d;

describe('página 9 — casos de aceitação (F(d) = 5d, L = 45, preço R$ 10)', () => {
  const casos: [number, number, number, number, number, string, number, number | null, string?][] = [
    // E, P, C, W gravado, Q, situação, impacto, exposição, preço
    [0, 0, 0, 0, 225, 'Produto faltando', 2250, 2250],
    [235, 0, 47, 2, 225, 'Reposição iminente', 0, 2250],
    [260, 0, 52, 7, 225, 'Comprar em breve', 0, 2250],
    [300, 0, 60, 15, 225, 'Produto sobrando', 750, 750],
    [270, 0, 54, 9, 225, 'Comprar em breve', 0, 2250],
    [275, 0, 55, 10, 225, 'Comprar em breve', 0, 1800, '8'],
    [0, 225, 0, 0, 0, 'Reposição iminente', 0, 0],
    [0, 180, 0, 0, 45, 'Reposição iminente', 0, 450],
  ];
  it.each(casos)('E=%i P=%i', (E, P, C, W, Q, situacao, impacto, exposicao, preco = '10') => {
    for (const monotona of [false, true]) {
      const plano = planejar(F5, E, 45, P, monotona);
      expect([plano.C, plano.W, plano.Q]).toEqual([C, W, Q]);
      const d = decidir(E, P, valor(preco), plano);
      expect(d.situacao).toBe(situacao);
      expect(decNum(d.impacto)).toBe(impacto);
      expect(d.exposicao === null ? null : decNum(d.exposicao)).toBe(exposicao);
    }
  });

  it('sem vendas, E = 20, P = 0, p = 0: cobertura 30.000, excesso, exposição sem valor', () => {
    const F = criarPrevisao(t, Array(16).fill(0));
    expect(F(360)).toBe(0);
    const plano = planejar(F, 20, 45, 0, F.naoNegativa);
    expect([plano.C, plano.Q, plano.W]).toEqual([30000, 0, 0]);
    const d = decidir(20, 0, BigInt(0), plano);
    expect(d.situacao).toBe('Produto sobrando');
    expect(decNum(d.impacto)).toBe(0);
    expect(d.exposicao).toBeNull();
  });

  it('déficit de 1.630 a R$ 0,24 com W = 0: iminente, exposição R$ 391', () => {
    const plano = { C: 0, W: 0, V: 1630, Q: 1630, DL: 0, horizontes: { 30: 0, 60: 0, 90: 0, 120: 0, 150: 0, 180: 0 } };
    const d = decidir(0, 0, valor('0.24'), plano);
    expect(d.situacao).toBe('Reposição iminente');
    expect(decNum(d.exposicao!)).toBe(391);
  });

  it('E = DL = 225, P = 0: alvo E + V = 450, faltante', () => {
    const plano = planejar(F5, 225, 45, 0);
    expect(plano.DL).toBe(225);
    const d = decidir(225, 0, valor('10'), plano);
    expect(d.N).toBe(450);
    expect(d.situacao).toBe('Produto faltando');
  });
});

describe('página 17 — ponta a ponta', () => {
  const amostra = (x: number, b: number) => {
    const m = Array(16).fill(0);
    m[0] = x;
    m[1] = 62;
    m[11] = 310;
    m[12] = b;
    return m;
  };
  it.each([
    [50, 0, 90],
    [60, 150, 240],
    [70, 150, 260],
    [30, 150, 140],
    [25, 150, 65],
    [100, 150, 140],
    [0, 150, 200],
  ])('previsão de 30 dias (x=%i, b=%i) = %i', (x, b, esperado) => {
    expect(arredPar(criarPrevisao(t, amostra(x, b))(30))).toBe(esperado);
  });

  const item: Item = {
    codigo: 'TESTE-01',
    segmento: 'AUTO',
    marca: 'A',
    grupo: 'G',
    estoque: 0,
    origem: 'N',
    vendas: [
      ['2026-04-01', 60, '10'],
      ['2026-03-01', 62, '10'],
      ['2025-05-01', 310, '10'],
      ['2025-04-01', 150, '10'],
    ],
    pedidos: [[10, 0, dia(10), t]],
  };

  it('caso completo', () => {
    const r = calcular(item, t);
    expect([r.C, r.L, r.P, r.R30, r.DL, r.V, r.Q, r.W]).toEqual([0, 45, 10, 10, 420, 72, 62, 0]);
    expect(r.situacao).toBe('Produto faltando');
    expect(decNum(r.exposicao!)).toBe(620);
    expect(decNum(r.impacto)).toBe(620);
    expect([decNum(r.consumo_valor), decNum(r.vendas_valor), decNum(r.perdas_valor)]).toEqual([2400, 100, 2400]);
    expect(acao(r).solicitar).toBe(62);
    expect(agrupar([r], ['grupo']).get(JSON.stringify(['G']))!.compra).toBe(62);
  });

  it('meio-dia: F(11) = 22,5 e arredonda para 22', () => {
    const m = Array(16).fill(0);
    m[0] = 21;
    m[1] = 93;
    const F = criarPrevisao(instante(2026, 4, 11, 12, 0), m);
    expect(F(11)).toBe(22.5);
    expect(arredPar(F(11))).toBe(22);
  });

  it('extrapolação acima de 360 dias', () => {
    const m = Array(16).fill(0);
    m[1] = 44;
    for (const monotona of [false, true]) {
      const lento = planejar(criarPrevisao(t, m), 58, 45, 0, monotona);
      expect(Math.abs(lento.C - 474.54545454545)).toBeLessThan(1e-9);
      expect(lento.V).toBe(5);
      expect(lento.Q).toBe(5);
    }
  });
});

describe('página 18 — fronteiras', () => {
  it('pedidos e prazos', () => {
    const pedidos: [number, number, Date | null, Date | null][] = [
      [8, 0, dia(2), null],
      [5, 0, dia(30), dia(-50)],
      [4, 0, null, null],
      [3, 0, t, dia(-15)],
      [0, 1, dia(3), null],
    ];
    expect(prepararPedidos(t, 'N', pedidos)).toEqual({ L: 45, P: 19, R30: 12 });
    expect(prepararPedidos(t, 'S', [])).toEqual({ L: 150, P: 0, R30: 0 });
  });

  it('vendas e preço histórico', () => {
    const { m, p } = prepararVendas(t, [
      ['2026-03-01', 10, '2'],
      ['2026-03-01', 8, '4'],
      ['2023-01-01', 2, '10'],
    ]);
    expect(m[1]).toBe(10);
    expect(m.reduce((a, b) => a + b, 0)).toBe(10);
    expect(p).toBe(valor('3.60'));
  });

  it.each([
    [0, 0, 0, 225, 'Produto faltando'],
    [235, 0, 2, 225, 'Reposição iminente'],
    [260, 0, 7, 225, 'Comprar em breve'],
    [300, 0, 15, 225, 'Produto sobrando'],
    [270, 0, 9, 225, 'Comprar em breve'],
    [0, 225, 0, 0, 'Reposição iminente'],
    [0, 180, 0, 45, 'Reposição iminente'],
    [225, 0, 0, 225, 'Produto faltando'],
  ])('E=%i P=%i → W=%i Q=%i %s', (E, P, dias, compra, classe) => {
    const a = planejar(F5, E, 45, P);
    const n = E > a.DL ? a.DL : E + a.V;
    expect([a.W, a.Q]).toEqual([dias, compra]);
    expect(classificar(E + P, n, 10, a.W)[0]).toBe(classe);
  });

  it('valores em reais e limites', () => {
    expect(classificar(0, 1, '400.49', 0)[0]).toBe('Reposição iminente');
    const [s, v] = classificar(0, 1, '400.50', 0);
    expect([s, decNum(v)]).toEqual(['Produto faltando', 401]);
    expect(classificar(0, 1, 0, 0)).toEqual(['Produto faltando', BigInt(0)]);
    expect(classificar(0, 1, -1, 0)[0]).toBe('Reposição iminente');
    expect(classificar(120, 100, 100, 3)[0]).toBe('Reposição iminente');
    expect(classificar(80, 100, 100, 10)[0]).toBe('Comprar em breve');
    expect(classificar(100, 100, 100, 11)[0]).toBe('Produto ok');
  });

  it('item vazio', () => {
    const item: Item = { codigo: 'TESTE-01', grupo: 'G', estoque: 20, origem: 'N', vendas: [], pedidos: [] };
    const vazio = calcular(item, t);
    expect([vazio.C, vazio.Q, vazio.exposicao]).toEqual([30000, 0, null]);
    expect(agrupar([vazio], ['grupo']).get(JSON.stringify(['G']))!.exposicao).toBeNull();
  });
});
