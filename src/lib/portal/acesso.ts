/**
 * Portal do Cliente — entrada: senha, código por e-mail, computador confiável, sessão,
 * ativação do convite e troca de senha. Só servidor.
 *
 * Regras (protótipo aprovado): 5 senhas ou 5 códigos errados bloqueiam por 15 minutos; o código
 * vale 10 minutos e uma vez; "confiar neste computador" dura 30 dias; o convite vale 7 dias.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { compare, hash as bcryptHash } from 'bcryptjs';
import {
  auditar, BLOQUEIO_MIN, central, CODIGO_MIN, CONFIAR_DIAS, COOKIE_DESAFIO, COOKIE_DISPOSITIVO, COOKIE_SESSAO,
  emailValido, ErroPortal, hash, ipDe, limparDoc, MANTER_DIAS, mascararDoc, mascararEmail, MAX_ERROS, novoCodigo,
  novoToken, type PerfilPortal, poolFilial, porCookie, REENVIO_SEG, SENHA_LINK_MIN, SESSAO_HORAS, SQL_DOC,
} from './base';
import { emailCodigo, emailNovaSenha } from './emails';

const FALHA_LOGIN = 'CNPJ/CPF, e-mail ou senha incorretos.';
// comparado quando o usuário não existe, para a resposta levar o mesmo tempo
const HASH_FALSO = '$2b$10$7EqJtq98hPqEX7fNZaFWoOHiA7Yc1zQ0hCk9m2v7mB5F1z1mJ1l6W';

export function conferirSenhaNova(senha: unknown, repetida: unknown): string {
  const s = String(senha ?? '');
  if (s.length < 8 || !/[A-Za-z]/.test(s) || !/\d/.test(s)) {
    throw new ErroPortal('A senha precisa ter no mínimo 8 caracteres, com letras e números.');
  }
  if (Buffer.byteLength(s) > 72) throw new ErroPortal('A senha pode ter no máximo 72 caracteres.');
  if (s !== String(repetida ?? '')) throw new ErroPortal('As duas senhas não são iguais.');
  return s;
}

// ───────────────────────────── tentativas por endereço (contra varredura de CNPJs)

const tentativasIp = new Map<string, { n: number; ate: number }>();
function conferirIp(ip: string, limite = 40) {
  const agora = Date.now();
  if (tentativasIp.size > 5000) {
    for (const [k, v] of Array.from(tentativasIp)) if (v.ate < agora) tentativasIp.delete(k);
  }
  const t = tentativasIp.get(ip);
  if (t && t.ate > agora && t.n >= limite) {
    throw new ErroPortal('Muitas tentativas deste endereço. Aguarde 15 minutos.', 429);
  }
}
function contarIp(ip: string) {
  const agora = Date.now();
  const t = tentativasIp.get(ip);
  if (t && t.ate > agora) t.n += 1;
  else tentativasIp.set(ip, { n: 1, ate: agora + BLOQUEIO_MIN * 60_000 });
}

// ───────────────────────────── entrar

interface Candidato {
  id: number; filial: string; codcli: string; email: string; senha_hash: string; situacao: string;
  motivo: string | null; bloqueado: boolean; minutos: number;
}

const bloqueadoMsg = (min: number) =>
  `Acesso bloqueado por tentativas erradas. Tente de novo em ${Math.max(1, min)} minuto(s).`;

/** Confere a senha. Devolve { entrou } (computador confiável) ou { verificar } (vai o código). */
export async function entrar(req: NextApiRequest, res: NextApiResponse) {
  const ip = ipDe(req);
  conferirIp(ip);
  const usuario = String(req.body?.usuario ?? '').trim();
  const senha = String(req.body?.senha ?? '');
  const manter = req.body?.manter === true;
  if (!usuario || !senha) throw new ErroPortal('Informe o CNPJ/CPF (ou e-mail) e a senha.');

  const porEmail = usuario.includes('@');
  const r = await central().query(
    `SELECT id, filial, codcli, email, senha_hash, situacao, motivo,
            COALESCE(bloqueado_ate > now(), false) AS bloqueado,
            CEIL(EXTRACT(EPOCH FROM bloqueado_ate - now()) / 60)::int AS minutos
       FROM db_manaus.portal_usuario
      WHERE situacao <> 'RECUSADO' AND ${porEmail ? 'lower(email) = $1' : 'documento = $1'}
      ORDER BY id LIMIT 20`,
    [porEmail ? usuario.toLowerCase() : limparDoc(usuario)],
  );
  const lista = r.rows as Candidato[];
  const livres = lista.filter((u) => !u.bloqueado);
  if (lista.length && !livres.length) throw new ErroPortal(bloqueadoMsg(lista[0].minutos), 429);

  let achado: Candidato | null = null;
  if (!livres.length) await compare(senha, HASH_FALSO);
  for (const u of livres) {
    if (await compare(senha, u.senha_hash)) {
      achado = u;
      break;
    }
  }
  if (!achado) {
    contarIp(ip);
    if (livres.length) {
      const b = await central().query(
        `UPDATE db_manaus.portal_usuario
            SET bloqueado_ate = CASE WHEN senha_erros + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE bloqueado_ate END,
                senha_erros   = CASE WHEN senha_erros + 1 >= $2 THEN 0 ELSE senha_erros + 1 END
          WHERE id = ANY($1::int[])
          RETURNING id, filial, codcli, email, COALESCE(bloqueado_ate > now(), false) AS bloqueado`,
        [livres.map((u) => u.id), MAX_ERROS, BLOQUEIO_MIN],
      );
      for (const u of b.rows.filter((x: any) => x.bloqueado)) {
        await auditar({ evento: 'BLOQUEIO_SENHA', filial: u.filial, codcli: u.codcli, usuarioId: u.id, autor: u.email, ip, detalhe: `${MAX_ERROS} senhas erradas: bloqueado por ${BLOQUEIO_MIN} minutos` });
      }
      if (b.rows.every((x: any) => x.bloqueado)) throw new ErroPortal(bloqueadoMsg(BLOQUEIO_MIN), 429);
    }
    throw new ErroPortal(FALHA_LOGIN, 401);
  }

  if (achado.situacao === 'AGUARDANDO') {
    throw new ErroPortal('A sua senha está certa, mas a Melo ainda não liberou o acesso. Avisaremos por e-mail.', 403);
  }
  if (achado.situacao === 'BLOQUEADO') throw new ErroPortal('Este acesso está bloqueado. Fale com a Melo.', 403);
  await conferirHorario(achado.filial, achado.codcli);
  await central().query(`UPDATE db_manaus.portal_usuario SET senha_erros = 0 WHERE id = $1`, [achado.id]);

  const disp = req.cookies[COOKIE_DISPOSITIVO];
  if (disp) {
    const d = await central().query(
      `SELECT 1 FROM db_manaus.portal_dispositivo WHERE usuario_id = $1 AND token_hash = $2 AND vence_em > now()`,
      [achado.id, hash(disp)],
    );
    if (d.rowCount) {
      await abrirSessao(req, res, achado, manter, 'computador confiável');
      return { entrou: true };
    }
  }

  const recentes = await central().query(
    `SELECT count(*)::int AS n FROM db_manaus.portal_codigo WHERE usuario_id = $1 AND enviado_em > now() - interval '15 minutes'`,
    [achado.id],
  );
  if (recentes.rows[0].n >= 6) throw new ErroPortal('Muitos códigos pedidos. Aguarde 15 minutos.', 429);

  const desafio = novoToken();
  const codigo = novoCodigo();
  const ins = await central().query(
    `INSERT INTO db_manaus.portal_codigo (usuario_id, desafio_hash, codigo_hash, manter, vence_em)
     VALUES ($1, $2, $3, $4, now() + make_interval(mins => $5)) RETURNING id`,
    [achado.id, hash(desafio), hash(`${codigo}|${desafio}`), manter, CODIGO_MIN],
  );
  await enviarCodigo(achado.email, codigo, ins.rows[0].id);
  porCookie(req, res, COOKIE_DESAFIO, desafio, 60 * 60);
  return { verificar: true, email: mascararEmail(achado.email), reenviarEm: REENVIO_SEG };
}

