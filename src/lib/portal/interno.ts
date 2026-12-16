/**
 * Portal Clientes (lado da Melo) — convites, aprovação, permissões, usuários e pedidos do portal.
 * Telas /portal-clientes/acessos e /portal-clientes/pedidos (migration 139). Só servidor.
 */
import type { NextApiRequest } from 'next';
import { podeAcao } from '@/lib/acessos/exigirAcao';
import { getUserFromRequest } from '@/lib/authHelper';
import { filialDaRequisicao } from '@/lib/pg';
import { usuarioPossuiTela } from '@/lib/permissoes';
import { motivoBloqueio } from '@/lib/vendas/analiseCreditoCliente';
import {
  auditar, central, CONVITE_DIAS, emailValido, ErroPortal, hash, ipDe, novoToken, perfilValido, poolFilial, SQL_DOC, urlBase,
} from './base';
import { configDoCliente, numeroPedido } from './compra';
import { emailConvite, emailLiberado, emailMaisInformacoes, emailRecusado } from './emails';
import { etapaDaVenda } from './pedidos';
import { motivoVendaParada } from '@/lib/vendas/filaPrePedido';

export const TELA_ACESSOS = '/portal-clientes/acessos';
export const TELA_PEDIDOS = '/portal-clientes/pedidos';

export interface Interno {
  login: string;
  filial: string;
}

export async function exigirInterno(req: NextApiRequest, tela: string, acao?: string): Promise<Interno> {
  const login = getUserFromRequest(req)?.login_user_login?.trim() || '';
  if (!login) throw new ErroPortal('Usuário não identificado. Entre de novo no SysMelo.', 401);
  if (!(await usuarioPossuiTela(req, tela))) throw new ErroPortal('Sem permissão para esta tela.', 403);
  if (acao && !(await podeAcao(req, tela, acao))) throw new ErroPortal('Sem permissão para esta ação.', 403);
  return { login, filial: filialDaRequisicao(req) || 'MANAUS' };
}

const emailsDe = (c: any) =>
  Array.from(
    new Set(`${c.email || ''};${c.emailnfe || ''};${c.extras || ''}`.split(/[;,\s]+/).map(emailValido).filter(Boolean)),
  ) as string[];

// ───────────────────────────── clientes para convidar

export async function buscarClientes(u: Interno, termo: string) {
  const t = termo.trim();
  if (t.length < 2) return [];
  const db = await poolFilial(u.filial);
  const doc = t.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const r = await db.query(
    `SELECT c.codcli, btrim(c.nome) AS nome, c.cpfcgc AS documento, c.email, c.emailnfe, c.claspgto,
            (SELECT string_agg(e.email, ';') FROM dbclien_email e WHERE e.codcli = c.codcli) AS extras
       FROM dbclien c
      WHERE c.codcli <> '99999'
        AND (c.nome ILIKE $1 OR c.nomefant ILIKE $1 OR c.codcli = $2
             OR ($3 <> '' AND ${SQL_DOC('c.cpfcgc')} LIKE $3 || '%'))
      ORDER BY (c.codcli = $2) DESC, (COALESCE(c.claspgto, '') = 'I'), c.nome LIMIT 15`,
    [
      `%${t.replace(/[\\%_]/g, (c) => `\\${c}`)}%`,
      /^\d{1,5}$/.test(t) ? t.padStart(5, '0') : t,
      /\d{6,}/.test(doc) ? doc : '',
    ],
  );
  return r.rows.map((c: any) => ({
    codcli: c.codcli,
    nome: c.nome,
    documento: String(c.documento || '').trim(),
    inativo: c.claspgto === 'I',
    emails: emailsDe(c),
  }));
}

// ───────────────────────────── convite

