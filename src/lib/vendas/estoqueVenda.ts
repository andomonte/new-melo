// src/lib/vendas/estoqueVenda.ts
//
// Estoque da venda.
//
// MODELO R (migration 141, aprovado em 14/12/2026) — vendas com dbvenda.modelo_estoque = 'R':
//   - salvar o pré-pedido RESERVA: a peça continua na prateleira (arp_qtest não muda) e fica
//     em arp_qtest_reserva_venda + est_reserva_venda. Sempre da prateleira; só quando faltar
//     usa peça LIVRE da expedição (est_expedicao.codvenda_reserva).
//   - separação: sai da prateleira (arp_qtest e dbprod.qtest) e entra na expedição presa à
//     venda (est_expedicao SEPARADA, arp_qtest_expedicao).
//   - conferência: SEPARADA → CONFERIDA.
//   - faturamento: a peça sai da expedição (ENTREGUE). Venda faturada sem separação passa
//     pela separação na hora (baixa a prateleira) e é entregue.
//   - cancelar/reduzir: antes da separação libera a reserva; depois, a peça vira LIVRE na
//     expedição e volta à prateleira pela Estação de Devolução.
//   Disponível para vender = cad_armazem_produto.arp_disponivel
//     = arp_qtest − arp_qtest_reservada (entrada) − arp_qtest_reserva_venda + arp_qtest_livre.
//
// MODELO ANTIGO (modelo_estoque vazio — vendas salvas antes da 141 e as que vêm do Oracle):
//   a venda já baixou arp_qtest/dbprod.qtest ao ser salva (VENDAS.SALVAR_VENDA do Delphi);
//   cancelar devolve à prateleira e o faturamento não mexe no estoque.
//
// arp_qtest_reservada NÃO é da venda: guarda a entrada ainda não confirmada (ARMAZEM).
// Quem chama é dono da transação.

import type { PoolClient } from 'pg';
import { mensagemBloqueio } from '@/lib/estoque/bloqueioInventario';

type Db = Pick<PoolClient, 'query'>;

export interface ItemEstoqueVenda {
  codprod: string;
  arm_id: number | string | null;
  qtd: number | string;
  ref?: string | null;
}

const n = (v: unknown) => Number(v ?? 0) || 0;

/* =====================================================================
 * Modelo antigo (venda que baixou ao ser salva)
 * ===================================================================== */

/** Modelo antigo: baixa o item ao salvar a venda. Falha se o armazém não tiver disponível. */
export async function baixarEstoqueVenda(db: Db, it: ItemEstoqueVenda): Promise<void> {
  const qtd = n(it.qtd);
  if (qtd <= 0) return;
  const upd = await db.query(
    `UPDATE cad_armazem_produto
        SET arp_qtest = COALESCE(arp_qtest, 0) - $1
      WHERE arp_codprod = $2 AND arp_arm_id = $3
        AND COALESCE(arp_qtest, 0) - COALESCE(arp_qtest_reservada, 0) - arp_qtest_reserva_venda >= $1`,
    [qtd, it.codprod, it.arm_id],
  );
  if (upd.rowCount !== 1) {
    throw new Error(`ESTOQUE INSUFICIENTE - REF: ${it.ref ?? it.codprod} | ARMAZEM: ${it.arm_id}`);
  }
  await db.query(`UPDATE dbprod SET qtest = COALESCE(qtest, 0) - $1 WHERE codprod = $2`, [qtd, it.codprod]);
}

/** Modelo antigo: devolve o item à prateleira (cancelamento, item removido ou reduzido). */
export async function devolverEstoqueVenda(db: Db, it: ItemEstoqueVenda): Promise<void> {
  const qtd = n(it.qtd);
  if (qtd <= 0 || !it.codprod) return;
  if (it.arm_id != null && it.arm_id !== '') {
    await db.query(
      `UPDATE cad_armazem_produto SET arp_qtest = COALESCE(arp_qtest, 0) + $1
        WHERE arp_codprod = $2 AND arp_arm_id = $3`,
      [qtd, it.codprod, it.arm_id],
    );
  }
  await db.query(`UPDATE dbprod SET qtest = COALESCE(qtest, 0) + $1 WHERE codprod = $2`, [qtd, it.codprod]);
}

