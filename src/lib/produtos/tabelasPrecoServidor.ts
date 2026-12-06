import type { PoolClient } from 'pg';
import { TABELAS_PRECO } from '@/lib/produtos/tabelasPreco';

/**
 * Cadastro das tabelas de preço (cad_tabela_preco, migration 111) — lado do servidor.
 * Sem a tabela (migration ainda não aplicada na filial), devolve as 8 tabelas fixas.
 */
export interface TabelaPrecoCadastro {
  tipo: number;
  descricao: string;
  editar_preco: 'S' | 'N';
  margem_nacional: number;
  margem_importado: number;
  ativa: 'S' | 'N';
  calculo_como?: number | null; // 8+: regra de cálculo da tabela de origem (migration 112)
  criado_em?: string | null;
  criado_por?: string | null;
  alterado_em?: string | null;
  alterado_por?: string | null;
}

export class ValidacaoTabelaPreco extends Error {}

export const TIPO_MAX = 9; // dbclien.prvenda é varchar(1)

export async function existeCadastro(client: PoolClient): Promise<boolean> {
  const r = await client.query(`SELECT to_regclass('cad_tabela_preco') IS NOT NULL AS ok`);
  return !!r.rows[0]?.ok;
}

const linha = (r: any): TabelaPrecoCadastro => ({
  tipo: Number(r.tipo),
  descricao: String(r.descricao ?? '').trim(),
  editar_preco: r.editar_preco === 'S' ? 'S' : 'N',
  margem_nacional: Number(r.margem_nacional ?? 0),
  margem_importado: Number(r.margem_importado ?? 0),
  ativa: r.ativa === 'N' ? 'N' : 'S',
  calculo_como: r.calculo_como == null ? null : Number(r.calculo_como),
  criado_em: r.criado_em ?? null,
  criado_por: r.criado_por ?? null,
  alterado_em: r.alterado_em ?? null,
  alterado_por: r.alterado_por ?? null,
});

export async function listarTabelasPreco(client: PoolClient, opts: { soAtivas?: boolean } = {}): Promise<TabelaPrecoCadastro[]> {
  if (!(await existeCadastro(client))) {
    return TABELAS_PRECO.map((t) => ({
      tipo: t.tipo, descricao: t.rotulo.toUpperCase(), editar_preco: t.tipo === 0 ? 'N' : 'S',
      margem_nacional: 20, margem_importado: 40, ativa: 'S',
    }));
  }
  const r = await client.query(
    `SELECT * FROM cad_tabela_preco ${opts.soAtivas ? `WHERE ativa = 'S'` : ''} ORDER BY tipo`,
  );
  return r.rows.map(linha);
}

/** Valida e normaliza os campos editáveis. `parcial` = só os campos enviados (edição). */
export function validarCampos(body: any, parcial: boolean) {
  const out: Partial<Omit<TabelaPrecoCadastro, 'tipo'>> = {};
  const tem = (k: string) => body?.[k] !== undefined && body?.[k] !== null;

  if (tem('descricao') || !parcial) {
    const d = String(body?.descricao ?? '').trim().toUpperCase();
    if (!d) throw new ValidacaoTabelaPreco('Informe a descrição.');
    if (d.length > 40) throw new ValidacaoTabelaPreco('Descrição com no máximo 40 caracteres.');
    out.descricao = d;
  }
  for (const k of ['editar_preco', 'ativa'] as const) {
    if (tem(k) || !parcial) {
      const v = String(body?.[k] ?? '').toUpperCase();
      if (v !== 'S' && v !== 'N') throw new ValidacaoTabelaPreco(`${k === 'ativa' ? 'Ativa' : 'Editar preço'} deve ser S ou N.`);
      out[k] = v;
    }
  }
  for (const k of ['margem_nacional', 'margem_importado'] as const) {
    if (tem(k) || !parcial) {
      const n = Number(String(body?.[k] ?? '').replace(',', '.'));
      if (!Number.isFinite(n) || n < 0 || n > 9999) throw new ValidacaoTabelaPreco(`Margem ${k === 'margem_nacional' ? 'nacional' : 'importado'} inválida.`);
      out[k] = Math.round(n * 100) / 100;
    }
  }
  return out;
}

