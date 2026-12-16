/**
 * Portal do Cliente — Meus pedidos: todas as vendas do cliente nos últimos 12 meses (as feitas
 * pelo portal aparecem com o número P-…), com etapas, itens, nota fiscal e XML. Só servidor.
 * Toda consulta filtra pelo codcli da sessão.
 */
import type { PoolClient } from 'pg';
import type { SessaoPortal } from './acesso';
import { central, ErroPortal, poolFilial } from './base';
import { numeroPedido } from './compra';

export const ETAPAS = ['Recebido', 'Liberado', 'Em separação', 'Faturado', 'Entregue'];

const VENDA = `
  SELECT v.codvenda, to_char(v.data, 'DD/MM/YYYY HH24:MI') AS data, to_char(v.data, 'DD/MM HH24:MI') AS data_curta,
         v.total::float AS total, btrim(COALESCE(v.status, '')) AS status, v.statuspedido::text AS fase,
         COALESCE(v.cancel, 'N') = 'S' OR btrim(COALESCE(v.status, '')) = 'C' AS cancelada,
         NULLIF(btrim(v.forma_pgto), '') AS forma, NULLIF(btrim(v.obsfat), '') AS obsfat, btrim(COALESCE(v.prazo, '')) AS prazo,
         to_char(v.inicioseparacao, 'DD/MM HH24:MI') AS separacao,
         (SELECT COUNT(*)::int FROM dbitvenda i WHERE i.codvenda = v.codvenda) AS itens,
         f.codfat, f.nroform AS nf, to_char(f.data, 'DD/MM') AS faturado_em,
         (SELECT to_char(a.dt_conclusao, 'DD/MM HH24:MI') FROM dbanalise_liberacao a
           WHERE a.codvenda = v.codvenda AND a.resultado = 'LIBERADA' ORDER BY a.id DESC LIMIT 1) AS liberada_em
    FROM dbvenda v
    LEFT JOIN LATERAL (
      SELECT fa.codfat, fa.nroform, fa.data
        FROM (SELECT codfat FROM fatura_venda WHERE codvenda = v.codvenda
              UNION SELECT codfat FROM dbprodfat WHERE codvenda = v.codvenda) x
        JOIN dbfatura fa ON fa.codfat = x.codfat
       WHERE COALESCE(fa.cancel, 'N') <> 'S' AND fa.codcli = v.codcli
       ORDER BY fa.codfat DESC LIMIT 1
    ) f ON true`;

/** Etapa 0–4 da venda; -1 = cancelada. "Entregue" ainda não é registrada pelo sistema. */
export function etapaDaVenda(v: { cancelada: boolean; status: string; fase: string | null; codfat?: string | null }): number {
  if (v.cancelada) return -1;
  if (v.status === 'F' || v.codfat) return 3;
  if (v.status === 'B') return 0;
  if (['2', '3', '4', '5'].includes(String(v.fase || ''))) return 2;
  return 1;
}

function pagamentoTexto(v: any): string {
  const t = String(v.obsfat || v.forma || '').toUpperCase();
  if (/^BOLETO/.test(t)) {
    const dias = (t.match(/\d+/g) ?? []).join('/');
    return dias ? `Boleto ${dias}` : 'Boleto';
  }
  if (t.includes('CARTAO') || t.includes('CARTÃO')) return 'Cartão';
  if (/PIX/.test(String(v.forma || '').toUpperCase())) return 'PIX à vista';
  if (t.includes('VISTA') || t.includes('DINHEIRO')) return 'À vista';
  // vendas antigas: prazo "007 000 000 …" = dias das parcelas
  const dias = (String(v.prazo).match(/\d{1,3}/g) ?? []).map(Number).filter((n) => n > 0);
  return dias.length ? `${dias.join('/')} dias` : '';
}

const nfCurta = (nf: string | null) => (nf ? String(nf).replace(/^0+(?=\d{6})/, '') : null);

async function pedidosPortal(s: SessaoPortal, codvendas: string[]) {
  const r = await central().query(
    `SELECT * FROM db_manaus.portal_pedido WHERE filial = $1 AND codcli = $2 AND codvenda = ANY($3::text[])`,
    [s.filial, s.codcli, codvendas],
  );
  return new Map(r.rows.map((p: any) => [p.codvenda as string, p]));
}

