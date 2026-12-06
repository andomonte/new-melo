import type { PoolClient } from 'pg';
import { ValidacaoTabelaPreco } from '@/lib/produtos/tabelasPrecoServidor';

/**
 * Sugestão de clientes por média de compras (etapa 4 do preço de venda) — tela Tabelas de Preço.
 *
 * Média mensal = soma das vendas FATURADAS (status 'F', não canceladas) do cliente no período ÷ nº de
 * meses do período (meses sem compra contam como zero). Lista quem fica na faixa pedida e ainda não
 * está na tabela de destino; o usuário marca e move. Cada aplicação fica em cli_tabela_lote(_item)
 * com a tabela anterior do cliente, e "Desfazer" volta só quem ainda está na tabela que o lote gravou.
 */

export interface CriteriosSugestao {
  destino: number;
  meses?: number; // período (1–36), padrão 12
  ate?: string | null; // data final (AAAA-MM-DD), padrão hoje
  mediaMin?: number | null;
  mediaMax?: number | null;
  mesesComCompraMin?: number | null; // regularidade: comprou em pelo menos N meses do período
  tabelasAtuais?: number[]; // só clientes nessas tabelas (vazio = todas)
  incluirNaoFaturadas?: boolean; // soma também vendas status 'N' (não faturadas)
}

