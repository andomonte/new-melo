import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPoolFilial } from '@/lib/pg';
import { desfazerEntregaEstoque } from '@/lib/vendas/estoqueVenda';
import { semAcao } from '@/lib/acessos/exigirAcao';

/**
 * POST /api/caixa/reverter-fatura   { codfat }
 *
 * Compensação do "faturar no caixa": desfaz TUDO que /api/faturamento/salvar gravou,
 * na ordem inversa e numa única transação. Usado quando a emissão da NF-e falha
 * (decisão do usuário: falhou → desfaz tudo).
 *
 * Desfaz: dbprazo_pagamento → dbreceb →
 * dbprodfat → dbfat_nfe (linhas rejeitadas) → fatura_venda → dbvenda status volta 'N'
 * → dbfatura.
 *
 * TRAVA: recusa se a fatura já tem NF-e AUTORIZADA (status '100') — nota fiscal
 * autorizada só sai por cancelamento na SEFAZ, nunca por delete.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  // Modelo novo de acessos: quem está no acesso novo precisa da ação (os demais: como hoje).
  if (req.method !== 'GET' && (await semAcao(req, res as NextApiResponse, '/admin/financeiro/caixa', 'faturar-e-emitir-nota'))) return;

  if (req.method !== 'POST') return res.status(405).json({ erro: 'Método não permitido.' });
  const codfat = String(req.body?.codfat || '').trim();
  if (!codfat) return res.status(400).json({ erro: 'Informe codfat.' });

  const client = await (await getPgPoolFilial(req)).connect();
  try {
    await client.query('BEGIN');

    // trava: não reverter fatura com NF autorizada
    const nfeAut = await client.query(
      `SELECT 1 FROM dbfat_nfe WHERE codfat = $1 AND status = '100' LIMIT 1`,
      [codfat],
    );
    if (nfeAut.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        erro: 'Fatura possui NF-e AUTORIZADA — não pode ser desfeita por reversão (exige cancelamento na SEFAZ).',
        code: 'NFE_AUTORIZADA',
      });
    }

    const vendasR = await client.query(
      `SELECT codvenda FROM fatura_venda WHERE codfat = $1`,
      [codfat],
    );
    const vendas: string[] = vendasR.rows.map((r) => r.codvenda);

    // 1) estoque: modelo R — as peças entregues por esta fatura voltam para a expedição presas
    //    à venda (que volta a valer). Modelo antigo: nada a desfazer (baixou ao ser salva).
    await desfazerEntregaEstoque(client, String(codfat), 'VENDA');

    // 2) cobrança: parcelas + títulos
    if (vendas.length > 0) {
      await client.query(`DELETE FROM dbprazo_pagamento WHERE codvenda = ANY($1)`, [vendas]);
    }
    const delReceb = await client.query(`DELETE FROM dbreceb WHERE cod_fat = $1`, [codfat]);

    // 3) itens da fatura
    await client.query(`DELETE FROM dbprodfat WHERE codfat = $1`, [codfat]);

    // 4) NF-e rejeitadas/pendentes gravadas
    await client.query(`DELETE FROM dbfat_nfe WHERE codfat = $1`, [codfat]);

    // 5) associação + volta a venda para pré-venda
    await client.query(`DELETE FROM fatura_venda WHERE codfat = $1`, [codfat]);
    if (vendas.length > 0) {
      await client.query(
        `UPDATE dbvenda SET status = 'N' WHERE codvenda = ANY($1)`,
        [vendas],
      );
    }

    // 6) a fatura
    await client.query(`DELETE FROM dbfatura WHERE codfat = $1`, [codfat]);

    await client.query('COMMIT');
    return res.status(200).json({
      sucesso: true,
      codfat,
      vendas,
      titulos_removidos: delReceb.rowCount,
      mensagem: 'Fatura desfeita (cobrança, itens e status da venda revertidos).',
    });
  } catch (error: any) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Erro ao reverter fatura:', error);
    return res.status(500).json({ erro: 'Erro ao reverter fatura', detalhes: error.message });
  } finally {
    client.release();
  }
}