export async function convidar(req: NextApiRequest, u: Interno, b: any) {
  const email = emailValido(b?.email);
  const codcli = String(b?.codcli ?? '').trim();
  const perfil = perfilValido(b?.perfil);
  if (!codcli) throw new ErroPortal('Escolha o cliente.');
  if (!email) throw new ErroPortal('Informe um e-mail válido.');
  const cli = (
    await (await poolFilial(u.filial)).query(
      `SELECT btrim(nome) AS nome, ${SQL_DOC('cpfcgc')} AS doc, btrim(COALESCE(codvend, '')) AS codvend FROM dbclien WHERE codcli = $1`,
      [codcli],
    )
  ).rows[0];
  if (!cli || codcli === '99999') throw new ErroPortal('Cliente não encontrado nesta filial.', 404);
  if (![11, 14].includes(cli.doc.length)) {
    throw new ErroPortal('Este cliente está sem CNPJ/CPF válido no cadastro. Corrija antes de convidar.');
  }
  const existe = await central().query(
    `SELECT 1 FROM db_manaus.portal_usuario WHERE lower(email) = $1 AND situacao <> 'RECUSADO'`,
    [email],
  );
  if (existe.rowCount) throw new ErroPortal('Este e-mail já tem acesso ao portal.', 409);

  // convite novo substitui o anterior do mesmo e-mail
  await central().query(
    `UPDATE db_manaus.portal_convite SET cancelado_em = now()
      WHERE lower(email) = $1 AND usado_em IS NULL AND cancelado_em IS NULL`,
    [email],
  );
  const token = novoToken();
  const base = urlBase(req);
  const c = (
    await central().query(
      `INSERT INTO db_manaus.portal_convite (filial, codcli, email, perfil, token_hash, url_base, criado_por, vence_em)
       VALUES ($1,$2,$3,$4,$5,$6,$7, now() + make_interval(days => $8))
       RETURNING id, to_char(vence_em AT TIME ZONE 'America/Manaus', 'DD/MM/YYYY') AS vence`,
      [u.filial, codcli, email, perfil, hash(token), base, u.login, CONVITE_DIAS],
    )
  ).rows[0];
  const url = `${base}/portal/convite/${token}`;
  let erroEmail: string | null = null;
  try {
    await emailConvite(email, { empresa: cli.nome, url, venceEm: c.vence });
  } catch (e: any) {
    console.error('portal: e-mail de convite', e);
    erroEmail = String(e?.message || e).slice(0, 300);
    await central().query(`UPDATE db_manaus.portal_convite SET email_erro = $2 WHERE id = $1`, [c.id, erroEmail]);
  }
  await auditar({
    evento: 'CONVITE', filial: u.filial, codcli, autor: u.login, ip: ipDe(req),
    detalhe: `${email} (${perfil})${erroEmail ? ' — o e-mail não saiu' : ''}`,
  });
  return { url, venceEm: c.vence, emailEnviado: !erroEmail, semVendedor: !cli.codvend };
}

export async function cancelarConvite(u: Interno, id: number) {
  const r = await central().query(
    `UPDATE db_manaus.portal_convite SET cancelado_em = now()
      WHERE id = $1 AND filial = $2 AND usado_em IS NULL AND cancelado_em IS NULL RETURNING codcli, email`,
    [id, u.filial],
  );
  if (!r.rowCount) throw new ErroPortal('Este convite já foi usado ou cancelado.', 409);
  await auditar({ evento: 'CONVITE_CANCELADO', filial: u.filial, codcli: r.rows[0].codcli, autor: u.login, detalhe: r.rows[0].email });
}

// ───────────────────────────── lista e detalhe

const DATA = (c: string) => `to_char(${c} AT TIME ZONE 'America/Manaus', 'DD/MM HH24:MI')`;

