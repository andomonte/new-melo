import type { PoolClient } from 'pg';
import { liberarCredito, type ModoCredito } from '@/lib/vendas/creditoTemporario';
import { motivoBloqueio } from '@/lib/vendas/analiseCreditoCliente';

/**
 * Solicitação de crédito da venda (migration 116).
 *
 * Cliente com atraso acima do permitido ou sem saldo para venda a prazo: a venda fica como
 * ORÇAMENTO e o vendedor pede o crédito ao Financeiro. O Financeiro (CLI_FIN ou CLI_FIN_RES)
 * aprova ou recusa. Aprovar libera o crédito temporário (lib/vendas/creditoTemporario) no modelo
 * escolhido: TOTAL (valor da venda, como no Delphi) ou DIFERENCA (só o que falta, soma com o saldo).
 *
 * Situações: PENDENTE → APROVADA | RECUSADA | CANCELADA;  APROVADA → UTILIZADA (venda finalizada).
 */

export class ValidacaoSolicitacaoCredito extends Error {}

export type MotivoSolicitacao = 'ATRASO' | 'SALDO' | 'ATRASO_SALDO';

export interface NovaSolicitacao {
  codcli: string;
  draft_id?: string | null;
  valor_venda: number;
  valor_solicitado: number;
  saldo_cliente?: number | null;
  dias_atraso?: number | null;
  motivo: MotivoSolicitacao;
  forma_pagamento?: string | null;
  prazo?: string | null;
  obs?: string | null;
  codvend?: string | null;
}

const COLUNAS = `s.id, s.codcli, c.nome AS cliente_nome, s.draft_id, s.valor_venda, s.valor_solicitado,
  s.saldo_cliente, s.dias_atraso, s.motivo, s.forma_pagamento, s.prazo, s.obs, s.codvend,
  v.nome AS vendedor_nome, s.usuario, s.criado_em, s.situacao, s.valor_aprovado,
  to_char(s.validade, 'YYYY-MM-DD') AS validade, s.libera_atraso, s.resposta, s.analisado_por,
  s.analisado_em, s.credito_tmp_id, s.codvenda, s.utilizado_em, s.modo,
  (s.situacao = 'APROVADA' AND s.validade >= CURRENT_DATE) AS vigente`;

const FROM = `FROM vda_solicitacao_credito s
  LEFT JOIN dbclien c ON c.codcli = s.codcli
  LEFT JOIN dbvend v ON v.codvend = s.codvend`;

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
};
const texto = (v: unknown, max: number) => {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, max) : null;
};

function serializar<T extends Record<string, unknown>>(rows: T[]) {
  return rows.map((r) => {
    const o: Record<string, unknown> = { ...r };
    for (const k of ['valor_venda', 'valor_solicitado', 'saldo_cliente', 'valor_aprovado']) {
      if (o[k] !== null && o[k] !== undefined) o[k] = Number(o[k]);
    }
    for (const k of ['id', 'credito_tmp_id']) {
      if (o[k] !== null && o[k] !== undefined) o[k] = Number(o[k]);
    }
    return o;
  });
}

export async function solicitacaoInstalada(client: PoolClient): Promise<boolean> {
  const r = await client.query(`SELECT to_regclass('vda_solicitacao_credito') IS NOT NULL AS ok`);
  return !!r.rows[0]?.ok;
}

/** Cria a solicitação. Uma pendente anterior do mesmo cliente é substituída (CANCELADA). */
export async function criarSolicitacao(client: PoolClient, d: NovaSolicitacao, usuario: string) {
  const codcli = String(d.codcli || '').trim();
  if (!codcli) throw new ValidacaoSolicitacaoCredito('Cliente é obrigatório.');
  const valorVenda = num(d.valor_venda);
  const valor = num(d.valor_solicitado);
  if (!(valorVenda > 0)) throw new ValidacaoSolicitacaoCredito('Venda sem valor.');
  if (!(valor > 0)) throw new ValidacaoSolicitacaoCredito('Informe o valor do crédito solicitado.');
  // Motivo, saldo e dias de atraso calculados aqui (a tela de venda pode não ter o atraso real).
  const mb = await motivoBloqueio(client, codcli, valorVenda);
  if (!mb) throw new ValidacaoSolicitacaoCredito('Cliente não encontrado.');
  const motivo = mb.motivo === 'NENHUM'
    ? (['ATRASO', 'SALDO', 'ATRASO_SALDO'].includes(d.motivo) ? d.motivo : 'SALDO')
    : mb.motivo;

  await client.query('BEGIN');
  try {
    const anteriores = await client.query(
      `UPDATE vda_solicitacao_credito
          SET situacao = 'CANCELADA', resposta = 'Substituída por nova solicitação',
              analisado_por = $2, analisado_em = now()
        WHERE codcli = $1 AND situacao = 'PENDENTE'
        RETURNING id`,
      [codcli, usuario.slice(0, 30)],
    );
    const ins = await client.query(
      `INSERT INTO vda_solicitacao_credito
         (codcli, draft_id, valor_venda, valor_solicitado, saldo_cliente, dias_atraso, motivo,
          forma_pagamento, prazo, obs, codvend, usuario)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING id`,
      [
        codcli, texto(d.draft_id, 30), valorVenda, valor,
        mb.saldo,
        mb.diasAtraso,
        motivo, texto(d.forma_pagamento, 60), texto(d.prazo, 80), texto(d.obs, 500),
        texto(d.codvend, 10), usuario.slice(0, 30) || null,
      ],
    );
    await client.query('COMMIT');
    return { id: Number(ins.rows[0].id), substituidas: anteriores.rowCount || 0 };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  }
}