/** Modelo antigo: devolve todos os itens de uma venda. */
export async function devolverEstoqueDaVenda(db: Db, codvenda: string): Promise<number> {
  const { rows } = await db.query(`SELECT codprod, qtd, arm_id FROM dbitvenda WHERE codvenda = $1`, [codvenda]);
  for (const it of rows) await devolverEstoqueVenda(db, it);
  return rows.length;
}

/* =====================================================================
 * Modelo R — auxiliares
 * ===================================================================== */

export async function vendaNoModeloReserva(db: Db, codvenda: string): Promise<boolean> {
  const { rows } = await db.query(`SELECT modelo_estoque FROM dbvenda WHERE codvenda = $1`, [codvenda]);
  return rows[0]?.modelo_estoque === 'R';
}

async function somarNoArmazem(
  db: Db, codprod: string, armId: number | string,
  campos: { prateleira?: number; reserva?: number; expedicao?: number; livre?: number },
): Promise<void> {
  const p = n(campos.prateleira), r = n(campos.reserva), e = n(campos.expedicao), l = n(campos.livre);
  if (!p && !r && !e && !l) return;
  const upd = await db.query(
    `UPDATE cad_armazem_produto
        SET arp_qtest               = COALESCE(arp_qtest, 0) + $3,
            arp_qtest_reserva_venda = arp_qtest_reserva_venda + $4,
            arp_qtest_expedicao     = arp_qtest_expedicao + $5,
            arp_qtest_livre         = arp_qtest_livre + $6
      WHERE arp_codprod = $1 AND arp_arm_id = $2`,
    [codprod, armId, p, r, e, l],
  );
  if (upd.rowCount !== 1) throw new Error(`Produto ${codprod} sem cadastro no armazém ${armId}.`);
  if (p) await db.query(`UPDATE dbprod SET qtest = COALESCE(qtest, 0) + $1 WHERE codprod = $2`, [p, codprod]);
}

/**
 * Garante uma linha da expedição com exatamente `qtd` (divide a linha quando precisa).
 * Devolve o id da linha que ficou com `qtd`; a sobra continua na linha original.
 */
async function pedacoDaLinha(db: Db, linha: { id: string | number; qtd: unknown }, qtd: number): Promise<string> {
  if (qtd >= n(linha.qtd)) return String(linha.id);
  await db.query(`UPDATE est_expedicao SET qtd = qtd - $2, atualizado_em = now() WHERE id = $1`, [linha.id, qtd]);
  const { rows } = await db.query(
    `INSERT INTO est_expedicao (codvenda, codvenda_origem, codvenda_reserva, codprod, arm_id, qtd,
                                situacao, codfat, arm_id_destino, motivo, usuario, criado_em, livre_em)
     SELECT codvenda, codvenda_origem, codvenda_reserva, codprod, arm_id, $2,
            situacao, codfat, arm_id_destino, motivo, usuario, criado_em, livre_em
       FROM est_expedicao WHERE id = $1
     RETURNING id`,
    [linha.id, qtd],
  );
  return String(rows[0].id);
}

/* =====================================================================
 * Modelo R — operações
 * ===================================================================== */

export interface ReservaItem { prateleira: number; livre: number }

/**
 * Reserva o item ao salvar o pré-pedido: sempre da prateleira; só o que faltar sai das peças
 * livres da expedição do mesmo armazém. Falha se não houver o suficiente ou se o produto estiver
 * bloqueado para inventário no armazém.
 */
