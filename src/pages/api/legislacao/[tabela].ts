import type { NextApiRequest, NextApiResponse } from 'next';
import type { PoolClient } from 'pg';
import { getPgPool, getPgPoolFilial } from '@/lib/pg';

/**
 * Cadastros de legislação do ICMS-ST (telas Legislação › ICMS-ST / ICMS-ST - NCM / Signatários).
 * As tabelas vieram do Oracle (GERAL.CAD_LEGISLACAO_*) com nome minúsculo e colunas MAIÚSCULAS,
 * e são lidas pelo cálculo de imposto (legislacao_icms, produto_icms, mva_produto_legislacao).
 *
 * /api/legislacao/icmsst | ncm | signatario
 *   GET    ?page=&perPage=&search=   → { data, meta }   (lê da filial do usuário)
 *   POST   { campos }                → cria (código = maior + 1)
 *   PUT    { chave, campos }         → altera
 *   DELETE ?<chave>=                 → exclui
 * A regra de ST é a mesma em todas as filiais: gravações valem para todo schema que tiver a tabela.
 */

type Campo = { col: string; tipo: 'num' | 'texto' | 'data'; obrig?: boolean };
type Cfg = { tabela: string; chave: string; campos: Campo[]; busca: string[]; nome: string };

const CFG: Record<string, Cfg> = {
  icmsst: {
    tabela: 'cad_legislacao_icmsst',
    chave: 'LEI_ID',
    nome: 'Legislação',
    campos: [
      { col: 'LEI_PROTOCOLO', tipo: 'num', obrig: true },
      { col: 'LEI_TIPO', tipo: 'texto' },
      { col: 'LEI_STATUS', tipo: 'texto', obrig: true },
      { col: 'LEI_DATA_PUBLICACAO', tipo: 'data', obrig: true },
      { col: 'LEI_DATA_VIGENCIA', tipo: 'data', obrig: true },
      { col: 'LEI_MVA_AJUSTADA', tipo: 'texto', obrig: true },
    ],
    busca: ['LEI_PROTOCOLO', 'LEI_TIPO', 'LEI_STATUS'],
  },
  ncm: {
    tabela: 'cad_legislacao_icmsst_ncm',
    chave: 'LIN_ID',
    nome: 'NCM da legislação',
    campos: [
      { col: 'LIN_LEI_ID', tipo: 'num', obrig: true },
      { col: 'LIN_NCM', tipo: 'texto', obrig: true },
      { col: 'LIN_STATUS', tipo: 'texto', obrig: true },
      { col: 'LIN_MVA_ST_ORIGINAL', tipo: 'num' },
      { col: 'LIN_CEST', tipo: 'texto' },
    ],
    busca: ['LIN_NCM', 'LIN_CEST', 'LIN_STATUS', 'LIN_LEI_ID'],
  },
  signatario: {
    tabela: 'cad_legislacao_signatario',
    chave: 'LES_ID',
    nome: 'Signatário',
    campos: [
      { col: 'LES_LEI_ID', tipo: 'num', obrig: true },
      { col: 'LES_UF', tipo: 'texto', obrig: true },
      { col: 'LES_MVA_ST_ORIGINAL', tipo: 'num', obrig: true },
    ],
    busca: ['LES_UF', 'LES_LEI_ID'],
  },
};

class Erro extends Error {}

const q = (c: string) => `"${c}"`;