function resumir(v: any, p: any) {
  const etapa = etapaDaVenda(v);
  return {
    codvenda: v.codvenda as string,
    numero: p ? numeroPedido(p.id) : `Venda ${Number(v.codvenda)}`,
    data: v.data as string,
    total: v.total as number,
    itens: v.itens as number,
    pagamento: p?.pagamento || pagamentoTexto(v),
    etapa,
    situacao: etapa < 0 ? 'Cancelado' : etapa === 0 ? 'Aguardando liberação' : ETAPAS[etapa] + (etapa === 3 && v.nf ? ` · NF ${nfCurta(v.nf)}` : ''),
  };
}

export async function listarPedidos(s: SessaoPortal, limite = 60) {
  const db = await poolFilial(s.filial);
  const r = await db.query(
    `${VENDA}
      WHERE v.codcli = $1 AND v.data >= CURRENT_DATE - interval '12 months'
      ORDER BY v.data DESC, v.codvenda DESC LIMIT $2`,
    [s.codcli, limite],
  );
  const pp = await pedidosPortal(s, r.rows.map((v: any) => v.codvenda));
  // cancelada só interessa quando o cliente pediu pelo portal
  return r.rows.filter((v: any) => !v.cancelada || pp.has(v.codvenda)).map((v: any) => resumir(v, pp.get(v.codvenda)));
}

/** Quantos pedidos estão em andamento (recebido, liberado ou em separação) nos últimos 60 dias. */
export async function pedidosAndamento(s: SessaoPortal, db: PoolClient) {
  const r = await db.query(
    `SELECT btrim(COALESCE(status, '')) AS status, statuspedido::text AS fase FROM dbvenda
      WHERE codcli = $1 AND data >= CURRENT_DATE - 60 AND COALESCE(cancel, 'N') <> 'S'
        AND btrim(COALESCE(status, '')) NOT IN ('F', 'C')`,
    [s.codcli],
  );
  const n = [0, 0, 0];
  for (const v of r.rows) n[Math.max(0, etapaDaVenda({ ...v, cancelada: false }))] += 1;
  return { total: n[0] + n[1] + n[2], aguardando: n[0], liberados: n[1], separacao: n[2] };
}

async function vendaDoCliente(s: SessaoPortal, db: PoolClient, codvenda: string) {
  const r = await db.query(`${VENDA} WHERE v.codvenda = $1 AND v.codcli = $2`, [codvenda, s.codcli]);
  if (!r.rows[0]) throw new ErroPortal('Pedido não encontrado.', 404);
  return r.rows[0];
}

export async function detalharPedido(s: SessaoPortal, codvenda: string) {
  const db = await (await poolFilial(s.filial)).connect();
  try {
    const v = await vendaDoCliente(s, db, codvenda);
    const p = (await pedidosPortal(s, [codvenda])).get(codvenda);
    const base = resumir(v, p);
    const it = await db.query(
      `SELECT btrim(i.codprod) AS codprod, i.ref, i.descr AS nome, i.qtd::float AS qtd, i.prunit::float AS preco,
              (SELECT SUM(pf.qtde)::float FROM dbprodfat pf
                WHERE pf.codfat = $2 AND pf.codprod = i.codprod AND pf.codvenda = i.codvenda) AS faturado
         FROM dbitvenda i WHERE i.codvenda = $1 ORDER BY i.nritem::text, i.descr`,
      [codvenda, v.codfat],
    );
    const pedido = new Map<string, any>((p?.itens ?? []).map((x: any) => [String(x.codprod), x]));
    const itens = it.rows.map((x: any) => ({
      codprod: x.codprod as string,
      nome: String(x.nome || '').trim(),
      ref: String(x.ref || '').trim(),
      pedido: Number(pedido.get(x.codprod)?.qtd ?? x.qtd),
      atendido: Number(x.faturado ?? x.qtd),
      valor: Number(x.faturado ?? x.qtd) * Number(x.preco),
    }));
    const nota = v.codfat ? await notaDaFatura(db, s.codcli, v.codfat) : null;
    const num = Number(codvenda);
    const nf = nfCurta(v.nf);
    const mensagem =
      base.etapa < 0
        ? `A venda ${num} foi cancelada.`
        : base.etapa === 0
          ? `Recebido como venda ${num}, com os itens já reservados. Está aguardando liberação${p?.motivo_bloqueio ? ` (${String(p.motivo_bloqueio).toLowerCase()})` : ''}: com o boleto pago ou a liberação do Financeiro, segue para separação.`
          : base.etapa === 1
            ? `Venda ${num} liberada. Aguardando a separação no armazém.`
            : base.etapa === 2
              ? `Venda ${num} em separação no armazém.`
              : nf
                ? `Faturado na NF ${nf}.${nota?.pdf ? ' A nota e o XML estão disponíveis abaixo.' : ' Para receber a nota, fale com o seu vendedor.'}`
                : `Venda ${num} faturada.`;
    return {
      ...base,
      mensagem,
      etapas: ETAPAS.map((nome, i) => ({
        nome,
        feita: i <= base.etapa,
        detalhe: i === 0 ? `${v.data_curta} · venda ${num}`
          : i === 1 ? (base.etapa === 0 ? 'aguardando o Financeiro' : base.etapa >= 1 ? v.liberada_em || v.data_curta : '')
          : i === 2 ? (v.separacao ? `desde ${v.separacao}` : '')
          : i === 3 && v.codfat ? [v.faturado_em, nf && `NF ${nf}`].filter(Boolean).join(' · ')
          : '',
      })),
      itens,
      codfat: v.codfat as string | null,
      temDanfe: !!nota?.pdf,
      temXml: !!nota?.xml,
      podeCancelar: base.etapa === 0 && !p?.cancelamento_pedido,
      cancelamentoPedido: !!p?.cancelamento_pedido && base.etapa >= 0,
    };
  } finally {
    db.release();
  }
}

