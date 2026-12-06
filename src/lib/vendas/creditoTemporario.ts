import type { NextApiRequest } from 'next';
import type { PoolClient } from 'pg';
import { usuarioPossuiFuncao } from '@/lib/permissoes';

/**
 * Crédito temporário do cliente (dbclien_creditotmp) — regra única para a venda, a tela do
 * Financeiro e a solicitação de crédito (migration 117).
 *
 * Validade: vale até o FIM do dia de datavencimento. Conferido por data na consulta
 * (datavencimento::date >= CURRENT_DATE; o PG está em America/Manaus) — não há rotina diária.
 * Crédito com status 'A' e data vencida é tratado como expirado (marcado 'E' quando alguém
 * mexe no crédito do cliente).
 *
 * Modelos (escolhidos pelo Financeiro ao liberar):
 *   TOTAL     igual ao Delphi (REGRAS_VENDAS / VENDAS.Inc_ItVenda): o crédito sozinho tem de cobrir
 *             a venda; cobrindo, libera mesmo com atraso e sem saldo. A venda consome o total dela.
 *             Se não cobre, a venda segue as regras normais (sem somar o crédito).
 *   DIFERENCA só o que falta: saldo normal + crédito cobrem a venda e o atraso fica liberado.
 *             A venda consome só a parte acima do saldo normal.
 * Status: A ativo, C cancelado, F finalizado (usado todo), E expirado.
 */

export type ModoCredito = 'TOTAL' | 'DIFERENCA';

export const MODOS_CREDITO: ModoCredito[] = ['TOTAL', 'DIFERENCA'];

/** Condição SQL de crédito válido (alias da tabela dbclien_creditotmp). */
export const condCreditoValido = (a = 'ct') =>
  `${a}.status = 'A' AND ${a}.datavencimento::date >= CURRENT_DATE`;

/**
 * CTE "cred" (um crédito válido por cliente, o mais recente) + expressões para o saldo do
 * cliente. Usado nas buscas de cliente da venda e no pacote offline.
 *   temp_credito  = disponível do crédito (limite − usado)
 *   saldo efetivo = DIFERENCA: saldo normal + crédito;  TOTAL: o maior entre saldo normal e crédito
 *                   (a venda passa se o crédito sozinho cobre)
 */
export const CTE_CREDITO_TEMPORARIO = `cred AS (
  SELECT DISTINCT ON (ct.codcli) ct.codcli,
         GREATEST(COALESCE(ct.limite, 0) - COALESCE(ct.limite_usado, 0), 0) AS temp_credito,
         COALESCE(ct.modo, 'TOTAL') AS modo
    FROM dbclien_creditotmp ct
   WHERE ${condCreditoValido('ct')}
   ORDER BY ct.codcli, ct.data DESC
)`;

/** Saldo efetivo do cliente na venda, dado o saldo normal (expressão SQL) e o alias da CTE. */
export const exprSaldoComCredito = (saldoBase: string, cred = 'cred') =>
  `CASE WHEN ${cred}.codcli IS NULL THEN ${saldoBase}
        WHEN ${cred}.modo = 'DIFERENCA' THEN ${saldoBase} + ${cred}.temp_credito
        ELSE GREATEST(${saldoBase}, ${cred}.temp_credito) END`;

export interface CreditoVigente {
  id: number;
  codcli: string;
  limite: number;
  limite_usado: number;
  disponivel: number;
  modo: ModoCredito;
  datavencimento: string; // YYYY-MM-DD
}