const ROTULO_CAMPO: Record<string, string> = {
  descricao: 'Descrição', editar_preco: 'Editar preço', margem_nacional: 'Margem nacional (%)',
  margem_importado: 'Margem importado (%)', ativa: 'Ativa', calculo_como: 'Calcula como a tabela',
  preenchimento: 'Preenchimento de preços', 'limpeza de preços': 'Limpeza de preços',
};
export const rotuloCampo = (c: string) => ROTULO_CAMPO[c] ?? c;

/** Inclui uma tabela nova. Nasce INATIVA, salvo se vier ativa='S' explicitamente. */
export async function incluirTabelaPreco(client: PoolClient, body: any, usuario: string): Promise<TabelaPrecoCadastro> {
  const tipo = Number(body?.tipo);
  if (!Number.isInteger(tipo) || tipo < 0 || tipo > TIPO_MAX) {
    throw new ValidacaoTabelaPreco(`Código deve ser um número de 0 a ${TIPO_MAX}.`);
  }
  const c = validarCampos({ ativa: 'N', editar_preco: 'N', margem_nacional: 20, margem_importado: 40, ...body }, false);
  const ex = await client.query(`SELECT 1 FROM cad_tabela_preco WHERE tipo = $1`, [tipo]);
  if (ex.rows.length) throw new ValidacaoTabelaPreco(`Já existe a tabela ${tipo}.`);
  const r = await client.query(
    `INSERT INTO cad_tabela_preco (tipo, descricao, editar_preco, margem_nacional, margem_importado, ativa, criado_por)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [tipo, c.descricao, c.editar_preco, c.margem_nacional, c.margem_importado, c.ativa, usuario || null],
  );
  await client.query(
    `INSERT INTO cad_tabela_preco_log (tipo, campo, valor_anterior, valor_novo, usuario) VALUES ($1,'inclusão',NULL,$2,$3)`,
    [tipo, `${c.descricao} · editar ${c.editar_preco} · margens ${c.margem_nacional}/${c.margem_importado} · ativa ${c.ativa}`, usuario || null],
  );
  return linha(r.rows[0]);
}

/** Altera os campos enviados; grava uma linha de histórico por campo que mudou. */
export async function alterarTabelaPreco(client: PoolClient, tipo: number, body: any, usuario: string) {
  const atual = (await client.query(`SELECT * FROM cad_tabela_preco WHERE tipo = $1 FOR UPDATE`, [tipo])).rows[0];
  if (!atual) throw new ValidacaoTabelaPreco(`Tabela ${tipo} não encontrada.`);
  const novos = validarCampos(body, true);
  const antes = linha(atual);
  const mudou = Object.entries(novos).filter(([k, v]) => String((antes as any)[k]) !== String(v));
  if (!mudou.length) return { tabela: antes, alterados: 0 };

  const sets = mudou.map(([k], i) => `${k} = $${i + 2}`);
  const r = await client.query(
    `UPDATE cad_tabela_preco SET ${sets.join(', ')}, alterado_em = now(), alterado_por = $${mudou.length + 2}
      WHERE tipo = $1 RETURNING *`,
    [tipo, ...mudou.map(([, v]) => v), usuario || null],
  );
  for (const [k, v] of mudou) {
    await client.query(
      `INSERT INTO cad_tabela_preco_log (tipo, campo, valor_anterior, valor_novo, usuario) VALUES ($1,$2,$3,$4,$5)`,
      [tipo, k, String((antes as any)[k]), String(v), usuario || null],
    );
  }
  return { tabela: linha(r.rows[0]), alterados: mudou.length };
}
