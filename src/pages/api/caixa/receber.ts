import type { NextApiRequest, NextApiResponse } from 'next';
import { codusrPorLogin } from '@/lib/usuario/codusrDelphi';
import { getPgPoolFilial } from '@/lib/pg';
import { semNenhumaAcaoDasTelas } from '@/lib/acessos/exigirAcao';
import { getUserFromRequest } from '@/lib/authHelper';
import {
  executarRecebimento,
  executarRecebimentoMulti,
  type ReceberParams,
  type TituloReceber,
} from '@/lib/caixa/receber';
import { gerarComprovante } from '@/lib/financeiro/gerarComprovante';
import { enfileirarImpressaoDanfe } from '@/lib/impressao/filaImpressao';

/**
 * Fase 1 — recebimento do Caixa (dinheiro/PIX/cartão), 1 ou vários títulos.
 * Baixa o(s) título(s), cria os títulos a receber da operadora (cartão), tudo numa transação.
 *
 * POST single: { cod_receb, dataPgto, cod_conta, username, juros?, principalPendente?, pagamentos[] }
 * POST multi:  { titulos: [{cod_receb, principalPendente, juros}], dataPgto, cod_conta, username, pagamentos[] }
 * dryRun: true → roda tudo e dá ROLLBACK, retornando a prévia sem gravar.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Método não permitido. Use POST.' });

  // Usada pelo Caixa e pelo Contas a Receber (Dar Baixa, Conciliação e A Identificar).
  if (await semNenhumaAcaoDasTelas(req, res, [
    ['/admin/financeiro/caixa', 'receber-dar-baixa'],
    ['/admin/financeiro/contasAReceber', 'dar-baixa'],
    ['/admin/financeiro/contasAReceber', 'conciliacao'],
    ['/admin/financeiro/contasAReceber', 'a-identificar'],
  ])) return;

  const body = { ...(req.body || {}) };
  // Quem recebe é quem está logado (o corpo só vale se a chamada vier sem sessão).
  body.username = getUserFromRequest(req)?.login_user_login?.trim() || body.username;
  const dryRun = Boolean(body.dryRun);
  const dataPgto = body.dataPgto || new Date().toISOString().slice(0, 10);
  const ehMulti = Array.isArray(body.titulos) && body.titulos.length > 0;

  if (!body.cod_conta || !body.pagamentos?.length) {
    return res.status(400).json({ erro: 'Parâmetros obrigatórios: cod_conta e pagamentos[].' });
  }
  if (!ehMulti && !body.cod_receb) {
    return res.status(400).json({ erro: 'Informe cod_receb (single) ou titulos[] (multi).' });
  }

  const pool = await getPgPoolFilial(req);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    let resultado: any;
    if (ehMulti) {
      const resultados = await executarRecebimentoMulti(client, {
        titulos: body.titulos as TituloReceber[],
        dataPgto,
        cod_conta: body.cod_conta,
        username: body.username,
        pagamentos: body.pagamentos,
      });
      resultado = { resultados, multi: true };
    } else {
      const single = await executarRecebimento(client, { ...(body as ReceberParams), dataPgto });
      resultado = single;
    }

    if (dryRun) {
      await client.query('ROLLBACK');
      return res.status(200).json({ sucesso: true, simulado: true, mensagem: 'Simulação — nada foi gravado.', ...resultado });
    }

    // Comprovante de pagamento (fin_autenticacao) — fiel ao Delphi. Não bloqueia o recebimento.
    let autIdComp: string | null = null;
    let codRecebsComp: string[] = [];
    let comprovanteErro: string | null = null;
    // SAVEPOINT: erro de SQL aqui abortaria a transação inteira e o COMMIT viraria ROLLBACK.
    await client.query('SAVEPOINT sp_comprovante');
    try {
      let codusrComp: string | null = null;
      if (body.username) {
        codusrComp = (await codusrPorLogin(body.username))
          ?? (await client.query(`SELECT codusr FROM dbusuario WHERE nomeusr = $1 LIMIT 1`, [body.username])).rows[0]?.codusr ?? null;
      }
      const codRecebs: string[] = ehMulti
        ? (body.titulos as any[]).map((t) => String(t.cod_receb))
        : [String(body.cod_receb)];
      codRecebsComp = codRecebs;
      const docs = await client.query(`SELECT cod_receb, nro_doc FROM dbreceb WHERE cod_receb = ANY($1)`, [codRecebs]);
      const nroMap = new Map(docs.rows.map((r: any) => [String(r.cod_receb), r.nro_doc]));
      // Juros e principal pendente por título (vêm do corpo) — p/ o comprovante mostrar o Valor do
      // Juros e o Valor Total a Pagar (fiel ao Delphi: o item guarda valor pago, juros e total).
      const jurosMap = new Map<string, number>();
      const pendMap = new Map<string, number>();
      if (ehMulti) {
        for (const t of body.titulos as any[]) {
          jurosMap.set(String(t.cod_receb), Number(t.juros || 0));
          pendMap.set(String(t.cod_receb), Number(t.principalPendente || 0));
        }
      }
      const r2c = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
      const itens = ehMulti
        ? (resultado.resultados || []).map((r: any) => {
            const cod = String(r.cod_receb);
            const principalRec = Number(r.baixa?.principalRecebido || 0);
            const juros = jurosMap.get(cod) || 0;
            const pend = pendMap.get(cod) || principalRec;
            return {
              cod_receb: cod,
              valor: r2c(principalRec + juros), // Valor Pago = principal + juros recebidos
              nro_doc: nroMap.get(cod) ?? null,
              valor_areceber: pend, // base do Valor Original (fallback do join)
              valor_juros: juros, // Valor do Juros
              valor_total: r2c(pend + juros), // Valor Total a Pagar (principal pendente + juros)
            };
          })
        : (() => {
            const principalRec = Number(resultado?.baixa?.principalRecebido || 0);
            const juros = Number(body.juros || 0);
            const pend = Number(body.principalPendente || principalRec);
            return [
              {
                cod_receb: String(body.cod_receb),
                valor: r2c(principalRec + juros),
                nro_doc: nroMap.get(String(body.cod_receb)) ?? null,
                valor_areceber: pend,
                valor_juros: juros,
                valor_total: r2c(pend + juros),
              },
            ];
          })();
      const compItens = itens.filter((i: any) => i.cod_receb);
      if (compItens.length > 0) {
        const comp = await gerarComprovante(client, { codusr: codusrComp, cod_conta: body.cod_conta, itens: compItens });
        autIdComp = comp?.aut_id ?? null;
      }
      await client.query('RELEASE SAVEPOINT sp_comprovante');
    } catch (e: any) {
      console.warn('Falha ao gerar comprovante (não bloqueia o recebimento):', e);
      await client.query('ROLLBACK TO SAVEPOINT sp_comprovante');
      autIdComp = null;
      comprovanteErro = e?.message || 'Falha ao gerar o comprovante.';
    }

    // Conciliação bancária: se este recebimento veio de uma linha de extrato, marca a linha
    // como conciliada (com os títulos baixados e o comprovante gerado) na MESMA transação.
    if (body.conc_lin_id) {
      await client
        .query(
          `UPDATE conc_linha SET lin_status='conciliado', lin_titulo=$2, lin_aut_id=$3::numeric WHERE lin_id=$1`,
          [body.conc_lin_id, codRecebsComp.join(','), autIdComp],
        )
        .catch((e: any) => console.warn('Falha ao vincular conc_linha (não bloqueia):', e.message));
    }

    // Transação abortada: o Postgres responde ao COMMIT com ROLLBACK, sem lançar erro.
    const fim = await client.query('COMMIT');
    if (fim.command === 'ROLLBACK') {
      throw new Error('A transação foi abortada e o recebimento não foi gravado.');
    }

    // Fila de impressão da DANFE: a impressão é disparada na EMISSÃO da NF-e
    // (faturamento/emitir e emitir-faturado enfileiram ao autorizar). Aqui só há uma
    // REDE DE SEGURANÇA: enfileira a fatura recebida apenas se ela nunca teve job de
    // impressão (somenteSeInexistente=true) — evita reimprimir no recebimento algo que
    // já foi impresso na emissão. Roda após o COMMIT: dentro da transação, um erro aqui a
    // abortaria e o recebimento seria perdido.
    try {
      const codRecebs: string[] = [];
      if (ehMulti && resultado.resultados) {
        for (const r of resultado.resultados) {
          if (r.cod_receb) codRecebs.push(r.cod_receb);
        }
      } else if (body.cod_receb) {
        codRecebs.push(body.cod_receb);
      }
      if (codRecebs.length > 0) {
        const faturas = await client.query(
          `SELECT DISTINCT cod_fat FROM dbreceb WHERE cod_receb = ANY($1) AND cod_fat IS NOT NULL`,
          [codRecebs],
        );
        for (const f of faturas.rows) {
          await enfileirarImpressaoDanfe(client, f.cod_fat, { somenteSeInexistente: true });
        }
      }
    } catch (filaErr: any) {
      // Não bloqueia o recebimento se falhar a fila de impressão
      console.error('Aviso: erro ao inserir na fila de impressão DANFE:', filaErr.message);
    }

    return res.status(200).json({ sucesso: true, simulado: false, mensagem: 'Recebimento efetuado.', aut_id: autIdComp, comprovante_erro: comprovanteErro, ...resultado });
  } catch (error: any) {
    await client.query('ROLLBACK');
    console.error('Erro no recebimento do caixa:', error);
    return res.status(500).json({ erro: 'Erro ao efetuar recebimento', detalhes: error.message });
  } finally {
    client.release();
  }
}
