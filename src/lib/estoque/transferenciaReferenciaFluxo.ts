/**
 * Orquestração da Transferência por Referência (ver transferenciaReferencia.ts).
 *
 * `continuarTransferencia` leva a transferência até o fim a partir da etapa em que ela está:
 *   FATURADA → (NF saída) → SAIDA_AUTORIZADA → (NF entrada) → ENTRADA_AUTORIZADA → (entrada) → CONCLUIDA
 *  - NF de saída REJEITADA: nada foi autorizado → estorna tudo (ESTORNADA).
 *  - NF de entrada rejeitada / falha de comunicação: fica na etapa, com a mensagem; o usuário
 *    tenta de novo ("Continuar") ou desfaz.
 * `desfazerTransferencia` cancela na SEFAZ as NF-e autorizadas (entrada e saída) e estorna.
 * As transmissões rodam fora de transação; cada passo de banco tem a sua.
 */
import {
  carregarTransf,
  conferirSaldoParaDesfazer,
  estornarTransferencia,
  gerarEntradaTransferencia,
  marcarStatus,
} from '@/lib/estoque/transferenciaReferencia';
import {
  STATUS_NFE_EXISTENTE,
  cancelarNfeTransfReferencia,
  emitirNfeTransfReferencia,
} from '@/lib/fiscal/nfeTransfReferencia';

type Client = { query: (sql: string, params?: any[]) => Promise<{ rows: any[]; rowCount?: number | null }> };

export interface ResultadoFluxo {
  id: number;
  status: string;
  concluida: boolean;
  mensagem: string | null;
}

async function emTransacao<T>(db: Client, fn: () => Promise<T>): Promise<T> {
  await db.query('BEGIN');
  try {
    const r = await fn();
    await db.query('COMMIT');
    return r;
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    throw e;
  }
}

/** Uma operação por transferência de cada vez (duplo clique, duas abas). */
async function comTrava<T>(db: Client, id: number, fn: () => Promise<T>): Promise<T> {
  const ok = (await db.query(`SELECT pg_try_advisory_lock(hashtext('transf_referencia'), $1::int) AS ok`, [id])).rows[0]?.ok;
  if (!ok) throw new Error('Esta transferência já está sendo processada. Aguarde.');
  try {
    return await fn();
  } finally {
    await db.query(`SELECT pg_advisory_unlock(hashtext('transf_referencia'), $1::int)`, [id]).catch(() => {});
  }
}

const descr = (r: { status: string; motivo: string }) => `${r.status} - ${r.motivo}`.trim();

export async function continuarTransferencia(
  db: Client,
  id: number,
  ctx: { schema: string; usuario: string; codusr: string | null },
): Promise<ResultadoFluxo> {
  return comTrava(db, id, async () => {
    for (let passo = 0; passo < 4; passo++) {
      const t = await carregarTransf(db, id);
      const fim = (mensagem: string | null): ResultadoFluxo => ({
        id, status: t.status, concluida: t.status === 'CONCLUIDA', mensagem,
      });

      if (t.status === 'CONCLUIDA' || t.status === 'ESTORNADA' || t.status === 'DESFEITA') {
        return fim(t.mensagem ?? null);
      }

      if (t.status === 'FATURADA' || t.status === 'SAIDA_AUTORIZADA') {
        const saida = t.status === 'FATURADA';
        const codfat = saida ? t.codfat_saida : t.codfat_entrada;
        const qual = saida ? 'saída' : 'entrada';
        let r;
        try {
          r = await emitirNfeTransfReferencia(db, codfat, ctx.schema);
        } catch (e: any) {
          const msg = `NF de ${qual} não transmitida: ${e?.message || e}`;
          await marcarStatus(db, id, t.status, msg);
          return fim(msg);
        }
        if (r.autorizada) {
          await marcarStatus(db, id, saida ? 'SAIDA_AUTORIZADA' : 'ENTRADA_AUTORIZADA', null);
          continue;
        }
        const msg = `NF de ${qual} não autorizada: ${descr(r)}`;
        if (saida && !STATUS_NFE_EXISTENTE.includes(r.status)) {
          // Rejeitada e nada autorizado: desfaz a etapa 1.
          await emTransacao(db, () =>
            estornarTransferencia(db, id, 'ESTORNADA', { usuario: ctx.usuario, codusr: ctx.codusr, mensagem: msg }),
          );
          return { id, status: 'ESTORNADA', concluida: false, mensagem: `${msg}. A transferência foi estornada.` };
        }
        await marcarStatus(db, id, t.status, msg);
        return fim(msg);
      }

      if (t.status === 'ENTRADA_AUTORIZADA') {
        await emTransacao(db, () => gerarEntradaTransferencia(db, id));
        continue;
      }
      throw new Error(`Etapa desconhecida: ${t.status}`);
    }
    const t = await carregarTransf(db, id);
    return { id, status: t.status, concluida: t.status === 'CONCLUIDA', mensagem: t.mensagem ?? null };
  });
}

export async function desfazerTransferencia(
  db: Client,
  id: number,
  ctx: { usuario: string; codusr: string | null; motivo: string },
): Promise<ResultadoFluxo> {
  const motivo = ctx.motivo.trim();
  if (motivo.length < 15) throw new Error('Informe o motivo com pelo menos 15 caracteres (vai na justificativa do cancelamento da NF-e).');
  return comTrava(db, id, async () => {
    const t = await carregarTransf(db, id);
    if (t.status === 'ESTORNADA' || t.status === 'DESFEITA') throw new Error('Esta transferência já foi desfeita.');
    await conferirSaldoParaDesfazer(db, t);

    // Antes de cancelar qualquer nota, confere o prazo de TODAS (não pode cancelar só uma).
    const autorizadas = (await db.query(
      `SELECT codfat, nrodoc_fiscal, dthrprotocolo FROM dbfat_nfe
        WHERE codfat = ANY($1::text[]) AND status = '100'`,
      [[t.codfat_saida, t.codfat_entrada]],
    )).rows;
    for (const n of autorizadas) {
      const min = (Date.now() - new Date(n.dthrprotocolo).getTime()) / 60000;
      if (!Number.isFinite(min) || min > 24 * 60 - 5) {
        throw new Error(
          `A NF-e ${n.nrodoc_fiscal} foi autorizada há mais de 24 horas: a SEFAZ não aceita mais o cancelamento, ` +
          'então a transferência não pode ser desfeita por aqui.',
        );
      }
    }

    const just = `Desfazer transferencia por referencia: ${motivo}`.slice(0, 255);
    // Entrada primeiro, depois a saída.
    for (const codfat of [t.codfat_entrada, t.codfat_saida]) {
      if (!autorizadas.some((n: any) => n.codfat === codfat)) continue;
      const r = await cancelarNfeTransfReferencia(db, codfat, just, ctx.usuario);
      if (!r.cancelada) {
        throw new Error(`A SEFAZ não cancelou a NF-e da fatura ${codfat}: ${r.status ?? ''} - ${r.motivo ?? ''}`);
      }
    }

    await emTransacao(db, () =>
      estornarTransferencia(db, id, 'DESFEITA', { usuario: ctx.usuario, codusr: ctx.codusr, motivo }),
    );
    return { id, status: 'DESFEITA', concluida: false, mensagem: null };
  });
}
