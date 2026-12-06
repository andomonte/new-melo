import type { PoolClient } from 'pg';
import { calcularMargemPorPreco } from '@/lib/calcularPrecos';
import { ValidacaoTabelaPreco } from '@/lib/produtos/tabelasPrecoServidor';

/**
 * Preenche uma tabela de preço NOVA (código 8+) a partir de outra tabela, em lotes.
 *
 * Copia a linha inteira de cada produto com preço na origem (impostos, comissão, despesas, taxa de
 * cartão, margem e preço). Com ajuste ≠ 0, o preço = preço da origem × (1 + ajuste/100) e a margem é
 * recalculada pelo preço (mesma conta da Análise de Margem). Nunca altera preços já existentes:
 * só insere o que falta (ON CONFLICT DO NOTHING) e só na tabela de destino.
 *
 * Regras: destino 8+, sem clientes ligados; na 1ª chamada o destino precisa estar vazio.
 * A 1ª chamada grava cad_tabela_preco.calculo_como = regra da origem, para a entrada e a Análise de
 * Margem calcularem a tabela nova com a mesma fórmula da origem.
 */

export const TIPO_MIN_NOVA = 8;
const LOTE_PADRAO = 5000;
const LOTE_MAX = 20000;

export interface PedidoPreenchimento {
  destino: number;
  origem: number;
  ajustePct?: number;
  incluirInativos?: boolean;
  depois?: string | null; // cursor: último CODPROD processado
  lote?: number;
}

export interface ResultadoLote {
  processados: number;
  inseridos: number;
  semCusto: number;
  proximo: string | null; // null = terminou
  total?: number; // só na 1ª chamada
  totalDestino?: number; // só na última
}

const round2 = (x: number) => {
  const v = x * 100;
  const s = v >= 0 ? 1 : -1;
  return (s * Math.floor(Math.abs(v) + 0.5 + 1e-9)) / 100;
};

const COLS = ['ICMSDEVOL', 'ICMS', 'IPI', 'PIS', 'COFINS', 'DCI', 'COMISSAO', 'FATORDESPESAS', 'TAXACARTAO'] as const;

export async function contarClientes(client: PoolClient, tipo: number): Promise<number> {
  const r = await client.query(`SELECT COUNT(*)::int AS n FROM dbclien WHERE prvenda = $1`, [String(tipo)]);
  return Number(r.rows[0]?.n || 0);
}

export async function contarPrecos(client: PoolClient, tipo: number): Promise<number> {
  const r = await client.query(`SELECT COUNT(*)::int AS n FROM dbformacaoprvenda WHERE "TIPOPRECO" = $1`, [tipo]);
  return Number(r.rows[0]?.n || 0);
}

function normalizar(p: PedidoPreenchimento) {
  const destino = Number(p.destino);
  const origem = Number(p.origem);
  const ajuste = Number(String(p.ajustePct ?? 0).replace(',', '.'));
  if (!Number.isInteger(destino) || destino < TIPO_MIN_NOVA || destino > 9) {
    throw new ValidacaoTabelaPreco(`Só é possível preencher tabelas novas (código ${TIPO_MIN_NOVA} ou 9).`);
  }
  if (!Number.isInteger(origem) || origem < 0 || origem > 9) throw new ValidacaoTabelaPreco('Tabela de origem inválida.');
  if (origem === destino) throw new ValidacaoTabelaPreco('A origem precisa ser outra tabela.');
  if (!Number.isFinite(ajuste) || ajuste <= -100 || ajuste > 1000) throw new ValidacaoTabelaPreco('Ajuste (%) inválido.');
  const lote = Math.min(Math.max(Number(p.lote) || LOTE_PADRAO, 100), LOTE_MAX);
  return { destino, origem, ajuste: Math.round(ajuste * 100) / 100, incluirInativos: !!p.incluirInativos, depois: p.depois ? String(p.depois) : null, lote };
}

