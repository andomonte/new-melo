/**
 * Vendas › Venda Balcão — clientes autorizados (dbvenda_clien_balcao, a mesma tabela do Oracle).
 *
 * GET               → lista, com o cliente final das notas e quantos pré-pedidos abertos cada um tem.
 * POST { codcli }   → autoriza o cliente (notas para o 99999 BALCAO).   Ação 'clientes'.
 * DELETE ?codcli=   → tira a autorização (não mexe em processos já feitos). Ação 'clientes'.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { parseCookies } from 'nookies';
import { getPgPoolFilial } from '@/lib/pg';
import { semAcao } from '@/lib/acessos/exigirAcao';
import { resolverCodusrDelphi } from '@/lib/usuario/codusrDelphi';

const TELA = '/vendas/venda-balcao';
const CLIENTE_FINAL = '99999';

const codigo = (v: unknown) => {
  const d = String(v ?? '').replace(/\D/g, '');
  return d ? d.padStart(5, '0').slice(-5) : '';
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method === 'GET') {
    if (await semAcao(req, res, TELA, 'ver')) return;
    return listar(req, res);
  }
  if (req.method === 'POST' || req.method === 'DELETE') {
    if (await semAcao(req, res, TELA, 'clientes')) return;
    return alterar(req, res);
  }
  return res.status(405).json({ message: 'Método não permitido' });
}

async function listar(req: NextApiRequest, res: NextApiResponse) {
  try {
    const pool = await getPgPoolFilial(req);
    const { rows } = await pool.query(
      `SELECT b.codcli_original AS codcli, TRIM(c.nome) AS nome, b.codcli_final, TRIM(f.nome) AS nome_final,
              (SELECT count(*) FROM dbvenda v
                WHERE v.codcli = b.codcli_original AND v.tipo = 'P'
                  AND COALESCE(v.cancel, 'N') <> 'S' AND COALESCE(TRIM(v.status), '') NOT IN ('F', 'B', 'C'))::int AS abertos
         FROM dbvenda_clien_balcao b
         LEFT JOIN dbclien c ON c.codcli = b.codcli_original
         LEFT JOIN dbclien f ON f.codcli = b.codcli_final
        ORDER BY c.nome NULLS LAST, b.codcli_original`,
    );
    return res.status(200).json({ clientes: rows });
  } catch (e: any) {
    console.error('Erro ao listar clientes da venda balcão:', e);
    return res.status(500).json({ message: e?.message || 'Erro ao listar os clientes' });
  }
}

async function alterar(req: NextApiRequest, res: NextApiResponse) {
  const incluir = req.method === 'POST';
  const codcli = codigo(incluir ? req.body?.codcli : req.query.codcli);
  if (!codcli) return res.status(400).json({ message: 'Informe o código do cliente.' });
  if (codcli === CLIENTE_FINAL) {
    return res.status(400).json({ message: `O ${CLIENTE_FINAL} é o cliente final das notas; não pode ser autorizado.` });
  }
  const cookies = parseCookies({ req });
  const pool = await getPgPoolFilial(req);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const cli = (await client.query(`SELECT codcli, TRIM(nome) AS nome FROM dbclien WHERE codcli = $1`, [codcli])).rows[0];
    if (incluir) {
      if (!cli) throw new Error(`Cliente ${codcli} não encontrado.`);
      const fim = (await client.query(`SELECT 1 FROM dbclien WHERE codcli = $1`, [CLIENTE_FINAL])).rowCount;
      if (!fim) throw new Error(`O cliente final ${CLIENTE_FINAL} (BALCAO) não existe no cadastro.`);
      const ins = await client.query(
        `INSERT INTO dbvenda_clien_balcao (codcli_original, codcli_final) VALUES ($1, $2)
         ON CONFLICT (codcli_original) DO NOTHING`,
        [codcli, CLIENTE_FINAL],
      );
      if (!ins.rowCount) throw new Error(`O cliente ${codcli} já está autorizado.`);
    } else {
      const del = await client.query(`DELETE FROM dbvenda_clien_balcao WHERE codcli_original = $1`, [codcli]);
      if (!del.rowCount) throw new Error(`O cliente ${codcli} não está na lista.`);
    }
    const usr = await resolverCodusrDelphi(req, client, String(cookies.userName || ''));
    if (usr.codusr) {
      await client.query(
        `INSERT INTO dbacao (codusr, acao, tabela, obs, data) VALUES ($1, $2, 'DBVENDA_CLIEN_BALCAO', $3, now())`,
        [usr.codusr, incluir ? 'INCLUIR' : 'EXCLUIR', `CLIENTE ${codcli} VENDA BALCAO`],
      );
    }
    await client.query('COMMIT');
    return res.status(200).json({ ok: true, codcli, nome: cli?.nome ?? null });
  } catch (e: any) {
    await client.query('ROLLBACK').catch(() => {});
    return res.status(400).json({ message: e?.message || 'Erro ao alterar os clientes' });
  } finally {
    client.release();
  }
}
