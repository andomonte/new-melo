import type { NextApiRequest, NextApiResponse } from 'next';
import { parseCookies } from 'nookies';
import { getPgPoolPorNomeFilial } from '@/lib/pg';
import { getUserFromRequest } from '@/lib/authHelper';
import { serializeBigInt } from '@/utils/serializeBigInt';
import {
  creditoVigente, expirarVencidos, liberarCredito, podeLiberarCredito, type ModoCredito,
} from '@/lib/vendas/creditoTemporario';

/**
 * Crédito Temporário de clientes (tabela dbclien_creditotmp).
 * Equivalente ao package Oracle CREDITO_TEMPORARIO do sistema Delphi; regra em
 * lib/vendas/creditoTemporario.ts (validade até o fim do dia; modelos TOTAL e DIFERENCA).
 *
 * GET              -> créditos com status 'A' (os de data vencida vêm com expirado = true)
 * GET ?codcli=X    -> situação do cliente para o formulário: saldo, atraso e crédito válido
 * POST             -> libera crédito (CLI_FIN ou CLI_FIN_RES). Um ativo por cliente, como no Delphi.
 */
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  const cookies = parseCookies({ req });
  const filial = cookies.filial_melo;

  if (!filial) {
    return res.status(400).json({ error: 'Filial não informada no cookie.' });
  }

  const pool = await getPgPoolPorNomeFilial(filial);

  // ---------- LISTAR / SITUAÇÃO DO CLIENTE ----------
  if (req.method === 'GET') {
    const client = await pool.connect();
    try {
      if (req.query.codcli) {
        const codcli = String(req.query.codcli).trim();
        const cli = await client.query(
          `SELECT c.codcli, c.nome, COALESCE(c.limite, 0) AS limite, COALESCE(c.debito, 0) AS debito,
                  COALESCE(c.atraso, 0) AS limite_atraso,
                  (SELECT MAX(CURRENT_DATE - r.dt_venc::date) FROM dbreceb r
                    WHERE r.codcli = c.codcli AND r.dt_venc < now()
                      AND COALESCE(r.rec, 'N') <> 'S' AND COALESCE(r.cancel, 'N') <> 'S') AS dias_atraso
             FROM dbclien c WHERE c.codcli = $1`,
          [codcli],
        );
        if (!cli.rows.length) return res.status(404).json({ error: 'Cliente não encontrado.' });
        const r = cli.rows[0];
        return res.status(200).json({
          codcli: r.codcli,
          nome: r.nome,
          limite: Number(r.limite),
          debito: Number(r.debito),
          saldo: Math.round((Number(r.limite) - Number(r.debito)) * 100) / 100,
          dias_atraso: Number(r.dias_atraso || 0),
          limite_atraso: Number(r.limite_atraso || 0),
          credito: await creditoVigente(client, codcli),
        });
      }
      const { rows } = await client.query(
        `SELECT t.id,
                t.codcli,
                c.nome,
                t.data,
                t.datavencimento,
                COALESCE(t.limite, 0)        AS limite,
                COALESCE(t.limite_usado, 0)  AS limite_usado,
                t.status,
                COALESCE(t.modo, 'TOTAL')    AS modo,
                (t.datavencimento::date < CURRENT_DATE) AS expirado
           FROM dbclien_creditotmp t
           LEFT JOIN dbclien c ON c.codcli = t.codcli
          WHERE t.status = 'A'
          ORDER BY (t.datavencimento::date < CURRENT_DATE), t.datavencimento ASC, t.codcli ASC`,
      );
      return res.status(200).json(serializeBigInt(rows));
    } catch (error: any) {
      console.error('Erro ao listar crédito temporário:', error.message);
      return res
        .status(500)
        .json({ error: 'Erro ao listar crédito temporário', detail: error.message });
    } finally {
      client.release();
    }
  }

  // ---------- ADICIONAR ----------
  if (req.method === 'POST') {
    if (!(await podeLiberarCredito(req))) {
      return res.status(403).json({ error: 'Sem permissão para liberar crédito temporário (função CLI_FIN ou CLI_FIN_RES).' });
    }
    const usuario = getUserFromRequest(req)?.login_user_login?.trim() || '';
    const codusr = cookies.codusr_melo || 'SYS';
    const { codcli, limite, datavencimento } = req.body || {};
    const modo: ModoCredito = req.body?.modo === 'DIFERENCA' ? 'DIFERENCA' : 'TOTAL';

    const codcliStr = String(codcli || '').trim();
    const limiteNum = Math.round(Number(limite) * 100) / 100;

    if (!codcliStr) {
      return res.status(400).json({ error: 'Cliente é obrigatório.' });
    }
    if (!Number.isFinite(limiteNum) || limiteNum < 0 || (modo === 'TOTAL' && limiteNum === 0)) {
      return res.status(400).json({ error: 'Adicione um limite válido.' });
    }
    const venc = String(datavencimento || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(venc)) {
      return res.status(400).json({ error: 'Data de vencimento é obrigatória.' });
    }

    const client = await pool.connect();
    try {
      // Data de vencimento não pode ser anterior a hoje (igual ao Delphi); vale até o fim do dia.
      const dt = await client.query('SELECT $1::date >= CURRENT_DATE AS ok', [venc]);
      if (!dt.rows[0]?.ok) {
        return res.status(400).json({ error: 'Data de vencimento incorreta.' });
      }

      const cli = await client.query(
        'SELECT nome FROM dbclien WHERE codcli = $1 LIMIT 1',
        [codcliStr],
      );
      if (cli.rows.length === 0) {
        return res.status(404).json({ error: 'Cliente não encontrado.' });
      }

      await client.query('BEGIN');
      // Vencidos ainda marcados como ativos viram 'E'; um válido bloqueia (igual ao Delphi).
      await expirarVencidos(client, codcliStr);
      if (await creditoVigente(client, codcliStr)) {
        await client.query('ROLLBACK');
        return res
          .status(409)
          .json({ error: 'O cliente já possui crédito temporário.' });
      }
      const novo = await liberarCredito(client, {
        codcli: codcliStr, valor: limiteNum, validade: venc, modo, codusr, usuario, origem: 'Tela Crédito Temporário',
      });
      await client.query('COMMIT');

      const inserted = await client.query(
        `SELECT id, codcli, data, datavencimento, limite, limite_usado, status, modo
           FROM dbclien_creditotmp WHERE id = $1`,
        [novo.id],
      );
      return res.status(201).json(
        serializeBigInt({
          ...inserted.rows[0],
          nome: cli.rows[0].nome,
        }),
      );
    } catch (error: any) {
      await client.query('ROLLBACK').catch(() => undefined);
      console.error('Erro ao adicionar crédito temporário:', error.message);
      return res
        .status(500)
        .json({ error: 'Erro ao adicionar crédito temporário', detail: error.message });
    } finally {
      client.release();
    }
  }

  res.setHeader('Allow', ['GET', 'POST']);
  return res.status(405).json({ error: 'Método não permitido' });
}