export async function listarAcessos(u: Interno) {
  const us = await central().query(
    `SELECT id, codcli, nome, email, perfil, situacao, motivo, ${DATA('criado_em')} AS quando,
            COALESCE(bloqueado_ate > now(), false) AS travado
       FROM db_manaus.portal_usuario WHERE filial = $1 ORDER BY criado_em DESC LIMIT 1000`,
    [u.filial],
  );
  const cs = await central().query(
    `SELECT id, codcli, email, perfil, ${DATA('criado_em')} AS quando, aberto_em IS NOT NULL AS aberto,
            email_erro IS NOT NULL AS falhou, vence_em > now() AS vale,
            to_char(vence_em AT TIME ZONE 'America/Manaus', 'DD/MM') AS vence
       FROM db_manaus.portal_convite
      WHERE filial = $1 AND usado_em IS NULL AND cancelado_em IS NULL ORDER BY criado_em DESC LIMIT 500`,
    [u.filial],
  );
  const cods = Array.from(new Set([...us.rows, ...cs.rows].map((x: any) => x.codcli)));
  const cli = await (await poolFilial(u.filial)).query(
    `SELECT codcli, btrim(nome) AS nome, btrim(COALESCE(cpfcgc, '')) AS doc FROM dbclien WHERE codcli = ANY($1::text[])`,
    [cods],
  );
  const m = new Map<string, any>(cli.rows.map((c: any) => [c.codcli, c]));
  const base = (x: any) => ({
    codcli: x.codcli as string,
    empresa: (m.get(x.codcli)?.nome ?? `Cliente ${x.codcli}`) as string,
    documento: (m.get(x.codcli)?.doc ?? '') as string,
    email: x.email as string,
    quando: x.quando as string,
    perfil: x.perfil as string,
  });
  return [
    ...us.rows.map((x: any) => ({
      tipo: 'usuario' as const,
      id: x.id as number,
      situacao: x.situacao as string,
      ...base(x),
      resumo: [`Cliente ${x.codcli}`, x.nome, x.travado ? 'bloqueado por tentativas erradas' : '', x.motivo || ''].filter(Boolean).join(' · '),
    })),
    ...cs.rows.map((x: any) => ({
      tipo: 'convite' as const,
      id: x.id as number,
      situacao: 'CONVITE',
      ...base(x),
      resumo: x.falhou && !x.aberto
        ? 'O e-mail do convite não saiu: gere de novo'
        : !x.vale
          ? 'Convite vencido sem uso: gere um novo'
          : `${x.aberto ? 'Convite aberto, senha ainda não criada' : 'Convite enviado, ainda não aberto'} · vence ${x.vence}`,
    })),
  ];
}

type Nivel = 'ok' | 'aviso' | 'erro';

