import type { PoolClient } from 'pg';
import {
  calcularMargemPorPreco,
  calcularPrecoVenda,
  carregarRegraCalculo,
  DBPRECO_COLUMNS,
  TIPOS_PRECO,
  type ComponentesPreco,
} from '@/lib/calcularPrecos';

/**
 * Política de preço de venda (Análise de Margem — porte do Delphi uniMargemPrecoVendasNovo /
 * POLITICA_PRECO_VENDA.ATUALIZAR_PRECO).
 *
 * MARGEM: informa a margem líquida → recalcula o preço (CALCULAR_POR_MARGEM).
 * PRECO:  informa o preço de venda  → recalcula a margem (CALCULAR_POR_PRECO).
 * Grava dbformacaoprvenda (fonte da venda), a coluna da faixa em dbpreco e, na ZFM (tipo 1),
 * dbprod.prvenda — igual à procedure do Oracle.
 */

export type ModoAtualizacao = 'MARGEM' | 'PRECO';

export const ROTULO_TIPO_PRECO: Record<number, string> = {
  0: 'Balcão',
  1: 'ZFM',
  2: 'Interior',
  3: 'ALC',
  4: 'Amazônia Ocidental',
  5: 'Fora do Estado',
  6: 'Fora do Estado Varejo',
  7: 'Roraima',
};

export class FaixaInexistenteError extends Error {}

const round2 = (x: number) => {
  const v = x * 100;
  const s = v >= 0 ? 1 : -1;
  return (s * Math.floor(Math.abs(v) + 0.5 + 1e-9)) / 100;
};

export interface ResultadoFaixa {
  tipoPreco: number;
  margemLiquida: number;
  precoVenda: number;
}

async function temDbpreco(client: PoolClient): Promise<boolean> {
  const r = await client.query(`SELECT to_regclass('dbpreco') IS NOT NULL AS ok`);
  return !!r.rows[0]?.ok;
}

/** Atualiza UMA faixa de UM produto. Roda dentro da transação do chamador. */
export async function atualizarFaixaPreco(
  client: PoolClient,
  codprod: string,
  tipoPreco: number,
  modo: ModoAtualizacao,
  valor: number,
): Promise<ResultadoFaixa> {
  const pRes = await client.query(
    `SELECT COALESCE(prcompra,0) AS prcompra, COALESCE(dolar,'N') AS dolar,
            COALESCE(txdolarcompra,0) AS txdolarcompra, codgpp, codmarca, strib
       FROM dbprod WHERE codprod = $1`,
    [codprod],
  );
  if (pRes.rows.length === 0) throw new Error(`Produto ${codprod} não encontrado`);
  const p = pRes.rows[0];
  const tx = Number(p.txdolarcompra);
  const base = round2(Number(p.prcompra) * (p.dolar === 'S' && tx > 0 ? tx : 1));

  const fRes = await client.query(
    `SELECT "ICMSDEVOL", "ICMS", "IPI", "PIS", "COFINS", "DCI", "COMISSAO", "TAXACARTAO"
       FROM dbformacaoprvenda WHERE "CODPROD" = $1 AND "TIPOPRECO" = $2`,
    [codprod, tipoPreco],
  );
  if (fRes.rows.length === 0) {
    throw new FaixaInexistenteError(`Produto ${codprod} sem a faixa ${ROTULO_TIPO_PRECO[tipoPreco] ?? tipoPreco}`);
  }
  const f = fRes.rows[0];
  // Tabela 8+ calcula como a tabela de origem (cad_tabela_preco.calculo_como).
  const regra = tipoPreco > 7 ? await carregarRegraCalculo(client) : (t: number) => t;
  const comp: Omit<ComponentesPreco, 'MARGEMLIQUIDA'> = {
    TIPOPRECO: regra(tipoPreco),
    IPI: Number(f.IPI || 0),
    DCI: Number(f.DCI || 0),
    ICMS: Number(f.ICMS || 0),
    PIS: Number(f.PIS || 0),
    COFINS: Number(f.COFINS || 0),
    COMISSAO: Number(f.COMISSAO || 0),
    TAXACARTAO: Number(f.TAXACARTAO || 0),
    ICMSDEVOL: Number(f.ICMSDEVOL || 0),
  };
  const prodCtx = { dolar: p.dolar, codgpp: p.codgpp, codmarca: p.codmarca, strib: p.strib };

  let margem: number;
  let preco: number;
  if (modo === 'MARGEM') {
    margem = valor;
    const calc = calcularPrecoVenda(base, { ...comp, MARGEMLIQUIDA: valor }, prodCtx);
    if (calc == null) throw new Error('Fator tributário zerado — não é possível calcular o preço.');
    preco = round2(calc);
  } else {
    if (!(valor > 0)) throw new Error('Preço de venda deve ser maior que zero.');
    preco = round2(valor);
    const m = calcularMargemPorPreco(base, comp, prodCtx, preco);
    if (m == null) throw new Error('Produto sem custo — não é possível calcular a margem pelo preço.');
    margem = m;
  }

  await client.query(
    `UPDATE dbformacaoprvenda SET "MARGEMLIQUIDA" = $1, "PRECOVENDA" = $2
      WHERE "CODPROD" = $3 AND "TIPOPRECO" = $4`,
    [margem, preco, codprod, tipoPreco],
  );
  // dbpreco (tabela antiga do Oracle) não foi migrada para o PG em 11/2026: só grava se existir.
  const col = DBPRECO_COLUMNS[tipoPreco];
  if (col && (await temDbpreco(client))) {
    await client.query(`UPDATE dbpreco SET ${col} = $1 WHERE codprod = $2`, [preco, codprod]);
  }
  if (tipoPreco === TIPOS_PRECO.ZFM && preco > 0) {
    await client.query(`UPDATE dbprod SET prvenda = $1 WHERE codprod = $2`, [preco, codprod]);
  }
  return { tipoPreco, margemLiquida: margem, precoVenda: preco };
}