/** Crédito válido do cliente (o mais recente), ou null. */
export async function creditoVigente(client: PoolClient, codcli: string, travar = false): Promise<CreditoVigente | null> {
  const r = await client.query(
    `SELECT ct.id, ct.codcli, COALESCE(ct.limite, 0) AS limite, COALESCE(ct.limite_usado, 0) AS limite_usado,
            COALESCE(ct.modo, 'TOTAL') AS modo, to_char(ct.datavencimento, 'YYYY-MM-DD') AS datavencimento
       FROM dbclien_creditotmp ct
      WHERE ct.codcli = $1 AND ${condCreditoValido('ct')}
      ORDER BY ct.data DESC
      LIMIT 1 ${travar ? 'FOR UPDATE' : ''}`,
    [String(codcli || '').trim()],
  );
  const row = r.rows[0];
  if (!row) return null;
  const limite = Number(row.limite);
  const usado = Number(row.limite_usado);
  return {
    id: Number(row.id),
    codcli: row.codcli,
    limite,
    limite_usado: usado,
    disponivel: Math.max(Math.round((limite - usado) * 100) / 100, 0),
    modo: row.modo === 'DIFERENCA' ? 'DIFERENCA' : 'TOTAL',
    datavencimento: row.datavencimento,
  };
}

/** Marca como expirados ('E') os créditos ativos com data vencida (do cliente, ou todos). */
export async function expirarVencidos(client: PoolClient, codcli?: string): Promise<number> {
  const r = await client.query(
    `UPDATE dbclien_creditotmp SET status = 'E'
      WHERE status = 'A' AND datavencimento::date < CURRENT_DATE
        ${codcli ? 'AND codcli = $1' : ''}`,
    codcli ? [String(codcli).trim()] : [],
  );
  return r.rowCount || 0;
}