async function enviarCodigo(email: string, codigo: string, id: number) {
  try {
    await emailCodigo(email, codigo);
  } catch (e) {
    console.error('portal: falha ao enviar código', e);
    await central().query(`DELETE FROM db_manaus.portal_codigo WHERE id = $1`, [id]);
    throw new ErroPortal('Não conseguimos enviar o código por e-mail agora. Tente de novo em instantes ou fale com a Melo.', 502);
  }
}

async function desafioAtual(req: NextApiRequest) {
  const token = req.cookies[COOKIE_DESAFIO];
  if (!token) throw new ErroPortal('A verificação venceu. Entre de novo com a sua senha.', 401);
  const r = await central().query(
    `SELECT c.id, c.codigo_hash, c.manter, c.usado_em, c.vence_em > now() AS vale,
            GREATEST(0, CEIL($2 - EXTRACT(EPOCH FROM now() - c.enviado_em)))::int AS falta,
            u.id AS usuario_id, u.filial, u.codcli, u.email, u.situacao,
            COALESCE(u.bloqueado_ate > now(), false) AS bloqueado,
            CEIL(EXTRACT(EPOCH FROM u.bloqueado_ate - now()) / 60)::int AS minutos
       FROM db_manaus.portal_codigo c JOIN db_manaus.portal_usuario u ON u.id = c.usuario_id
      WHERE c.desafio_hash = $1`,
    [hash(token), REENVIO_SEG],
  );
  const d = r.rows[0];
  if (!d || d.usado_em || d.situacao !== 'APROVADO') {
    throw new ErroPortal('A verificação venceu. Entre de novo com a sua senha.', 401);
  }
  if (d.bloqueado) throw new ErroPortal(bloqueadoMsg(d.minutos), 429);
  return { token, ...d };
}