/**
 * Situação do cliente para a tela de venda: a pendente, a aprovada ainda vigente ou a recusa
 * dos últimos 7 dias (nessa ordem). null quando não há nada a mostrar.
 */
export async function situacaoCliente(client: PoolClient, codcli: string) {
  const r = await client.query(
    `SELECT ${COLUNAS} ${FROM}
      WHERE s.codcli = $1
        AND (s.situacao = 'PENDENTE'
             OR (s.situacao = 'APROVADA' AND s.validade >= CURRENT_DATE)
             OR (s.situacao = 'RECUSADA' AND s.analisado_em >= now() - interval '7 days'))
      ORDER BY CASE s.situacao WHEN 'PENDENTE' THEN 0 WHEN 'APROVADA' THEN 1 ELSE 2 END, s.criado_em DESC
      LIMIT 1`,
    [String(codcli || '').trim()],
  );
  return serializar(r.rows)[0] || null;
}

export async function contarPendentes(client: PoolClient): Promise<number> {
  const r = await client.query(`SELECT count(*)::int AS n FROM vda_solicitacao_credito WHERE situacao = 'PENDENTE'`);
  return r.rows[0]?.n || 0;
}

/** Lista para o Financeiro. situacao vazia = pendentes + analisadas dos últimos 30 dias. */
export async function listarSolicitacoes(client: PoolClient, situacao?: string) {
  const sit = String(situacao || '').toUpperCase();
  const where = sit && sit !== 'TODAS'
    ? `s.situacao = $1`
    : `(s.situacao = 'PENDENTE' OR s.criado_em >= now() - interval '30 days') AND $1::text IS NULL`;
  const r = await client.query(
    `SELECT ${COLUNAS}, COALESCE(c.limite,0) AS limite_cliente, COALESCE(c.debito,0) AS debito_cliente,
            -- situação de hoje (o pedido guarda a do momento em que foi feito)
            (SELECT MAX(CURRENT_DATE - r.dt_venc) FROM dbreceb r
              WHERE r.codcli = s.codcli AND COALESCE(r.rec, 'N') <> 'S' AND COALESCE(r.cancel, 'N') <> 'S'
                AND r.dt_venc < CURRENT_DATE) AS atraso_hoje
       ${FROM}
      WHERE ${where}
      ORDER BY (s.situacao = 'PENDENTE') DESC, s.criado_em DESC
      LIMIT 300`,
    [sit && sit !== 'TODAS' ? sit : null],
  );
  return serializar(r.rows).map((o) => ({
    ...o,
    limite_cliente: Number(o.limite_cliente || 0),
    debito_cliente: Number(o.debito_cliente || 0),
    atraso_hoje: Number(o.atraso_hoje || 0),
    saldo_hoje: Math.round((Number(o.limite_cliente || 0) - Number(o.debito_cliente || 0)) * 100) / 100,
  }));
}

async function travarPendente(client: PoolClient, id: number) {
  if (!Number.isInteger(id) || id <= 0) throw new ValidacaoSolicitacaoCredito('Solicitação inválida.');
  const r = await client.query(
    `SELECT id, codcli, situacao FROM vda_solicitacao_credito WHERE id = $1 FOR UPDATE`,
    [id],
  );
  if (!r.rowCount) throw new ValidacaoSolicitacaoCredito('Solicitação não encontrada.');
  if (r.rows[0].situacao !== 'PENDENTE') {
    throw new ValidacaoSolicitacaoCredito(`Esta solicitação já está ${String(r.rows[0].situacao).toLowerCase()}.`);
  }
  return r.rows[0] as { id: string; codcli: string };
}