const LIMITE = 2000;
const num = (v: any): number | null => {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

export function normalizarCriterios(c: CriteriosSugestao) {
  const destino = Number(c.destino);
  if (!Number.isInteger(destino) || destino < 0 || destino > 9) throw new ValidacaoTabelaPreco('Escolha a tabela sugerida.');
  const meses = Math.min(Math.max(Math.trunc(Number(c.meses) || 12), 1), 36);
  const ate = c.ate && /^\d{4}-\d{2}-\d{2}$/.test(String(c.ate)) ? String(c.ate) : null;
  const mediaMin = num(c.mediaMin);
  const mediaMax = num(c.mediaMax);
  if (mediaMin == null && mediaMax == null) throw new ValidacaoTabelaPreco('Informe a média mensal mínima (ou máxima).');
  const mesesComCompraMin = num(c.mesesComCompraMin);
  const tabelasAtuais = Array.from(new Set((c.tabelasAtuais || []).map(Number).filter((t) => Number.isInteger(t) && t >= 0 && t <= 9)));
  return { destino, meses, ate, mediaMin, mediaMax, mesesComCompraMin, tabelasAtuais, incluirNaoFaturadas: !!c.incluirNaoFaturadas };
}

export async function sugerirClientes(client: PoolClient, criterios: CriteriosSugestao) {
  const c = normalizarCriterios(criterios);
  const params: any[] = [c.meses, c.ate, String(c.destino)];
  const cond: string[] = [];
  const add = (sql: (i: string) => string, v: any) => { params.push(v); cond.push(sql(`$${params.length}`)); };
  if (c.mediaMin != null) add((i) => `m.media >= ${i}`, c.mediaMin);
  if (c.mediaMax != null) add((i) => `m.media <= ${i}`, c.mediaMax);
  if (c.mesesComCompraMin != null) add((i) => `m.meses_compra >= ${i}`, c.mesesComCompraMin);
  if (c.tabelasAtuais.length) add((i) => `COALESCE(NULLIF(btrim(cl.prvenda),''),'0') = ANY(${i}::text[])`, c.tabelasAtuais.map(String));
  const status = c.incluirNaoFaturadas ? `v.status IN ('F','N')` : `v.status = 'F'`;

  const sql = `
    WITH per AS (
      SELECT (COALESCE($2::date, current_date) + 1)::timestamp AS fim,
             ((COALESCE($2::date, current_date) + 1) - make_interval(months => $1::int))::timestamp AS ini),
    m AS (
      SELECT v.codcli, SUM(v.total)::float AS total, SUM(v.total)::float / $1::int AS media,
             COUNT(*)::int AS vendas, COUNT(DISTINCT date_trunc('month', v.data))::int AS meses_compra,
             MAX(v.data) AS ultima
        FROM dbvenda v, per
       WHERE v.data >= per.ini AND v.data < per.fim AND ${status} AND COALESCE(v.cancel,'N') <> 'S'
       GROUP BY v.codcli)
    SELECT cl.codcli, cl.nome, cl.nomefant, cl.cidade, cl.uf, cl.status,
           COALESCE(NULLIF(btrim(cl.prvenda),''),'0') AS prvenda,
           (SELECT t.descricao FROM cad_tabela_preco t WHERE t.tipo::text = COALESCE(NULLIF(btrim(cl.prvenda),''),'0')) AS tabela_descr,
           cl.codvend, (SELECT d.nome FROM dbvend d WHERE d.codvend = cl.codvend) AS vendedor,
           m.total, m.media, m.vendas, m.meses_compra, m.ultima,
           (SELECT to_char(ini,'YYYY-MM-DD') FROM per) AS periodo_ini,
           (SELECT to_char(fim - interval '1 day','YYYY-MM-DD') FROM per) AS periodo_fim
      FROM m JOIN dbclien cl ON cl.codcli = m.codcli
     WHERE COALESCE(NULLIF(btrim(cl.prvenda),''),'0') <> $3
       ${cond.length ? `AND ${cond.join(' AND ')}` : ''}
     ORDER BY m.media DESC
     LIMIT ${LIMITE + 1}`;
  const r = await client.query(sql, params);
  const linhas = r.rows.slice(0, LIMITE).map((x: any) => ({
    codcli: String(x.codcli).trim(),
    nome: String(x.nomefant || x.nome || '').trim(),
    razao: String(x.nome || '').trim(),
    cidade: [String(x.cidade || '').trim(), String(x.uf || '').trim()].filter(Boolean).join('/'),
    status: x.status,
    prvenda: String(x.prvenda),
    tabela: `${x.prvenda} - ${String(x.tabela_descr || '').trim()}`,
    vendedor: [String(x.codvend || '').trim(), String(x.vendedor || '').trim()].filter(Boolean).join(' - '),
    total: Math.round(Number(x.total) * 100) / 100,
    media: Math.round(Number(x.media) * 100) / 100,
    vendas: Number(x.vendas),
    meses_compra: Number(x.meses_compra),
    ultima: x.ultima ? new Date(x.ultima).toISOString() : null,
  }));
  const p0 = r.rows[0];
  let periodo: { ini: string; fim: string } | null = p0 ? { ini: p0.periodo_ini, fim: p0.periodo_fim } : null;
  if (!periodo) {
    const pr = await client.query(
      `SELECT to_char((COALESCE($2::date, current_date) + 1) - make_interval(months => $1::int), 'YYYY-MM-DD') AS ini,
              to_char(COALESCE($2::date, current_date), 'YYYY-MM-DD') AS fim`,
      [c.meses, c.ate],
    );
    periodo = pr.rows[0];
  }
  return { criterios: c, periodo, limite: LIMITE, maisQueLimite: r.rows.length > LIMITE, clientes: linhas };
}

/** Move os clientes marcados para a tabela de destino (um lote). */
export async function moverClientes(
  client: PoolClient,
  args: { criterios: CriteriosSugestao; clientes: string[] },
  usuario: string,
) {
  const c = normalizarCriterios(args.criterios);
  const lista = Array.from(new Set((args.clientes || []).map((x) => String(x ?? '').trim()).filter(Boolean)));
  if (!lista.length) throw new ValidacaoTabelaPreco('Marque ao menos um cliente.');
  if (lista.length > 5000) throw new ValidacaoTabelaPreco('No máximo 5.000 clientes por vez.');

  await client.query('BEGIN');
  try {
    const t = (await client.query(`SELECT tipo, descricao, ativa FROM cad_tabela_preco WHERE tipo = $1`, [c.destino])).rows[0];
    if (!t) throw new ValidacaoTabelaPreco(`Tabela ${c.destino} não cadastrada.`);
    if (t.ativa !== 'S') throw new ValidacaoTabelaPreco(`A tabela ${c.destino} - ${String(t.descricao).trim()} está inativa: ative-a antes de ligar clientes.`);
    const cods = lista;
    const atuais = await client.query(
      `SELECT codcli, prvenda FROM dbclien WHERE codcli = ANY($1::text[]) AND COALESCE(NULLIF(btrim(prvenda),''),'0') <> $2 FOR UPDATE`,
      [cods, String(c.destino)],
    );
    if (!atuais.rows.length) throw new ValidacaoTabelaPreco('Os clientes marcados já estão nessa tabela.');
    const lote = await client.query(
      `INSERT INTO cli_tabela_lote (destino, criterios, clientes, usuario) VALUES ($1,$2,$3,$4) RETURNING id`,
      [c.destino, JSON.stringify(c), atuais.rows.length, usuario || null],
    );
    const loteId = Number(lote.rows[0].id);
    // média mensal do período (mesma conta da sugestão), guardada como registro do critério
    await client.query(
      `INSERT INTO cli_tabela_lote_item (lote_id, codcli, prvenda_anterior, prvenda_nova, media_mensal)
       SELECT $1, u.cod, u.ant, $2,
              (SELECT ROUND(SUM(v.total) / $5::int, 2) FROM dbvenda v
                WHERE v.codcli = u.cod AND ${c.incluirNaoFaturadas ? `v.status IN ('F','N')` : `v.status = 'F'`} AND COALESCE(v.cancel,'N') <> 'S'
                  AND v.data >= ((COALESCE($6::date, current_date) + 1) - make_interval(months => $5::int))
                  AND v.data < (COALESCE($6::date, current_date) + 1))
         FROM unnest($3::text[], $4::text[]) AS u(cod, ant)`,
      [loteId, String(c.destino), atuais.rows.map((x: any) => x.codcli), atuais.rows.map((x: any) => x.prvenda), c.meses, c.ate],
    );
    const upd = await client.query(
      `UPDATE dbclien SET prvenda = $2 WHERE codcli = ANY($1::text[])`,
      [atuais.rows.map((x: any) => x.codcli), String(c.destino)],
    );
    await client.query(
      `INSERT INTO cad_tabela_preco_log (tipo, campo, valor_anterior, valor_novo, usuario) VALUES ($1,'clientes (sugestão)',NULL,$2,$3)`,
      [c.destino, `lote #${loteId}: ${upd.rowCount} cliente(s) ligados pela média de compras (${c.meses} meses, média ${c.mediaMin ?? '…'}–${c.mediaMax ?? '…'})`, usuario || null],
    );
    await client.query('COMMIT');
    return { loteId, movidos: upd.rowCount ?? 0, jaEstavam: lista.length - atuais.rows.length };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  }
}

/** Volta os clientes do lote para a tabela anterior (só quem ainda está na tabela que o lote gravou). */
export async function desfazerMovimento(client: PoolClient, loteId: number, usuario: string) {
  await client.query('BEGIN');
  try {
    const l = (await client.query(`SELECT * FROM cli_tabela_lote WHERE id = $1 FOR UPDATE`, [loteId])).rows[0];
    if (!l) throw new ValidacaoTabelaPreco(`Lote ${loteId} não encontrado.`);
    if (l.situacao === 'desfeito') throw new ValidacaoTabelaPreco(`O lote ${loteId} já foi desfeito.`);
    const u = await client.query(
      `UPDATE dbclien c SET prvenda = i.prvenda_anterior
         FROM cli_tabela_lote_item i
        WHERE i.lote_id = $1 AND c.codcli = i.codcli AND c.prvenda IS NOT DISTINCT FROM i.prvenda_nova`,
      [loteId],
    );
    const tot = Number((await client.query(`SELECT COUNT(*)::int AS n FROM cli_tabela_lote_item WHERE lote_id = $1`, [loteId])).rows[0].n);
    const voltados = u.rowCount ?? 0;
    await client.query(
      `UPDATE cli_tabela_lote SET situacao = 'desfeito', desfeito_por = $2, desfeito_em = now(), desfeito_qtd = $3, desfeito_ignorados = $4 WHERE id = $1`,
      [loteId, usuario || null, voltados, tot - voltados],
    );
    await client.query(
      `INSERT INTO cad_tabela_preco_log (tipo, campo, valor_anterior, valor_novo, usuario) VALUES ($1,'clientes (sugestão)',NULL,$2,$3)`,
      [Number(l.destino), `lote #${loteId} desfeito: ${voltados} cliente(s) voltaram` + (tot - voltados ? `, ${tot - voltados} mantidos (tabela mudada depois)` : ''), usuario || null],
    );
    await client.query('COMMIT');
    return { voltados, ignorados: tot - voltados };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  }
}

export async function listarMovimentos(client: PoolClient) {
  const r = await client.query(
    `SELECT l.*, (SELECT descricao FROM cad_tabela_preco t WHERE t.tipo = l.destino) AS destino_descr
       FROM cli_tabela_lote l ORDER BY l.id DESC LIMIT 100`,
  );
  return r.rows;
}

export async function itensMovimento(client: PoolClient, loteId: number) {
  const r = await client.query(
    `SELECT i.codcli, COALESCE(NULLIF(btrim(c.nomefant),''), c.nome) AS nome, i.prvenda_anterior, i.prvenda_nova,
            i.media_mensal, c.prvenda AS prvenda_hoje
       FROM cli_tabela_lote_item i LEFT JOIN dbclien c ON c.codcli = i.codcli
      WHERE i.lote_id = $1 ORDER BY i.media_mensal DESC NULLS LAST`,
    [loteId],
  );
  return r.rows;
}