/** Colunas do SELECT: datas como 'YYYY-MM-DD' (sem fuso); nas filhas, o protocolo da lei. */
function selectLista(cfg: Cfg): string {
  const cols = [`t.${q(cfg.chave)}`, ...cfg.campos.map((c) =>
    c.tipo === 'data' ? `to_char(t.${q(c.col)}, 'YYYY-MM-DD') AS ${q(c.col)}` : `t.${q(c.col)}`,
  )];
  if (cfg.tabela === 'cad_legislacao_icmsst') {
    cols.push(`to_char(t."LEI_DATA_CADASTRO", 'YYYY-MM-DD') AS "LEI_DATA_CADASTRO"`);
    return `SELECT ${cols.join(', ')} FROM ${cfg.tabela} t`;
  }
  const fk = cfg.tabela === 'cad_legislacao_icmsst_ncm' ? 'LIN_LEI_ID' : 'LES_LEI_ID';
  cols.push(`trim(coalesce(l."LEI_TIPO" || ' ', '') || l."LEI_PROTOCOLO"::text) AS "LEI_DESCRICAO"`);
  return `SELECT ${cols.join(', ')}
            FROM ${cfg.tabela} t LEFT JOIN cad_legislacao_icmsst l ON l."LEI_ID" = t.${q(fk)}`;
}

function valor(c: Campo, bruto: unknown): unknown {
  const s = bruto == null ? '' : String(bruto).trim();
  if (s === '') {
    if (c.obrig) throw new Erro(`Campo ${c.col} é obrigatório.`);
    return null;
  }
  if (c.tipo === 'num') {
    const n = Number(s.replace(',', '.'));
    if (!Number.isFinite(n)) throw new Erro(`Campo ${c.col} deve ser numérico.`);
    return n;
  }
  if (c.tipo === 'data') {
    if (!/^\d{4}-\d{2}-\d{2}/.test(s)) throw new Erro(`Campo ${c.col} deve ser uma data.`);
    return s.slice(0, 10);
  }
  return c.col === 'LEI_MVA_AJUSTADA' ? s : s.toUpperCase();
}

async function schemasComTabela(client: PoolClient, tabela: string): Promise<string[]> {
  const r = await client.query(
    `SELECT table_schema FROM information_schema.tables WHERE table_name = $1 AND table_schema LIKE 'db\\_%' ORDER BY 1`,
    [tabela],
  );
  return r.rows.map((x) => x.table_schema);
}

