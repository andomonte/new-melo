/**
 * Portal do Cliente — Financeiro: títulos do cliente (dbreceb), 2ª via do boleto, linha digitável
 * e comprovante. Só servidor; toda consulta filtra pelo codcli da sessão.
 * dbreceb: valor_pgto = valor do título; valor_rec = recebido; rec 'S' = recebido.
 */
import { gerarBoletoFebraban, CONFIG_BOLETO } from '@/lib/boleto/febraban';
import { digitoNossoNumero } from '@/lib/boleto/nossoNumero';
import { renderHtmlToPdf } from '@/lib/danfe/renderHtmlToPdf';
import { chamarRota } from '@/lib/vendaExterna/chamarRota';
import boletoRota from '@/pages/api/faturamento/boleto';
import type { SessaoPortal } from './acesso';
import { ErroPortal, poolFilial } from './base';
import { creditoDoCliente } from './compra';

const COLUNAS = `r.cod_receb, COALESCE(NULLIF(btrim(r.nro_doc), ''), r.cod_receb) AS documento, r.cod_fat,
  regexp_replace(COALESCE(f.nroform, ''), '^0+(?=[0-9]{6})', '') AS nf,
  to_char(r.dt_venc, 'DD/MM/YYYY') AS vencimento, r.valor_pgto::float AS valor, COALESCE(r.valor_rec, 0)::float AS recebido,
  COALESCE(r.rec, 'N') = 'S' AS pago, to_char(r.dt_pgto, 'DD/MM/YYYY') AS pago_em, CURRENT_DATE - r.dt_venc AS dias,
  btrim(COALESCE(r.forma_fat, '')) AS forma, btrim(COALESCE(r.banco, '')) AS banco, btrim(COALESCE(r.nro_banco, '')) AS nro_banco,
  to_char(r.dt_venc, 'YYYY-MM-DD') AS venc_iso`;
const DE = `FROM dbreceb r LEFT JOIN dbfatura f ON f.codfat = r.cod_fat`;

const temBoleto = (t: any) => !t.pago && t.forma === '2' && !!CONFIG_BOLETO[t.banco] && !!t.nro_banco;

function situacao(t: any): { situacao: string; tipo: 'pago' | 'vencido' | 'aberto' } {
  if (t.pago) return { situacao: t.pago_em ? `Pago em ${t.pago_em.slice(0, 5)}` : 'Pago', tipo: 'pago' };
  const d = Number(t.dias);
  if (d > 0) return { situacao: `Vencido há ${d} dia${d > 1 ? 's' : ''}`, tipo: 'vencido' };
  return { situacao: d === 0 ? 'Vence hoje' : 'A vencer', tipo: 'aberto' };
}

export async function listarTitulos(s: SessaoPortal, codfat?: string) {
  const pool = await poolFilial(s.filial);
  const db = await pool.connect();
  try {
    const c = await creditoDoCliente(db, s.codcli);
    const r = await db.query(
      `(SELECT ${COLUNAS} ${DE}
         WHERE r.codcli = $1 AND COALESCE(r.cancel, 'N') <> 'S' AND COALESCE(r.rec, 'N') <> 'S'
         ORDER BY r.dt_venc LIMIT 300)
       UNION ALL
       (SELECT ${COLUNAS} ${DE}
         WHERE r.codcli = $1 AND COALESCE(r.cancel, 'N') <> 'S' AND r.rec = 'S' AND r.dt_pgto >= CURRENT_DATE - interval '12 months'
         ORDER BY r.dt_pgto DESC LIMIT 100)`,
      [s.codcli],
    );
    const tot = await db.query(
      `SELECT COALESCE(SUM(valor_pgto - COALESCE(valor_rec, 0)), 0)::float AS aberto FROM dbreceb
        WHERE codcli = $1 AND COALESCE(cancel, 'N') <> 'S' AND COALESCE(rec, 'N') <> 'S'`,
      [s.codcli],
    );
    const filtro = codfat?.trim();
    return {
      aberto: Number(tot.rows[0].aberto),
      vencido: c.valorVencido,
      limite: Math.max(c.saldo, 0),
      titulos: r.rows
        .filter((t: any) => !filtro || String(t.cod_fat || '').trim() === filtro)
        .map((t: any) => ({
          id: t.cod_receb as string,
          documento: t.documento as string,
          nf: (t.nf as string) || '—',
          vencimento: t.vencimento as string,
          valor: t.pago ? t.valor : Math.round((t.valor - t.recebido) * 100) / 100,
          ...situacao(t),
          boleto: temBoleto(t),
        })),
    };
  } finally {
    db.release();
  }
}

