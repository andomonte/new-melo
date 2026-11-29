/**
 * POST /api/importacao/[id]/gerar-fatura-nacionalizacao
 *
 * Cria (ou reaproveita) a FATURA da nota de nacionalização pela VIA NACIONAL
 * (dbvenda+dbitvenda+dbfatura+dbprodfat+fatura_venda), marcada com importacao_id.
 * NÃO transmite — a emissão em si é feita pelo `/api/faturamento/emitir-faturado`
 * com o { codfat } devolvido aqui (que, pelo desvio de importacao_id, monta o XML
 * pelo builder de importação). Assim 1ª emissão e reemissão usam o mesmo caminho.
 *
 * Resposta: { success, codfat, serie, nroform, jaExistia }
 */

import type { NextApiRequest, NextApiResponse } from 'next';
import { parseCookies } from 'nookies';
import { getPgPoolPorNomeFilial } from '@/lib/pg';
import type { PoolClient } from 'pg';
import { gerarFaturaNacionalizacao } from '@/lib/importacao/gerarFaturaNacionalizacao';
import { semAcao } from '@/lib/acessos/exigirAcao';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  // Modelo novo de acessos: quem está no acesso novo precisa da ação (os demais: como hoje).
  if (req.method !== 'GET' && (await semAcao(req, res, '/compras/importacao', 'emitir-nota'))) return;

  if (req.method !== 'POST') return res.status(405).json({ message: 'Método não permitido' });

  const importacaoId = parseInt(String(req.query.id), 10);
  if (!importacaoId) return res.status(400).json({ message: 'ID de importação inválido' });

  const cookies = parseCookies({ req });
  const filial = cookies.filial_melo || 'MANAUS';
  const pool = await getPgPoolPorNomeFilial(filial);
  let client: PoolClient | null = null;

  try {
    client = await pool.connect();

    // Já há nota AUTORIZADA (e não cancelada) para esta DI: reemitir retransmitiria o
    // mesmo número. Para emitir outra, a nota tem de ser cancelada no Faturamento.
    const autorizada = await client.query(
      `SELECT f.codfat, f.nroform
         FROM dbfatura f
         JOIN dbfat_nfe nf ON nf.codfat = f.codfat
        WHERE f.importacao_id = $1 AND COALESCE(f.cancel,'N') <> 'S' AND nf.status = '100'
        LIMIT 1`,
      [importacaoId],
    );
    if (autorizada.rows.length > 0) {
      const a = autorizada.rows[0];
      return res.status(409).json({
        message:
          `Esta DI já tem a nota de nacionalização ${a.nroform} autorizada (fatura ${a.codfat}). ` +
          'Para emitir outra, cancele esta nota na Consulta de Faturas.',
      });
    }

    await client.query('BEGIN');
    const fat = await gerarFaturaNacionalizacao(client, importacaoId, {
      codusr: (req.body?.codusr ? String(req.body.codusr) : undefined),
    });
    await client.query('COMMIT');

    return res.status(200).json({
      success: true,
      codfat: fat.codfat,
      serie: fat.serie,
      nroform: fat.nroform,
      jaExistia: fat.jaExistia,
    });
  } catch (e: any) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    console.error('[gerar-fatura-nacionalizacao] erro:', e);
    return res.status(500).json({ message: e.message || 'Erro ao gerar a fatura de nacionalização' });
  } finally {
    if (client) client.release();
  }
}
