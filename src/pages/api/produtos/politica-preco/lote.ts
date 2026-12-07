import type { NextApiRequest, NextApiResponse } from 'next';
import { parseCookies } from 'nookies';
import { getPgPoolPorNomeFilial } from '@/lib/pg';
import { atualizarFaixasEmLote, type ModoLote } from '@/lib/produtos/politicaPreco';
import { listarTabelasPreco } from '@/lib/produtos/tabelasPrecoServidor';

/**
 * POST /api/produtos/politica-preco/lote
 * Body: { codprods: string[], tipoPreco: number | 'TODOS', margem: number }            (Análise de Margem)
 *    ou { codprods, tipoPreco, modo: 'MARGEM' | 'REAJUSTE', valor: number }           (Consulta de Preços)
 *
 * "Alterar Margem do produto em lote" do Delphi (uniMargemPrecoVendasNovo.btnConfirmarClick):
 * aplica a mesma margem líquida à faixa escolhida (ou a todas) de todos os produtos, recalculando
 * o preço. REAJUSTE: % sobre o preço atual de cada faixa, recalculando a margem.
 * Uma transação por chamada (a Consulta de Preços manda em partes). Produto sem a faixa é pulado
 * e informado; produto/faixa que não dá para calcular volta em `erros` e não é gravado.
 */
const MAX_PRODUTOS = 5000;

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).end(`Method ${req.method} Not Allowed`);
  }

  const codprods: string[] = Array.isArray(req.body?.codprods)
    ? Array.from(new Set(req.body.codprods.map((c: any) => String(c).trim()).filter(Boolean)))
    : [];
  const modo: ModoLote = req.body?.modo === 'REAJUSTE' ? 'REAJUSTE' : 'MARGEM';
  const valor = Number(req.body?.valor ?? req.body?.margem);
  const todos = req.body?.tipoPreco === 'TODOS';
  const tp = Number(req.body?.tipoPreco);
  if (codprods.length === 0) return res.status(400).json({ error: 'Não há produtos para atualizar.' });
  if (codprods.length > MAX_PRODUTOS) {
    return res.status(400).json({ error: `Máximo de ${MAX_PRODUTOS} produtos por vez.` });
  }
  if (!Number.isFinite(valor)) return res.status(400).json({ error: modo === 'MARGEM' ? 'Informe a margem.' : 'Informe o reajuste (%).' });
  if (modo === 'REAJUSTE' && (valor <= -100 || valor > 1000 || valor === 0)) {
    return res.status(400).json({ error: 'Reajuste (%) inválido.' });
  }
  if (!todos && (!Number.isInteger(tp) || tp < 0 || tp > 9)) {
    return res.status(400).json({ error: 'Informe a TABELA que deseja atualizar.' });
  }

  const cookies = parseCookies({ req });
  const filial = cookies.filial_melo || cookies.filial || 'MANAUS';

  let client;
  try {
    const pool = await getPgPoolPorNomeFilial(filial);
    client = await pool.connect();
    // TODOS = as tabelas do cadastro (Tabelas de Preço), não só as 8 fixas.
    const faixas = todos ? (await listarTabelasPreco(client)).map((t) => t.tipo) : [tp];
    await client.query('BEGIN');
    const r = await atualizarFaixasEmLote(client, codprods, faixas, modo, valor);
    await client.query('COMMIT');
    return res.status(200).json({
      success: true,
      produtos: codprods.length,
      faixasAtualizadas: r.atualizadas,
      semFaixa: r.semFaixa,
      erros: r.erros,
    });
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    console.error('Erro ao alterar preço em lote:', error);
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'NÃO FOI POSSÍVEL ATUALIZAR O PREÇO DE VENDA.',
    });
  } finally {
    if (client) client.release();
  }
}
