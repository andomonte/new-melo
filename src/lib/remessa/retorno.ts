/**
 * Retorno de cobrança: acha o título de cada linha em Contas a Receber, confere os valores e dá a
 * baixa. Porte de ANALISA_TITULO e da baixa automática do Delphi. Só a ocorrência 06 (liquidação
 * normal) é baixada sozinha; o resto vai para conferência manual.
 *
 * Quem chama é dono da transação.
 */
import type { PoolClient } from 'pg';
import { incContasFr } from '@/lib/caixa/receber';
import { jurosDevidos, type TabelaJuros } from '@/lib/caixa/jurosTitulo';

type Db = Pick<PoolClient, 'query'>;

export const BRADESCO = '237';
export const SANTANDER = '033';
export const LIQUIDACAO_NORMAL = '06';

/** Classificação do Delphi: plano financeiro do principal e dos juros. */
const COF_PRINCIPAL = 158;
const COF_JUROS = 160;

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const digitos = (s: string | null | undefined) => String(s ?? '').replace(/\D/g, '').replace(/^0+/, '');

export interface TituloReceber {
  cod_receb: string;
  codcli: string;
  nome: string | null;
  nro_doc: string | null;
  cod_conta: string | null;
  valor_pgto: number;
  valor_rec: number;
  /** 'YYYY-MM-DD' */
  dt_venc: string;
  rec: string | null;
  cancel: string | null;
}

const SQL_TITULO = `
  SELECT r.cod_receb, r.codcli, c.nome, r.nro_doc, r.cod_conta, r.valor_pgto::float8 AS valor_pgto,
         COALESCE(r.valor_rec, 0)::float8 AS valor_rec, to_char(r.dt_venc, 'YYYY-MM-DD') AS dt_venc,
         r.rec, r.cancel
    FROM dbreceb r
    LEFT JOIN dbclien c ON c.codcli = r.codcli`;

/** O arquivo traz o documento sem a letra da parcela (NF001471943 para NF001471943A). */
function documentoConfere(doArquivo: string, doTitulo: string | null): boolean {
  const a = digitos(doArquivo);
  return !a || digitos(doTitulo).includes(a);
}

/** Acha o título pelo nosso número. Sem título ou em dúvida, devolve o motivo. */
export async function localizarTitulo(
  db: Db,
  banco: string,
  nossoNumero: string,
  numeroDocumento: string,
): Promise<{ titulo: TituloReceber | null; motivo?: string }> {
  let rows: TituloReceber[];
  if (banco === SANTANDER) {
    // 8 posições: 7 do nosso número + dígito. A conta 0147 tem numeração própria.
    rows = (
      await db.query(`${SQL_TITULO} WHERE r.nro_banco = $1 AND r.banco = '5' AND r.cod_conta IS DISTINCT FROM '0147'`, [
        nossoNumero.slice(0, 7),
      ])
    ).rows;
  } else {
    rows = (await db.query(`${SQL_TITULO} WHERE r.nro_banco = $1 AND r.banco = '0'`, [nossoNumero])).rows;
    // Boletos antigos: o nosso número era o próprio código do título.
    if (rows.length === 0) rows = (await db.query(`${SQL_TITULO} WHERE r.cod_receb = $1`, [nossoNumero.slice(2, 11)])).rows;
  }
  if (rows.length === 0) return { titulo: null, motivo: 'Título não localizado no Contas a Receber desta filial' };
  const certos = rows.filter((t) => documentoConfere(numeroDocumento, t.nro_doc));
  if (certos.length === 0) {
    return { titulo: null, motivo: `O nosso número é do documento ${rows[0].nro_doc}, diferente do arquivo` };
  }
  if (certos.length > 1) return { titulo: null, motivo: 'Mais de um título com este nosso número' };
  return { titulo: certos[0] };
}

/** O valor pago pode vir com ou sem os juros. Devolve só o principal. */
export function principalPago(valorTitulo: number, valorPago: number, juros: number): number {
  const semJuros = r2(valorPago - juros);
  return juros > 0 && Math.abs(semJuros - valorTitulo) <= 0.01 ? semJuros : valorPago;
}

export interface Pagamento {
  /** 'YYYY-MM-DD' ou '' */
  data: string;
  principal: number;
  juros: number;
}

export interface Analise {
  /** 1 pago certo · 2 pago com juros certos · 3 juros a menor · 4 não baixa sozinho */
  situacao: '1' | '2' | '3' | '4';
  automatica: boolean;
  motivo: string;
}

/** Confere se um título com liquidação normal pode ser baixado sozinho. */
export async function analisarTitulo(db: Db, t: TituloReceber, pago: Pagamento, tabela: TabelaJuros): Promise<Analise> {
  const manual = (motivo: string, situacao: Analise['situacao'] = '4'): Analise => ({ situacao, automatica: false, motivo });
  if (!pago.data) return manual('Arquivo sem a data do pagamento');
  if (t.cancel === 'S') return manual('Título cancelado');
  if (t.rec === 'S') return manual('Título já recebido');
  if (t.valor_rec > 0) return manual(`Título já tem recebimento parcial de ${brl(t.valor_rec)}`);
  const dif = r2(pago.principal - t.valor_pgto);
  if (dif < -0.01) return manual(`Valor pago menor que o título: ${brl(pago.principal)} de ${brl(t.valor_pgto)}`);
  if (dif > 0.01) return manual(`Valor pago maior que o título: ${brl(pago.principal)} de ${brl(t.valor_pgto)}`);
  const devido = await jurosDevidos(db, t, pago.data, tabela);
  if (pago.juros < r2(devido * 0.99)) return manual(`Juros pagos a menor: ${brl(pago.juros)} de ${brl(devido)}`, '3');
  return { situacao: pago.juros > 0 ? '2' : '1', automatica: true, motivo: 'OK' };
}

/** Trava o título para a baixa; a análise é refeita depois disso. */
export async function travarTitulo(db: Db, codReceb: string): Promise<TituloReceber | null> {
  return (await db.query(`${SQL_TITULO} WHERE r.cod_receb = $1 FOR UPDATE OF r`, [codReceb])).rows[0] ?? null;
}

/**
 * Baixa do título pago no banco: principal (tipo 24) e juros (tipo 25) no histórico, título
 * recebido e débito do cliente reduzido (dentro de incContasFr).
 */
export async function baixarTituloDoBanco(c: PoolClient, t: TituloReceber, pago: Pagamento, codusr: string | null): Promise<void> {
  const comum = {
    codReceb: t.cod_receb,
    codcliOriginal: t.codcli,
    sf: 'S',
    dataPgto: pago.data,
    codConta: t.cod_conta as string,
    codusr,
  };
  await incContasFr(c, { ...comum, valor: pago.principal, tipo: '24', contaFinanceira: COF_PRINCIPAL, nome: 'BAIXA AUTOMATICA BANCO' });
  if (pago.juros > 0) {
    await incContasFr(c, { ...comum, valor: pago.juros, tipo: '25', contaFinanceira: COF_JUROS, nome: 'TX JUROS COB.' });
  }
  await c.query(`UPDATE dbreceb SET rec = 'S', valor_rec = $2, dt_pgto = $3 WHERE cod_receb = $1`, [
    t.cod_receb,
    r2(pago.principal + pago.juros),
    pago.data,
  ]);
  await c.query('UPDATE fin_libera_juros SET lij_utilizada = 1 WHERE lij_cod_receb = $1 AND lij_utilizada = 0', [t.cod_receb]);
}
