import type { NextApiRequest, NextApiResponse } from 'next';
import type { PoolClient } from 'pg';
import { getPgPoolFilial } from '@/lib/pg';
import { alterarTabelaPreco, existeCadastro, ValidacaoTabelaPreco } from '@/lib/produtos/tabelasPrecoServidor';
import { loginDaRequisicao, podeNaTelaTabelasPreco } from '@/lib/produtos/acessoTabelasPreco';

/**
 * GET /api/tabelas-preco/[tipo]   histórico de alterações da tabela
 * PUT /api/tabelas-preco/[tipo]   altera descrição, editar_preco, margens e ativa (só os campos enviados)
 *
 * O código (tipo) não muda: é o que liga a tabela aos clientes e aos preços dos produtos.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const tipo = Number(req.query.tipo);
  if (!Number.isInteger(tipo)) return res.status(400).json({ error: 'Tabela inválida.' });

  let client: PoolClient | undefined;
  try {
    const pool = await getPgPoolFilial(req);
    client = await pool.connect();
    if (!(await existeCadastro(client))) {
      return res.status(400).json({ error: 'Cadastro de tabelas de preço ainda não criado nesta filial (migration 111).' });
    }

    if (req.method === 'GET') {
      const r = await client.query(
        `SELECT id, campo, valor_anterior, valor_novo, usuario, data
           FROM cad_tabela_preco_log WHERE tipo = $1 ORDER BY data DESC, id DESC LIMIT 200`,
        [tipo],
      );
      return res.status(200).json({ historico: r.rows });
    }

    if (req.method === 'PUT') {
      if (!(await podeNaTelaTabelasPreco(req, 'editar'))) {
        return res.status(403).json({ error: 'Sem permissão para alterar tabela de preço.' });
      }
      // Desativar com clientes ligados: avisa e só segue com confirmação.
      if (String(req.body?.ativa ?? '').toUpperCase() === 'N' && !req.body?.confirmarDesativar) {
        const n = Number((await client.query(`SELECT COUNT(*)::int AS n FROM dbclien WHERE prvenda = $1`, [String(tipo)])).rows[0]?.n || 0);
        if (n > 0) return res.status(409).json({ error: `Há ${n.toLocaleString('pt-BR')} cliente(s) nesta tabela.`, clientes: n, precisaConfirmar: true });
      }
      await client.query('BEGIN');
      const r = await alterarTabelaPreco(client, tipo, req.body, loginDaRequisicao(req));
      await client.query('COMMIT');
      return res.status(200).json(r);
    }

    res.setHeader('Allow', ['GET', 'PUT']);
    return res.status(405).json({ error: 'Método não permitido' });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof ValidacaoTabelaPreco) return res.status(400).json({ error: error.message });
    console.error('Erro ao alterar tabela de preço:', error);
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Erro ao alterar a tabela de preço.' });
  } finally {
    client?.release();
  }
}
