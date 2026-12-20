/**
 * Estorno da baixa de um título a receber (Retirar Baixa, cancelar comprovante, estornar
 * conciliação). Porte de CAIXA.ESTORNAR_* do Delphi:
 *   - dbreceb / dbprereceb voltam a em aberto (valor_rec 0, rec 'N', sem data);
 *   - os lançamentos em dbfreceb / dbfprereceb ficam no histórico como cancelados (sf 'C'),
 *     por isso saem do fluxo de caixa e do caixa diário;
 *   - o débito do cliente sobe de novo no que a baixa tinha reduzido.
 *
 * A baixa reduz o débito por todo lançamento que não é tarifa (ver incContasFr em
 * caixa/receber.ts), então o estorno soma os mesmos lançamentos ainda não cancelados.
 * Quem chama é dono da transação.
 */
import type { PoolClient } from 'pg';

type Db = Pick<PoolClient, 'query'>;

/** Tarifas: não somam no título nem reduzem o débito do cliente. */
export const TIPOS_TARIFA = ['06', '07', '08', '15', '32', '44'];
/** Cheque ainda não compensado (sf 'N'): o débito só cai na compensação. */
const TIPOS_CHEQUE = ['02', '03', '20', '26'];

export interface EstornoBaixa {
  estornado: boolean;
  /** Por que não estornou (título inexistente, cancelado ou sem baixa). */
  motivo?: string;
  /** Valor que voltou para o débito do cliente. */
  valorDevolvido: number;
  /** A baixa teve cartão: as parcelas da operadora continuam em aberto e são tratadas à parte. */
  temCartao: boolean;
}

export async function estornarBaixaTitulo(db: Db, codReceb: string, historico: string): Promise<EstornoBaixa> {
  const nada = (motivo: string): EstornoBaixa => ({ estornado: false, motivo, valorDevolvido: 0, temCartao: false });

  const t = (
    await db.query(`SELECT codcli, rec, cancel, COALESCE(valor_rec, 0) AS valor_rec FROM dbreceb WHERE cod_receb = $1 FOR UPDATE`, [codReceb])
  ).rows[0];
  if (!t) return nada('Título não encontrado');
  if (t.cancel === 'S') return nada('Título cancelado');
  if (t.rec !== 'S' && Number(t.valor_rec) <= 0) return nada('O título não tem baixa para retirar');

  const canc = await db.query(
    `UPDATE dbfreceb f SET sf = 'C'
       FROM (SELECT cod_freceb, sf AS sf_antes FROM dbfreceb WHERE cod_receb = $1) a
      WHERE f.cod_receb = $1 AND f.cod_freceb = a.cod_freceb
        AND COALESCE(f.sf, '') <> 'C' AND f.tipo <> 'E'
      RETURNING f.tipo, f.valor, f.codopera, a.sf_antes`,
    [codReceb],
  );
  const somaCancelada = canc.rows
    .filter((m) => !TIPOS_TARIFA.includes(m.tipo) && !(m.sf_antes !== 'S' && TIPOS_CHEQUE.includes(m.tipo)))
    .reduce((s, m) => s + Number(m.valor || 0), 0);
  // valor_rec é principal + juros, o mesmo que reduziu o débito. Limita a ele porque estornos antigos
  // deixaram lançamentos sem cancelar, e eles não podem voltar ao débito duas vezes.
  const valorDevolvido = Math.min(somaCancelada, Number(t.valor_rec));

  await db.query(`UPDATE dbreceb SET rec = 'N', dt_pgto = NULL, valor_rec = 0 WHERE cod_receb = $1`, [codReceb]);
  await db.query(`UPDATE dbprereceb SET rec = 'N', dt_pgto = NULL, valor_rec = 0 WHERE cod_receb = $1`, [codReceb]);
  await db.query(`UPDATE dbfprereceb SET sf = 'C' WHERE cod_receb = $1 AND COALESCE(sf, '') <> 'C'`, [codReceb]);

  // Marca no histórico do título quando e por que a baixa saiu (valor 0, não entra em soma nenhuma).
  await db.query(
    `INSERT INTO dbfreceb (cod_freceb, cod_receb, valor, dt_pgto, dt_emissao, tipo, sf, nome)
     VALUES ((SELECT lpad((COALESCE(MAX(cod_freceb::int), 0) + 1)::text, 3, '0') FROM dbfreceb WHERE cod_receb = $1),
             $1, 0, CURRENT_DATE, CURRENT_DATE, 'E', 'N', $2)`,
    [codReceb, historico.slice(0, 40)],
  );

  if (t.codcli && valorDevolvido > 0) {
    await db.query(`UPDATE dbclien SET debito = COALESCE(debito, 0) + $1 WHERE codcli = $2`, [valorDevolvido.toFixed(2), t.codcli]);
  }
  return {
    estornado: true,
    valorDevolvido: Math.round(valorDevolvido * 100) / 100,
    temCartao: canc.rows.some((m) => m.codopera && m.sf_antes !== 'S'),
  };
}
