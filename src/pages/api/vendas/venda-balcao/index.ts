/**
 * Vendas › Venda Balcão (porte do Delphi frmVendaBalcao / PROCESSO_VENDA_TO_BALCAO).
 *
 * GET  ?nrovenda=  → dados do pré-pedido + plano das notas (quantas NFC-e e de quanto).
 * GET  (sem nrovenda) → últimos processos, com as faturas, os documentos internos e a
 *                       situação de cada NFC-e (para acompanhar e retransmitir).
 * POST { nrovenda, prazos: number[], codvend?, username?, limite } → processa numa transação
 *      (lib/vendas/vendaBalcao.ts). As NFC-e são transmitidas depois pela tela, uma a uma.
 *      limite = o que a tela mostrou; se o parâmetro mudou no meio, recusa.
 * PUT  { limite } → altera o limite por nota (tb_parametros.venda_balcao_limite_nota),
 *      de R$ 100 a R$ 10.000. Ação 'alterar-limite'.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { parseCookies } from 'nookies';
import { getPgPoolFilial } from '@/lib/pg';
import {
  CHAVE_LIMITE_NOTA_BALCAO,
  LIMITE_MAXIMO_NOTA_BALCAO,
  LIMITE_MINIMO_NOTA_BALCAO,
  LIMITE_PADRAO_NOTA_BALCAO,
  lerLimiteNotaBalcao,
  carregarVendaBalcao,
  planejarNotas,
  processarVendaBalcao,
} from '@/lib/vendas/vendaBalcao';
import { resolverCodusrDelphi, MSG_SEM_CODIGO_DELPHI } from '@/lib/usuario/codusrDelphi';
import { semAcao } from '@/lib/acessos/exigirAcao';

const TELA = '/vendas/venda-balcao';

const moeda = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const faixaLimite = () => ({
  minimo: LIMITE_MINIMO_NOTA_BALCAO,
  maximo: LIMITE_MAXIMO_NOTA_BALCAO,
  padrao: LIMITE_PADRAO_NOTA_BALCAO,
});

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method === 'GET') {
    if (await semAcao(req, res, TELA, 'ver')) return;
    return req.query.nrovenda ? consultar(req, res) : listar(req, res);
  }
  if (req.method === 'POST') {
    if (await semAcao(req, res, TELA, 'processar')) return;
    return processar(req, res);
  }
  if (req.method === 'PUT') {
    if (await semAcao(req, res, TELA, 'alterar-limite')) return;
    return alterarLimite(req, res);
  }
  return res.status(405).json({ message: 'Método não permitido' });
}

async function consultar(req: NextApiRequest, res: NextApiResponse) {
  const pool = await getPgPoolFilial(req);
  try {
    const venda = await carregarVendaBalcao(pool, String(req.query.nrovenda));
    const limite = await lerLimiteNotaBalcao(pool);
    let notas = null;
    let erroPlano: string | null = null;
    try {
      notas = planejarNotas(venda.itens, limite);
    } catch (e: any) {
      erroPlano = e?.message || String(e);
    }
    return res.status(200).json({ venda, notas, erroPlano, limite, ...faixaLimite() });
  } catch (e: any) {
    return res.status(400).json({ message: e?.message || 'Erro ao consultar a venda' });
  }
}

async function listar(req: NextApiRequest, res: NextApiResponse) {
  const pool = await getPgPoolFilial(req);
  try {
    const processos = (await pool.query(
      `SELECT p.id, p.codvenda, v.nrovenda, to_char(p.data, 'DD/MM/YYYY HH24:MI') AS data, p.usuario,
              v.codcli, c.nome AS nome_cli, p.codfat_fag, p.prazos, p.limite,
              (SELECT f.totalnf FROM dbfatura f WHERE f.codfat = p.codfat_fag) AS total_fag,
              COALESCE((
                SELECT json_agg(json_build_object(
                         'codfat', d.codfat, 'codint', d.codint, 'nroform', f.nroform, 'serie', f.serie,
                         'total', f.totalnf, 'cancel', f.cancel,
                         'nfe_status', n.status, 'nfe_motivo', n.motivo, 'nfe_numero', n.nrodoc_fiscal)
                         ORDER BY d.codfat)
                  FROM dbvenda_clien_balcao_det d
                  JOIN dbfatura f ON f.codfat = d.codfat
                  LEFT JOIN LATERAL (
                    SELECT x.status, x.motivo, x.nrodoc_fiscal FROM dbfat_nfe x WHERE x.codfat = d.codfat
                     ORDER BY (x.status = '100') DESC, x.data DESC NULLS LAST LIMIT 1) n ON true
                 WHERE d.id_processo = p.id AND COALESCE(d.tipo, 'NF') = 'NF'), '[]'::json) AS notas
         FROM dbvenda_clien_balcao_pro p
         LEFT JOIN dbvenda v ON v.codvenda = p.codvenda
         LEFT JOIN dbclien c ON c.codcli = v.codcli
        ORDER BY p.id DESC
        LIMIT 100`,
    )).rows;
    const limite = await lerLimiteNotaBalcao(pool);
    return res.status(200).json({ processos, limite, ...faixaLimite() });
  } catch (e: any) {
    console.error('Erro ao listar vendas balcão:', e);
    return res.status(500).json({ message: e?.message || 'Erro ao listar' });
  }
}

async function processar(req: NextApiRequest, res: NextApiResponse) {
  const { nrovenda, prazos, codvend, username, limite: limiteTela } = req.body || {};
  const cookies = parseCookies({ req });
  const pool = await getPgPoolFilial(req);
  const client = await pool.connect();
  try {
    const schema = (await client.query(`SELECT current_schema() AS s`)).rows[0]?.s || 'db_manaus';
    const usr = await resolverCodusrDelphi(req, client, String(username || cookies.userName || ''));
    if (!usr.codusr) return res.status(400).json({ message: MSG_SEM_CODIGO_DELPHI });
    await client.query('BEGIN');
    const limite = await lerLimiteNotaBalcao(client);
    if (limiteTela != null && Number(limiteTela) !== limite) {
      throw new Error(
        `O limite por nota mudou para R$ ${moeda(limite)}. ` +
          'Consulte o pré-pedido de novo para ver as notas com o limite atual.',
      );
    }
    const r = await processarVendaBalcao(client, {
      limite,
      nrovenda: String(nrovenda ?? ''),
      prazos: Array.isArray(prazos) ? prazos : [],
      codvend: codvend ? String(codvend) : null,
      codusr: usr.codusr,
      usuario: usr.login || String(username || ''),
      schema,
    });
    await client.query('COMMIT');
    return res.status(200).json({ success: true, ...r });
  } catch (e: any) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Erro na venda balcão:', e);
    return res.status(400).json({ message: e?.message || 'Erro ao processar a venda balcão' });
  } finally {
    client.release();
  }
}

async function alterarLimite(req: NextApiRequest, res: NextApiResponse) {
  const limite = Math.round(Number(req.body?.limite) * 100) / 100;
  if (!Number.isFinite(limite) || limite < LIMITE_MINIMO_NOTA_BALCAO || limite > LIMITE_MAXIMO_NOTA_BALCAO) {
    return res.status(400).json({
      message: `O limite deve ser de R$ ${moeda(LIMITE_MINIMO_NOTA_BALCAO)} a R$ ${moeda(LIMITE_MAXIMO_NOTA_BALCAO)}.`,
    });
  }
  const cookies = parseCookies({ req });
  const pool = await getPgPoolFilial(req);
  const client = await pool.connect();
  try {
    const usr = await resolverCodusrDelphi(req, client, String(cookies.userName || ''));
    await client.query('BEGIN');
    const anterior = await lerLimiteNotaBalcao(client);
    const upd = await client.query(
      `UPDATE tb_parametros SET valor = $2, updated_at = now() WHERE chave = $1`,
      [CHAVE_LIMITE_NOTA_BALCAO, String(limite)],
    );
    if (!upd.rowCount) {
      await client.query(
        `INSERT INTO tb_parametros (chave, valor, tipo, descricao)
         VALUES ($1, $2, 'DECIMAL', 'Venda Balcão: valor máximo (pelo custo) de cada NFC-e')`,
        [CHAVE_LIMITE_NOTA_BALCAO, String(limite)],
      );
    }
    if (usr.codusr) {
      await client.query(
        `INSERT INTO dbacao (codusr, acao, tabela, obs, data) VALUES ($1, 'ALTERAR', 'TB_PARAMETROS', $2, now())`,
        [usr.codusr, `VENDA BALCAO LIMITE NOTA ${anterior} -> ${limite}`],
      );
    }
    await client.query('COMMIT');
    return res.status(200).json({ ok: true, limite, anterior });
  } catch (e: any) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Erro ao alterar limite da venda balcão:', e);
    return res.status(500).json({ message: e?.message || 'Erro ao alterar o limite' });
  } finally {
    client.release();
  }
}
