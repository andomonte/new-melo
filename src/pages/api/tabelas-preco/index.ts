import type { NextApiRequest, NextApiResponse } from 'next';
import type { PoolClient } from 'pg';
import { getPgPoolFilial } from '@/lib/pg';
import {
  existeCadastro,
  incluirTabelaPreco,
  listarTabelasPreco,
  ValidacaoTabelaPreco,
} from '@/lib/produtos/tabelasPrecoServidor';
import { loginDaRequisicao, podeNaTelaTabelasPreco } from '@/lib/produtos/acessoTabelasPreco';

/**
 * GET  /api/tabelas-preco[?ativas=1][&contagens=1]  lista das tabelas de preço
 *        contagens=1 → nº de clientes ligados e de produtos com preço em cada tabela
 * POST /api/tabelas-preco                            inclui uma tabela (nasce inativa)
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  let client: PoolClient | undefined;
  try {
    const pool = await getPgPoolFilial(req);
    client = await pool.connect();

    if (req.method === 'GET') {
      const tabelas = await listarTabelasPreco(client, { soAtivas: req.query.ativas === '1' });
      if (req.query.contagens !== '1') return res.status(200).json({ tabelas });

      const cli = await client.query(
        `SELECT prvenda AS tipo, COUNT(*)::int AS n FROM dbclien WHERE prvenda ~ '^[0-9]$' GROUP BY prvenda`,
      );
      const prod = await client.query(
        `SELECT "TIPOPRECO"::int AS tipo, COUNT(*)::int AS n FROM dbformacaoprvenda WHERE "PRECOVENDA" > 0 GROUP BY 1`,
      );
      const mapa = (rows: any[]) => new Map(rows.map((r) => [Number(r.tipo), Number(r.n)]));
      const mc = mapa(cli.rows);
      const mp = mapa(prod.rows);
      return res.status(200).json({
        cadastro: await existeCadastro(client),
        tabelas: tabelas.map((t) => ({ ...t, clientes: mc.get(t.tipo) ?? 0, produtos: mp.get(t.tipo) ?? 0 })),
      });
    }

    if (req.method === 'POST') {
      if (!(await podeNaTelaTabelasPreco(req, 'incluir'))) {
        return res.status(403).json({ error: 'Sem permissão para incluir tabela de preço.' });
      }
      if (!(await existeCadastro(client))) {
        return res.status(400).json({ error: 'Cadastro de tabelas de preço ainda não criado nesta filial (migration 111).' });
      }
      await client.query('BEGIN');
      const tabela = await incluirTabelaPreco(client, req.body, loginDaRequisicao(req));
      await client.query('COMMIT');
      return res.status(201).json({ tabela });
    }

    res.setHeader('Allow', ['GET', 'POST']);
    return res.status(405).json({ error: 'Método não permitido' });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof ValidacaoTabelaPreco) return res.status(400).json({ error: error.message });
    console.error('Erro em tabelas de preço:', error);
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Erro nas tabelas de preço.' });
  } finally {
    client?.release();
  }
}