/** Dados da tela de verificação (recarregar a página não perde o desafio). */
export async function situacaoVerificacao(req: NextApiRequest) {
  const d = await desafioAtual(req);
  return { email: mascararEmail(d.email), reenviarEm: d.falta as number };
}

export async function reenviarCodigo(req: NextApiRequest) {
  const d = await desafioAtual(req);
  const codigo = novoCodigo();
  // condição no UPDATE: dois cliques juntos não mandam dois e-mails
  const u = await central().query(
    `UPDATE db_manaus.portal_codigo
        SET codigo_hash = $2, enviado_em = now(), vence_em = now() + make_interval(mins => $3)
      WHERE id = $1 AND usado_em IS NULL AND enviado_em <= now() - make_interval(secs => $4)`,
    [d.id, hash(`${codigo}|${d.token}`), CODIGO_MIN, REENVIO_SEG],
  );
  if (!u.rowCount) throw new ErroPortal(`Aguarde ${d.falta || REENVIO_SEG} segundos para reenviar.`, 429, { reenviarEm: d.falta || REENVIO_SEG });
  try {
    await emailCodigo(d.email, codigo);
  } catch (e) {
    console.error('portal: falha ao reenviar código', e);
    throw new ErroPortal('Não conseguimos enviar o código por e-mail agora. Tente de novo em instantes.', 502);
  }
  return { email: mascararEmail(d.email), reenviarEm: REENVIO_SEG };
}

export async function confirmarCodigo(req: NextApiRequest, res: NextApiResponse) {
  const d = await desafioAtual(req);
  const ip = ipDe(req);
  const codigo = String(req.body?.codigo ?? '').replace(/\D/g, '');
  if (codigo.length !== 6) throw new ErroPortal('Digite os 6 números do código.');
  if (!d.vale) throw new ErroPortal('Este código venceu. Peça um novo.', 400);

  // confere e queima o código na mesma instrução: não dá para usar duas vezes
  const ok = await central().query(
    `UPDATE db_manaus.portal_codigo SET usado_em = now()
      WHERE id = $1 AND codigo_hash = $2 AND usado_em IS NULL AND vence_em > now()`,
    [d.id, hash(`${codigo}|${d.token}`)],
  );
  if (!ok.rowCount) {
    const u = await central().query(
      `UPDATE db_manaus.portal_usuario
          SET bloqueado_ate = CASE WHEN codigo_erros + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE bloqueado_ate END,
              codigo_erros  = CASE WHEN codigo_erros + 1 >= $2 THEN 0 ELSE codigo_erros + 1 END
        WHERE id = $1 RETURNING codigo_erros, COALESCE(bloqueado_ate > now(), false) AS bloqueado`,
      [d.usuario_id, MAX_ERROS, BLOQUEIO_MIN],
    );
    if (u.rows[0]?.bloqueado) {
      await auditar({ evento: 'BLOQUEIO_CODIGO', filial: d.filial, codcli: d.codcli, usuarioId: d.usuario_id, autor: d.email, ip, detalhe: `${MAX_ERROS} códigos errados: bloqueado por ${BLOQUEIO_MIN} minutos` });
      throw new ErroPortal(bloqueadoMsg(BLOQUEIO_MIN), 429);
    }
    const restam = MAX_ERROS - Number(u.rows[0]?.codigo_erros || 0);
    throw new ErroPortal(`Código incorreto. ${restam} tentativa(s) antes do bloqueio.`, 401);
  }

  if (req.body?.confiar === true) {
    const t = novoToken();
    await central().query(
      `INSERT INTO db_manaus.portal_dispositivo (usuario_id, token_hash, descricao, vence_em)
       VALUES ($1, $2, $3, now() + make_interval(days => $4))`,
      [d.usuario_id, hash(t), String(req.headers['user-agent'] || '').slice(0, 200), CONFIAR_DIAS],
    );
    porCookie(req, res, COOKIE_DISPOSITIVO, t, CONFIAR_DIAS * 86400);
  }
  porCookie(req, res, COOKIE_DESAFIO, '', 0);
  await abrirSessao(req, res, { id: d.usuario_id, filial: d.filial, codcli: d.codcli, email: d.email }, d.manter, 'código por e-mail');
  return { entrou: true };
}

