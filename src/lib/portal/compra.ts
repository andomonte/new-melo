/**
 * Portal do Cliente — Nova compra. O pedido do portal É uma venda: passa pelas mesmas rotas da
 * Nova Venda (validarCredito e finalizarVenda), que cuidam de estoque, impostos, débito,
 * promoção e fila do pré-pedido. Preço, total e regras são calculados aqui, no servidor:
 * da tela só vêm o código, a quantidade e as escolhas de pagamento e entrega.
 *
 * Título vencido e compra a prazo: a venda entra BLOQUEADA (status B) e segue o fluxo normal de
 * venda bloqueada / solicitação de crédito. Comissão: vendedor do cadastro do cliente.
 */
import type { NextApiRequest } from 'next';
import type { PoolClient } from 'pg';
import { analisarVenda, montarPayloadVenda, type EstadoPagamento } from '@/lib/vendaExterna/regras';
import { chamarRota } from '@/lib/vendaExterna/chamarRota';
import { motivoBloqueio } from '@/lib/vendas/analiseCreditoCliente';
import { creditoVigente } from '@/lib/vendas/creditoTemporario';
import finalizarVenda from '@/pages/api/vendas/postgresql/finalizarVenda';
import validarCredito from '@/pages/api/vendas/postgresql/validarCredito';
import type { SessaoPortal } from './acesso';
import { auditar, central, ErroPortal, ipDe, poolFilial } from './base';
import { ARMAZEM, produtosPorCodigo, promocoesVigentes, promoVale, tabelaDoCliente } from './catalogo';

export const PEDIDO_MINIMO_PADRAO = 150;
const CATEGORIA_PRAZO = 'CARRO/MOTO/LUBRIFICANTES'; // padrão da Nova Venda
const round2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;

export const ENTREGAS = {
  MELO: { nome: 'Entrega da Melo (endereço do cadastro)', codtptransp: '002', descr: 'CARRO (MELO)' },
  BALCAO: { nome: 'Retirar no balcão', codtptransp: '001', descr: 'CLIENTE RETIRA' },
  TRANSPORTADORA: { nome: 'Transportadora', codtptransp: '006', descr: 'RODOVIARIO' },
} as const;
type Entrega = keyof typeof ENTREGAS;

export interface ConfigCliente {
  pedidoMinimo: number;
  boleto: boolean;
  pix: boolean;
  horarioComercial: boolean;
}

export async function configDoCliente(filial: string, codcli: string): Promise<ConfigCliente> {
  const r = await central().query(
    `SELECT pedido_minimo, permite_boleto, permite_pix, horario_comercial
       FROM db_manaus.portal_cliente_config WHERE filial = $1 AND codcli = $2`,
    [filial, codcli],
  );
  const c = r.rows[0];
  return {
    pedidoMinimo: c ? Number(c.pedido_minimo) : PEDIDO_MINIMO_PADRAO,
    boleto: c ? c.permite_boleto : true,
    pix: c ? c.permite_pix : true,
    horarioComercial: c ? c.horario_comercial : false,
  };
}

/** Limite, saldo (com crédito temporário) e títulos vencidos do cliente. */
export async function creditoDoCliente(db: PoolClient, codcli: string) {
  const [m, temp, cli] = [
    await motivoBloqueio(db, codcli, 0),
    await creditoVigente(db, codcli),
    (await db.query(
      `SELECT codcli, nome, nomefant, status, claspgto, btrim(COALESCE(codvend, '')) AS codvend, prvenda FROM dbclien WHERE codcli = $1`,
      [codcli],
    )).rows[0],
  ];
  if (!m || !cli) throw new ErroPortal('Cadastro do cliente não encontrado. Fale com a Melo.', 409);
  const classe = String(cli.claspgto || '').trim().toUpperCase();
  return {
    cli,
    classe,
    limite: m.limite,
    debito: m.debito,
    saldo: round2(m.saldo + (temp?.disponivel || 0)),
    vencidos: m.qtdVencidos,
    valorVencido: m.valorVencido,
    diasAtraso: m.diasAtraso,
    soAvista: ['V', 'D'].includes(classe) || String(cli.status || '').trim() === '4',
    impedido: ['I', 'B', 'Z'].includes(classe),
  };
}