// ───────────── vários produtos de uma vez (Consulta de Preços e Alterar margem em lote) ─────────────

export type ModoLote = 'MARGEM' | 'REAJUSTE';
export interface ResultadoLote {
  /** faixas (produto × tabela) gravadas */
  atualizadas: number;
  /** produtos que não têm a tabela pedida (só quando a tabela é uma só) */
  semFaixa: string[];
  /** produto/tabela que não deu para calcular (fator zerado, sem custo, sem preço para reajustar) */
  erros: { codprod: string; tipoPreco: number; motivo: string }[];
}

/**
 * Mesma conta de atualizarFaixaPreco para muitos produtos e tabelas, em bloco: lê tudo numa
 * consulta, calcula em memória e grava num UPDATE só (antes: ~80 ms por produto × tabela).
 *  - MARGEM:   valor = margem líquida → recalcula o preço (CALCULAR_POR_MARGEM);
 *  - REAJUSTE: valor = % sobre o preço atual da tabela → recalcula a margem (CALCULAR_POR_PRECO).
 * O que não dá para calcular vai em `erros` e não é gravado; o resto segue. Roda na transação do
 * chamador.
 */
export async function atualizarFaixasEmLote(
  client: PoolClient,
  codprods: string[],
  faixas: number[],
  modo: ModoLote,
  valor: number,
): Promise<ResultadoLote> {
  const r = await client.query(
    `SELECT f."CODPROD" codprod, f."TIPOPRECO"::int tp, f."PRECOVENDA" preco,
            f."ICMSDEVOL", f."ICMS", f."IPI", f."PIS", f."COFINS", f."DCI", f."COMISSAO", f."TAXACARTAO",
            COALESCE(p.prcompra, 0) prcompra, COALESCE(p.dolar, 'N') dolar, COALESCE(p.txdolarcompra, 0) tx,
            p.codgpp, p.codmarca, p.strib
       FROM dbformacaoprvenda f JOIN dbprod p ON p.codprod = f."CODPROD"
      WHERE f."CODPROD" = ANY($1) AND f."TIPOPRECO" = ANY($2)`,
    [codprods, faixas],
  );
  const regra = faixas.some((t) => t > 7) ? await carregarRegraCalculo(client) : (t: number) => t;
  const comFaixa = new Set<string>();
  const erros: ResultadoLote['erros'] = [];
  const gravar: { c: string; t: number; m: number; p: number }[] = [];
  for (const x of r.rows) {
    const codprod = String(x.codprod).trim();
    const tp = Number(x.tp);
    comFaixa.add(codprod);
    const tx = Number(x.tx);
    const base = round2(Number(x.prcompra) * (x.dolar === 'S' && tx > 0 ? tx : 1));
    const comp: Omit<ComponentesPreco, 'MARGEMLIQUIDA'> = {
      TIPOPRECO: regra(tp),
      IPI: Number(x.IPI || 0),
      DCI: Number(x.DCI || 0),
      ICMS: Number(x.ICMS || 0),
      PIS: Number(x.PIS || 0),
      COFINS: Number(x.COFINS || 0),
      COMISSAO: Number(x.COMISSAO || 0),
      TAXACARTAO: Number(x.TAXACARTAO || 0),
      ICMSDEVOL: Number(x.ICMSDEVOL || 0),
    };
    const ctx = { dolar: x.dolar, codgpp: x.codgpp, codmarca: x.codmarca, strib: x.strib };
    if (modo === 'MARGEM') {
      const calc = calcularPrecoVenda(base, { ...comp, MARGEMLIQUIDA: valor }, ctx);
      if (calc == null) { erros.push({ codprod, tipoPreco: tp, motivo: 'Fator tributário zerado' }); continue; }
      gravar.push({ c: codprod, t: tp, m: valor, p: round2(calc) });
    } else {
      const atual = Number(x.preco || 0);
      if (!(atual > 0)) { erros.push({ codprod, tipoPreco: tp, motivo: 'Sem preço para reajustar' }); continue; }
      const preco = round2(atual * (1 + valor / 100));
      if (!(preco > 0)) { erros.push({ codprod, tipoPreco: tp, motivo: 'Preço resultante zerado' }); continue; }
      const m = calcularMargemPorPreco(base, comp, ctx, preco);
      if (m == null) { erros.push({ codprod, tipoPreco: tp, motivo: 'Produto sem custo' }); continue; }
      gravar.push({ c: codprod, t: tp, m, p: preco });
    }
  }
  if (gravar.length) {
    const json = JSON.stringify(gravar);
    await client.query(
      `UPDATE dbformacaoprvenda f SET "MARGEMLIQUIDA" = x.m, "PRECOVENDA" = x.p
         FROM json_to_recordset($1::json) AS x(c text, t int, m numeric, p numeric)
        WHERE f."CODPROD" = x.c AND f."TIPOPRECO" = x.t`,
      [json],
    );
    if (await temDbpreco(client)) {
      for (const tp of faixas) {
        const col = DBPRECO_COLUMNS[tp];
        if (!col || !gravar.some((g) => g.t === tp)) continue;
        await client.query(
          `UPDATE dbpreco d SET ${col} = x.p FROM json_to_recordset($1::json) AS x(c text, t int, p numeric)
            WHERE x.t = $2 AND d.codprod = x.c`,
          [json, tp],
        );
      }
    }
    // ZFM (tipo 1) também é o dbprod.prvenda, como no Oracle
    if (gravar.some((g) => g.t === TIPOS_PRECO.ZFM)) {
      await client.query(
        `UPDATE dbprod d SET prvenda = x.p FROM json_to_recordset($1::json) AS x(c text, t int, p numeric)
          WHERE x.t = $2 AND x.p > 0 AND d.codprod = x.c`,
        [json, TIPOS_PRECO.ZFM],
      );
    }
  }
  return {
    atualizadas: gravar.length,
    semFaixa: faixas.length === 1 ? codprods.filter((c) => !comFaixa.has(c)) : [],
    erros,
  };
}
