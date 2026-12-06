import type { NextApiRequest, NextApiResponse } from 'next';
import type { PoolClient } from 'pg';
import { getPgPoolFilial } from '@/lib/pg';
import { existeCadastro, ValidacaoTabelaPreco } from '@/lib/produtos/tabelasPrecoServidor';
import { limparPrecosTabela, preencherLote } from '@/lib/produtos/preencherTabelaPreco';
import { loginDaRequisicao, podeNaTelaTabelasPreco } from '@/lib/produtos/acessoTabelasPreco';

/**
 * POST /api/tabelas-preco/preencher
 *   { destino, origem, ajustePct?, incluirInativos?, depois?, lote? }
 *     preenche UM lote da tabela nova (8+) a partir da origem; a tela repete a chamada com
 *     depois = proximo até proximo vir null. Resposta: { processados, inseridos, semCusto, proximo, total?, totalDestino? }
 *   { acao: 'limpar', destino }
 *     apaga os preços da tabela nova (8+) sem clientes. Resposta: { apagados }
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).json({ error: 'Método não permitido' });
  }
  let client: PoolClient | undefined;
  try {
    if (!(await podeNaTelaTabelasPreco(req, 'editar'))) {
      return res.status(403).json({ error: 'Sem permissão para alterar tabela de preço.' });
    }
    const pool = await getPgPoolFilial(req);
    client = await pool.connect();
    if (!(await existeCadastro(client))) {
      return res.status(400).json({ error: 'Cadastro de tabelas de preço ainda não criado nesta filial (migration 111).' });
    }
    const usuario = loginDaRequisicao(req);
    const body = req.body || {};

    if (body.acao === 'limpar') {
      const apagados = await limparPrecosTabela(client, Number(body.destino), usuario);
      return res.status(200).json({ apagados });
    }
    const r = await preencherLote(client, body, usuario);
    return res.status(200).json(r);
  } catch (error) {
    if (error instanceof ValidacaoTabelaPreco) return res.status(400).json({ error: error.message });
    console.error('Erro ao preencher tabela de preço:', error);
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Erro ao preencher a tabela de preço.' });
  } finally {
    client?.release();
  }
}