export async function reservarItemVenda(db: Db, codvenda: string, it: ItemEstoqueVenda): Promise<ReservaItem> {
  const qtd = n(it.qtd);
  if (qtd <= 0) return { prateleira: 0, livre: 0 };
  const insuficiente = () =>
    new Error(`ESTOQUE INSUFICIENTE - REF: ${it.ref ?? it.codprod} | ARMAZEM: ${it.arm_id}`);

  const cap = await db.query(
    `SELECT COALESCE(arp_qtest, 0) - COALESCE(arp_qtest_reservada, 0) - arp_qtest_reserva_venda AS livre_prateleira,
            arp_bloqueado
       FROM cad_armazem_produto
      WHERE arp_codprod = $1 AND arp_arm_id = $2
      FOR UPDATE`,
    [it.codprod, it.arm_id],
  );
  if (!cap.rows.length) throw insuficiente();
  if (cap.rows[0].arp_bloqueado === 'S') throw new Error(mensagemBloqueio(String(it.ref ?? it.codprod)));

  const prateleira = Math.max(0, Math.min(qtd, n(cap.rows[0].livre_prateleira)));
  let falta = qtd - prateleira;
  let doLivre = 0;

  if (falta > 0) {
    const livres = await db.query(
      `SELECT id, qtd FROM est_expedicao
        WHERE situacao = 'LIVRE' AND codvenda_reserva IS NULL AND codprod = $1 AND arm_id = $2
        ORDER BY id
        FOR UPDATE`,
      [it.codprod, it.arm_id],
    );
    for (const l of livres.rows) {
      if (falta <= 0) break;
      const usar = Math.min(n(l.qtd), falta);
      const id = await pedacoDaLinha(db, l, usar);
      await db.query(
        `UPDATE est_expedicao SET codvenda_reserva = $2, atualizado_em = now() WHERE id = $1`,
        [id, codvenda],
      );
      falta -= usar;
      doLivre += usar;
    }
  }
  if (falta > 0) throw insuficiente();

  if (prateleira > 0) {
    await db.query(
      `INSERT INTO est_reserva_venda (codvenda, codprod, arm_id, qtd) VALUES ($1, $2, $3, $4)
       ON CONFLICT (codvenda, codprod, arm_id) DO UPDATE SET qtd = est_reserva_venda.qtd + EXCLUDED.qtd`,
      [codvenda, it.codprod, it.arm_id, prateleira],
    );
  }
  await somarNoArmazem(db, it.codprod, it.arm_id as string, { reserva: prateleira, livre: -doLivre });
  return { prateleira, livre: doLivre };
}

/** Libera até `qtd` da reserva do item (primeiro as livres, depois a prateleira). Devolve quanto liberou. */
async function liberarReservaItem(db: Db, codvenda: string, codprod: string, armId: number | string, qtd: number): Promise<number> {
  let resta = qtd;

  const livres = await db.query(
    `SELECT id, qtd FROM est_expedicao
      WHERE situacao = 'LIVRE' AND codvenda_reserva = $1 AND codprod = $2 AND arm_id = $3
      ORDER BY id DESC FOR UPDATE`,
    [codvenda, codprod, armId],
  );
  for (const l of livres.rows) {
    if (resta <= 0) break;
    const usar = Math.min(n(l.qtd), resta);
    const id = await pedacoDaLinha(db, l, usar);
    await db.query(`UPDATE est_expedicao SET codvenda_reserva = NULL, atualizado_em = now() WHERE id = $1`, [id]);
    await somarNoArmazem(db, codprod, armId, { livre: usar });
    resta -= usar;
  }

  if (resta > 0) {
    const r = await db.query(
      `SELECT qtd FROM est_reserva_venda WHERE codvenda = $1 AND codprod = $2 AND arm_id = $3 FOR UPDATE`,
      [codvenda, codprod, armId],
    );
    const reservado = n(r.rows[0]?.qtd);
    const usar = Math.min(reservado, resta);
    if (usar > 0) {
      if (usar >= reservado) {
        await db.query(`DELETE FROM est_reserva_venda WHERE codvenda = $1 AND codprod = $2 AND arm_id = $3`, [codvenda, codprod, armId]);
      } else {
        await db.query(
          `UPDATE est_reserva_venda SET qtd = qtd - $4 WHERE codvenda = $1 AND codprod = $2 AND arm_id = $3`,
          [codvenda, codprod, armId, usar],
        );
      }
      await somarNoArmazem(db, codprod, armId, { reserva: -usar });
      resta -= usar;
    }
  }
  return qtd - resta;
}

/**
 * Separação finalizada: a reserva sai da prateleira e entra na expedição presa à venda.
 * As livres reservadas pela venda passam a ser dela. Venda do modelo antigo: nada a fazer.
 */