/** "Pedir cancelamento ao vendedor": só registra o pedido; quem cancela é a Melo. */
export async function pedirCancelamento(s: SessaoPortal, codvenda: string) {
  const db = await (await poolFilial(s.filial)).connect();
  try {
    const v = await vendaDoCliente(s, db, codvenda);
    if (etapaDaVenda(v) !== 0) throw new ErroPortal('Este pedido já foi liberado. Fale com o seu vendedor.', 409);
  } finally {
    db.release();
  }
  const r = await central().query(
    `UPDATE db_manaus.portal_pedido SET cancelamento_pedido = COALESCE(cancelamento_pedido, now())
      WHERE filial = $1 AND codcli = $2 AND codvenda = $3 RETURNING id`,
    [s.filial, s.codcli, codvenda],
  );
  if (!r.rowCount) throw new ErroPortal('Esta venda não foi feita pelo portal. Fale com o seu vendedor.', 409);
  return numeroPedido(r.rows[0].id);
}

// ───────────────────────────── nota fiscal

async function notaDaFatura(db: PoolClient, codcli: string, codfat: string) {
  const r = await db.query(
    `SELECT n.chave, n.imagem IS NOT NULL AS pdf, n.xmlremessa IS NOT NULL AS xml
       FROM dbfat_nfe n JOIN dbfatura f ON f.codfat = n.codfat
      WHERE n.codfat = $1 AND f.codcli = $2 AND n.status = '100' ORDER BY n.data DESC LIMIT 1`,
    [codfat, codcli],
  );
  return r.rows[0] as { chave: string; pdf: boolean; xml: boolean } | undefined;
}

/** DANFE (PDF) ou XML autorizado (nfeProc) de uma fatura do próprio cliente. */
export async function arquivoDaNota(s: SessaoPortal, codfat: string, tipo: 'pdf' | 'xml') {
  const r = await (await poolFilial(s.filial)).query(
    `SELECT n.chave, ${tipo === 'pdf' ? 'n.imagem' : 'n.xmlremessa, n.xmlretorno'}
       FROM dbfat_nfe n JOIN dbfatura f ON f.codfat = n.codfat
      WHERE n.codfat = $1 AND f.codcli = $2 AND n.status = '100' ORDER BY n.data DESC LIMIT 1`,
    [codfat, s.codcli],
  );
  const n = r.rows[0];
  if (!n) throw new ErroPortal('Nota fiscal não encontrada.', 404);
  const nome = String(n.chave || codfat).replace(/\D/g, '');
  if (tipo === 'pdf') {
    if (!n.imagem) throw new ErroPortal('O PDF desta nota não está disponível. Fale com o seu vendedor.', 404);
    return { nome: `DANFE-${nome}.pdf`, tipo: 'application/pdf', conteudo: n.imagem as Buffer };
  }
  const nfe = /<NFe[\s>][\s\S]*<\/NFe>/.exec(String(n.xmlremessa || ''))?.[0];
  const prot = /<protNFe[\s>][\s\S]*?<\/protNFe>/.exec(String(n.xmlretorno || ''))?.[0];
  if (!nfe || !prot) throw new ErroPortal('O XML desta nota não está disponível. Fale com o seu vendedor.', 404);
  const xml = `<?xml version="1.0" encoding="UTF-8"?><nfeProc versao="4.00" xmlns="http://www.portalfiscal.inf.br/nfe">${nfe}${prot}</nfeProc>`;
  return { nome: `NFe-${nome}.xml`, tipo: 'application/xml; charset=utf-8', conteudo: Buffer.from(xml, 'utf8') };
}
