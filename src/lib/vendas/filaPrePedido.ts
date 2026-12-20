// src/lib/vendas/filaPrePedido.ts
//
// Fila de impressão do pré-pedido (dbservimp) e trava da separação.
//
// Regra (decisão do usuário em 15/12/2026): venda bloqueada baixa o estoque ao ser salva, mas
// só entra na fila quando o Financeiro libera. Recusada ou cancelada, sai da fila. A separação
// não começa em venda bloqueada ou cancelada, mesmo que o papel já tenha sido impresso.
//
// Quem chama é dono da transação.

import type { PoolClient } from 'pg';

type Db = Pick<PoolClient, 'query'>;

interface SituacaoVenda {
  status?: string | null;
  cancel?: string | null;
}

/** Condição SQL: a venda (tabela dbvenda, sem alias) pode ser impressa e separada. */
export const SQL_VENDA_LIBERADA = `COALESCE(btrim(status), '') NOT IN ('B', 'C') AND COALESCE(cancel, 'N') <> 'S'`;

/**
 * Condição SQL das filas do armazém (separação, conferência, TV): venda cancelada não aparece
 * nem prende quem estava com ela. `alias` é o da dbvenda na consulta ('' = sem alias).
 */
export function sqlNaoCancelada(alias: string): string {
  const a = alias ? `${alias}.` : '';
  return `(COALESCE(btrim(${a}status), '') <> 'C' AND COALESCE(${a}cancel, 'N') <> 'S')`;
}

/** Por que a venda não pode ser impressa nem separada (null = pode). */
export function motivoVendaParada(v: SituacaoVenda): string | null {
  const status = String(v.status ?? '').trim();
  if (status === 'C' || v.cancel === 'S') return 'A venda foi cancelada';
  if (status === 'B') return 'A venda está bloqueada, aguardando a liberação do Financeiro';
  return null;
}

/**
 * Põe o pré-pedido na fila. Não duplica: se já houver impressão pendente, só atualiza o valor.
 * Venda bloqueada ou cancelada não entra. Devolve se a venda ficou na fila.
 */
export async function enfileirarPrePedido(db: Db, codvenda: string, usuario: string): Promise<boolean> {
  const v = (
    await db.query(
      `SELECT v.status, v.cancel, v.codcli, v.total, COALESCE(NULLIF(btrim(v.nrovenda), ''), v.codvenda) AS nrodoc, c.nome,
              (SELECT i.arm_id FROM dbitvenda i WHERE i.codvenda = v.codvenda AND i.arm_id IS NOT NULL LIMIT 1) AS armazem
         FROM dbvenda v LEFT JOIN dbclien c ON c.codcli = v.codcli
        WHERE v.codvenda = $1`,
      [codvenda],
    )
  ).rows[0];
  if (!v || motivoVendaParada(v)) return false;

  const pendente = await db.query(
    `UPDATE dbservimp SET "VALOR" = $2
      WHERE "CODIGO" = $1 AND "IMPRESSO" = 'N' AND "TIPODOC" NOT IN ('E', 'R')`,
    [codvenda, v.total],
  );
  if (pendente.rowCount) return true;

  await db.query(
    `INSERT INTO dbservimp
       ("CODIGO","NRODOC","TIPODOC","CODCF","NOMECF","NOMEUSR","VALOR","DATA","HORA","NROIMP","IMPRESSO","ARMAZEM")
     VALUES ($1, $2, 'F', $3, $4, $5, $6, NOW(), to_char(now(),'HH24:MI:SS'), '01', 'N', $7)`,
    [codvenda, v.nrodoc, v.codcli, String(v.nome ?? '').slice(0, 40), (usuario || 'SISTEMA').slice(0, 10), v.total, v.armazem],
  );
  return true;
}

/** Tira da fila o que ainda não foi impresso (venda recusada ou cancelada). E/R são de entradas. */
export async function tirarDaFila(db: Db, codvenda: string): Promise<void> {
  await db.query(
    `DELETE FROM dbservimp WHERE "CODIGO" = $1 AND "IMPRESSO" = 'N' AND "TIPODOC" NOT IN ('E', 'R')`,
    [codvenda],
  );
}

/** Aviso para quem recusa ou cancela uma venda cuja separação já começou (null = não começou). */
export function avisoSeparacaoIniciada(statuspedido: unknown): string | null {
  const fase = String(statuspedido ?? '').trim();
  if (!['2', '3', '4', '5'].includes(fase)) return null;
  const onde = fase === '2' ? 'está em separação' : 'já foi separada';
  return `Esta venda ${onde}. O estoque foi devolvido no sistema, então avise o armazém: as peças precisam voltar à prateleira.`;
}
