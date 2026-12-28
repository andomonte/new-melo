/**
 * Foto diária leve da Reposição de Estoque (migration 150) — base do caso "não comprou" do relatório
 * de discrepância.
 *
 * Depois de cada cálculo completo da filial, copia para cmp_reposicao_foto os produtos com sugestão de
 * compra (Faltando, Iminente, Breve), com o custo e o comprador do grupo no dia. Um dia = a data do
 * instante do cálculo; recalcular no mesmo dia substitui a foto do dia. Fotos com mais de 13 meses saem.
 *
 * Só copia o resultado: não muda o cálculo. Falha aqui não derruba o cálculo (quem chama trata).
 * Sem import de tela.ts para o script de cálculo (scripts/reposicao) continuar rodando fora do Next.
 */
import type { Pool, PoolClient } from 'pg';

type Q = Pool | PoolClient;

const SITUACOES_COMPRA = ['Produto faltando', 'Reposição iminente', 'Comprar em breve'];
const CUSTO = `ROUND(COALESCE(p.prcompra, 0) * CASE WHEN p.dolar = 'S' THEN COALESCE(p.txdolarcompra, 1) ELSE 1 END, 2)`;

export async function gravarFoto(q: Q, filial: string, execucaoId?: number | null) {
  const f = filial.toUpperCase();
  // dia do cálculo da filial: a data da maioria dos produtos (o "Recalcular" de um produto só muda o instante dele)
  const dia = await q.query(
    `SELECT instante::date::text d FROM db_manaus.cmp_reposicao_posicao WHERE filial = $1
      GROUP BY 1 ORDER BY count(*) DESC, 1 DESC LIMIT 1`,
    [f],
  );
  const d: string | null = dia.rows[0]?.d ?? null;
  if (!d) return { dia: null, produtos: 0 };
  await q.query(`DELETE FROM db_manaus.cmp_reposicao_foto WHERE filial = $1 AND dia = $2`, [f, d]);
  const r = await q.query(
    `INSERT INTO db_manaus.cmp_reposicao_foto
       (filial, dia, codprod, execucao_id, situacao, compra, estoque, pendente, custo, codgpp, codcomprador)
     SELECT rp.filial, $2::date, rp.codprod, $3, rp.situacao, rp.compra, rp.estoque, rp.pendente, ${CUSTO},
            rp.codgpp, NULLIF(trim(g.codcomprador), '')
       FROM db_manaus.cmp_reposicao_posicao rp
       JOIN db_manaus.dbprod p ON p.codprod = rp.codprod
       LEFT JOIN db_manaus.dbgpprod g ON g.codgpp = rp.codgpp
      WHERE rp.filial = $1 AND rp.compra > 0 AND rp.situacao = ANY($4)`,
    [f, d, execucaoId ?? null, SITUACOES_COMPRA],
  );
  await q.query(`DELETE FROM db_manaus.cmp_reposicao_foto WHERE filial = $1 AND dia < $2::date - interval '13 months'`, [f, d]);
  return { dia: d, produtos: r.rowCount ?? 0 };
}

/** Grava a foto sem derrubar quem chamou: o erro vai para a mensagem da execução. */
export async function gravarFotoSemFalhar(pool: Pool, filial: string, execucaoId: number) {
  try {
    return await gravarFoto(pool, filial, execucaoId);
  } catch (e: any) {
    await pool
      .query(
        `UPDATE db_manaus.cmp_reposicao_execucao
            SET mensagem = left(COALESCE(mensagem || ' | ', '') || $2, 2000) WHERE id = $1`,
        [execucaoId, `Foto da discrepância não gravada: ${String(e?.message || e).slice(0, 300)}`],
      )
      .catch(() => undefined);
    return { dia: null, produtos: 0 };
  }
}
