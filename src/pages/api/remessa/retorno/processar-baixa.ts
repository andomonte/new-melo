import { NextApiRequest, NextApiResponse } from 'next';
import { getPgPoolFilial } from '@/lib/pg';
import { semAcao } from '@/lib/acessos/exigirAcao';
import { getUserFromRequest } from '@/lib/authHelper';
import { codusrPorLogin } from '@/lib/usuario/codusrDelphi';
import { carregarTabelaJuros } from '@/lib/caixa/jurosTitulo';
import { analisarTitulo, baixarTituloDoBanco, travarTitulo, LIQUIDACAO_NORMAL } from '@/lib/remessa/retorno';

/**
 * POST /api/remessa/retorno/processar-baixa  { codretorno }
 *
 * Dá baixa no Contas a Receber dos títulos que o banco informou como pagos e que passaram na
 * conferência. Cada título é conferido de novo na hora da baixa, então chamar duas vezes não baixa
 * em dobro. Erro num título não impede os outros.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).json({ erro: 'Método não permitido. Use POST.' });
  const login = getUserFromRequest(req)?.login_user_login?.trim();
  if (!login) return res.status(401).json({ erro: 'Sessão expirada. Entre de novo no sistema.' });
  // Modelo novo de acessos: quem está no acesso novo precisa da ação (os demais: como hoje).
  if (await semAcao(req, res, '/admin/financeiro/remessa', 'processar-baixas-automaticas')) return;

  const codretorno = Number(req.body?.codretorno);
  if (!Number.isInteger(codretorno) || codretorno <= 0) {
    return res.status(400).json({ erro: 'Informe o arquivo de retorno (codretorno).' });
  }

  const codusr = await codusrPorLogin(login);
  const pool = await getPgPoolFilial(req);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Trava as linhas: dois cliques em "Processar baixas" não correm juntos.
    const linhas = (
      await client.query(
        `SELECT codretorno_detalhe, codreceb, nro_docbanco, nro_doc, valor_pago, valor_juros,
                to_char(dt_ocorrencia, 'YYYY-MM-DD') AS data
           FROM dbretorno_detalhe
          WHERE codretorno = $1 AND codocorrencia = $2 AND situacao IN ('1', '2') AND codreceb IS NOT NULL
          ORDER BY codretorno_detalhe
            FOR UPDATE`,
        [codretorno, LIQUIDACAO_NORMAL],
      )
    ).rows;
    if (linhas.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ erro: 'Nenhum título deste arquivo aguarda baixa automática.' });
    }

    const tabela = await carregarTabelaJuros(client);
    const sucesso: object[] = [];
    const erros: object[] = [];
    const naoEncontrados: object[] = [];

    for (const l of linhas) {
      const ref = { codReceb: l.codreceb, nossoNumero: l.nro_docbanco, numeroDocumento: l.nro_doc };
      await client.query('SAVEPOINT titulo');
      try {
        const titulo = await travarTitulo(client, l.codreceb);
        if (!titulo) {
          naoEncontrados.push({ ...ref, motivo: 'Título não encontrado no Contas a Receber' });
          continue;
        }
        const pago = { data: l.data ?? '', principal: Number(l.valor_pago) / 100, juros: Number(l.valor_juros || 0) / 100 };
        const analise = await analisarTitulo(client, titulo, pago, tabela);
        if (!analise.automatica) {
          erros.push({ ...ref, motivo: analise.motivo });
          continue;
        }
        await baixarTituloDoBanco(client, titulo, pago, codusr);
        await client.query(`UPDATE dbretorno_detalhe SET situacao = 'P' WHERE codretorno = $1 AND codretorno_detalhe = $2`, [
          codretorno,
          l.codretorno_detalhe,
        ]);
        sucesso.push({ ...ref, cliente: titulo.nome, valorPago: pago.principal, jurosMulta: pago.juros, dataPagamento: pago.data });
      } catch (e) {
        await client.query('ROLLBACK TO SAVEPOINT titulo');
        console.error('Erro na baixa automática do título', l.codreceb, e);
        erros.push({ ...ref, motivo: 'Erro ao gravar a baixa' });
      }
    }
    await client.query('COMMIT');

    return res.status(200).json({
      mensagem: 'Processamento de baixa automática concluído',
      resumo: {
        totalTitulos: linhas.length,
        processadosComSucesso: sucesso.length,
        erros: erros.length,
        naoEncontrados: naoEncontrados.length,
      },
      detalhes: { totalTitulos: linhas.length, sucesso, erros, naoEncontrados },
    });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Erro ao processar baixa automática:', error);
    return res.status(500).json({ erro: 'Erro ao processar a baixa automática. Nada foi gravado.' });
  } finally {
    client.release();
  }
}
