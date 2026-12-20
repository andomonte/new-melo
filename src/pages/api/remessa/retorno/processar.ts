import { NextApiRequest, NextApiResponse } from 'next';
import fs from 'fs';
import os from 'os';
import path from 'path';
import formidable from 'formidable';
import { getPgPoolFilial, filialDaRequisicao } from '@/lib/pg';
import { semAcao } from '@/lib/acessos/exigirAcao';
import { getUserFromRequest } from '@/lib/authHelper';
import { parseCNAB400Retorno, validarRetornoCNAB400 } from '@/utils/cnab/parseRetorno400';
import { descreverOcorrencia } from '@/lib/remessa/ocorrenciasRetorno';
import { carregarTabelaJuros } from '@/lib/caixa/jurosTitulo';
import {
  analisarTitulo,
  localizarTitulo,
  principalPago,
  BRADESCO,
  LIQUIDACAO_NORMAL,
  SANTANDER,
  type Analise,
} from '@/lib/remessa/retorno';

export const config = { api: { bodyParser: false } };

/** Faixa própria do web: o Delphi numera os arquivos dele a partir de 1 (hoje perto de 15 mil). */
const PRIMEIRO_CODIGO_WEB = 1_000_000;

const LIQUIDACOES = ['06', '15', '17'];
const BAIXAS = ['09', '10'];
const entradaRejeitada = (banco: string, oc: string) => oc === '03' || (banco === BRADESCO && oc === '24');

type ColunaFilial = 'mao' | 'pvh' | 'rec' | 'flz' | 'bmo' | 'csac' | 'jps';
/** Coluna de quantidade de cada filial em dbretorno_arquivo. */
const COLUNA_FILIAL: Record<string, ColunaFilial> = { '': 'mao', MANAUS: 'mao', RONDONIA: 'pvh' };