// ───────────────────────────── sessão

async function abrirSessao(
  req: NextApiRequest,
  res: NextApiResponse,
  u: { id: number; filial: string; codcli: string; email: string },
  manter: boolean,
  como: string,
) {
  const token = novoToken();
  const ip = ipDe(req);
  await central().query(
    `INSERT INTO db_manaus.portal_sessao (usuario_id, token_hash, ip, vence_em)
     VALUES ($1, $2, $3, now() + make_interval(hours => $4))`,
    [u.id, hash(token), ip, manter ? MANTER_DIAS * 24 : SESSAO_HORAS],
  );
  await central().query(
    `UPDATE db_manaus.portal_usuario SET ultimo_acesso = now(), senha_erros = 0, codigo_erros = 0, bloqueado_ate = NULL WHERE id = $1`,
    [u.id],
  );
  await central().query(`DELETE FROM db_manaus.portal_sessao WHERE usuario_id = $1 AND vence_em < now()`, [u.id]);
  porCookie(req, res, COOKIE_SESSAO, token, manter ? MANTER_DIAS * 86400 : null);
  await auditar({ evento: 'ENTROU', filial: u.filial, codcli: u.codcli, usuarioId: u.id, autor: u.email, ip, detalhe: como });
}

export interface SessaoPortal {
  usuarioId: number;
  filial: string;
  codcli: string;
  nome: string;
  email: string;
  perfil: PerfilPortal;
}

/** Áreas por perfil: Comprador não vê o financeiro; Financeiro vê boletos e notas, mas não compra. */
const AREAS: Record<'compra' | 'financeiro', PerfilPortal[]> = {
  compra: ['COMPLETO', 'COMPRADOR'],
  financeiro: ['COMPLETO', 'FINANCEIRO'],
};
export const podeArea = (perfil: PerfilPortal, area: keyof typeof AREAS) => AREAS[area].includes(perfil);

/**
 * Sessão da requisição. O cliente (codcli/filial) sai SEMPRE daqui, nunca do que a tela manda.
 * Acesso bloqueado pela Melo derruba a sessão na requisição seguinte.
 */
export async function exigirSessao(req: NextApiRequest, area?: keyof typeof AREAS): Promise<SessaoPortal> {
  const token = req.cookies[COOKIE_SESSAO];
  const r = token
    ? await central().query(
        `SELECT u.id, u.filial, u.codcli, u.nome, u.email, u.perfil
           FROM db_manaus.portal_sessao s JOIN db_manaus.portal_usuario u ON u.id = s.usuario_id
          WHERE s.token_hash = $1 AND s.vence_em > now() AND u.situacao = 'APROVADO'`,
        [hash(token)],
      )
    : null;
  const u = r?.rows[0];
  if (!u) throw new ErroPortal('Sua sessão terminou. Entre de novo.', 401);
  await conferirHorario(u.filial, u.codcli);
  if (area && !podeArea(u.perfil, area)) throw new ErroPortal('O seu perfil não tem acesso a esta parte do portal.', 403);
  return { usuarioId: u.id, filial: u.filial, codcli: u.codcli, nome: u.nome, email: u.email, perfil: u.perfil };
}

export async function sair(req: NextApiRequest, res: NextApiResponse) {
  const token = req.cookies[COOKIE_SESSAO];
  if (token) await central().query(`DELETE FROM db_manaus.portal_sessao WHERE token_hash = $1`, [hash(token)]);
  porCookie(req, res, COOKIE_SESSAO, '', 0);
}