export async function detalharAcesso(u: Interno, id: number) {
  const s = (
    await central().query(
      `SELECT id, codcli, documento, nome, telefone, email, perfil, situacao, motivo, ${DATA('criado_em')} AS quando,
              ${DATA('aprovado_em')} AS aprovado_em, aprovado_por
         FROM db_manaus.portal_usuario WHERE id = $1 AND filial = $2`,
      [id, u.filial],
    )
  ).rows[0];
  if (!s) throw new ErroPortal('Acesso não encontrado.', 404);
  const db = await (await poolFilial(u.filial)).connect();
  try {
    const c = (
      await db.query(
        `SELECT btrim(c.nome) AS nome, c.cpfcgc, ${SQL_DOC('c.cpfcgc')} AS doc, c.claspgto, c.email, c.emailnfe, c.contato,
                btrim(COALESCE(c.codvend, '')) AS codvend, v.nome AS vendedor,
                (SELECT string_agg(e.email, ';') FROM dbclien_email e WHERE e.codcli = c.codcli) AS extras
           FROM dbclien c LEFT JOIN dbvend v ON v.codvend = c.codvend WHERE c.codcli = $1 LIMIT 1`,
        [s.codcli],
      )
    ).rows[0];
    if (!c) throw new ErroPortal('O cliente deste acesso não existe mais no cadastro.', 409);
    const m = await motivoBloqueio(db, s.codcli, 0);
    const outros = await central().query(
      `SELECT id, nome, email, perfil, situacao, ${DATA('ultimo_acesso')} AS ultimo, COALESCE(bloqueado_ate > now(), false) AS travado
         FROM db_manaus.portal_usuario WHERE filial = $1 AND codcli = $2 AND situacao <> 'RECUSADO' ORDER BY id`,
      [u.filial, s.codcli],
    );
    const aud = await central().query(
      `SELECT ${DATA('criado_em')} AS quando, evento, detalhe, autor FROM db_manaus.portal_auditoria
        WHERE filial = $1 AND codcli = $2 ORDER BY criado_em DESC LIMIT 15`,
      [u.filial, s.codcli],
    );

    const checks: { titulo: string; texto: string; nivel: Nivel }[] = [];
    const ck = (titulo: string, nivel: Nivel, texto: string) => checks.push({ titulo, nivel, texto });
    const classe = String(c.claspgto || '').trim();
    if (classe === 'I') ck('Cadastro', 'erro', 'Cliente inativo no cadastro. Reative antes de liberar.');
    else if (classe === 'B' || classe === 'Z') ck('Cadastro', 'erro', 'Cliente bloqueado no cadastro: entra no portal, mas não consegue comprar.');
    else if (!c.codvend) ck('Cadastro', 'erro', 'Cliente sem vendedor no cadastro. Sem vendedor ele não consegue comprar.');
    else if (c.doc !== s.documento) ck('Cadastro', 'erro', 'O CNPJ do cadastro mudou depois do convite. Faça outro convite.');
    else ck('Cadastro', 'ok', `Cliente ${s.codcli}, mesma empresa do convite.`);

    if (m?.atraso) {
      ck('Financeiro', 'aviso', `${m.qtdVencidos} título(s) vencido(s), o mais antigo há ${m.diasAtraso} dia(s). Pode liberar: as compras a prazo ficam aguardando o Financeiro.`);
    } else ck('Financeiro', 'ok', 'Sem título vencido.');

    const emails = emailsDe(c);
    const dominio = String(s.email).split('@')[1];
    const publico = /^(gmail|hotmail|outlook|yahoo|live|icloud|bol|uol|terra|ig)\./.test(dominio);
    if (emails.includes(s.email)) ck('E-mail', 'ok', 'É um e-mail do cadastro do cliente, confirmado pelo link.');
    else if (!publico && emails.some((e) => e.endsWith(`@${dominio}`))) ck('E-mail', 'ok', 'Mesmo domínio do cadastro, confirmado pelo link.');
    else ck('E-mail', 'aviso', 'Confirmado pelo link, mas não está no cadastro do cliente. Confira se é da empresa.');

    const dup = outros.rows.filter((o: any) => o.id !== s.id).length;
    ck('Outros usuários', 'ok', dup ? `O cliente já tem ${dup} outro(s) usuário(s) no portal.` : 'Primeiro usuário deste cliente.');

    const tel = String(s.telefone || '').replace(/\D/g, '');
    const contatos = String(c.contato || '').replace(/\D/g, '');
    if (tel.length >= 8 && contatos.includes(tel.slice(-8))) ck('Telefone', 'ok', 'Igual ao do cadastro.');
    else ck('Telefone', 'aviso', 'Não está no cadastro: confirme com o cliente antes.');

    return {
      ...s,
      empresa: c.nome,
      documentoTexto: String(c.cpfcgc || '').trim(),
      vendedor: c.codvend ? `${c.codvend} · ${String(c.vendedor || '').trim()}` : null,
      checks,
      config: await configDoCliente(u.filial, s.codcli),
      usuarios: outros.rows,
      auditoria: aud.rows,
    };
  } finally {
    db.release();
  }
}

// ───────────────────────────── decisões