/** Processa UM lote. Abre e fecha a própria transação. */
export async function preencherLote(client: PoolClient, pedido: PedidoPreenchimento, usuario: string): Promise<ResultadoLote> {
  const { destino, origem, ajuste, incluirInativos, depois, lote } = normalizar(pedido);
  const filtroProd = incluirInativos ? '' : `AND p.inf IS DISTINCT FROM 'D'`;

  await client.query('BEGIN');
  try {
    // Um preenchimento por tabela de cada vez.
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('preencher_tabela_preco'), $1::int)`, [destino]);

    const cad = await client.query(`SELECT tipo, descricao, calculo_como FROM cad_tabela_preco WHERE tipo = ANY($1::int[])`, [[destino, origem]]);
    const dst = cad.rows.find((r: any) => Number(r.tipo) === destino);
    const org = cad.rows.find((r: any) => Number(r.tipo) === origem);
    if (!dst) throw new ValidacaoTabelaPreco(`Tabela ${destino} não cadastrada.`);
    if (!org) throw new ValidacaoTabelaPreco(`Tabela de origem ${origem} não cadastrada.`);
    const nCli = await contarClientes(client, destino);
    if (nCli > 0) throw new ValidacaoTabelaPreco(`A tabela ${destino} já tem ${nCli.toLocaleString('pt-BR')} cliente(s): não pode ser preenchida.`);

    // 8+ sem calculo_como calcula como uma tabela comum (fórmula da 6: IPI e II cobrados).
    const regraOrigem = org.calculo_como != null ? Number(org.calculo_como) : origem > 7 ? 6 : origem;
    let total: number | undefined;
    if (!depois) {
      if ((await contarPrecos(client, destino)) > 0) {
        throw new ValidacaoTabelaPreco(`A tabela ${destino} já tem preços. Limpe os preços antes de preencher de novo.`);
      }
      const t = await client.query(
        `SELECT COUNT(*)::int AS n FROM dbformacaoprvenda f JOIN dbprod p ON p.codprod = f."CODPROD"
          WHERE f."TIPOPRECO" = $1 AND f."PRECOVENDA" > 0 ${filtroProd}`,
        [origem],
      );
      total = Number(t.rows[0]?.n || 0);
      if (!total) throw new ValidacaoTabelaPreco(`A tabela ${origem} não tem produtos com preço.`);
      await client.query(
        `UPDATE cad_tabela_preco SET calculo_como = $2, alterado_em = now(), alterado_por = $3 WHERE tipo = $1`,
        [destino, regraOrigem, usuario || null],
      );
      await client.query(
        `INSERT INTO cad_tabela_preco_log (tipo, campo, valor_anterior, valor_novo, usuario) VALUES ($1,'calculo_como',$2,$3,$4)`,
        [destino, dst.calculo_como == null ? null : String(dst.calculo_como), String(regraOrigem), usuario || null],
      );
    }

    const sel = await client.query(
      `SELECT f."CODPROD", f."MARGEMLIQUIDA"::text AS "MARGEMLIQUIDA", f."PRECOVENDA"::text AS "PRECOVENDA",
              ${COLS.map((c) => `f."${c}"::text AS "${c}"`).join(', ')},
              COALESCE(p.prcompra,0) AS prcompra, COALESCE(p.dolar,'N') AS dolar,
              COALESCE(p.txdolarcompra,0) AS txdolarcompra, p.codgpp, p.codmarca, p.strib
         FROM dbformacaoprvenda f JOIN dbprod p ON p.codprod = f."CODPROD"
        WHERE f."TIPOPRECO" = $1 AND f."PRECOVENDA" > 0 ${filtroProd}
          AND ($2::text IS NULL OR f."CODPROD" > $2)
        ORDER BY f."CODPROD" LIMIT $3`,
      [origem, depois, lote],
    );

    const cod: string[] = [];
    const margem: (string | null)[] = [];
    const preco: string[] = [];
    const comps: Record<(typeof COLS)[number], (string | null)[]> = Object.fromEntries(COLS.map((c) => [c, []])) as any;
    let semCusto = 0;

    for (const r of sel.rows) {
      let m = r.MARGEMLIQUIDA as string | null;
      let pv = r.PRECOVENDA as string;
      if (ajuste !== 0) {
        const novo = round2(Number(pv) * (1 + ajuste / 100));
        pv = novo.toFixed(2);
        const tx = Number(r.txdolarcompra);
        const base = round2(Number(r.prcompra) * (r.dolar === 'S' && tx > 0 ? tx : 1));
        const calc = base > 0
          ? calcularMargemPorPreco(
              base,
              {
                TIPOPRECO: regraOrigem,
                IPI: Number(r.IPI || 0), DCI: Number(r.DCI || 0), ICMS: Number(r.ICMS || 0),
                PIS: Number(r.PIS || 0), COFINS: Number(r.COFINS || 0), COMISSAO: Number(r.COMISSAO || 0),
                TAXACARTAO: Number(r.TAXACARTAO || 0), ICMSDEVOL: Number(r.ICMSDEVOL || 0),
              },
              { dolar: r.dolar, codgpp: r.codgpp, codmarca: r.codmarca, strib: r.strib },
              novo,
            )
          : null;
        if (calc == null) semCusto++;
        else m = calc.toFixed(2);
      }
      cod.push(r.CODPROD);
      margem.push(m);
      preco.push(pv);
      for (const c of COLS) comps[c].push(r[c]);
    }

    let inseridos = 0;
    if (cod.length) {
      const ins = await client.query(
        `INSERT INTO dbformacaoprvenda ("CODPROD","TIPOPRECO","MARGEMLIQUIDA","PRECOVENDA",${COLS.map((c) => `"${c}"`).join(',')})
         SELECT u.cod, $2::numeric, u.m, u.pv, ${COLS.map((c) => `u."${c}"`).join(', ')}
           FROM unnest($1::text[], $3::numeric[], $4::numeric[], ${COLS.map((_, i) => `$${i + 5}::numeric[]`).join(', ')})
                AS u(cod, m, pv, ${COLS.map((c) => `"${c}"`).join(', ')})
         ON CONFLICT ("CODPROD","TIPOPRECO") DO NOTHING`,
        [cod, destino, margem, preco, ...COLS.map((c) => comps[c])],
      );
      inseridos = ins.rowCount ?? 0;
    }

    const terminou = sel.rows.length < lote;
    const proximo = terminou ? null : cod[cod.length - 1];
    let totalDestino: number | undefined;
    if (terminou) {
      totalDestino = await contarPrecos(client, destino);
      await client.query(
        `INSERT INTO cad_tabela_preco_log (tipo, campo, valor_anterior, valor_novo, usuario) VALUES ($1,'preenchimento',NULL,$2,$3)`,
        [
          destino,
          `a partir de ${origem} - ${String(org.descricao).trim()} · ajuste ${ajuste.toLocaleString('pt-BR')}% · ` +
            `${incluirInativos ? 'com' : 'sem'} inativos · ${totalDestino.toLocaleString('pt-BR')} produtos na tabela`,
          usuario || null,
        ],
      );
    }

    await client.query('COMMIT');
    return { processados: sel.rows.length, inseridos, semCusto, proximo, total, totalDestino };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  }
}

/** Apaga TODOS os preços de uma tabela nova (8+) sem clientes. Volta o calculo_como para vazio. */
export async function limparPrecosTabela(client: PoolClient, tipo: number, usuario: string): Promise<number> {
  if (!Number.isInteger(tipo) || tipo < TIPO_MIN_NOVA || tipo > 9) {
    throw new ValidacaoTabelaPreco(`Só é possível limpar tabelas novas (código ${TIPO_MIN_NOVA} ou 9).`);
  }
  await client.query('BEGIN');
  try {
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('preencher_tabela_preco'), $1::int)`, [tipo]);
    const nCli = await contarClientes(client, tipo);
    if (nCli > 0) throw new ValidacaoTabelaPreco(`A tabela ${tipo} tem ${nCli.toLocaleString('pt-BR')} cliente(s): os preços não podem ser apagados.`);
    const del = await client.query(`DELETE FROM dbformacaoprvenda WHERE "TIPOPRECO" = $1`, [tipo]);
    const n = del.rowCount ?? 0;
    await client.query(`UPDATE cad_tabela_preco SET calculo_como = NULL, alterado_em = now(), alterado_por = $2 WHERE tipo = $1`, [tipo, usuario || null]);
    await client.query(
      `INSERT INTO cad_tabela_preco_log (tipo, campo, valor_anterior, valor_novo, usuario) VALUES ($1,'limpeza de preços',$2,'0',$3)`,
      [tipo, String(n), usuario || null],
    );
    await client.query('COMMIT');
    return n;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  }
}