/** "Acesso só em horário comercial": segunda a sexta 7h–18h, sábado 7h–12h (hora de Manaus). */
async function conferirHorario(filial: string, codcli: string) {
  const r = await central().query(
    `SELECT horario_comercial,
            EXTRACT(ISODOW FROM now() AT TIME ZONE 'America/Manaus')::int AS dia,
            EXTRACT(HOUR FROM now() AT TIME ZONE 'America/Manaus')::int AS hora
       FROM db_manaus.portal_cliente_config WHERE filial = $1 AND codcli = $2`,
    [filial, codcli],
  );
  const c = r.rows[0];
  if (!c?.horario_comercial) return;
  const aberto = c.hora >= 7 && c.hora < (c.dia === 6 ? 12 : 18) && c.dia <= 6;
  if (!aberto) throw new ErroPortal('O seu acesso funciona em horário comercial: segunda a sexta, 7h às 18h, e sábado, 7h às 12h.', 401);
}

// ───────────────────────────── convite

async function lerConvite(token: unknown) {
  const r = await central().query(
    `SELECT *, to_char(vence_em AT TIME ZONE 'America/Manaus', 'DD/MM/YYYY') AS vence_txt, vence_em > now() AS vale
       FROM db_manaus.portal_convite WHERE token_hash = $1`,
    [hash(String(token ?? ''))],
  );
  const c = r.rows[0];
  return c && c.vale && !c.usado_em && !c.cancelado_em ? c : null;
}

async function clienteDoCadastro(filial: string, codcli: string) {
  const r = await (await poolFilial(filial)).query(
    `SELECT codcli, nome, ${SQL_DOC('cpfcgc')} AS documento FROM dbclien WHERE codcli = $1`,
    [codcli],
  );
  return r.rows[0] as { codcli: string; nome: string; documento: string } | undefined;
}

export async function verConvite(token: unknown) {
  const c = await lerConvite(token);
  const cli = c && (await clienteDoCadastro(c.filial, c.codcli));
  if (!c || !cli) return { valido: false };
  await central().query(`UPDATE db_manaus.portal_convite SET aberto_em = COALESCE(aberto_em, now()) WHERE id = $1`, [c.id]);
  return {
    valido: true,
    empresa: String(cli.nome || '').trim(),
    documento: mascararDoc(cli.documento),
    codcli: cli.codcli,
    email: c.email,
    venceEm: c.vence_txt,
  };
}

/** Cliente cria a senha: o usuário nasce AGUARDANDO e o convite é queimado na mesma transação. */
export async function ativarConvite(req: NextApiRequest, token: unknown) {
  const b = req.body ?? {};
  const nome = String(b.nome ?? '').trim().slice(0, 80);
  const telefone = String(b.telefone ?? '').trim().slice(0, 20);
  if (nome.length < 3) throw new ErroPortal('Informe o seu nome.');
  if (telefone.replace(/\D/g, '').length < 10) throw new ErroPortal('Informe o telefone com DDD.');
  if (b.termos !== true) throw new ErroPortal('É preciso aceitar os termos de uso para continuar.');
  const senha = conferirSenhaNova(b.senha, b.senha2);

  const c = await lerConvite(token);
  if (!c) throw new ErroPortal('Este link não vale mais. Peça um novo convite à Melo.', 410);
  const cli = await clienteDoCadastro(c.filial, c.codcli);
  if (!cli) throw new ErroPortal('Cadastro do cliente não encontrado. Fale com a Melo.', 409);
  const senhaHash = await bcryptHash(senha, 10);

  const pg = await central().connect();
  let id: number;
  try {
    await pg.query('BEGIN');
    const trava = await pg.query(
      `UPDATE db_manaus.portal_convite SET usado_em = now()
        WHERE id = $1 AND usado_em IS NULL AND cancelado_em IS NULL AND vence_em > now()`,
      [c.id],
    );
    if (!trava.rowCount) throw new ErroPortal('Este link não vale mais. Peça um novo convite à Melo.', 410);
    const u = await pg.query(
      `INSERT INTO db_manaus.portal_usuario (filial, codcli, documento, nome, telefone, email, senha_hash, perfil, termos_em)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now()) RETURNING id`,
      [c.filial, c.codcli, cli.documento.slice(0, 14), nome, telefone, c.email, senhaHash, c.perfil],
    );
    id = u.rows[0].id;
    await pg.query(`UPDATE db_manaus.portal_convite SET usuario_id = $2 WHERE id = $1`, [c.id, id]);
    await pg.query('COMMIT');
  } catch (e: any) {
    await pg.query('ROLLBACK').catch(() => undefined);
    if (e?.code === '23505') throw new ErroPortal('Já existe um acesso com este e-mail. Use "Esqueci a senha" ou fale com a Melo.', 409);
    throw e;
  } finally {
    pg.release();
  }
  await auditar({ evento: 'SENHA_CRIADA', filial: c.filial, codcli: c.codcli, usuarioId: id, autor: c.email, ip: ipDe(req), detalhe: 'Convite usado; aguardando liberação' });
  return { email: c.email };
}