export async function separarEstoqueVenda(db: Db, codvenda: string, usuario?: string | null): Promise<number> {
  if (!(await vendaNoModeloReserva(db, codvenda))) return 0;
  let pecas = 0;

  const res = await db.query(
    `DELETE FROM est_reserva_venda WHERE codvenda = $1 RETURNING codprod, arm_id, qtd`,
    [codvenda],
  );
  for (const r of res.rows) {
    const q = n(r.qtd);
    await somarNoArmazem(db, r.codprod, r.arm_id, { prateleira: -q, reserva: -q, expedicao: q });
    await db.query(
      `INSERT INTO est_expedicao (codvenda, codvenda_origem, codprod, arm_id, qtd, situacao, usuario)
       VALUES ($1, $1, $2, $3, $4, 'SEPARADA', $5)`,
      [codvenda, r.codprod, r.arm_id, q, usuario ?? null],
    );
    pecas += q;
  }

  const livres = await db.query(
    `UPDATE est_expedicao
        SET codvenda = $1, codvenda_origem = $1, codvenda_reserva = NULL, situacao = 'SEPARADA',
            usuario = COALESCE($2, usuario), atualizado_em = now()
      WHERE codvenda_reserva = $1 AND situacao = 'LIVRE'
      RETURNING qtd`,
    [codvenda, usuario ?? null],
  );
  for (const l of livres.rows) pecas += n(l.qtd);
  return pecas;
}

/** Conferência finalizada: as peças da venda ficam como conferidas. */
export async function conferirEstoqueVenda(db: Db, codvenda: string): Promise<void> {
  await db.query(
    `UPDATE est_expedicao SET situacao = 'CONFERIDA', atualizado_em = now()
      WHERE codvenda = $1 AND situacao = 'SEPARADA'`,
    [codvenda],
  );
}

/**
 * Faturamento: as peças saem da expedição (ENTREGUE). O que não foi separado passa pela
 * separação agora (baixa a prateleira). Venda do modelo antigo: nada a fazer.
 */
export async function entregarEstoqueVenda(db: Db, codvenda: string, codfat: string, usuario?: string | null): Promise<void> {
  if (!(await vendaNoModeloReserva(db, codvenda))) return;
  await separarEstoqueVenda(db, codvenda, usuario);
  const { rows } = await db.query(
    `UPDATE est_expedicao SET situacao = 'ENTREGUE', codfat = $2, atualizado_em = now()
      WHERE codvenda = $1 AND situacao IN ('SEPARADA', 'CONFERIDA')
      RETURNING codprod, arm_id, qtd`,
    [codvenda, codfat],
  );
  for (const r of rows) await somarNoArmazem(db, r.codprod, r.arm_id, { expedicao: -n(r.qtd) });
}

/**
 * Fatura desfeita ou cancelada com a peça ainda na loja.
 *   destino 'VENDA': a venda volta a valer (refaturar) — as peças voltam presas a ela.
 *   destino 'LIVRE': a venda também foi cancelada — as peças ficam livres na expedição.
 */
export async function desfazerEntregaEstoque(db: Db, codfat: string, destino: 'VENDA' | 'LIVRE'): Promise<number> {
  const { rows } = await db.query(
    destino === 'VENDA'
      ? `UPDATE est_expedicao SET situacao = 'SEPARADA', codfat = NULL, atualizado_em = now()
          WHERE codfat = $1 AND situacao = 'ENTREGUE' RETURNING codprod, arm_id, qtd`
      : `UPDATE est_expedicao SET situacao = 'LIVRE', codvenda = NULL, codfat = NULL,
                motivo = 'NOTA CANCELADA', livre_em = now(), atualizado_em = now()
          WHERE codfat = $1 AND situacao = 'ENTREGUE' RETURNING codprod, arm_id, qtd`,
    [codfat],
  );
  let pecas = 0;
  for (const r of rows) {
    const q = n(r.qtd);
    await somarNoArmazem(db, r.codprod, r.arm_id, { expedicao: q, livre: destino === 'LIVRE' ? q : 0 });
    pecas += q;
  }
  return pecas;
}