async function usuarioPortal(u: Interno, id: number) {
  const r = await central().query(
    `SELECT u.*, (SELECT url_base FROM db_manaus.portal_convite c WHERE c.usuario_id = u.id ORDER BY c.id DESC LIMIT 1) AS url_base
       FROM db_manaus.portal_usuario u WHERE id = $1 AND filial = $2`,
    [id, u.filial],
  );
  if (!r.rows[0]) throw new ErroPortal('Acesso não encontrado.', 404);
  return r.rows[0];
}

async function encerrarSessoes(id: number) {
  await central().query(`DELETE FROM db_manaus.portal_sessao WHERE usuario_id = $1`, [id]);
  await central().query(`DELETE FROM db_manaus.portal_dispositivo WHERE usuario_id = $1`, [id]);
}

async function salvarPermissoes(u: Interno, usuario: any, b: any): Promise<string> {
  const minimo = Math.round((Number(b?.pedidoMinimo) || 0) * 100) / 100;
  if (minimo < 30 || minimo > 100000) throw new ErroPortal('O pedido mínimo precisa ser de R$ 30,00 ou mais (venda mínima do sistema).');
  if (b?.boleto !== true && b?.pix !== true) throw new ErroPortal('Marque ao menos uma forma de pagamento.');
  const perfil = perfilValido(b?.perfil);
  await central().query(
    `INSERT INTO db_manaus.portal_cliente_config (filial, codcli, pedido_minimo, permite_boleto, permite_pix, horario_comercial, alterado_por)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (filial, codcli) DO UPDATE SET pedido_minimo = $3, permite_boleto = $4, permite_pix = $5,
       horario_comercial = $6, alterado_por = $7, alterado_em = now()`,
    [u.filial, usuario.codcli, minimo, b.boleto === true, b.pix === true, b.horarioComercial === true, u.login],
  );
  await central().query(`UPDATE db_manaus.portal_usuario SET perfil = $2 WHERE id = $1`, [usuario.id, perfil]);
  const formas = [b.boleto && 'boleto', b.pix && 'PIX'].filter(Boolean).join(' e ');
  return `perfil ${perfil}, mínimo ${minimo.toFixed(2)}, ${formas}${b.horarioComercial ? ', só horário comercial' : ''}`;
}