/**
 * Aprova: libera o crédito temporário no modelo escolhido, válido até o fim do dia da validade.
 *   TOTAL:     valor > 0 (normalmente o valor da venda).
 *   DIFERENCA: valor >= 0 (0 = só libera o atraso, quando o saldo já cobre a venda).
 * Se o cliente já tem crédito válido, ele é alterado (um por cliente, com auditoria).
 */
export async function aprovarSolicitacao(
  client: PoolClient,
  dados: { id: number; valor: number; validade: string; modo: ModoCredito; resposta?: string | null },
  usuario: string,
  codusr: string,
) {
  const valor = num(dados.valor);
  const modo: ModoCredito = dados.modo === 'DIFERENCA' ? 'DIFERENCA' : 'TOTAL';
  if (!Number.isFinite(valor) || valor < 0) throw new ValidacaoSolicitacaoCredito('Valor aprovado inválido.');
  if (modo === 'TOTAL' && valor <= 0) throw new ValidacaoSolicitacaoCredito('Informe o valor do crédito.');
  const validade = String(dados.validade || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(validade)) throw new ValidacaoSolicitacaoCredito('Informe a validade.');

  await client.query('BEGIN');
  try {
    const ok = await client.query(`SELECT $1::date >= CURRENT_DATE AS ok, $1::date <= CURRENT_DATE + 90 AS ate90`, [validade]);
    if (!ok.rows[0]?.ok) throw new ValidacaoSolicitacaoCredito('A validade não pode ser anterior a hoje.');
    if (!ok.rows[0]?.ate90) throw new ValidacaoSolicitacaoCredito('A validade pode ser de no máximo 90 dias.');
    const s = await travarPendente(client, dados.id);

    const cred = await liberarCredito(client, {
      codcli: s.codcli, valor, validade, modo, codusr, usuario, origem: `Solicitação de crédito ${dados.id}`,
    });
    await client.query(
      `UPDATE vda_solicitacao_credito
          SET situacao = 'APROVADA', valor_aprovado = $2, validade = $3, libera_atraso = true, modo = $7,
              resposta = $4, analisado_por = $5, analisado_em = now(), credito_tmp_id = $6
        WHERE id = $1`,
      [dados.id, valor, validade, texto(dados.resposta, 500), usuario.slice(0, 30), cred.id, modo],
    );
    await client.query('COMMIT');
    return { ok: true, credito_tmp_id: cred.id, alterado: cred.alterado };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  }
}

export async function recusarSolicitacao(client: PoolClient, id: number, resposta: string, usuario: string) {
  const motivo = texto(resposta, 500);
  if (!motivo) throw new ValidacaoSolicitacaoCredito('Informe o motivo da recusa.');
  await client.query('BEGIN');
  try {
    await travarPendente(client, id);
    await client.query(
      `UPDATE vda_solicitacao_credito
          SET situacao = 'RECUSADA', resposta = $2, analisado_por = $3, analisado_em = now()
        WHERE id = $1`,
      [id, motivo, usuario.slice(0, 30)],
    );
    await client.query('COMMIT');
    return { ok: true };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  }
}

/** O próprio solicitante (ou o Financeiro) desiste de uma pendente. */
export async function cancelarSolicitacao(client: PoolClient, id: number, usuario: string, ehFinanceiro: boolean) {
  await client.query('BEGIN');
  try {
    await travarPendente(client, id);
    const r = await client.query(
      `UPDATE vda_solicitacao_credito
          SET situacao = 'CANCELADA', resposta = 'Cancelada pelo solicitante', analisado_por = $2, analisado_em = now()
        WHERE id = $1 AND ($3 OR upper(trim(usuario)) = upper(trim($2)))`,
      [id, usuario.slice(0, 30), ehFinanceiro],
    );
    if (!r.rowCount) throw new ValidacaoSolicitacaoCredito('Só quem pediu ou o Financeiro pode cancelar.');
    await client.query('COMMIT');
    return { ok: true };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  }
}

/** Venda finalizada com a liberação: a aprovada vigente do cliente vira UTILIZADA. */
export async function marcarUtilizada(client: PoolClient, codcli: string, codvenda: string) {
  const r = await client.query(
    `UPDATE vda_solicitacao_credito
        SET situacao = 'UTILIZADA', codvenda = $2, utilizado_em = now()
      WHERE id = (SELECT id FROM vda_solicitacao_credito
                   WHERE codcli = $1 AND situacao = 'APROVADA' AND validade >= CURRENT_DATE
                   ORDER BY analisado_em DESC LIMIT 1)
      RETURNING id`,
    [String(codcli || '').trim(), String(codvenda || '').slice(0, 20)],
  );
  return r.rowCount || 0;
}