/** Peças já separadas de um item que viram livres (venda cancelada ou reduzida). */
async function liberarSeparadasItem(
  db: Db, codvenda: string, codprod: string, armId: number | string | null, qtd: number, motivo: string,
): Promise<number> {
  const { rows } = await db.query(
    `SELECT id, qtd, arm_id FROM est_expedicao
      WHERE codvenda = $1 AND codprod = $2 AND ($3::numeric IS NULL OR arm_id = $3::numeric)
        AND situacao IN ('SEPARADA', 'CONFERIDA')
      ORDER BY id DESC FOR UPDATE`,
    [codvenda, codprod, armId ?? null],
  );
  let resta = qtd;
  for (const l of rows) {
    if (resta <= 0) break;
    const usar = Math.min(n(l.qtd), resta);
    const id = await pedacoDaLinha(db, l, usar);
    await db.query(
      `UPDATE est_expedicao SET situacao = 'LIVRE', codvenda = NULL, motivo = $2, livre_em = now(), atualizado_em = now() WHERE id = $1`,
      [id, motivo],
    );
    await somarNoArmazem(db, codprod, l.arm_id, { livre: usar });
    resta -= usar;
  }
  return qtd - resta;
}

export interface ResultadoEstoque {
  /** itens da venda tratados */
  itens: number;
  /** peças que ficaram livres na expedição (o depósito leva para a área de livres) */
  livres: number;
}

/** Cancelamento da venda (antes do faturamento). */
export async function cancelarEstoqueVenda(db: Db, codvenda: string): Promise<ResultadoEstoque> {
  if (!(await vendaNoModeloReserva(db, codvenda))) {
    return { itens: await devolverEstoqueDaVenda(db, codvenda), livres: 0 };
  }
  const itens = await db.query(`SELECT codprod, arm_id, qtd FROM dbitvenda WHERE codvenda = $1`, [codvenda]);

  const res = await db.query(`SELECT codprod, arm_id, qtd FROM est_reserva_venda WHERE codvenda = $1`, [codvenda]);
  for (const r of res.rows) await liberarReservaItem(db, codvenda, r.codprod, r.arm_id, n(r.qtd));
  const liv = await db.query(
    `SELECT codprod, arm_id, SUM(qtd) AS qtd FROM est_expedicao
      WHERE codvenda_reserva = $1 AND situacao = 'LIVRE' GROUP BY codprod, arm_id`,
    [codvenda],
  );
  for (const r of liv.rows) await liberarReservaItem(db, codvenda, r.codprod, r.arm_id, n(r.qtd));

  const sep = await db.query(
    `SELECT codprod, SUM(qtd) AS qtd FROM est_expedicao
      WHERE codvenda = $1 AND situacao IN ('SEPARADA', 'CONFERIDA') GROUP BY codprod`,
    [codvenda],
  );
  let livres = 0;
  for (const r of sep.rows) livres += await liberarSeparadasItem(db, codvenda, r.codprod, null, n(r.qtd), 'VENDA CANCELADA');
  return { itens: itens.rows.length, livres };
}

/**
 * Item removido ou quantidade reduzida (venda ainda não faturada): libera primeiro a reserva;
 * o que já tinha sido separado vira livre na expedição. Devolve as peças que ficaram livres.
 */
export async function reduzirEstoqueItemVenda(
  db: Db, codvenda: string, it: ItemEstoqueVenda,
): Promise<number> {
  const qtd = n(it.qtd);
  if (qtd <= 0 || !it.codprod) return 0;
  if (!(await vendaNoModeloReserva(db, codvenda))) {
    await devolverEstoqueVenda(db, it);
    return 0;
  }
  const liberado = it.arm_id != null && it.arm_id !== ''
    ? await liberarReservaItem(db, codvenda, it.codprod, it.arm_id, qtd)
    : 0;
  const resto = qtd - liberado;
  if (resto <= 0) return 0;
  return liberarSeparadasItem(db, codvenda, it.codprod, it.arm_id ?? null, resto, 'QUANTIDADE REDUZIDA');
}

export interface DevolucaoPrateleira {
  /** linha LIVRE de est_expedicao */
  id: number | string;
  qtd: number | string;
  /** armazém de destino (padrão: o de onde a peça saiu) */
  armId?: number | string | null;
  /** localização onde a peça foi guardada */
  local?: string | null;
  /** devolução da Estação (est_devolucao.id) */
  devolucaoId?: string | null;
}

/**
 * Devolver à prateleira: a peça livre sai da expedição e volta ao estoque do armazém.
 * Se outra venda já a reservou, a reserva passa para a prateleira (o disponível não muda) e o
 * destino tem de ser o mesmo armazém. Devolve o produto e a quantidade.
 */