export async function decidir(req: NextApiRequest, u: Interno, b: any) {
  const usuario = await usuarioPortal(u, Number(b?.id) || 0);
  const acao = String(b?.acao ?? '');
  const motivo = String(b?.motivo ?? '').trim().slice(0, 300);
  const registrar = (evento: string, detalhe?: string) =>
    auditar({
      evento, filial: u.filial, codcli: usuario.codcli, usuarioId: usuario.id, autor: u.login, ip: ipDe(req),
      detalhe: `${usuario.email}${detalhe ? `: ${detalhe}` : ''}`,
    });
  const mudar = async (de: string, para: string, txt: string | null) => {
    const r = await central().query(
      `UPDATE db_manaus.portal_usuario SET situacao = $3::text, motivo = $4,
              aprovado_por = CASE WHEN $2::text = 'AGUARDANDO' AND $3::text = 'APROVADO' THEN $5::text ELSE aprovado_por END,
              aprovado_em  = CASE WHEN $2::text = 'AGUARDANDO' AND $3::text = 'APROVADO' THEN now() ELSE aprovado_em END,
              bloqueado_ate = NULL, senha_erros = 0, codigo_erros = 0
        WHERE id = $1 AND situacao = $2::text`,
      [usuario.id, de, para, txt, u.login],
    );
    if (!r.rowCount) throw new ErroPortal('A situação deste acesso já mudou. Atualize a tela.', 409);
  };
  // o aviso por e-mail não desfaz a decisão: a tela mostra se ele não saiu
  const avisar = async (envio: Promise<void>) => {
    try {
      await envio;
      return { ok: true, emailEnviado: true };
    } catch (e) {
      console.error('portal: aviso por e-mail', e);
      return { ok: true, emailEnviado: false };
    }
  };

  switch (acao) {
    case 'aprovar': {
      if (usuario.situacao !== 'AGUARDANDO') throw new ErroPortal('Este acesso não está aguardando liberação.', 409);
      const permissoes = await salvarPermissoes(u, usuario, b);
      await mudar('AGUARDANDO', 'APROVADO', null);
      await registrar('APROVADO', permissoes);
      const cli = (await (await poolFilial(u.filial)).query(`SELECT btrim(nome) AS nome FROM dbclien WHERE codcli = $1`, [usuario.codcli])).rows[0];
      return avisar(emailLiberado(usuario.email, { nome: usuario.nome, empresa: cli?.nome ?? '', url: `${urlBase(req)}/portal/entrar` }));
    }
    case 'permissoes':
      await registrar('PERMISSOES', await salvarPermissoes(u, usuario, b));
      return { ok: true };
    case 'informacoes':
      if (motivo.length < 5) throw new ErroPortal('Escreva o que falta informar.');
      await central().query(`UPDATE db_manaus.portal_usuario SET motivo = $2 WHERE id = $1`, [usuario.id, `Pedido: ${motivo}`.slice(0, 300)]);
      await registrar('PEDIU_INFORMACOES', motivo);
      return avisar(emailMaisInformacoes(usuario.email, motivo));
    case 'recusar':
      if (motivo.length < 5) throw new ErroPortal('Informe o motivo da recusa.');
      await mudar('AGUARDANDO', 'RECUSADO', motivo);
      await registrar('RECUSADO', motivo);
      return avisar(emailRecusado(usuario.email, motivo));
    case 'bloquear':
      await mudar('APROVADO', 'BLOQUEADO', motivo || null);
      await encerrarSessoes(usuario.id);
      await registrar('BLOQUEADO', motivo);
      return { ok: true };
    case 'desbloquear':
      await mudar('BLOQUEADO', 'APROVADO', null);
      await registrar('DESBLOQUEADO');
      return { ok: true };
    case 'reiniciar':
      await encerrarSessoes(usuario.id);
      await central().query(
        `UPDATE db_manaus.portal_usuario SET bloqueado_ate = NULL, senha_erros = 0, codigo_erros = 0 WHERE id = $1`,
        [usuario.id],
      );
      await registrar('VERIFICACAO_REINICIADA');
      return { ok: true };
    default:
      throw new ErroPortal('Ação inválida.');
  }
}

// ───────────────────────────── pedidos do portal