async function tituloDoCliente(s: SessaoPortal, id: string) {
  const r = await (await poolFilial(s.filial)).query(
    `SELECT ${COLUNAS}, c.nome AS cliente, c.cpfcgc ${DE} JOIN dbclien c ON c.codcli = r.codcli
      WHERE r.cod_receb = $1 AND r.codcli = $2 AND COALESCE(r.cancel, 'N') <> 'S'`,
    [id, s.codcli],
  );
  if (!r.rows[0]) throw new ErroPortal('Título não encontrado.', 404);
  return r.rows[0];
}

export async function linhaDigitavel(s: SessaoPortal, id: string): Promise<string> {
  const t = await tituloDoCliente(s, id);
  if (!temBoleto(t)) throw new ErroPortal('Este título não tem boleto para 2ª via. Fale com a Melo.', 409);
  const dv = digitoNossoNumero(t.banco, t.nro_banco);
  return gerarBoletoFebraban(t.banco, t.nro_banco, dv, t.valor, new Date(`${t.venc_iso}T00:00:00Z`)).linhaDigitavel;
}

/** 2ª via: o mesmo PDF do faturamento. */
export async function boletoPdf(s: SessaoPortal, id: string): Promise<Buffer> {
  const t = await tituloDoCliente(s, id);
  if (!temBoleto(t)) throw new ErroPortal('Este título não tem boleto para 2ª via. Fale com a Melo.', 409);
  const r = await chamarRota(boletoRota as any, { method: 'GET', filial: s.filial, query: { cod_receb: t.cod_receb } });
  if (r.status !== 200 || !r.data) throw new Error(`boleto ${id}: ${r.data?.erro || r.status}`);
  return Buffer.from(r.data);
}

const esc = (v: unknown) => String(v ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);

export async function comprovantePdf(s: SessaoPortal, id: string): Promise<Buffer> {
  const t = await tituloDoCliente(s, id);
  if (!t.pago) throw new ErroPortal('Este título ainda não foi pago.', 409);
  const e = (await (await poolFilial(s.filial)).query(`SELECT nomecontribuinte, cgc FROM dadosempresa LIMIT 1`)).rows[0] ?? {};
  const brl = (v: number) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const linha = (a: string, b: string) => `<tr><td>${a}</td><td><b>${esc(b)}</b></td></tr>`;
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><style>
    body{font-family:Arial,sans-serif;color:#192c3b;margin:18mm;font-size:13px}h1{font-size:20px;margin:0 0 4px}
    table{width:100%;border-collapse:collapse;margin:22px 0}td{padding:10px 0;border-bottom:1px solid #e5eaee}td:first-child{color:#687986;width:38%}
    p{color:#687986;line-height:1.6}</style></head><body>
    <h1>Comprovante de pagamento</h1><div>${esc(e.nomecontribuinte)} · CNPJ ${esc(e.cgc)}</div>
    <table>${linha('Cliente', `${s.codcli} · ${String(t.cliente).trim()}`)}${linha('CNPJ/CPF', String(t.cpfcgc || '').trim())}
    ${linha('Documento', t.documento)}${t.nf ? linha('Nota fiscal', t.nf) : ''}${linha('Vencimento', t.vencimento)}
    ${linha('Valor do título', brl(t.valor))}${linha('Valor recebido', brl(t.recebido))}${linha('Recebido em', t.pago_em || '—')}</table>
    <p>Documento gerado pelo Portal do Cliente a partir da baixa do título no sistema da Melo. Título ${esc(t.cod_receb)}.</p></body></html>`;
  return Buffer.from(await renderHtmlToPdf(html, { landscape: false }));
}
