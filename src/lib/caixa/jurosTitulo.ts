/**
 * Juros devidos de um título numa data: taxa, feriados e agregados de juros do banco
 * aplicados a calcularJurosCaixa. Usado pelo Caixa e pelo retorno de cobrança.
 */
import type { PoolClient } from 'pg';
import { calcularJurosCaixa, type Feriados } from '@/lib/caixa/calcularJuros';

type Db = Pick<PoolClient, 'query'>;

/** Usada quando dbcalc não tem a taxa — valor validado no Oracle. */
export const TXCART_FALLBACK = 8;

// tipos de juros em dbfreceb (JUROS_RECEBIDO). Inclui 43 = JUROS PIX (o Oracle CAIXA.JUROS_RECEBIDO
// esqueceu o 43 quando criaram o PIX; aqui contamos p/ não recalcular juros já pago em recebimento pix).
export const TIPOS_JUROS = ['18', '20', '21', '22', '23', '25', '26', '43'];

/** Consulta antes se a tabela existe: um erro aqui derrubaria a transação de quem chama. */
async function existe(db: Db, tabela: string): Promise<boolean> {
  return (await db.query('SELECT to_regclass($1) IS NOT NULL AS ok', [tabela])).rows[0].ok;
}

export async function getTaxaJuros(db: Db): Promise<number> {
  if (!(await existe(db, 'dbcalc'))) return TXCART_FALLBACK;
  const v = Number((await db.query('SELECT txcart FROM dbcalc LIMIT 1')).rows[0]?.txcart);
  return Number.isFinite(v) && v > 0 ? v : TXCART_FALLBACK;
}

/** Feriados nacionais de DBFERIADO: fixos por dia/mês ('MM-DD'), móveis por data ('YYYY-MM-DD'). */
export async function getFeriados(db: Db): Promise<Feriados> {
  const fixos = new Set<string>();
  const moveis = new Set<string>();
  // Sem a tabela, a carência vale só por fim de semana.
  if (await existe(db, 'dbferiado')) {
    const r = await db.query(
      "SELECT fixo, to_char(data,'MM-DD') AS md, to_char(data,'YYYY-MM-DD') AS ymd FROM dbferiado WHERE tipo='N'",
    );
    for (const x of r.rows) {
      if (x.fixo === 'S') fixos.add(x.md);
      else moveis.add(x.ymd);
    }
  }
  return { fixos, moveis };
}

export interface TabelaJuros {
  taxa: number;
  feriados: Feriados;
}

export async function carregarTabelaJuros(db: Db): Promise<TabelaJuros> {
  return { taxa: await getTaxaJuros(db), feriados: await getFeriados(db) };
}

/** Juros que o título ainda sem recebimento deve se pago em `data` ('YYYY-MM-DD'). */
export async function jurosDevidos(
  db: Db,
  titulo: { cod_receb: string; valor_pgto: number; dt_venc: string },
  data: string,
  tabela: TabelaJuros,
): Promise<number> {
  const r = (
    await db.query(
      `SELECT (SELECT rcj_juros - rcj_juros_recebido FROM fin_receb_controle_juros
                WHERE rcj_cod_receb = $1 ORDER BY rcj_data DESC LIMIT 1) AS aberto,
              (SELECT MIN(lij_taxa_liberada) FROM fin_libera_juros
                WHERE lij_cod_receb = $1 AND lij_utilizada = 0) AS liberada`,
      [titulo.cod_receb],
    )
  ).rows[0];
  return calcularJurosCaixa(
    {
      valorPgto: titulo.valor_pgto,
      valorRec: 0,
      dtVenc: titulo.dt_venc,
      jurosAberto: Number(r.aberto ?? 0),
      jurosLiberado: r.liberada == null ? -1 : Number(r.liberada),
    },
    data,
    tabela.taxa,
    tabela.feriados,
  ).juros;
}