export async function pedidosDoPortal(u: Interno) {
  const p = await central().query(
    `SELECT id, codcli, itens, pagamento, observacao, total::float AS total, status, mensagem, codvenda, motivo_bloqueio,
            cancelamento_pedido IS NOT NULL AS cancelar, ${DATA('criado_em')} AS data
       FROM db_manaus.portal_pedido WHERE filial = $1 ORDER BY id DESC LIMIT 200`,
    [u.filial],
  );
  const db = await poolFilial(u.filial);
  const vendas = await db.query(
    `SELECT v.codvenda, btrim(COALESCE(v.status, '')) AS status, v.statuspedido::text AS fase,
            COALESCE(v.cancel, 'N') = 'S' OR btrim(COALESCE(v.status, '')) = 'C' AS cancelada,
            v.codvend, vd.nome AS vendedor,
            (SELECT f.nroform FROM fatura_venda fv JOIN dbfatura f ON f.codfat = fv.codfat
              WHERE fv.codvenda = v.codvenda AND COALESCE(f.cancel, 'N') <> 'S' ORDER BY f.codfat DESC LIMIT 1) AS nf,
            (SELECT s."IMPRESSO" FROM dbservimp s WHERE s."CODIGO" = v.codvenda
              ORDER BY s."DATA" DESC, s."HORA" DESC LIMIT 1) AS impresso
       FROM dbvenda v LEFT JOIN dbvend vd ON vd.codvend = v.codvend WHERE v.codvenda = ANY($1::text[])`,
    [p.rows.map((x: any) => x.codvenda).filter(Boolean)],
  );
  const cli = await db.query(`SELECT codcli, btrim(nome) AS nome FROM dbclien WHERE codcli = ANY($1::text[])`, [
    Array.from(new Set(p.rows.map((x: any) => x.codcli))),
  ]);
  const porVenda = new Map<string, any>(vendas.rows.map((v: any) => [v.codvenda, v]));
  const nomes = new Map<string, string>(cli.rows.map((c: any) => [c.codcli, c.nome]));
  return p.rows.map((x: any) => {
    const v = porVenda.get(x.codvenda);
    const etapa = v ? etapaDaVenda(v) : null;
    const nf = v?.nf ? String(v.nf).replace(/^0+(?=\d{6})/, '') : null;
    let situacao: string;
    if (!v) situacao = x.status === 'PROCESSANDO' ? 'Enviando' : 'Não virou venda';
    else if (etapa === -1) situacao = 'Cancelada';
    else if (etapa === 0) situacao = 'Bloqueada (atraso)';
    else if (etapa === 2) situacao = 'Em separação';
    else if (etapa === 3) situacao = `Faturada${nf ? ` · NF ${nf}` : ''}`;
    else situacao = v.impresso === 'S' ? 'Pré-pedido impresso' : 'Liberada';
    return {
      id: x.id as number,
      numero: numeroPedido(x.id),
      codvenda: x.codvenda as string | null,
      codcli: x.codcli as string,
      cliente: nomes.get(x.codcli) ?? '',
      data: x.data as string,
      total: x.total as number,
      pagamento: x.pagamento as string | null,
      observacao: x.observacao as string | null,
      mensagem: x.mensagem as string | null,
      motivoBloqueio: x.motivo_bloqueio as string | null,
      cancelar: x.cancelar as boolean,
      vendedor: v?.codvend ? `${v.codvend} · ${String(v.vendedor || '').trim()}` : null,
      codvend: (v?.codvend ?? null) as string | null,
      impresso: v?.impresso === 'S',
      etapa,
      situacao,
      itens: (x.itens as any[]).map((i) => ({ codprod: i.codprod, nome: i.nome, qtd: i.qtd, preco: i.preco })),
    };
  });
}

/** Põe o pré-pedido de volta na fila de impressão (dbservimp). */
export async function reimprimir(req: NextApiRequest, u: Interno, id: number) {
  const p = (
    await central().query(`SELECT id, codcli, codvenda FROM db_manaus.portal_pedido WHERE id = $1 AND filial = $2`, [id, u.filial])
  ).rows[0];
  if (!p?.codvenda) throw new ErroPortal('Este pedido não virou venda.', 409);
  const db = await poolFilial(u.filial);
  const venda = (await db.query(`SELECT status, cancel FROM dbvenda WHERE codvenda = $1`, [p.codvenda])).rows[0];
  const parada = venda ? motivoVendaParada(venda) : null;
  if (parada) throw new ErroPortal(`${parada}. O pré-pedido não pode ser impresso.`, 409);
  // só o registro mais recente (a venda pode ter mais de uma impressão)
  const r = await db.query(
    `UPDATE dbservimp SET "IMPRESSO" = 'N'
      WHERE ctid = (SELECT ctid FROM dbservimp WHERE "CODIGO" = $1 AND "TIPODOC" = 'F' ORDER BY "DATA" DESC, "HORA" DESC LIMIT 1)`,
    [p.codvenda],
  );
  if (!r.rowCount) throw new ErroPortal('O pré-pedido desta venda não está na fila de impressão.', 409);
  await auditar({ evento: 'REIMPRESSAO', filial: u.filial, codcli: p.codcli, autor: u.login, ip: ipDe(req), detalhe: numeroPedido(p.id) });
}
