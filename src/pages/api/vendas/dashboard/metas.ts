// /api/vendas/dashboard/metas — metas mensais de venda por vendedor (tabela vnd_meta_vendedor da filial).
//   GET  ?mes=YYYY-MM          → vendedores (venderam nos últimos 12 meses ou já têm meta no mês)
//                                com a meta do mês e, como referência, a meta e o realizado do mês anterior.
//   POST { mes, metas: [{ codvend, valor }] } → grava; valor vazio/null apaga a meta do vendedor no mês.
// Só com a função VMET ("Dashboard de Vendas: cadastrar metas").
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPoolFilial } from '@/lib/pg';
import { getUserFromRequest } from '@/lib/authHelper';
import { usuarioPossuiFuncao } from '@/lib/permissoes';

const TZ = `'America/Manaus'`;

function mesValido(v: unknown): string | null {
  const s = String(v ?? '').trim();
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(s) ? `${s}-01` : null;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const login = getUserFromRequest(req)?.login_user_login?.trim() || '';
  if (!login) return res.status(401).json({ error: 'Sessão expirada. Entre novamente.' });
  if (!(await usuarioPossuiFuncao(req, 'VMET'))) {
    return res.status(403).json({ error: 'Você não tem permissão para cadastrar metas.' });
  }
  const pool = await getPgPoolFilial(req);

  try {
    if (req.method === 'GET') {
      const mes = mesValido(req.query.mes);
      if (!mes) return res.status(400).json({ error: 'Informe o mês (AAAA-MM).' });
      const r = await pool.query(
        `WITH ant AS (SELECT ($1::date - interval '1 month')::date AS m),
         vend AS (
           SELECT DISTINCT i.codvend FROM dbitvenda i JOIN dbvenda v ON v.codvenda = i.codvenda
            WHERE v.data >= (($1::date - interval '12 months')::timestamp AT TIME ZONE ${TZ})
              AND COALESCE(v.cancel, 'N') <> 'S' AND NULLIF(trim(i.codvend), '') IS NOT NULL
           UNION
           SELECT codvend FROM vnd_meta_vendedor WHERE mes = $1::date
         )
         SELECT x.codvend, COALESCE(trim(ve.nome), x.codvend) nome,
                m.valor meta, ma.valor meta_anterior,
                (SELECT COALESCE(SUM(i.qtd * i.prunit), 0)
                   FROM dbvenda v JOIN dbitvenda i ON i.codvenda = v.codvenda
                  WHERE i.codvend = x.codvend AND COALESCE(v.cancel, 'N') <> 'S'
                    AND v.data >= ((SELECT m FROM ant)::timestamp AT TIME ZONE ${TZ})
                    AND v.data < ($1::date::timestamp AT TIME ZONE ${TZ})) realizado_anterior
           FROM vend x
           LEFT JOIN dbvend ve ON ve.codvend = x.codvend
           LEFT JOIN vnd_meta_vendedor m ON m.codvend = x.codvend AND m.mes = $1::date
           LEFT JOIN vnd_meta_vendedor ma ON ma.codvend = x.codvend AND ma.mes = (SELECT m FROM ant)
          ORDER BY 2`,
        [mes],
      );
      return res.status(200).json({
        mes: mes.slice(0, 7),
        vendedores: r.rows.map((x) => ({
          codvend: x.codvend,
          nome: x.nome,
          meta: x.meta == null ? null : Number(x.meta),
          metaAnterior: x.meta_anterior == null ? null : Number(x.meta_anterior),
          realizadoAnterior: Number(x.realizado_anterior) || 0,
        })),
      });
    }

    if (req.method === 'POST') {
      const mes = mesValido(req.body?.mes);
      const lista = Array.isArray(req.body?.metas) ? req.body.metas : null;
      if (!mes || !lista) return res.status(400).json({ error: 'Informe o mês (AAAA-MM) e as metas.' });
      const itens: { codvend: string; valor: number | null }[] = [];
      for (const m of lista) {
        const codvend = String(m?.codvend ?? '').trim();
        if (!codvend) return res.status(400).json({ error: 'Meta sem vendedor.' });
        const bruto = m?.valor;
        if (bruto === null || bruto === undefined || String(bruto).trim() === '') {
          itens.push({ codvend, valor: null });
          continue;
        }
        const valor = Number(bruto);
        if (!Number.isFinite(valor) || valor < 0 || valor > 1e11) {
          return res.status(400).json({ error: `Meta inválida para o vendedor ${codvend}.` });
        }
        itens.push({ codvend, valor: Math.round(valor * 100) / 100 });
      }
      const client = await pool.connect();
      let gravadas = 0;
      let apagadas = 0;
      try {
        await client.query('BEGIN');
        for (const it of itens) {
          if (it.valor === null) {
            apagadas += (await client.query(
              `DELETE FROM vnd_meta_vendedor WHERE codvend = $1 AND mes = $2::date`, [it.codvend, mes],
            )).rowCount ?? 0;
          } else {
            await client.query(
              `INSERT INTO vnd_meta_vendedor (codvend, mes, valor, atualizado_por, atualizado_em)
               VALUES ($1, $2::date, $3, $4, now())
               ON CONFLICT (codvend, mes) DO UPDATE
                 SET valor = EXCLUDED.valor, atualizado_por = EXCLUDED.atualizado_por, atualizado_em = now()`,
              [it.codvend, mes, it.valor, login],
            );
            gravadas++;
          }
        }
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
      return res.status(200).json({ ok: true, gravadas, apagadas });
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Método não permitido' });
  } catch (e: any) {
    console.error('[dashboard metas] erro:', e);
    return res.status(500).json({ error: 'Erro ao tratar as metas.', detalhes: e.message });
  }
}
