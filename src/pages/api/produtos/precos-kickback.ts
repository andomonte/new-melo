import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPoolFilial } from '@/lib/pg';
import { precosDerivados } from '@/lib/produtos/precoKickback';

/**
 * Preços Kickback Bosch (dbprecokb) — porte do "Atualizar preço KICKBACK" do Delphi
 * (FrmAlterarPrecoVendaKB → CONSULTA_PRECO_VENDA_KB / ATUALIZAR_PRECO_VENDA_KB).
 *
 * Regra dos 9 preços em lib/produtos/precoKickback.ts. A venda usa esses preços para clientes
 * kickback (PRECO.Pesq_PrecoKB no Oracle; lib/vendas/buscaProduto.ts no web).
 *
 * GET ?page=&perPage=&search=   → { data, meta }  (busca por referência, código ou descrição)
 * PUT { codprod, balcao, revenda, foraEstado }    → grava os 9 preços na filial do usuário
 */

function numero(v: unknown, nome: string): number {
  const n = Number(String(v ?? '').replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${nome}: informe um preço maior que zero.`);
  if (n >= 1000000) throw new Error(`${nome}: valor acima do permitido.`);
  return n;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const pool = await getPgPoolFilial(req);

  if (req.method === 'GET') {
    const page = Math.max(1, Number(req.query.page) || 1);
    const perPage = Math.min(500, Math.max(1, Number(req.query.perPage) || 20));
    const search = String(req.query.search || '').trim();
    const params: unknown[] = [];
    let where = '';
    if (search) {
      params.push(`${search.toUpperCase()}%`, `%${search}%`);
      where = `WHERE upper(p.ref) LIKE $1 OR k.codprod LIKE $1 OR p.descr ILIKE $2`;
    }
    try {
      const total = Number((await pool.query(
        `SELECT count(*) n FROM dbprecokb k JOIN dbprod p ON p.codprod = k.codprod ${where}`, params,
      )).rows[0].n);
      const rows = (await pool.query(
        `SELECT k.codprod, p.ref, p.descr, m.descr AS marca,
                k.dscbalcao, k.dscbalcao18, k.dscbalcao45,
                k.dscrev30, k.dscrev3018, k.dscrev3045,
                k.dscbv30, k.dscbv3018, k.dscbv3045
           FROM dbprecokb k
           JOIN dbprod p ON p.codprod = k.codprod
           LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
           ${where}
          ORDER BY p.ref
          LIMIT ${perPage} OFFSET ${(page - 1) * perPage}`,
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

  if (req.method === 'PUT') {
    const b = req.body || {};
    const codprod = String(b.codprod || '').trim();
    if (!codprod) return res.status(400).json({ error: 'Produto não informado.' });
    let novos;
    try {
      novos = precosDerivados(numero(b.balcao, 'Balcão'), numero(b.revenda, 'Revenda'), numero(b.foraEstado, 'Fora do estado'));
    } catch (e: any) {
      return res.status(400).json({ error: e.message });
    }
    try {
      const cols = Object.keys(novos);
      const r = await pool.query(
        `UPDATE dbprecokb SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE codprod = $1 RETURNING codprod`,
        [codprod, ...cols.map((c) => (novos as unknown as Record<string, number>)[c])],
      );
      if (!r.rowCount) return res.status(404).json({ error: 'Produto sem preço kickback nesta filial.' });
      return res.status(200).json({ ok: true, precos: novos });
    } catch (e: any) {
      return res.status(500).json({ error: e.message });
    }
  }

  res.setHeader('Allow', ['GET', 'PUT']);
  return res.status(405).json({ error: 'Método não permitido.' });
}