/**
 * POST /api/remessa/retorno/processar  (multipart, campo 'file')
 *
 * Lê o retorno de cobrança do Bradesco ou do Santander, acha cada título no Contas a Receber da
 * filial e separa o que pode ser baixado sozinho do que precisa de conferência. Grava o arquivo e
 * as linhas; a baixa em si é feita por processar-baixa.ts.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const recusar = (status: number, message: string) => res.status(status).json({ success: false, message });
  if (req.method !== 'POST') return recusar(405, 'Método não permitido');
  const login = getUserFromRequest(req)?.login_user_login?.trim();
  if (!login) return recusar(401, 'Sessão expirada. Entre de novo no sistema.');
  // Modelo novo de acessos: quem está no acesso novo precisa da ação (os demais: como hoje).
  if (await semAcao(req, res, '/admin/financeiro/remessa', 'processar-baixas-automaticas')) return;

  let conteudo: string;
  let nomeArquivo: string;
  try {
    const [, files] = await formidable({ uploadDir: os.tmpdir(), maxFileSize: 20 * 1024 * 1024 }).parse(req);
    const file = files.file?.[0];
    if (!file) return recusar(400, 'Nenhum arquivo enviado');
    conteudo = await fs.promises.readFile(file.filepath, 'latin1');
    nomeArquivo = path.basename(file.originalFilename || 'retorno.ret').slice(0, 50);
    await fs.promises.unlink(file.filepath).catch(() => {});
  } catch (e) {
    console.error('Erro ao receber o arquivo de retorno:', e);
    return recusar(400, 'Não foi possível ler o arquivo enviado');
  }

  const validacao = validarRetornoCNAB400(conteudo);
  if (!validacao.valido) return recusar(400, `Arquivo de retorno inválido: ${validacao.erro}`);
  const retorno = parseCNAB400Retorno(conteudo);
  const { codigoBanco, dataGeracao, numeroSequencialArquivo, nomeBanco } = retorno.header;
  if (codigoBanco !== BRADESCO && codigoBanco !== SANTANDER) {
    return recusar(400, `Banco ${codigoBanco} não é aceito. Importe retorno do Bradesco ou do Santander.`);
  }

  const pool = await getPgPoolFilial(req);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Um arquivo por vez: protege a numeração e a checagem de arquivo repetido.
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('dbretorno_arquivo'))`);

    // Linhas sem codretorno são de testes antigos do web e não contam como importação.
    const anterior = (
      await client.query(
        `SELECT codretorno, usuario_importacao, to_char(data_importacao, 'DD/MM/YYYY HH24:MI') AS quando
           FROM dbretorno_arquivo
          WHERE codretorno IS NOT NULL AND numerobancocamaracompensacao = $1
            AND datageracaoarquivo = $2 AND numerosequencialarquivo = $3
          ORDER BY codretorno DESC LIMIT 1`,
        [codigoBanco, dataGeracao, numeroSequencialArquivo],
      )
    ).rows[0];

    const tabela = await carregarTabelaJuros(client);
    const estatisticas = { totalProcessados: 0, liquidados: 0, baixados: 0, rejeitados: 0, outros: 0 };
    const porFilial: Record<ColunaFilial, number> = { mao: 0, pvh: 0, rec: 0, flz: 0, bmo: 0, csac: 0, jps: 0 };
    const colunaFilial = COLUNA_FILIAL[filialDaRequisicao(req)];
    const automaticos: object[] = [];
    const manuais: object[] = [];
    const linhas: unknown[][] = [];
    const jaUsados = new Set<string>();

    for (const d of retorno.detalhes) {
      const oc = d.codigoOcorrencia;
      const ocorrencia = descreverOcorrencia(codigoBanco, oc);
      const { titulo, motivo } = await localizarTitulo(client, codigoBanco, d.nossoNumero, d.numeroDocumento);
      const principal = principalPago(d.valorTitulo, d.valorPago, d.jurosMulta);

      let analise: Analise = { situacao: '4', automatica: false, motivo: motivo ?? ocorrencia };
      if (titulo && oc === LIQUIDACAO_NORMAL) {
        analise = jaUsados.has(titulo.cod_receb)
          ? { situacao: '4', automatica: false, motivo: 'Título repetido neste arquivo' }
          : await analisarTitulo(client, titulo, { data: d.dataOcorrencia, principal, juros: d.jurosMulta }, tabela);
        jaUsados.add(titulo.cod_receb);
      }
      if (titulo && colunaFilial) porFilial[colunaFilial]++;

      estatisticas.totalProcessados++;
      if (LIQUIDACOES.includes(oc)) estatisticas.liquidados++;
      else if (BAIXAS.includes(oc)) estatisticas.baixados++;
      else if (entradaRejeitada(codigoBanco, oc)) estatisticas.rejeitados++;
      else estatisticas.outros++;

      // Situação do boleto no banco: fora da cobrança ('B') ou liberado para novo envio ('N').
      if (titulo && !anterior) {
        if (LIQUIDACOES.includes(oc) || BAIXAS.includes(oc)) {
          await client.query(`UPDATE dbreceb SET bradesco = 'B' WHERE cod_receb = $1`, [titulo.cod_receb]);
        } else if (entradaRejeitada(codigoBanco, oc)) {
          await client.query(`UPDATE dbreceb SET bradesco = 'N' WHERE cod_receb = $1 AND COALESCE(rec, 'N') <> 'S'`, [titulo.cod_receb]);
        }
      }

      linhas.push([
        titulo?.cod_receb ?? null,
        titulo?.codcli?.slice(0, 5) ?? null,
        titulo?.nome?.slice(0, 40) ?? null,
        d.numeroInscricao,
        `${codigoBanco === SANTANDER ? d.nossoNumero.slice(0, 7) : d.nossoNumero}-${d.digitoNossoNumero}`,
        oc,
        ocorrencia,
        d.numeroDocumento,
        d.dataOcorrencia || null,
        d.dataVencimento || null,
        Math.round(d.valorTitulo * 100), // valores em centavos
        d.codigoBanco,
        d.agenciaCobradora,
        Math.round(principal * 100),
        Math.round(d.desconto * 100),
        Math.round(d.jurosMulta * 100),
        d.carteira || null,
        d.motivoOcorrencia || null,
        analise.situacao,
      ]);

      const base = {
        nossoNumero: d.nossoNumero,
        numeroDocumento: titulo?.nro_doc ?? d.numeroDocumento,
        nomeSacado: titulo?.nome ?? '',
        valorPago: principal,
        dataOcorrencia: d.dataOcorrencia,
        codigoOcorrencia: oc,
        ocorrencia,
      };
      if (analise.automatica) automaticos.push(base);
      else {
        manuais.push({
          ...base,
          valorTitulo: d.valorTitulo,
          desconto: d.desconto,
          jurosMulta: d.jurosMulta,
          dataVencimento: d.dataVencimento,
          motivo: analise.motivo,
          motivoOcorrencia: d.motivoOcorrencia,
        });
      }
    }

    let codretorno: number;
    if (anterior) {
      // Já importado: só reabre se ainda houver baixa a fazer (a pessoa saiu antes de confirmar).
      await client.query('ROLLBACK');
      if (automaticos.length === 0) {
        return recusar(409, `Este arquivo já foi importado em ${anterior.quando} por ${anterior.usuario_importacao}.`);
      }
      codretorno = Number(anterior.codretorno);
    } else {
      const proximo = async (tabelaSql: string, coluna: string) =>
        Number(
          (await client.query(`SELECT GREATEST(COALESCE(MAX(${coluna}), 0) + 1, $1::bigint) AS n FROM ${tabelaSql}`, [PRIMEIRO_CODIGO_WEB]))
            .rows[0].n,
        );
      codretorno = await proximo('dbretorno_arquivo', 'codretorno');
      await client.query(
        `INSERT INTO dbretorno_arquivo (codretorno, banco, data_importacao, nome_arquivo, usuario_importacao,
           qtd_mao, qtd_pvh, qtd_rec, qtd_flz, qtd_cccc, qtd_csac, qtd_jps,
           datageracaoarquivo, numerosequencialarquivo, nomebanco, numerobancocamaracompensacao)
         VALUES ($1, $2, LOCALTIMESTAMP, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
        [
          codretorno, retorno.banco, nomeArquivo, login.slice(0, 50),
          porFilial.mao, porFilial.pvh, porFilial.rec, porFilial.flz, porFilial.bmo, porFilial.csac, porFilial.jps,
          dataGeracao, numeroSequencialArquivo, nomeBanco, codigoBanco,
        ],
      );
      let coddetalhe = await proximo('dbretorno_detalhe', 'codretorno_detalhe');
      for (const l of linhas) {
        await client.query(
          `INSERT INTO dbretorno_detalhe (codretorno_detalhe, codretorno, tipo_empresa,
             codreceb, codcli, nomecli, cnpj, nro_docbanco, codocorrencia, ocorrencia, nro_doc,
             dt_ocorrencia, dt_venc, valor_titulo, banco_cobrador, agencia_cobradora,
             valor_pago, valor_desconto, valor_juros, carteira, motivo, situacao)
           VALUES ($1, $2, '0', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)`,
          [coddetalhe++, codretorno, ...l],
        );
      }
      await client.query('COMMIT');
    }

    return res.status(200).json({
      success: true,
      message: anterior
        ? `Arquivo já importado em ${anterior.quando}. Ainda há baixas a confirmar.`
        : 'Arquivo de retorno processado!',
      data: {
        codretorno,
        banco: retorno.banco,
        nomeArquivo,
        totalTitulos: retorno.totalTitulos,
        valorTotal: retorno.totalValor,
        estatisticas: { ...estatisticas, porFilial },
        titulosParaBaixaAutomatica: automaticos,
        titulosParaBaixaManual: manuais,
      },
    });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Erro ao processar retorno:', error);
    return recusar(500, 'Erro ao processar o arquivo de retorno. Nada foi gravado.');
  } finally {
    client.release();
  }
}
