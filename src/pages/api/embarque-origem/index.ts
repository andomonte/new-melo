/**
 * /api/embarque-origem — tela Embarque (lado da origem: monta e envia o lote para outra filial).
 *
 * GET ?acao=
 *   filiais                                  → unidades Melo de destino
 *   embarques&codcli=&dtIni=&dtFim=          → embarques com a situação do envio
 *   faturas&codemb=                          → notas do embarque
 *   disponiveis&codcli=&dtIni=&dtFim=        → notas do destino ainda não embarcadas
 *   chave&codcli=&chave=                     → nota pela chave da NF-e
 *   envio&codemb=                            → último envio (transporte, e-mails, situação)
 *   relatorio1|relatorio2&codemb=            → relatórios da aba Relatórios
 *   xml|pdf&codemb=                          → download do XML / PDF do último envio
 * POST { acao: 'embarcar' | 'excluir-fatura' | 'excluir' | 'enviar' | 'reenviar', ... }
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { parseCookies } from 'nookies';
import { getPgPoolFilial } from '@/lib/pg';
import { resolverCodusrDelphi } from '@/lib/usuario/codusrDelphi';
import { EmbarqueErro } from '@/lib/compras/embarque';
import {
  dadosEnvio, embarcarFaturas, excluirEmbarqueOrigem, excluirFaturaEmbarque, faturaPorChave, faturasDisponiveis,
  faturasDoEmbarque, gerarXmlEmbarque, listarEmbarquesOrigem, listarFiliaisDestino, origemEmpresa, registrarEnvio,
  relatorioPorItem, relatorioPorNota,
} from '@/lib/compras/embarqueOrigem';
import { gerarPdfEmbarque } from '@/lib/compras/embarqueEnvioPdf';
import { enviarEmail } from '@/lib/emailService';
import { semAcao } from '@/lib/acessos/exigirAcao';

// Ação do catálogo exigida por operação do POST (modelo novo de acessos).
const ACAO_POR_OPERACAO: Record<string, string> = {
  embarcar: 'embarcar',
  'excluir-fatura': 'excluir-fatura-s',
  excluir: 'excluir',
  enviar: 'enviar',
  reenviar: 'enviar',
};

type Pool = Awaited<ReturnType<typeof getPgPoolFilial>>;

const dataBr = (v: any) => {
  if (!v) return '';
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(v);
};

/** Gera XML e PDF do envio e manda o e-mail (fora da transação). Situação: 3 enviado / 2 não enviado. */
async function enviarEmailEmbarque(pool: Pool, codemb: number, nro: number) {
  const t = await dadosEnvio(pool, codemb, nro);
  try {
    const xml = await gerarXmlEmbarque(pool, codemb, nro);
    const pdf = await gerarPdfEmbarque(pool, codemb, nro);
    const emp = await origemEmpresa(pool);
    const to = String(t.email || '').split(';').map((s: string) => s.trim()).filter(Boolean);
    const corpo = [
      `EMBARQUE Nº${codemb}`,
      'EM ANEXO O DOCUMENTO XML E O RELATÓRIO DE EMBARQUE, EM PDF, COM A RELAÇÃO DAS NFs E SEUS CORRESPONDENTES ITENS.',
      '',
      `TRANSPORTADORA: ${t.cpfcgc || ''} - ${t.nome || ''}`,
      `SAÍDA: ${dataBr(t.dtsaida)}`,
      `VIAJA: ${dataBr(t.dtviaja)}`,
      `LACRE: ${t.lacre || ''}`,
      `CONTEINER: ${t.conteiner || ''}`,
      `PREVISÃO: ${t.previsao || ''}`,
      'OBS.: ',
      t.obs || '',
      '',
      'Atenciosamente',
      emp.nomecontribuinte || 'MELO DISTRIBUIDORA DE PECAS LTDA',
      `${emp.logradouro || ''} No ${emp.numero || ''} ${emp.bairro || ''} ${emp.municipio || ''} - ${emp.uf || ''}`,
      '',
      'EMAIL AUTOMÁTICO.',
      'NÃO RESPONDER.',
    ].join('\n');
    await enviarEmail({
      to,
      cc: t.sender ? [String(t.sender).trim()] : [],
      subject: 'MELO DISTRIBUIDORA DE PEÇAS',
      text: corpo,
      attachments: [
        { filename: `${t.filename}.xml`, content: xml, contentType: 'application/xml' },
        { filename: `${t.filename}.pdf`, content: pdf, contentType: 'application/pdf' },
      ],
    });
    await pool.query(`UPDATE dbembarque_transp SET situacao = 3 WHERE codemb = $1 AND nro = $2`, [codemb, nro]);
    return { enviado: true as const, erro: null };
  } catch (e: any) {
    await pool.query(`UPDATE dbembarque_transp SET situacao = 2 WHERE codemb = $1 AND nro = $2`, [codemb, nro]).catch(() => {});
    console.error('Falha ao enviar o embarque por e-mail:', e);
    return { enviado: false as const, erro: e?.message || String(e) };
  }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  // Modelo novo de acessos: quem está no acesso novo precisa da ação (os demais: como hoje).
  if (req.method === 'POST') {
    const chave = ACAO_POR_OPERACAO[String(req.body?.acao || '')];
    if (chave && (await semAcao(req, res, '/compras/embarque', chave))) return;
  }

  const pool = await getPgPoolFilial(req);
  const q = req.query;
  const codemb = Number(req.method === 'GET' ? q.codemb : req.body?.codemb) || 0;

  try {
    if (req.method === 'GET') {
      switch (String(q.acao || '')) {
        case 'filiais':
          return res.status(200).json({ success: true, data: await listarFiliaisDestino(pool) });
        case 'embarques':
          return res.status(200).json({
            success: true,
            data: await listarEmbarquesOrigem(pool, {
              codcli: q.codcli ? String(q.codcli) : undefined, dtIni: q.dtIni ? String(q.dtIni) : undefined,
              dtFim: q.dtFim ? String(q.dtFim) : undefined,
            }),
          });
        case 'faturas':
          return res.status(200).json({ success: true, data: await faturasDoEmbarque(pool, codemb) });
        case 'disponiveis':
          if (!q.codcli || !q.dtIni || !q.dtFim) throw new EmbarqueErro('Informe a unidade e o período.');
          return res.status(200).json({ success: true, data: await faturasDisponiveis(pool, String(q.codcli), String(q.dtIni), String(q.dtFim)) });
        case 'chave':
          return res.status(200).json({ success: true, data: await faturaPorChave(pool, String(q.codcli || ''), String(q.chave || '')) });
        case 'envio': {
          const r = await pool.query(
            `SELECT et.*, tr.nome AS nome_transp FROM dbembarque_transp et LEFT JOIN dbtransp tr ON tr.codtransp = et.codtransp
              WHERE et.codemb = $1 ORDER BY et.nro DESC LIMIT 1`, [codemb]);
          return res.status(200).json({ success: true, data: r.rows[0] || null });
        }
        case 'relatorio1':
          return res.status(200).json({ success: true, data: await relatorioPorItem(pool, codemb) });
        case 'relatorio2':
          return res.status(200).json({ success: true, data: await relatorioPorNota(pool, codemb) });
        case 'xml': {
          const t = await dadosEnvio(pool, codemb);
          const xml = await gerarXmlEmbarque(pool, codemb, t.nro);
          res.setHeader('Content-Type', 'application/xml; charset=utf-8');
          res.setHeader('Content-Disposition', `attachment; filename="${t.filename}.xml"`);
          return res.status(200).send(xml);
        }
        case 'pdf': {
          const t = await dadosEnvio(pool, codemb);
          const pdf = await gerarPdfEmbarque(pool, codemb, t.nro);
          res.setHeader('Content-Type', 'application/pdf');
          res.setHeader('Content-Disposition', `inline; filename="${t.filename}.pdf"`);
          return res.status(200).send(pdf);
        }
        default:
          throw new EmbarqueErro('Consulta inválida.');
      }
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', ['GET', 'POST']);
      return res.status(405).json({ success: false, message: 'Método não permitido' });
    }

    const b = req.body || {};
    const cookies = parseCookies({ req });
    if (b.acao === 'reenviar') {
      const t = await dadosEnvio(pool, codemb);
      const r = await enviarEmailEmbarque(pool, codemb, t.nro);
      return res.status(200).json({
        success: r.enviado, enviado: r.enviado,
        message: r.enviado ? 'Embarque enviado por e-mail.' : `Não foi possível enviar o e-mail: ${r.erro}`,
      });
    }

    const client = await pool.connect();
    let envio: { nro: number } | null = null;
    try {
      const usr = await resolverCodusrDelphi(req, client, b.username || cookies.userName).catch(() => ({ login: '', codusr: null }));
      await client.query('BEGIN');
      let resposta: any;
      if (b.acao === 'embarcar') {
        const r = await embarcarFaturas(client, { codcli: String(b.codcli || ''), codemb: b.codemb ? Number(b.codemb) : null, codfats: b.codfats || [], confirmarEnviado: !!b.confirmarEnviado });
        resposta = {
          data: r,
          message: r.embarcadas.length
            ? `${r.embarcadas.length} fatura(s) embarcada(s). Embarque Nº ${r.codemb}.` + (r.recusadas.length ? ` ${r.recusadas.length} recusada(s).` : '')
            : 'Nenhuma fatura embarcada.',
        };
      } else if (b.acao === 'excluir-fatura') {
        const n = await excluirFaturaEmbarque(client, codemb, b.codfats || [], !!b.confirmarEnviado);
        resposta = { message: `${n} fatura(s) excluída(s) do embarque.` };
      } else if (b.acao === 'excluir') {
        await excluirEmbarqueOrigem(client, codemb);
        resposta = { message: `Embarque ${codemb} excluído.` };
      } else if (b.acao === 'enviar') {
        const r = await registrarEnvio(client, {
          codemb, codtransp: String(b.codtransp || ''), dtsaida: String(b.dtsaida || ''), dtviaja: String(b.dtviaja || ''),
          previsao: b.previsao, lacre: b.lacre, conteiner: b.conteiner, obs: b.obs,
          emails: Array.isArray(b.emails) ? b.emails : String(b.emails || '').split(/[;,\s]+/), sender: b.sender,
        }, usr.codusr);
        envio = { nro: r.nro };
        resposta = { data: { nro: r.nro, filename: r.filename } };
      } else {
        throw new EmbarqueErro('Ação inválida.');
      }
      await client.query('COMMIT');
      if (envio) {
        const e = await enviarEmailEmbarque(pool, codemb, envio.nro);
        resposta.enviado = e.enviado;
        resposta.message = e.enviado
          ? `Embarque ${codemb} enviado por e-mail com o XML e o relatório.`
          : `Embarque salvo para envio, mas o e-mail falhou: ${e.erro}. Use "Reenviar" ou baixe o XML.`;
      }
      return res.status(200).json({ success: true, ...resposta });
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  } catch (e: any) {
    if (e instanceof EmbarqueErro) {
      return res.status(e.status).json({ success: false, message: e.message, codigo: e.codigo, itens: (e as any).itens });
    }
    console.error('Erro no embarque (origem):', e);
    return res.status(500).json({ success: false, message: e?.message || 'Erro no embarque' });
  }
}