// ───────────────────────────── esqueci a senha

/** Sempre responde a mesma coisa, exista ou não o acesso. */
export async function pedirNovaSenha(req: NextApiRequest) {
  const ip = ipDe(req);
  conferirIp(ip);
  contarIp(ip);
  const usuario = String(req.body?.usuario ?? '').trim();
  const email = usuario.includes('@') ? emailValido(usuario) : null;
  const doc = email ? null : limparDoc(usuario);
  if (!email && (!doc || doc.length < 11)) throw new ErroPortal('Informe o CNPJ/CPF ou o e-mail do acesso.');
  const r = await central().query(
    `SELECT u.id, u.filial, u.codcli, u.email,
            (SELECT url_base FROM db_manaus.portal_convite c WHERE c.usuario_id = u.id ORDER BY c.id DESC LIMIT 1) AS url_base,
            EXISTS (SELECT 1 FROM db_manaus.portal_senha_link l
                     WHERE l.usuario_id = u.id AND l.criado_em > now() - interval '2 minutes') AS recente
       FROM db_manaus.portal_usuario u
      WHERE u.situacao IN ('APROVADO', 'AGUARDANDO') AND ${email ? 'lower(u.email) = $1' : 'u.documento = $1'}
      LIMIT 20`,
    [email ?? doc],
  );
  for (const u of r.rows.filter((x: any) => !x.recente)) {
    // o endereço do link vem da configuração ou do convite, nunca do cabeçalho desta requisição
    const base = process.env.PORTAL_URL?.trim().replace(/\/+$/, '') || u.url_base;
    if (!base) continue;
    const token = novoToken();
    await central().query(
      `INSERT INTO db_manaus.portal_senha_link (usuario_id, token_hash, vence_em) VALUES ($1, $2, now() + make_interval(mins => $3))`,
      [u.id, hash(token), SENHA_LINK_MIN],
    );
    await emailNovaSenha(u.email, `${base}/portal/senha/${token}`).catch((e) => console.error('portal: e-mail de senha', e));
    await auditar({ evento: 'PEDIU_SENHA', filial: u.filial, codcli: u.codcli, usuarioId: u.id, autor: u.email, ip });
  }
}

export async function trocarSenha(req: NextApiRequest, token: unknown) {
  const senha = conferirSenhaNova(req.body?.senha, req.body?.senha2);
  const senhaHash = await bcryptHash(senha, 10);
  const l = await central().query(
    `UPDATE db_manaus.portal_senha_link SET usado_em = now()
      WHERE token_hash = $1 AND usado_em IS NULL AND vence_em > now() RETURNING usuario_id`,
    [hash(String(token ?? ''))],
  );
  const id = l.rows[0]?.usuario_id;
  if (!id) throw new ErroPortal('Este link venceu ou já foi usado. Peça outro em "Esqueci a senha".', 410);
  const u = await central().query(
    `UPDATE db_manaus.portal_usuario SET senha_hash = $2, senha_erros = 0, bloqueado_ate = NULL WHERE id = $1
     RETURNING filial, codcli, email`,
    [id, senhaHash],
  );
  // senha nova derruba as sessões e os computadores confiáveis
  await central().query(`DELETE FROM db_manaus.portal_sessao WHERE usuario_id = $1`, [id]);
  await central().query(`DELETE FROM db_manaus.portal_dispositivo WHERE usuario_id = $1`, [id]);
  await auditar({ evento: 'TROCOU_SENHA', filial: u.rows[0].filial, codcli: u.rows[0].codcli, usuarioId: id, autor: u.rows[0].email, ip: ipDe(req) });
}