/** À vista, cartão de crédito e depósito não usam crédito (mesma regra do validarCredito). */
export function formaIsentaCredito(formaPagamento: string | null | undefined): boolean {
  const fp = String(formaPagamento || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (!fp) return false;
  const cartao = fp.startsWith('CARTAO DE CREDITO') || (fp.includes('CARTAO') && fp.includes('CREDITO'));
  const avista = fp.includes('A VISTA') || fp === 'PIX' || fp.includes('PIX') || fp.includes('DINHEIRO')
    || fp.includes('DEBITO') || fp.startsWith('DEPOSITO');
  return cartao || avista;
}

/** Quem libera crédito temporário: CLI_FIN ou CLI_FIN_RES (igual ao Delphi). */
export async function podeLiberarCredito(req: NextApiRequest): Promise<boolean> {
  return (await usuarioPossuiFuncao(req, 'CLI_FIN')) || (await usuarioPossuiFuncao(req, 'CLI_FIN_RES'));
}

/**
 * Libera crédito para o cliente. Um crédito ativo por cliente (Delphi): se já existe um válido,
 * ele é ALTERADO (com auditoria) para o novo valor disponível, validade e modelo; vencidos viram 'E'.
 * valor = quanto fica DISPONÍVEL a partir de agora.
 */
export async function liberarCredito(
  client: PoolClient,
  d: { codcli: string; valor: number; validade: string; modo: ModoCredito; codusr: string; usuario: string; origem: string },
): Promise<{ id: number; alterado: boolean }> {
  const codcli = String(d.codcli || '').trim();
  await expirarVencidos(client, codcli);
  const atual = await creditoVigente(client, codcli, true);
  const venc = `${d.validade.slice(0, 10)} 00:00:00`;
  if (atual) {
    const novoLimite = Math.round((atual.limite_usado + d.valor) * 100) / 100;
    await client.query(
      `INSERT INTO dbclien_creditotmpaud
         (credito_id, codcli, usuario, acao, datavencimento, limite, modo,
          datavencimentoant, limiteant, limite_usadoant, modoant, status, origem)
       SELECT id, codcli, $2, 'ALTERADO', $3::timestamp, $4, $5, datavencimento, limite, limite_usado, modo, 'A', $6
         FROM dbclien_creditotmp WHERE id = $1`,
      [atual.id, d.usuario.slice(0, 30), venc, novoLimite, d.modo, d.origem.slice(0, 40)],
    );
    await client.query(
      `UPDATE dbclien_creditotmp SET limite = $2, datavencimento = $3::timestamp, modo = $4 WHERE id = $1`,
      [atual.id, novoLimite, venc, d.modo],
    );
    return { id: atual.id, alterado: true };
  }
  const ins = await client.query(
    `INSERT INTO dbclien_creditotmp (codcli, codusr, data, datavencimento, limite, limite_usado, status, modo)
     VALUES ($1, $2, now(), $3::timestamp, $4, 0, 'A', $5)
     RETURNING id`,
    [codcli, String(d.codusr || 'SYS').slice(0, 4), venc, d.valor, d.modo],
  );
  return { id: Number(ins.rows[0].id), alterado: false };
}

/** Cancela (status 'C') com auditoria. */
export async function cancelarCredito(client: PoolClient, id: number, usuario: string): Promise<boolean> {
  const r = await client.query(
    `UPDATE dbclien_creditotmp SET status = 'C' WHERE id = $1 AND status = 'A'
     RETURNING id, codcli, datavencimento, limite, limite_usado, modo`,
    [id],
  );
  const c = r.rows[0];
  if (!c) return false;
  await client.query(
    `INSERT INTO dbclien_creditotmpaud
       (credito_id, codcli, usuario, acao, datavencimento, limite, modo, datavencimentoant, limiteant, limite_usadoant, modoant, status, origem)
     VALUES ($1, $2, $3, 'CANCELADO', $4, $5, $6, $4, $5, $7, $6, 'C', 'Tela Crédito Temporário')`,
    [c.id, c.codcli, usuario.slice(0, 30), c.datavencimento, c.limite, c.modo, c.limite_usado],
  );
  return true;
}

/**
 * Resultado da regra de crédito para uma venda a prazo (usado pelo validarCredito).
 *   cobre:          o crédito libera a venda (passa por cima de atraso / falta de saldo)
 *   liberaAtraso:   o atraso não bloqueia (TOTAL cobrindo, ou DIFERENCA)
 *   saldoEfetivo:   saldo a comparar com a venda
 */
export function avaliarCreditoNaVenda(cred: CreditoVigente | null, saldoBase: number, valor: number) {
  if (!cred) return { cobre: false, liberaAtraso: false, saldoEfetivo: saldoBase };
  if (cred.modo === 'TOTAL') {
    const cobre = valor > 0 && cred.disponivel >= valor;
    return { cobre, liberaAtraso: cobre, saldoEfetivo: cobre ? Math.max(saldoBase, cred.disponivel) : saldoBase };
  }
  const saldoEfetivo = saldoBase + cred.disponivel;
  return { cobre: valor > 0 && saldoEfetivo >= valor, liberaAtraso: true, saldoEfetivo };
}

/**
 * Venda finalizada (a prazo): consome o crédito do cliente, como o VENDAS.Inc_ItVenda do Delphi.
 *   TOTAL:     usado += total da venda (só quando o crédito cobria a venda).
 *   DIFERENCA: usado += parte da venda acima do saldo normal (antes do débito desta venda).
 * Chegando ao limite → status 'F'. Retorna null quando não havia crédito a consumir.
 */
export async function consumirCredito(
  client: PoolClient,
  codcli: string,
  totalVenda: number,
  saldoBaseAntes: number,
): Promise<{ id: number; consumido: number; finalizado: boolean } | null> {
  const cred = await creditoVigente(client, codcli, true);
  if (!cred || !(totalVenda > 0)) return null;
  let consumido: number;
  if (cred.modo === 'TOTAL') {
    if (cred.disponivel < totalVenda) return null; // não foi o crédito que liberou a venda
    consumido = totalVenda;
  } else {
    consumido = Math.min(Math.max(totalVenda - Math.max(saldoBaseAntes, 0), 0), cred.disponivel);
  }
  consumido = Math.round(consumido * 100) / 100;
  const usado = Math.round((cred.limite_usado + consumido) * 100) / 100;
  const finalizado = usado >= cred.limite;
  await client.query(
    `UPDATE dbclien_creditotmp SET limite_usado = $2, status = CASE WHEN $3 THEN 'F' ELSE status END WHERE id = $1`,
    [cred.id, usado, finalizado],
  );
  return { id: cred.id, consumido, finalizado };
}