async function validarLei(client: PoolClient, schema: string, cfg: Cfg, dados: Record<string, unknown>) {
  const fk = cfg.campos.find((c) => c.col.endsWith('_LEI_ID'));
  if (!fk) return;
  const r = await client.query(`SELECT 1 FROM ${schema}.cad_legislacao_icmsst WHERE "LEI_ID" = $1`, [dados[fk.col]]);
  if (!r.rows.length) throw new Erro(`Legislação ${dados[fk.col]} não existe.`);
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const cfg = CFG[String(req.query.tabela || '')];
  if (!cfg) return res.status(404).json({ error: 'Cadastro inexistente.' });

  if (req.method === 'GET') {
    const page = Math.max(1, Number(req.query.page) || 1);
    const perPage = Math.min(500, Math.max(1, Number(req.query.perPage) || 10));
    const search = String(req.query.search || '').trim();
    const pool = await getPgPoolFilial(req);
    const where = search ? `WHERE ${cfg.busca.map((c) => `t.${q(c)}::text ILIKE $1`).join(' OR ')}` : '';
    const params = search ? [`%${search}%`] : [];
    try {
      const total = Number((await pool.query(`SELECT count(*) n FROM ${cfg.tabela} t ${where}`, params)).rows[0].n);
      const rows = (await pool.query(
        `${selectLista(cfg)} ${where} ORDER BY t.${q(cfg.chave)} DESC LIMIT ${perPage} OFFSET ${(page - 1) * perPage}`,
        params,
      )).rows;
      return res.status(200).json({
        data: rows,
        meta: { total, perPage, currentPage: page, lastPage: Math.max(1, Math.ceil(total / perPage)), firstPage: 1 },
      });
    } catch (e: any) {
      return res.status(500).json({ error: e.message });
    }
  }

  if (!['POST', 'PUT', 'DELETE'].includes(req.method || '')) {
    res.setHeader('Allow', ['GET', 'POST', 'PUT', 'DELETE']);
    return res.status(405).json({ error: 'Método não permitido.' });
  }

  const client = await getPgPool().connect();
  try {
    await client.query('BEGIN');
    const schemas = await schemasComTabela(client, cfg.tabela);
    if (!schemas.length) throw new Erro('Tabela não encontrada.');
    // um gravador por vez: o código novo é o maior + 1 em todas as filiais
    for (const s of schemas) await client.query(`LOCK TABLE ${s}.${cfg.tabela} IN EXCLUSIVE MODE`);

    if (req.method === 'DELETE') {
      const id = Number(req.query[cfg.chave] ?? req.body?.[cfg.chave]);
      if (!Number.isFinite(id)) throw new Erro('Código inválido.');
      if (cfg.chave === 'LEI_ID') {
        for (const s of schemas) {
          const uso = await client.query(
            `SELECT (SELECT count(*) FROM ${s}.cad_legislacao_icmsst_ncm WHERE "LIN_LEI_ID" = $1)
                  + (SELECT count(*) FROM ${s}.cad_legislacao_signatario WHERE "LES_LEI_ID" = $1) AS n`,
            [id],
          );
          if (Number(uso.rows[0].n) > 0) {
            throw new Erro('Não é possível excluir: a legislação tem NCMs ou signatários. Exclua-os antes ou marque como REVOGADO.');
          }
        }
      }
      let n = 0;
      for (const s of schemas) n += (await client.query(`DELETE FROM ${s}.${cfg.tabela} WHERE ${q(cfg.chave)} = $1`, [id])).rowCount || 0;
      if (!n) throw new Erro(`${cfg.nome} não encontrado(a).`);
      await client.query('COMMIT');
      return res.status(200).json({ ok: true });
    }

    const body = req.body || {};
    const dados: Record<string, unknown> = {};
    for (const c of cfg.campos) dados[c.col] = valor(c, body[c.col]);
    for (const s of schemas) await validarLei(client, s, cfg, dados);

    if (req.method === 'POST') {
      let id = 0;
      for (const s of schemas) {
        const m = Number((await client.query(`SELECT coalesce(max(${q(cfg.chave)}), 0) m FROM ${s}.${cfg.tabela}`)).rows[0].m);
        id = Math.max(id, m);
      }
      id += 1;
      const cols = [cfg.chave, ...cfg.campos.map((c) => c.col)];
      const vals = [id, ...cfg.campos.map((c) => dados[c.col])];
      if (cfg.chave === 'LEI_ID') cols.push('LEI_DATA_CADASTRO');
      const ph = vals.map((_, i) => `$${i + 1}`);
      if (cfg.chave === 'LEI_ID') ph.push('now()');
      for (const s of schemas) {
        await client.query(`INSERT INTO ${s}.${cfg.tabela} (${cols.map(q).join(', ')}) VALUES (${ph.join(', ')})`, vals);
      }
      await client.query('COMMIT');
      return res.status(201).json({ [cfg.chave]: id });
    }

    const id = Number(body[cfg.chave]);
    if (!Number.isFinite(id)) throw new Erro('Código inválido.');
    const set = cfg.campos.map((c, i) => `${q(c.col)} = $${i + 2}`).join(', ');
    let n = 0;
    for (const s of schemas) {
      n += (await client.query(
        `UPDATE ${s}.${cfg.tabela} SET ${set} WHERE ${q(cfg.chave)} = $1`,
        [id, ...cfg.campos.map((c) => dados[c.col])],
      )).rowCount || 0;
    }
    if (!n) throw new Erro(`${cfg.nome} não encontrado(a).`);
    await client.query('COMMIT');
    return res.status(200).json({ ok: true });
  } catch (e: any) {
    await client.query('ROLLBACK').catch(() => undefined);
    if (e instanceof Erro) return res.status(400).json({ error: e.message });
    console.error('Erro no cadastro de legislação:', e);
    return res.status(500).json({ error: e.message });
  } finally {
    client.release();
  }
}