export interface LinhaPedido {
  codprod: string;
  ref: string;
  nome: string;
  marca: string;
  qtd: number;
  preco: number;
  subtotal: number;
  promo: string | null;
  estoque: number;
  limite: number; // máximo deste item agora (estoque e promoção)
  problema: string | null;
}

export interface FormaPortal { id: string; nome: string }
export interface RegraPortal { texto: string; tipo: 'ok' | 'aviso' | 'erro' }

type LinhaInterna = LinhaPedido & { promoItem: number | null; promoId: number | null };

function lerItens(v: unknown): { codprod: string; qtd: number }[] {
  const m = new Map<string, number>();
  for (const i of Array.isArray(v) ? v.slice(0, 200) : []) {
    const c = String(i?.codprod ?? '').trim();
    const q = Math.floor(Number(i?.qtd));
    if (/^[0-9A-Za-z]{1,10}$/.test(c) && q > 0 && q <= 99999) m.set(c, Math.min(99999, (m.get(c) ?? 0) + q));
  }
  return Array.from(m, ([codprod, qtd]) => ({ codprod, qtd }));
}

async function prazosPorValor(db: PoolClient, total: number): Promise<{ prazo: string; dias: number[] }[]> {
  const r = await db.query(
    `SELECT dias_medio, opcoes_prazo FROM tb_tabela_prazos
      WHERE ativo = TRUE AND categoria = $1 AND valor_min <= $2 AND (valor_max IS NULL OR valor_max >= $2)
      ORDER BY valor_min LIMIT 1`,
    [CATEGORIA_PRAZO, total],
  );
  const f = r.rows[0];
  if (!f) return [];
  return [String(f.dias_medio), ...(f.opcoes_prazo || [])]
    .map((p: string) => ({ prazo: p, dias: p.split('/').map(Number) }))
    .filter((p) => p.dias.length && p.dias.every((d) => d > 0));
}

