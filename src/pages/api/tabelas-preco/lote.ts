import type { NextApiRequest, NextApiResponse } from 'next';
import type { PoolClient } from 'pg';
import { getPgPoolFilial } from '@/lib/pg';
import { existeCadastro, ValidacaoTabelaPreco } from '@/lib/produtos/tabelasPrecoServidor';
import { aplicarParte, desfazerLote, listarLotes, opcoesFiltros, previaLote } from '@/lib/produtos/precosEmLote';
import { loginDaRequisicao, podeNaTelaTabelasPreco } from '@/lib/produtos/acessoTabelasPreco';

/**
 * Preços em lote (lib/produtos/precosEmLote.ts).
 *
 * GET  /api/tabelas-preco/lote?destino=N            → { lotes }  (últimos 100; destino opcional)
 * GET  /api/tabelas-preco/lote?opcoes=1             → { grupos, marcas }
 * POST { acao: 'previa', pedido }                    → contagens + amostra (não grava)
 * POST { acao: 'aplicar', pedido }                   → 1ª parte; cria o lote → { loteId, proximo, ... }
 * POST { acao: 'aplicar', loteId, depois }           → partes seguintes até proximo = null
 * POST { acao: 'desfazer', loteId }                  → { voltados, ignorados }
 * pedido = { origem, destino, ajustePct, substituir, filtros: { grupos, marcas, refs, precoMin, precoMax, margemMin, margemMax, incluirInativos } }
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', ['GET', 'POST']);
    return res.status(405).json({ error: 'Método não permitido' });
  }
  let client: PoolClient | undefined;
  try {
    if (!(await podeNaTelaTabelasPreco(req, 'editar'))) {
      return res.status(403).json({ error: 'Sem permissão para alterar preços em lote.' });
    }
    const pool = await getPgPoolFilial(req);
    client = await pool.connect();
    if (!(await existeCadastro(client))) {
      return res.status(400).json({ error: 'Cadastro de tabelas de preço ainda não criado nesta filial (migration 111).' });
    }
    const ok = await client.query(`SELECT to_regclass('cad_preco_lote') IS NOT NULL AS ok`);
    if (!ok.rows[0]?.ok) return res.status(400).json({ error: 'Preços em lote ainda não instalado nesta filial (migration 114).' });

    if (req.method === 'GET') {
      if (req.query.opcoes) return res.status(200).json(await opcoesFiltros(client));
      const d = req.query.destino != null && String(req.query.destino) !== '' ? Number(req.query.destino) : null;
      return res.status(200).json({ lotes: await listarLotes(client, Number.isInteger(d) ? d : null) });
    }

    const body = req.body || {};
    const usuario = loginDaRequisicao(req);
    if (body.acao === 'previa') return res.status(200).json(await previaLote(client, body.pedido || {}));
    if (body.acao === 'aplicar') {
      return res.status(200).json(await aplicarParte(client, { pedido: body.pedido, loteId: body.loteId, depois: body.depois, lote: body.lote }, usuario));
    }
    if (body.acao === 'desfazer') return res.status(200).json(await desfazerLote(client, Number(body.loteId), usuario));
    return res.status(400).json({ error: 'Ação inválida.' });
  } catch (error) {
    if (error instanceof ValidacaoTabelaPreco) return res.status(400).json({ error: error.message });
    console.error('Erro em preços em lote:', error);
    return res.status(500).json({ error: error instanceof Error ? error.message : 'Erro em preços em lote.' });
  } finally {
    client?.release();
  }
}