export async function devolverLivrePrateleira(
  db: Db, d: DevolucaoPrateleira, usuario?: string | null,
): Promise<{ codprod: string; qtd: number }> {
  const qtd = n(d.qtd);
  const { rows } = await db.query(
    `SELECT e.id, e.qtd, e.codprod, e.arm_id, e.codvenda_reserva, e.situacao, p.ref
       FROM est_expedicao e LEFT JOIN dbprod p ON p.codprod = e.codprod
      WHERE e.id = $1 FOR UPDATE OF e`,
    [d.id],
  );
  const l = rows[0];
  const nome = l?.ref || l?.codprod || d.id;
  if (!l || l.situacao !== 'LIVRE') {
    throw new Error(`A peça ${nome} não está mais livre na expedição. Atualize a lista.`);
  }
  if (!Number.isInteger(qtd) || qtd <= 0 || qtd > n(l.qtd)) {
    throw new Error(`Quantidade inválida para ${nome}: informe de 1 a ${n(l.qtd)}.`);
  }
  const destino = d.armId == null || d.armId === '' ? n(l.arm_id) : n(d.armId);
  if (l.codvenda_reserva && destino !== n(l.arm_id)) {
    throw new Error(`${nome} está reservada pela venda ${l.codvenda_reserva}: devolva ao mesmo armazém (${n(l.arm_id)}).`);
  }
  const arm = await db.query(`SELECT 1 FROM cad_armazem WHERE arm_id = $1 AND COALESCE(arm_status, 'A') = 'A'`, [destino]);
  if (!arm.rows.length) throw new Error(`Armazém ${destino} não existe ou não está ativo.`);

  const local = String(d.local ?? '').trim().toUpperCase().slice(0, 15);
  const id = await pedacoDaLinha(db, l, qtd);
  await db.query(
    `UPDATE est_expedicao
        SET situacao = 'DEVOLVIDA', codvenda_reserva = NULL, arm_id_destino = $2, local_destino = NULLIF($3, ''),
            usuario = COALESCE($4, usuario), devolucao_id = $5, atualizado_em = now()
      WHERE id = $1`,
    [id, destino, local, usuario ? String(usuario).slice(0, 30) : null, d.devolucaoId ?? null],
  );

  if (l.codvenda_reserva) {
    await db.query(
      `INSERT INTO est_reserva_venda (codvenda, codprod, arm_id, qtd) VALUES ($1, $2, $3, $4)
       ON CONFLICT (codvenda, codprod, arm_id) DO UPDATE SET qtd = est_reserva_venda.qtd + EXCLUDED.qtd`,
      [l.codvenda_reserva, l.codprod, l.arm_id, qtd],
    );
    await somarNoArmazem(db, l.codprod, l.arm_id, { prateleira: qtd, reserva: qtd, expedicao: -qtd });
  } else {
    await somarNoArmazem(db, l.codprod, l.arm_id, { expedicao: -qtd, livre: -qtd });
    await somarNoArmazem(db, l.codprod, destino, { prateleira: qtd });
  }

  // Localização nova entra como mais uma do produto (mesma regra da alocação da entrada).
  if (local) {
    await db.query(
      `INSERT INTO cad_armazem_produto_locacao (apl_arm_id, apl_codprod, apl_id, apl_descricao)
       SELECT $1::numeric, $2::varchar, COALESCE(MAX(apl_id), 0) + 1, $3::varchar
         FROM cad_armazem_produto_locacao
        WHERE apl_arm_id = $1::numeric AND apl_codprod = $2::varchar
       HAVING NOT bool_or(upper(trim(apl_descricao)) = $3::varchar) OR count(*) = 0`,
      [destino, l.codprod, local],
    );
  }
  return { codprod: l.codprod, qtd };
}

/** Aviso para quem cancela/reduz uma venda cujas peças já foram separadas. */
export function avisoPecasLivres(livres: number): string | null {
  if (!(livres > 0)) return null;
  return `${livres} peça(s) já separada(s) ficaram livres na expedição. Leve-as para a área de livres; ` +
    'elas voltam à prateleira pela Estação de Devolução (Estoque › Expedição de Vendas › Devolver à Prateleira).';
}
