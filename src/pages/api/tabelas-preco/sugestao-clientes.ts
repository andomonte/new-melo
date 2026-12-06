import type { NextApiRequest, NextApiResponse } from 'next';
import type { PoolClient } from 'pg';
import { getPgPoolFilial } from '@/lib/pg';
import { existeCadastro, ValidacaoTabelaPreco } from '@/lib/produtos/tabelasPrecoServidor';
import {
  desfazerMovimento, itensMovimento, listarMovimentos, moverClientes, sugerirClientes,
} from '@/lib/produtos/sugestaoClientesTabela';
import { loginDaRequisicao, podeNaTelaTabelasPreco } from '@/lib/produtos/acessoTabelasPreco';

/**
 * Sugestão de clientes por média de compras (lib/produtos/sugestaoClientesTabela.ts).
 *
 * GET  /api/tabelas-preco/sugestao-clientes             → { lotes }  (movimentações, últimas 100)
 * GET  /api/tabelas-preco/sugestao-clientes?lote=N      → { itens }  (clientes de uma movimentação)
 * POST { acao: 'sugerir', criterios }                    → { periodo, clientes, maisQueLimite }
 * POST { acao: 'mover', criterios, clientes: [codcli] } → { loteId, movidos, jaEstavam }
 * POST { acao: 'desfazer', loteId }                      → { voltados, ignorados }
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', ['GET', 'POST']);
    return res.status(405).json({ error: 'Método não permitido' });
  }
  let client: PoolClient | undefined;
  try {
    if (!(await podeNaTelaTabelasPreco(req, 'editar'))) {
      return res.status(403).json({ error: 'Sem permissão para ligar clientes às tabelas de preço.' });
    }
    const pool = await getPgPoolFilial(req);
    client = await pool.connect();
    if (!(await existeCadastro(client))) {
      return res.status(400).json({ error: 'Cadastro de tabelas de preço ainda não criado nesta filial (migration 111).' });
    }
    const ok = await client.query(`SELECT to_regclass('cli_tabela_lote') IS NOT NULL AS ok`);
    if (!ok.rows[0]?.ok) return res.status(400).json({ error: 'Sugestão de clientes ainda não instalada nesta filial (migration 115).' });

    if (req.method === 'GET') {
      if (req.query.lote) return res.status(200).json({ itens: await itensMovimento(client, Number(req.query.lote)) });
      return res.status(200).json({ lotes: await listarMovimentos(client) });
    }
    const body = req.body || {};
    const usuario = loginDaRequisicao(req);
    if (body.acao === 'sugerir') return res.status(200).json(await sugerirClientes(client, body.criterios || {}));
    if (body.acao === 'mover') return res.status(200).json(await moverClientes(client, { criterios: body.criterios || {}, clientes: body.clientes || [] }, usuario));
    if (body.acao === 'desfazer') return res.status(200).json(await desfazerMovimento(client, Number(body.loteId), usuario));
    return res.status(400).json({ error: 'Ação inválida.' });
  } catch (error) {
    if (error instanceof ValidacaoTabelaPreco) return res.status(400).json({ error: error.message });
    console.error('Erro na sugestão de clientes:', error);
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Erro na sugestão de clientes.' });
  } finally {
    client?.release();
  }
}
