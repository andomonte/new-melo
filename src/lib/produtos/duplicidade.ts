/**
 * Referência + marca não pode repetir entre produtos ativos (pedido do usuário, 30/12/2026).
 * Exceções: marca 00000 (sem marca) e referência que começa com "*" (placeholders do Delphi).
 * Só o sistema web trava; o Delphi continua permitindo (há duplicados antigos no banco).
 */
import type { PoolClient } from 'pg';

type Q = { query: PoolClient['query'] };

export const normRef = (ref: unknown) => String(ref ?? '').trim().toUpperCase();
export const normMarca = (m: unknown) => String(m ?? '').trim();

export function refMarcaIsenta(ref: unknown, codmarca: unknown): boolean {
  const r = normRef(ref);
  const m = normMarca(codmarca);
  return !r || !m || r.startsWith('*') || m === '00000';
}

/**
 * Produto ativo com a mesma referência + marca (outro que não `ignorarCodprod`), ou null.
 * Trava a combinação até o fim da transação para dois cadastros simultâneos não passarem juntos.
 */
export async function produtoMesmaRefMarca(
  client: Q,
  ref: unknown,
  codmarca: unknown,
  ignorarCodprod?: string | null,
): Promise<{ codprod: string; descr: string; ref: string } | null> {
  if (refMarcaIsenta(ref, codmarca)) return null;
  const r = normRef(ref);
  const m = normMarca(codmarca);
  await client.query(`SELECT pg_advisory_xact_lock(hashtext('dbprod_ref_marca:' || $1 || '|' || $2))`, [r, m]);
  const q = await client.query(
    `SELECT trim(codprod) codprod, trim(descr) descr, trim(ref) ref FROM dbprod
      WHERE upper(trim(ref)) = $1 AND trim(codmarca) = $2 AND COALESCE(excluido, 0) <> 1 AND COALESCE(inf, '') <> 'D'
        AND ($3::text IS NULL OR trim(codprod) <> $3)
      ORDER BY codprod LIMIT 1`,
    [r, m, ignorarCodprod ? String(ignorarCodprod).trim() : null],
  );
  return q.rows[0] ?? null;
}

export const mensagemDuplicado = (p: { codprod: string; descr: string; ref: string }) =>
  `Já existe o produto ${p.codprod} - ${p.descr} com a referência "${p.ref}" nessa marca. ` +
  'Edite esse produto ou corrija a referência.';