async function conferir(db: PoolClient, s: SessaoPortal, itensTela: unknown, pagamento: unknown) {
  const itens = lerItens(itensTela);
  const tabela = await tabelaDoCliente(db, s.codcli);
  const cods = itens.map((i) => i.codprod);
  const [prods, promos, cred, cfg] = [
    await produtosPorCodigo(db, cods, tabela),
    cods.length ? await promocoesVigentes(db, s.codcli, tabela, cods) : new Map(),
    await creditoDoCliente(db, s.codcli),
    await configDoCliente(s.filial, s.codcli),
  ];

  // promoção com limite ("Qtd Tot", "Qtd/Cli"): soma o que o pedido leva de todos os itens dela
  const usoPromo = new Map<number, { qtd: number; itens: number }>();
  for (const i of itens) {
    const promo = promos.get(i.codprod);
    if (!prods.has(i.codprod) || !promoVale(promo, i.qtd)) continue;
    const u = usoPromo.get(promo!.idPromocao) ?? { qtd: 0, itens: 0 };
    usoPromo.set(promo!.idPromocao, { qtd: u.qtd + i.qtd, itens: u.itens + 1 });
  }
  const un = (n: number) => `${n.toLocaleString('pt-BR')} un.`;
  let acimaPromo = false;
  let semEstoque = false;

  const linhas: LinhaInterna[] = [];
  for (const i of itens) {
    const p = prods.get(i.codprod);
    if (!p) continue;
    const promo = promos.get(i.codprod);
    const vale = promoVale(promo, i.qtd);
    const preco = vale ? promo!.preco : round2(p.preco);
    let limitePromo: string | null = null;
    if (vale) {
      const u = usoPromo.get(promo!.idPromocao)!;
      if (promo!.maxItem !== null && i.qtd > promo!.maxItem) {
        limitePromo = `Promoção limitada: você pode levar até ${un(promo!.maxItem)} deste item.`;
      } else if (promo!.restante !== null && u.qtd > promo!.restante) {
        limitePromo = u.itens > 1
          ? `Promoção limitada a ${un(promo!.restante)} somando os itens; seu pedido tem ${u.qtd}. Diminua ${u.qtd - promo!.restante}.`
          : `Promoção limitada: você pode levar até ${un(promo!.restante)}`;
      }
    }
    if (limitePromo) acimaPromo = true;
    if (p.disp < i.qtd) semEstoque = true;
    const livre = Math.max(0, Math.floor(p.disp));
    const problema = !(preco > 0)
      ? 'Sem preço na sua tabela. Fale com o seu vendedor.'
      : p.disp <= 0
        ? 'Em falta no momento. Troque por um equivalente.'
        : p.disp < i.qtd
          ? `Temos ${Math.floor(p.disp)} un. agora. Diminua ou complete com um equivalente.`
          : limitePromo;
    linhas.push({
      codprod: p.codprod, ref: p.ref, nome: p.nome, marca: p.marca, qtd: i.qtd, preco,
      subtotal: round2(preco * i.qtd), promo: vale ? promo!.desconto : null, problema, estoque: livre, limite: promo && promo.maximo !== null ? Math.min(livre, promo.maximo) : livre,
      promoItem: vale ? promo!.idItem : null, promoId: vale ? promo!.idPromocao : null,
    });
  }
  const total = round2(linhas.reduce((a, l) => a + l.subtotal, 0));

  // formas liberadas para o cliente: boleto (prazos da tabela pelo valor) e PIX à vista
  const prazos = cfg.boleto && !cred.soAvista && total > 0 ? await prazosPorValor(db, total) : [];
  const formas: (FormaPortal & { pag: EstadoPagamento })[] = prazos.map((p) => ({
    id: `BOLETO ${p.prazo}`,
    nome: `Boleto ${p.prazo} dias`,
    pag: { forma: { id: 'B', descricao: 'BOLETO' }, prazo: p.prazo.replace(/\//g, ' '), prazoDias: p.dias, parcelasCartao: 0 },
  }));
  if (cfg.pix) formas.push({ id: 'PIX', nome: 'PIX à vista', pag: { forma: { id: 'P', descricao: 'PIX' }, prazo: '', prazoDias: [], parcelasCartao: 0 } });
  const forma = formas.find((f) => f.id === pagamento) ?? formas[0] ?? null;
  const aPrazo = !!forma && forma.id !== 'PIX';

  const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const regras: RegraPortal[] = [{ texto: 'Preços da tabela do cliente', tipo: 'ok' }];
  if (cred.impedido || !cred.cli.codvend) {
    regras.push({ texto: 'Seu cadastro precisa de atenção antes de comprar. Fale com a Melo.', tipo: 'erro' });
  }
  regras.push({ texto: `Pedido mínimo de ${brl(cfg.pedidoMinimo)}`, tipo: total >= cfg.pedidoMinimo ? 'ok' : 'erro' });
  if (semEstoque) regras.push({ texto: 'Há item sem estoque para a quantidade pedida', tipo: 'erro' });
  if (acimaPromo) regras.push({ texto: 'Há item acima do limite da promoção', tipo: 'erro' });
  if (linhas.some((l) => !(l.preco > 0))) regras.push({ texto: 'Há item sem preço na sua tabela', tipo: 'erro' });
  if (total > 0 && !forma) regras.push({ texto: 'Nenhuma forma de pagamento liberada para este valor. Fale com a Melo.', tipo: 'erro' });
  if (aPrazo) {
    const saldo = Math.max(cred.saldo, 0);
    regras.push({ texto: `Dentro do limite disponível (${brl(saldo)})`, tipo: total <= saldo ? 'ok' : 'erro' });
    if (cred.vencidos > 0) {
      regras.push({
        texto: `Há ${cred.vencidos} boleto${cred.vencidos > 1 ? 's' : ''} vencido${cred.vencidos > 1 ? 's' : ''}: o pedido entra, mas fica aguardando liberação do Financeiro`,
        tipo: 'aviso',
      });
    }
  }
  const podeEnviar = linhas.length > 0 && !!forma && regras.every((r) => r.tipo !== 'erro');
  return { linhas, total, formas, forma, regras, podeEnviar, cred };
}

/** O que a tela mostra no "Seu pedido". */
export async function conferirPedido(s: SessaoPortal, itens: unknown, pagamento: unknown) {
  const db = await (await poolFilial(s.filial)).connect();
  try {
    const c = await conferir(db, s, itens, pagamento);
    return {
      linhas: c.linhas.map(({ promoItem: _i, promoId: _p, ...l }) => l),
      total: c.total,
      formas: c.formas.map(({ id, nome }) => ({ id, nome })),
      forma: c.forma?.id ?? null,
      regras: c.regras,
      podeEnviar: c.podeEnviar,
    };
  } finally {
    db.release();
  }
}

// Uma venda do portal por vez neste servidor: o número da venda é MAX+1 no finalizarVenda.
let fila: Promise<unknown> = Promise.resolve();
function emSerie<T>(fn: () => Promise<T>): Promise<T> {
  const p = fila.then(fn, fn);
  fila = p.catch(() => undefined);
  return p;
}

export const numeroPedido = (id: number) => `P-${String(id).padStart(6, '0')}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function enviarPedido(req: NextApiRequest, s: SessaoPortal) {
  const b = req.body ?? {};
  const uuid = String(b.uuid ?? '');
  if (!UUID.test(uuid)) throw new ErroPortal('Pedido sem identificação. Atualize a página e tente de novo.');
  const entrega: Entrega = b.entrega in ENTREGAS ? b.entrega : 'MELO';
  const observacao = String(b.observacao ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);

  const db = await (await poolFilial(s.filial)).connect();
  let c: Awaited<ReturnType<typeof conferir>>;
  try {
    c = await conferir(db, s, b.itens, b.pagamento);
  } finally {
    db.release();
  }

  // reenvio do mesmo pedido: responde o resultado do primeiro
  const antes = (await central().query(`SELECT * FROM db_manaus.portal_pedido WHERE uuid = $1`, [uuid])).rows[0];
  if (antes) {
    if (antes.usuario_id !== s.usuarioId) throw new ErroPortal('Este pedido pertence a outro usuário.', 403);
    if (antes.status === 'ENVIADO') return resultado(antes);
    if (antes.status === 'PROCESSANDO') throw new ErroPortal('Este pedido já está sendo enviado. Veja em Meus pedidos.', 409);
  }

  if (!c.podeEnviar || !c.forma || b.pagamento !== c.forma.id) throw new ErroPortal('Ajuste o pedido para enviar.', 409, { conferir: true });
  if (Math.abs(Number(b.total) - c.total) > 0.005) {
    throw new ErroPortal('Os preços mudaram desde que você montou o pedido. Confira o novo total e envie de novo.', 409, { conferir: true });
  }

  const itensPedidos = c.linhas.map(({ codprod, ref, nome, marca, qtd, preco }) => ({ codprod, ref, nome: nome.slice(0, 120), marca, qtd, preco }));
  const reg = antes
    ? await central().query(
        `UPDATE db_manaus.portal_pedido SET status = 'PROCESSANDO', itens = $2, pagamento = $3, entrega = $4, observacao = $5, total = $6, mensagem = NULL
          WHERE uuid = $1 AND status IN ('RECUSADO', 'ERRO') RETURNING id`,
        [uuid, JSON.stringify(itensPedidos), c.forma.nome, entrega, observacao || null, c.total],
      )
    : await central().query(
        `INSERT INTO db_manaus.portal_pedido (uuid, filial, codcli, usuario_id, itens, pagamento, entrega, observacao, total)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (uuid) DO NOTHING RETURNING id`,
        [uuid, s.filial, s.codcli, s.usuarioId, JSON.stringify(itensPedidos), c.forma.nome, entrega, observacao || null, c.total],
      );
  const id: number | undefined = reg.rows[0]?.id;
  if (!id) throw new ErroPortal('Este pedido já está sendo enviado. Veja em Meus pedidos.', 409);
  const numero = numeroPedido(id);

  const encerrar = (status: string, mensagem: string | null, x: { codvenda?: string; nrovenda?: string; motivo?: string | null } = {}) =>
    central().query(
      `UPDATE db_manaus.portal_pedido SET status = $2, mensagem = $3, codvenda = $4, nrovenda = $5, motivo_bloqueio = $6 WHERE id = $1 RETURNING *`,
      [id, status, mensagem, x.codvenda ?? null, x.nrovenda ?? null, x.motivo ?? null],
    );
  const recusar = async (interna: string, paraCliente: string): Promise<never> => {
    await encerrar('RECUSADO', interna);
    await auditar({ evento: 'PEDIDO_RECUSADO', filial: s.filial, codcli: s.codcli, usuarioId: s.usuarioId, autor: s.email, ip: ipDe(req), detalhe: `${numero}: ${interna}` });
    throw new ErroPortal(paraCliente, 409, { conferir: true });
  };

  try {
    // crédito pela regra da Nova Venda, de novo, na hora do envio
    const cred = await chamarRota(validarCredito as any, {
      filial: s.filial,
      body: { codcli: s.codcli, valorSolicitado: c.total, formaPagamento: c.forma.pag.forma!.descricao },
    });
    let motivo: string | null = null;
    if (cred.data?.passou !== 'OK') {
      if (cred.data?.status === 'Títulos Atrasados') {
        const dias = Number(cred.data.diasAtraso) || c.cred.diasAtraso;
        motivo = dias > 0 ? `Título vencido há ${dias} dia(s)` : 'Título vencendo hoje';
      } else {
        await recusar(cred.data?.mensagem || cred.data?.error || 'Crédito não conferido', 'Este pedido não pode ser enviado agora. Fale com o seu vendedor.');
      }
    }

    const cli = c.cred.cli;
    const cliente = {
      codcli: s.codcli, nome: cli.nome || '', nomefant: cli.nomefant || '', cpfcgc: '', tipo: '', prvenda: String(cli.prvenda ?? ''),
      claspgto: c.cred.classe, status: String(cli.status || ''), limite: c.cred.limite, debito: c.cred.debito, saldo: c.cred.saldo,
      codvend: cli.codvend, atraso: 0,
    };
    const itens = c.linhas.map((l) => ({ codprod: l.codprod, ref: l.ref, descr: l.nome, marca: l.marca, qtd: l.qtd, prunit: l.preco, prvenda_original: l.preco, disp: l.qtd }));
    const payload: any = montarPayloadVenda({
      cliente, itens, pag: c.forma.pag, armId: ARMAZEM,
      analise: analisarVenda({ cliente, itens, pag: c.forma.pag }),
      usuario: { usuario: 'PORTAL', codusr: '' },
      obs: [`PORTAL ${numero}`, ENTREGAS[entrega].nome.toUpperCase(), observacao].filter(Boolean).join(' | '),
      transporte: ENTREGAS[entrega],
    });
    // sem operador: a venda e a comissão são do vendedor do cadastro
    payload.header.codusr = Number(cli.codvend) || cli.codvend;
    payload.header.bloqueada = motivo ? 'S' : 'N';
    payload.itens.forEach((it: any, n: number) => {
      const l = c.linhas[n];
      if (!l.promoItem) return;
      it.id_promocao_item = l.promoItem;
      it.promocao_id = l.promoId;
      it.promoQty = l.qtd;
    });

    const gravar = () => chamarRota(finalizarVenda as any, { filial: s.filial, body: payload });
    const r = await emSerie(async () => {
      const t = await gravar();
      return !t.data?.ok && /duplicate key|23505/i.test(String(t.data?.error || '')) ? gravar() : t;
    });
    if (!r.data?.ok) {
      const erro = String(r.data?.error || 'Falha ao gravar a venda.');
      if (/ESTOQUE|BLOQUEADO PARA INVENT/i.test(erro)) await recusar(erro, 'Um dos itens acabou de ficar sem estoque. Confira o pedido e envie de novo.');
      if (/promoção/i.test(erro)) await recusar(erro, 'O limite da promoção acabou de mudar. Confira as quantidades e envie de novo.');
      if (r.status === 400) await recusar(erro, 'Um dos preços mudou. Confira o pedido e envie de novo.');
      throw new Error(erro);
    }
    const p = (await encerrar('ENVIADO', null, { codvenda: r.data.codvenda, nrovenda: r.data.nrovenda, motivo })).rows[0];
    await auditar({ evento: 'PEDIDO', filial: s.filial, codcli: s.codcli, usuarioId: s.usuarioId, autor: s.email, ip: ipDe(req), detalhe: `${numero} → venda ${r.data.codvenda}${motivo ? ` (bloqueada: ${motivo})` : ''}` });
    return resultado(p);
  } catch (e: any) {
    if (e instanceof ErroPortal) throw e;
    // finalizarVenda roda em transação: se falhou, nada foi gravado e dá para reenviar
    await encerrar('ERRO', String(e?.message || e)).catch(() => undefined);
    throw e;
  }
}

function resultado(p: any) {
  return { numero: numeroPedido(p.id), codvenda: p.codvenda as string, bloqueada: !!p.motivo_bloqueio };
}
