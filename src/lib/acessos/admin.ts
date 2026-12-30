/**
 * Administração do modelo novo de acessos (tela /admin/acessos). Plano:
 * documentacao/PLANO_ACESSOS_NOVO.md, etapa 4.
 *
 * Toda gravação é numa transação e registrada em acs_auditoria (quem, o quê, antes/depois).
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import type { PoolClient } from 'pg';
import bcrypt from 'bcryptjs';
import { getPgPool } from '@/lib/pg';
import { getUserFromRequest } from '@/lib/authHelper';
import { acessoNovoPossuiAcao, usaAcessoNovo } from '@/lib/acessos/acessoNovo';
import { usuarioPossuiTela } from '@/lib/permissoes';

export const TELA_ACESSOS = '/admin/acessos';
export type AcaoAdmin = 'ver' | 'editar-perfis' | 'editar-usuarios' | 'ativar-acesso-novo' | 'catalogo';

export class ErroAcesso extends Error {
  constructor(msg: string, public status = 400) { super(msg); }
}

export function loginDaRequisicao(req: NextApiRequest): string {
  return getUserFromRequest(req)?.login_user_login?.trim() || '';
}

/**
 * Quem está no modelo novo precisa da ação; quem está no atual precisa da tela
 * /admin/acessos (grupos que já administram perfis, migration 109).
 */
export async function exigirAdmin(req: NextApiRequest, acao: AcaoAdmin): Promise<string> {
  const login = loginDaRequisicao(req);
  if (!login) throw new ErroAcesso('Sessão não identificada. Entre de novo.', 401);
  const ok = (await usaAcessoNovo(login))
    ? await acessoNovoPossuiAcao(login, TELA_ACESSOS, acao)
    : await usuarioPossuiTela(req, TELA_ACESSOS);
  if (!ok) throw new ErroAcesso('Sem permissão para esta operação em Perfis e Usuários.', 403);
  return login;
}

export function responderErro(res: NextApiResponse, e: any) {
  if (e instanceof ErroAcesso) return res.status(e.status).json({ error: e.message });
  console.error('[acessos]', e?.message);
  return res.status(500).json({ error: 'Erro ao processar a operação de acessos', details: e?.message });
}

export async function emTransacao<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await getPgPool().connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export async function auditar(c: PoolClient, usuario: string, entidade: string, entidadeId: string | number,
  operacao: string, antes: unknown, depois: unknown) {
  await c.query(
    `INSERT INTO db_manaus.acs_auditoria (usuario, entidade, entidade_id, operacao, antes, depois)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [usuario, entidade, String(entidadeId), operacao,
      antes == null ? null : JSON.stringify(antes), depois == null ? null : JSON.stringify(depois)]);
}

// ------------------------------------------------------------------ catálogo
export async function listarCatalogo(incluirInativas = false) {
  const { rows } = await getPgPool().query(
    `SELECT a.id, a.tela_path, a.tela_nome, a.modulo, a.chave, a.nome, a.tipo, a.descricao, a.ordem, a.existe_na_tela,
            a.ativo, a.nivel, a.sensivel,
            COALESCE((SELECT array_agg(s.sigla ORDER BY s.sigla) FROM db_manaus.acs_sigla_legada s WHERE s.acao_id = a.id),
                     '{}') AS siglas
       FROM db_manaus.acs_acao a ${incluirInativas ? '' : 'WHERE a.ativo'}
      ORDER BY a.modulo, a.tela_nome, a.tela_path, a.tipo DESC, a.ordem`);
  return rows;
}

export async function salvarAcao(usuario: string, a: {
  id?: number; tela_path: string; tela_nome: string; modulo: string; chave: string; nome: string;
  tipo: 'PADRAO' | 'ESPECIFICA'; descricao?: string | null; existe_na_tela?: boolean; ativo?: boolean;
}) {
  const chave = String(a.chave || '').trim().toLowerCase();
  if (!a.tela_path?.startsWith('/') || !a.tela_nome?.trim() || !a.modulo?.trim() || !/^[a-z0-9-]+$/.test(chave) || !a.nome?.trim()) {
    throw new ErroAcesso('Preencha tela (caminho começando por /), nome da tela, módulo, chave (a-z, 0-9, -) e nome.');
  }
  return emTransacao(async (c) => {
    if (a.id) {
      const antes = (await c.query(`SELECT * FROM db_manaus.acs_acao WHERE id = $1 FOR UPDATE`, [a.id])).rows[0];
      if (!antes) throw new ErroAcesso('Ação não encontrada.', 404);
      const { rows } = await c.query(
        `UPDATE db_manaus.acs_acao SET tela_nome=$2, modulo=$3, nome=$4, tipo=$5, descricao=$6,
                existe_na_tela=$7, ativo=$8, atualizado_em=now()
          WHERE id=$1 RETURNING *`,
        [a.id, a.tela_nome.trim(), a.modulo.trim(), a.nome.trim(), a.tipo, a.descricao ?? null,
          a.existe_na_tela ?? true, a.ativo ?? true]);
      await auditar(c, usuario, 'ACAO', a.id, 'ALTERAR', antes, rows[0]);
      return rows[0];
    }
    const ordem = (await c.query(`SELECT COALESCE(max(ordem),0)+1 o FROM db_manaus.acs_acao`)).rows[0].o;
    const { rows } = await c.query(
      `INSERT INTO db_manaus.acs_acao (tela_path, tela_nome, modulo, chave, nome, tipo, descricao, ordem, existe_na_tela)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [a.tela_path.trim(), a.tela_nome.trim(), a.modulo.trim(), chave, a.nome.trim(), a.tipo, a.descricao ?? null,
        ordem, a.existe_na_tela ?? true]).catch((e) => {
      if (e.code === '23505') throw new ErroAcesso('Já existe essa chave nessa tela.');
      throw e;
    });
    await auditar(c, usuario, 'ACAO', rows[0].id, 'INCLUIR', null, rows[0]);
    return rows[0];
  });
}

// ------------------------------------------------------------------ perfis
export async function listarPerfis() {
  const { rows } = await getPgPool().query(
    `SELECT p.id, p.nome, p.setor, p.cod_perfil_delphi, p.ativo,
            (SELECT count(*) FROM db_manaus.acs_perfil_acao pa WHERE pa.perfil_id = p.id)::int AS acoes,
            (SELECT count(DISTINCT up.login) FROM db_manaus.acs_usuario_perfil up WHERE up.perfil_id = p.id)::int AS usuarios,
            (SELECT count(DISTINCT up.login) FROM db_manaus.acs_usuario_perfil up
               JOIN db_manaus.acs_usuario u ON u.login = up.login AND u.usa_acesso_novo
              WHERE up.perfil_id = p.id)::int AS usuarios_ativos
       FROM db_manaus.acs_perfil p
      ORDER BY p.ativo DESC, p.nome`);
  return rows;
}

/** Para a aba Permissões: que perfis (ativos) têm cada ação. */
export async function mapaPerfilAcoes() {
  const { rows } = await getPgPool().query(
    `SELECT pa.acao_id, array_agg(pa.perfil_id ORDER BY pa.perfil_id) AS perfis
       FROM db_manaus.acs_perfil_acao pa JOIN db_manaus.acs_perfil p ON p.id = pa.perfil_id AND p.ativo
      GROUP BY pa.acao_id`);
  return Object.fromEntries(rows.map((r) => [r.acao_id, r.perfis as number[]]));
}

export async function detalhePerfil(id: number) {
  const pool = getPgPool();
  const p = (await pool.query(`SELECT id, nome, setor, cod_perfil_delphi, ativo FROM db_manaus.acs_perfil WHERE id = $1`, [id])).rows[0];
  if (!p) throw new ErroAcesso('Perfil não encontrado.', 404);
  const acoes = (await pool.query(`SELECT acao_id FROM db_manaus.acs_perfil_acao WHERE perfil_id = $1`, [id])).rows.map((r) => r.acao_id);
  const usuarios = (await pool.query(
    `SELECT up.login, up.codigo_filial, u.usa_acesso_novo, l.login_user_name AS nome
       FROM db_manaus.acs_usuario_perfil up
       JOIN db_manaus.acs_usuario u ON u.login = up.login
       LEFT JOIN db_manaus.tb_login_user l ON l.login_user_login = up.login
      WHERE up.perfil_id = $1 ORDER BY up.login, up.codigo_filial`, [id])).rows;
  return { ...p, acoes, usuarios };
}

/** Cria perfil (vazio ou cópia de outro). */
export async function criarPerfil(usuario: string, nome: string, setor: string | null, copiarDe?: number | null) {
  const n = String(nome || '').trim().toUpperCase();
  if (n.length < 3) throw new ErroAcesso('Informe o nome do perfil (mínimo 3 letras).');
  return emTransacao(async (c) => {
    const { rows } = await c.query(
      `INSERT INTO db_manaus.acs_perfil (nome, setor) VALUES ($1,$2) RETURNING id, nome, setor`,
      [n, setor?.trim() || null]).catch((e) => {
      if (e.code === '23505') throw new ErroAcesso('Já existe um perfil com esse nome.');
      throw e;
    });
    const id = rows[0].id;
    let copiadas = 0;
    if (copiarDe) {
      const r = await c.query(
        `INSERT INTO db_manaus.acs_perfil_acao (perfil_id, acao_id)
         SELECT $1, acao_id FROM db_manaus.acs_perfil_acao WHERE perfil_id = $2`, [id, copiarDe]);
      copiadas = r.rowCount ?? 0;
    }
    await auditar(c, usuario, 'PERFIL', id, 'INCLUIR', null, { ...rows[0], copiado_de: copiarDe ?? null, acoes: copiadas });
    return { id, acoes: copiadas };
  });
}

/** Atualiza dados e (se vier) o conjunto completo de ações do perfil. */
export async function atualizarPerfil(usuario: string, id: number, dados: {
  nome?: string; setor?: string | null; ativo?: boolean; acoes?: number[]; motivo?: string | null;
}) {
  return emTransacao(async (c) => {
    const antes = (await c.query(`SELECT id, nome, setor, ativo FROM db_manaus.acs_perfil WHERE id = $1 FOR UPDATE`, [id])).rows[0];
    if (!antes) throw new ErroAcesso('Perfil não encontrado.', 404);
    const nome = dados.nome != null ? String(dados.nome).trim().toUpperCase() : antes.nome;
    if (nome.length < 3) throw new ErroAcesso('Nome do perfil muito curto.');
    if (dados.ativo === false && antes.ativo) {
      const n = (await c.query(
        `SELECT count(*)::int n FROM db_manaus.acs_usuario_perfil up JOIN db_manaus.acs_usuario u ON u.login = up.login
          WHERE up.perfil_id = $1 AND u.usa_acesso_novo`, [id])).rows[0].n;
      if (n > 0) throw new ErroAcesso(`Há ${n} usuário(s) com acesso novo ligado neste perfil. Troque o perfil deles antes de desativar.`);
    }
    await c.query(
      `UPDATE db_manaus.acs_perfil SET nome=$2, setor=$3, ativo=$4, atualizado_em=now() WHERE id=$1`,
      [id, nome, dados.setor !== undefined ? (dados.setor?.trim() || null) : antes.setor, dados.ativo ?? antes.ativo])
      .catch((e) => {
        if (e.code === '23505') throw new ErroAcesso('Já existe um perfil com esse nome.');
        throw e;
      });
    let mudancas: { incluidas: number[]; retiradas: number[] } | null = null;
    if (Array.isArray(dados.acoes)) {
      const novas = [...new Set(dados.acoes.map(Number).filter((x) => Number.isInteger(x) && x > 0))];
      const atuais: number[] = (await c.query(`SELECT acao_id FROM db_manaus.acs_perfil_acao WHERE perfil_id = $1`, [id]))
        .rows.map((r) => r.acao_id);
      const incluidas = novas.filter((x) => !atuais.includes(x));
      const retiradas = atuais.filter((x) => !novas.includes(x));
      if (retiradas.length) {
        await c.query(`DELETE FROM db_manaus.acs_perfil_acao WHERE perfil_id = $1 AND acao_id = ANY($2::int[])`, [id, retiradas]);
      }
      if (incluidas.length) {
        await c.query(
          `INSERT INTO db_manaus.acs_perfil_acao (perfil_id, acao_id)
           SELECT $1, a.id FROM db_manaus.acs_acao a WHERE a.id = ANY($2::int[]) ON CONFLICT DO NOTHING`, [id, incluidas]);
      }
      mudancas = { incluidas, retiradas };
    }
    const depois = {
      nome, setor: dados.setor !== undefined ? dados.setor : antes.setor, ativo: dados.ativo ?? antes.ativo,
      ...(dados.motivo?.trim() ? { motivo: dados.motivo.trim() } : {}),
    };
    await auditar(c, usuario, 'PERFIL', id, 'ALTERAR', antes,
      mudancas ? { ...depois, acoes_incluidas: mudancas.incluidas, acoes_retiradas: mudancas.retiradas } : depois);
    return { ok: true, ...(mudancas ? { incluidas: mudancas.incluidas.length, retiradas: mudancas.retiradas.length } : {}) };
  });
}

// ------------------------------------------------------------------ usuários
export async function listarUsuarios() {
  const { rows } = await getPgPool().query(
    `SELECT l.login_user_login AS login, l.login_user_name AS nome,
            u.login IS NOT NULL AS no_modelo_novo, COALESCE(u.usa_acesso_novo, false) AS usa_acesso_novo,
            -- o mesmo código da ficha e do faturamento/caixa (por filial), não a cópia em acs_usuario
            (SELECT NULLIF(btrim(t.codusr_delphi), '') FROM db_manaus.tb_user_perfil t
              WHERE t.user_login_id = l.login_user_login AND NULLIF(btrim(t.codusr_delphi), '') IS NOT NULL
              ORDER BY t.codigo_filial LIMIT 1) AS codusr_delphi,
            (SELECT string_agg(DISTINCT p.nome, ', ') FROM db_manaus.acs_usuario_perfil up
               JOIN db_manaus.acs_perfil p ON p.id = up.perfil_id WHERE up.login = l.login_user_login) AS perfis_novos,
            (SELECT string_agg(DISTINCT t.perfil_name, ', ') FROM db_manaus.tb_user_perfil t
              WHERE t.user_login_id = l.login_user_login) AS perfis_atuais,
            (SELECT string_agg(DISTINCT t.nome_filial, ', ') FROM db_manaus.tb_user_perfil t
              WHERE t.user_login_id = l.login_user_login) AS filiais,
            (SELECT count(*)::int FROM db_manaus.acs_usuario_excecao e WHERE e.login = l.login_user_login) AS excecoes
       FROM db_manaus.tb_login_user l
       LEFT JOIN db_manaus.acs_usuario u ON u.login = l.login_user_login
      ORDER BY l.login_user_login`);
  return rows;
}

/** Filiais do usuário: as do modelo atual (tb_user_perfil / tb_login_filiais) e as do novo. */
async function filiaisDoUsuario(login: string) {
  const { rows } = await getPgPool().query(
    `SELECT codigo_filial, max(nome_filial) AS nome_filial FROM (
        SELECT codigo_filial, nome_filial FROM db_manaus.tb_user_perfil WHERE user_login_id = $1
        UNION ALL SELECT codigo_filial, nome_filial FROM db_manaus.tb_login_filiais WHERE login_user_login = $1
        UNION ALL SELECT codigo_filial, NULL FROM db_manaus.acs_usuario_perfil WHERE login = $1
      ) f WHERE codigo_filial IS NOT NULL GROUP BY codigo_filial ORDER BY codigo_filial`, [login]);
  return rows.map((r) => ({ codigo_filial: Number(r.codigo_filial), nome_filial: r.nome_filial }));
}

export async function detalheUsuario(login: string) {
  const pool = getPgPool();
  const l = (await pool.query(
    `SELECT l.login_user_login AS login, l.login_user_name AS nome, u.login IS NOT NULL AS no_modelo_novo,
            COALESCE(u.usa_acesso_novo,false) AS usa_acesso_novo, u.codusr_delphi, u.ativado_em, u.ativado_por
       FROM db_manaus.tb_login_user l LEFT JOIN db_manaus.acs_usuario u ON u.login = l.login_user_login
      WHERE l.login_user_login = $1`, [login])).rows[0];
  if (!l) throw new ErroAcesso('Usuário não encontrado.', 404);
  const filiais = await filiaisDoUsuario(login);
  const perfis = (await pool.query(
    `SELECT up.codigo_filial, up.perfil_id, p.nome AS perfil FROM db_manaus.acs_usuario_perfil up
       JOIN db_manaus.acs_perfil p ON p.id = up.perfil_id WHERE up.login = $1`, [login])).rows;
  const perfisAtuais = (await pool.query(
    `SELECT codigo_filial, perfil_name, codusr_delphi, codvend, codcomprador, cod_conta
       FROM db_manaus.tb_user_perfil WHERE user_login_id = $1`, [login])).rows;
  const excecoes = (await pool.query(
    `SELECT e.id, e.acao_id, e.codigo_filial, e.efeito, e.motivo, e.valido_ate, e.criado_por, e.criado_em,
            a.modulo, a.tela_nome, a.nome AS acao_nome,
            (e.valido_ate IS NOT NULL AND e.valido_ate < (now() AT TIME ZONE 'America/Manaus')::date) AS vencida
       FROM db_manaus.acs_usuario_excecao e JOIN db_manaus.acs_acao a ON a.id = e.acao_id
      WHERE e.login = $1 ORDER BY a.modulo, a.tela_nome, a.ordem`, [login])).rows;
  return {
    ...l,
    filiais: filiais.map((f) => ({
      ...f,
      perfil_id: perfis.find((p) => Number(p.codigo_filial) === f.codigo_filial)?.perfil_id ?? null,
      perfil_atual: perfisAtuais.find((p) => Number(p.codigo_filial) === f.codigo_filial)?.perfil_name ?? null,
      codusr_delphi: perfisAtuais.find((p) => Number(p.codigo_filial) === f.codigo_filial)?.codusr_delphi?.trim() || null,
      // vínculos da filial (tb_user_perfil): vendedor (codusr da venda), comprador e conta de caixa
      codvend: String(perfisAtuais.find((p) => Number(p.codigo_filial) === f.codigo_filial)?.codvend ?? '').trim() || null,
      codcomprador: String(perfisAtuais.find((p) => Number(p.codigo_filial) === f.codigo_filial)?.codcomprador ?? '').trim() || null,
      cod_conta: String(perfisAtuais.find((p) => Number(p.codigo_filial) === f.codigo_filial)?.cod_conta ?? '').trim() || null,
    })),
    excecoes,
  };
}

/**
 * Acesso efetivo numa filial, ação por ação, com a origem: PERFIL, PERMITIR (exceção),
 * NEGADA (o perfil dá, a exceção tira). Para a matriz colorida e o "ver como".
 */
export async function efetivoDetalhado(login: string, filial: number) {
  const { rows } = await getPgPool().query(
    `WITH perfil AS (
        SELECT pa.acao_id FROM db_manaus.acs_usuario_perfil up
          JOIN db_manaus.acs_perfil p ON p.id = up.perfil_id AND p.ativo
          JOIN db_manaus.acs_perfil_acao pa ON pa.perfil_id = p.id
         WHERE up.login = $1 AND up.codigo_filial = $2
      ), exc AS (
        SELECT acao_id, efeito FROM db_manaus.acs_usuario_excecao
         WHERE login = $1 AND (codigo_filial IS NULL OR codigo_filial = $2)
           AND (valido_ate IS NULL OR valido_ate >= (now() AT TIME ZONE 'America/Manaus')::date)
      )
      SELECT a.id AS acao_id,
             CASE WHEN EXISTS (SELECT 1 FROM exc WHERE exc.acao_id = a.id AND efeito = 'NEGAR') THEN 'NEGADA'
                  WHEN EXISTS (SELECT 1 FROM perfil WHERE perfil.acao_id = a.id) THEN 'PERFIL'
                  ELSE 'PERMITIR' END AS origem
        FROM db_manaus.acs_acao a
       WHERE a.ativo AND (a.id IN (SELECT acao_id FROM perfil) OR a.id IN (SELECT acao_id FROM exc))`,
    [login, filial]);
  return rows;
}

export async function incluirNoModeloNovo(usuario: string, login: string, perfilId: number, codusrDelphi?: string | null) {
  const filiais = await filiaisDoUsuario(login);
  if (!filiais.length) throw new ErroAcesso('O usuário não tem filial cadastrada.');
  return emTransacao(async (c) => {
    const ok = (await c.query(`SELECT 1 FROM db_manaus.tb_login_user WHERE login_user_login = $1`, [login])).rowCount;
    if (!ok) throw new ErroAcesso('Usuário não encontrado.', 404);
    await c.query(
      `INSERT INTO db_manaus.acs_usuario (login, codusr_delphi) VALUES ($1,$2)
       ON CONFLICT (login) DO UPDATE SET codusr_delphi = COALESCE(EXCLUDED.codusr_delphi, db_manaus.acs_usuario.codusr_delphi),
         atualizado_em = now()`, [login, codusrDelphi?.trim() || null]);
    for (const f of filiais) {
      await c.query(
        `INSERT INTO db_manaus.acs_usuario_perfil (login, codigo_filial, perfil_id) VALUES ($1,$2,$3)
         ON CONFLICT (login, codigo_filial) DO NOTHING`, [login, f.codigo_filial, perfilId]);
    }
    await auditar(c, usuario, 'USUARIO', login, 'INCLUIR', null, { perfil_id: perfilId, filiais: filiais.map((f) => f.codigo_filial) });
    return { ok: true };
  });
}

/** Perfil por filial: [{codigo_filial, perfil_id|null}] (null = sem perfil nessa filial). */
export async function salvarPerfisFilial(usuario: string, login: string, itens: { codigo_filial: number; perfil_id: number | null }[]) {
  return emTransacao(async (c) => {
    const u = (await c.query(`SELECT usa_acesso_novo FROM db_manaus.acs_usuario WHERE login = $1 FOR UPDATE`, [login])).rows[0];
    if (!u) throw new ErroAcesso('Usuário ainda não está no modelo novo.');
    const antes = (await c.query(`SELECT codigo_filial, perfil_id FROM db_manaus.acs_usuario_perfil WHERE login = $1 ORDER BY 1`, [login])).rows;
    const validos = itens.filter((i) => Number.isInteger(Number(i.codigo_filial)));
    if (u.usa_acesso_novo && !validos.some((i) => i.perfil_id)) {
      throw new ErroAcesso('Com o acesso novo ligado, o usuário precisa de perfil em pelo menos uma filial.');
    }
    for (const i of validos) {
      if (i.perfil_id) {
        const ativo = (await c.query(`SELECT ativo FROM db_manaus.acs_perfil WHERE id = $1`, [i.perfil_id])).rows[0];
        if (!ativo?.ativo) throw new ErroAcesso('Perfil inexistente ou desativado.');
        await c.query(
          `INSERT INTO db_manaus.acs_usuario_perfil (login, codigo_filial, perfil_id) VALUES ($1,$2,$3)
           ON CONFLICT (login, codigo_filial) DO UPDATE SET perfil_id = EXCLUDED.perfil_id`,
          [login, Number(i.codigo_filial), i.perfil_id]);
      } else {
        await c.query(`DELETE FROM db_manaus.acs_usuario_perfil WHERE login = $1 AND codigo_filial = $2`, [login, Number(i.codigo_filial)]);
      }
    }
    const depois = (await c.query(`SELECT codigo_filial, perfil_id FROM db_manaus.acs_usuario_perfil WHERE login = $1 ORDER BY 1`, [login])).rows;
    await auditar(c, usuario, 'USUARIO_PERFIL', login, 'ALTERAR', antes, depois);
    await c.query(`UPDATE db_manaus.acs_usuario SET atualizado_em = now() WHERE login = $1`, [login]);
    return { ok: true };
  });
}

/**
 * Salva o acesso do usuário de uma vez (editor por nível, decisão de 07/12/2026):
 * - um perfil só, gravado em todas as filiais marcadas (as desmarcadas ficam sem perfil);
 * - exceções como conjunto completo, valendo em todas as filiais (codigo_filial NULL). A tela manda
 *   a diferença entre o que a pessoa deve ter e o que o perfil dá; o que não vier é removido.
 *   Exceção que continua igual mantém quem criou e quando.
 * Quem ainda não está no modelo novo entra nele (com o acesso novo desligado).
 */
export type ExcecaoCompacta = [acaoId: number, efeito: 'P' | 'N', motivo: number, validoAte: string | null];

// ------------------------------------------------------------------ código Delphi / código web
/**
 * Valor que a tela manda para "gerar código novo": quem não existe no Delphi recebe um código do
 * sistema web, W001…W999. Fica só em tb_user_perfil (e acs_usuario) — nunca em dbusuario_delphi,
 * que é a cópia do Oracle. A letra garante que nunca colide com um código que o Delphi venha a
 * criar (os do Delphi são só números) e cabe nos varchar(4) de codusr.
 */
export const CODIGO_DELPHI_NOVO = 'NOVO';
const RX_CODIGO_WEB = '^W[0-9]{3}$';

async function codigoWebDoLogin(c: PoolClient, login: string): Promise<string> {
  const ja = (await c.query(
    `SELECT btrim(codusr_delphi) AS cod FROM db_manaus.tb_user_perfil
      WHERE UPPER(user_login_id) = UPPER($1) AND btrim(codusr_delphi) ~ $2
     UNION ALL
     SELECT btrim(codusr_delphi) FROM db_manaus.acs_usuario
      WHERE UPPER(login) = UPPER($1) AND btrim(codusr_delphi) ~ $2
     LIMIT 1`, [login, RX_CODIGO_WEB])).rows[0]?.cod;
  if (ja) return ja;
  // Um por vez: dois cadastros ao mesmo tempo não pegam o mesmo número.
  await c.query(`SELECT pg_advisory_xact_lock(hashtext('acs_codigo_web'))`);
  const n = Number((await c.query(
    `SELECT COALESCE(MAX(substr(x, 2)::int), 0) AS n FROM (
       SELECT btrim(codusr_delphi) AS x FROM db_manaus.tb_user_perfil
       UNION ALL SELECT btrim(codusr_delphi) FROM db_manaus.acs_usuario) t
      WHERE x ~ $1`, [RX_CODIGO_WEB])).rows[0].n) + 1;
  if (n > 999) throw new ErroAcesso('Acabaram os códigos do sistema web (W001 a W999). Fale com o suporte.');
  return `W${String(n).padStart(3, '0')}`;
}

/** Resolve o valor vindo da tela (código escolhido, "NOVO" ou vazio) e confere que não é de outra pessoa. */
async function resolverCodigoDelphi(c: PoolClient, login: string, valor: unknown): Promise<string | null> {
  const t = String(valor ?? '').trim().toUpperCase();
  if (!t) return null;
  const cod = t === CODIGO_DELPHI_NOVO ? await codigoWebDoLogin(c, login) : t.slice(0, 4);
  const outro = (await c.query(
    `SELECT user_login_id FROM db_manaus.tb_user_perfil
      WHERE btrim(codusr_delphi) = $1 AND UPPER(user_login_id) <> UPPER($2) LIMIT 1`, [cod, login])).rows[0];
  if (outro) throw new ErroAcesso(`O Código Delphi ${cod} já é do usuário ${outro.user_login_id}.`);
  return cod;
}

/** Telas que gravam o Código Delphi (faturar, vender, devolver, embarque, transferência, caixa). */
const TELAS_COM_CODIGO_DELPHI = [
  '/faturamento/novoFaturamento', '/admin/financeiro/faturar', '/vendas/venda-balcao', '/compras/devolucao',
  '/compras/embarque', '/compras/entrada-xml/embarque', '/estoque/transferencia-referencia',
  '/admin/financeiro/caixa', '/admin/financeiro/contasAReceber',
];

/** Aviso para a tela: o usuário opera alguma dessas telas e não tem Código Delphi em nenhuma filial. */
async function avisoSemCodigoDelphi(c: PoolClient, login: string): Promise<string | null> {
  const r = (await c.query(
    `SELECT EXISTS (SELECT 1 FROM db_manaus.tb_user_perfil
                     WHERE UPPER(user_login_id) = UPPER($1) AND NULLIF(btrim(codusr_delphi), '') IS NOT NULL) AS tem,
            (SELECT string_agg(DISTINCT a.tela_path, ', ')
               FROM db_manaus.acs_usuario_perfil up
               CROSS JOIN LATERAL db_manaus.acs_acesso_efetivo(up.login, up.codigo_filial) e
               JOIN db_manaus.acs_acao a ON a.id = e.acao_id
              WHERE up.login = $1 AND a.tela_path = ANY($2::text[])
                AND a.chave NOT IN ('ver', 'exportar', 'imprimir')) AS telas`,
    [login, TELAS_COM_CODIGO_DELPHI])).rows[0];
  if (r.tem || !r.telas) return null;
  return `${login} está sem Código Delphi e opera ${r.telas}. Ao emitir nota, vender ou receber vai aparecer o erro `
    + '"Usuário sem Código Delphi". Escolha o código dele no Delphi ou use "Gerar código novo" se ele não existe no Delphi.';
}

export async function salvarAcessoUsuario(usuario: string, login: string, d: {
  perfil_id: number; filiais: number[]; motivos: string[]; excecoes: ExcecaoCompacta[]; codusr_delphi?: string | null;
  /** Código Delphi por filial → tb_user_perfil.codusr_delphi (o que faturamento e caixa usam). */
  delphi_filial?: Record<string, string | null>;
  /** Vendedor, comprador e conta de caixa por filial → tb_user_perfil (como no cadastro de usuário novo). */
  vinculos_filial?: Record<string, { codvend?: string | null; codcomprador?: string | null; cod_conta?: string | null }>;
}) {
  const perfilId = Number(d.perfil_id);
  if (!perfilId) throw new ErroAcesso('Escolha o perfil.');
  const filiaisPermitidas = new Set((await filiaisDoUsuario(login)).map((f) => f.codigo_filial));
  const filiais = [...new Set((d.filiais || []).map(Number))].filter((f) => filiaisPermitidas.has(f));
  if (!filiais.length) throw new ErroAcesso('Marque pelo menos uma filial.');
  const motivos = (d.motivos || []).map((m) => String(m || '').trim());
  const novas = new Map<number, { efeito: 'PERMITIR' | 'NEGAR'; motivo: string; valido_ate: string | null }>();
  for (const e of Array.isArray(d.excecoes) ? d.excecoes : []) {
    const [acaoId, ef, mi, ate] = e;
    const motivo = motivos[Number(mi)] || '';
    if (!motivo) throw new ErroAcesso('Informe o motivo das exceções.');
    if (ate && !/^\d{4}-\d{2}-\d{2}$/.test(ate)) throw new ErroAcesso('Data de validade inválida.');
    novas.set(Number(acaoId), { efeito: ef === 'N' ? 'NEGAR' : 'PERMITIR', motivo, valido_ate: ate || null });
  }

  return emTransacao(async (c) => {
    const ok = (await c.query(`SELECT 1 FROM db_manaus.tb_login_user WHERE login_user_login = $1`, [login])).rowCount;
    if (!ok) throw new ErroAcesso('Usuário não encontrado.', 404);
    await c.query(
      `INSERT INTO db_manaus.acs_usuario (login, codusr_delphi) VALUES ($1,$2)
       ON CONFLICT (login) DO UPDATE SET codusr_delphi = COALESCE(EXCLUDED.codusr_delphi, db_manaus.acs_usuario.codusr_delphi),
         atualizado_em = now()`, [login, (d.codusr_delphi?.trim().toUpperCase() === CODIGO_DELPHI_NOVO ? null : d.codusr_delphi?.trim()) || null]);
    await c.query(`SELECT 1 FROM db_manaus.acs_usuario WHERE login = $1 FOR UPDATE`, [login]);

    // Código Delphi por filial (tb_user_perfil, a linha da filial no cadastro de hoje).
    if (d.delphi_filial && typeof d.delphi_filial === 'object') {
      const nomes = new Map((await filiaisDoUsuario(login)).map((f) => [f.codigo_filial, f.nome_filial]));
      for (const [k, v] of Object.entries(d.delphi_filial)) {
        const cf = Number(k);
        if (!filiaisPermitidas.has(cf)) continue;
        const novo = await resolverCodigoDelphi(c, login, v);
        const atual = (await c.query(
          `SELECT codusr_delphi FROM db_manaus.tb_user_perfil WHERE user_login_id = $1 AND codigo_filial = $2 FOR UPDATE`,
          [login, cf])).rows;
        const antes = atual.length ? (String(atual[0].codusr_delphi ?? '').trim() || null) : null;
        if (antes === novo) continue;
        if (atual.length) {
          await c.query(`UPDATE db_manaus.tb_user_perfil SET codusr_delphi = $3 WHERE user_login_id = $1 AND codigo_filial = $2`,
            [login, cf, novo]);
        } else if (novo) {
          const nome = nomes.get(cf) ?? (await c.query(
            `SELECT nome_filial FROM db_manaus.tb_filial WHERE codigo_filial = $1`, [cf])).rows[0]?.nome_filial ?? null;
          await c.query(
            `INSERT INTO db_manaus.tb_user_perfil (user_login_id, perfil_name, codigo_filial, nome_filial, codusr_delphi)
             VALUES ($1,$2,$3,$4,$5)`, [login, PERFIL_RESERVA, cf, nome, novo]);
        }
        await auditar(c, usuario, 'USUARIO', login, 'ALTERAR', { filial: cf, codusr_delphi: antes }, { filial: cf, codusr_delphi: novo });
      }
      // No modelo novo fica o da primeira filial que tiver (normalmente Manaus), para a lista.
      await c.query(
        `UPDATE db_manaus.acs_usuario SET codusr_delphi = (
            SELECT NULLIF(trim(codusr_delphi), '') FROM db_manaus.tb_user_perfil
             WHERE user_login_id = $1 AND NULLIF(trim(codusr_delphi), '') IS NOT NULL ORDER BY codigo_filial LIMIT 1)
          WHERE login = $1`, [login]);
    }

    // Vínculos por filial: vendedor (vira o codusr da venda/orçamento), comprador e conta de caixa.
    if (d.vinculos_filial && typeof d.vinculos_filial === 'object') {
      const txt = (v: unknown) => {
        const t = String(v ?? '').trim();
        return t ? t.slice(0, 10) : null;
      };
      const nomes = new Map((await filiaisDoUsuario(login)).map((f) => [f.codigo_filial, f.nome_filial]));
      for (const [k, v] of Object.entries(d.vinculos_filial)) {
        const cf = Number(k);
        if (!filiaisPermitidas.has(cf) || !v || typeof v !== 'object') continue;
        const novo = { codvend: txt(v.codvend), codcomprador: txt(v.codcomprador), cod_conta: txt(v.cod_conta) };
        const atual = (await c.query(
          `SELECT codvend, codcomprador, cod_conta FROM db_manaus.tb_user_perfil
            WHERE user_login_id = $1 AND codigo_filial = $2 FOR UPDATE`, [login, cf])).rows;
        const antes = {
          codvend: txt(atual[0]?.codvend), codcomprador: txt(atual[0]?.codcomprador), cod_conta: txt(atual[0]?.cod_conta),
        };
        if (JSON.stringify(antes) === JSON.stringify(novo)) continue;
        if (atual.length) {
          await c.query(
            `UPDATE db_manaus.tb_user_perfil SET codvend = $3, codcomprador = $4, cod_conta = $5
              WHERE user_login_id = $1 AND codigo_filial = $2`, [login, cf, novo.codvend, novo.codcomprador, novo.cod_conta]);
        } else {
          const nome = nomes.get(cf) ?? (await c.query(
            `SELECT nome_filial FROM db_manaus.tb_filial WHERE codigo_filial = $1`, [cf])).rows[0]?.nome_filial ?? null;
          await c.query(
            `INSERT INTO db_manaus.tb_user_perfil (user_login_id, perfil_name, codigo_filial, nome_filial, codvend, codcomprador, cod_conta)
             VALUES ($1,$2,$3,$4,$5,$6,$7)`, [login, PERFIL_RESERVA, cf, nome, novo.codvend, novo.codcomprador, novo.cod_conta]);
        }
        await auditar(c, usuario, 'USUARIO', login, 'ALTERAR', { filial: cf, ...antes }, { filial: cf, ...novo });
      }
    }

    // perfil
    const perfisAntes = (await c.query(
      `SELECT codigo_filial, perfil_id FROM db_manaus.acs_usuario_perfil WHERE login = $1 ORDER BY 1`, [login])).rows;
    const p = (await c.query(`SELECT ativo FROM db_manaus.acs_perfil WHERE id = $1`, [perfilId])).rows[0];
    const jaUsava = perfisAntes.some((x) => Number(x.perfil_id) === perfilId);
    if (!p || (!p.ativo && !jaUsava)) throw new ErroAcesso('Perfil inexistente ou desativado.');
    await c.query(`DELETE FROM db_manaus.acs_usuario_perfil WHERE login = $1 AND NOT (codigo_filial = ANY($2::int[]))`,
      [login, filiais]);
    for (const f of filiais) {
      await c.query(
        `INSERT INTO db_manaus.acs_usuario_perfil (login, codigo_filial, perfil_id) VALUES ($1,$2,$3)
         ON CONFLICT (login, codigo_filial) DO UPDATE SET perfil_id = EXCLUDED.perfil_id`, [login, f, perfilId]);
    }
    const perfisDepois = (await c.query(
      `SELECT codigo_filial, perfil_id FROM db_manaus.acs_usuario_perfil WHERE login = $1 ORDER BY 1`, [login])).rows;
    if (JSON.stringify(perfisAntes) !== JSON.stringify(perfisDepois)) {
      await auditar(c, usuario, 'USUARIO_PERFIL', login, 'ALTERAR', perfisAntes, perfisDepois);
    }

    // exceções
    const antes = (await c.query(
      `SELECT id, acao_id, codigo_filial, efeito, motivo, to_char(valido_ate, 'YYYY-MM-DD') AS valido_ate
         FROM db_manaus.acs_usuario_excecao WHERE login = $1 FOR UPDATE`, [login])).rows;
    const remover: number[] = [];
    const mantidas = new Set<number>();
    for (const e of antes) {
      const n = novas.get(Number(e.acao_id));
      if (n && e.codigo_filial == null && e.efeito === n.efeito && !mantidas.has(Number(e.acao_id))) {
        mantidas.add(Number(e.acao_id));
        if (e.motivo !== n.motivo || (e.valido_ate || null) !== n.valido_ate) {
          await c.query(`UPDATE db_manaus.acs_usuario_excecao SET motivo = $2, valido_ate = $3 WHERE id = $1`,
            [e.id, n.motivo, n.valido_ate]);
        }
      } else {
        remover.push(e.id);
      }
    }
    if (remover.length) {
      await c.query(`DELETE FROM db_manaus.acs_usuario_excecao WHERE id = ANY($1::int[])`, [remover]);
    }
    for (const [acaoId, n] of novas) {
      if (mantidas.has(acaoId)) continue;
      await c.query(
        `INSERT INTO db_manaus.acs_usuario_excecao (login, acao_id, codigo_filial, efeito, motivo, valido_ate, criado_por)
         VALUES ($1,$2,NULL,$3,$4,$5,$6)`, [login, acaoId, n.efeito, n.motivo, n.valido_ate, usuario])
        .catch((x) => {
          if (x.code === '23503') throw new ErroAcesso('Ação inexistente.');
          throw x;
        });
    }
    const depois = (await c.query(
      `SELECT acao_id, efeito, motivo, to_char(valido_ate, 'YYYY-MM-DD') AS valido_ate
         FROM db_manaus.acs_usuario_excecao WHERE login = $1 ORDER BY acao_id`, [login])).rows;
    const resumo = (l: { acao_id: number; efeito: string; motivo: string; valido_ate: string | null }[]) =>
      l.map((e) => `${e.acao_id}:${e.efeito}:${e.motivo}:${e.valido_ate || ''}`).sort().join('|');
    if (resumo(antes) !== resumo(depois)) {
      await auditar(c, usuario, 'EXCECAO', login, 'ALTERAR',
        antes.map(({ id: _id, ...e }) => e), depois);
    }
    await c.query(`UPDATE db_manaus.acs_usuario SET atualizado_em = now() WHERE login = $1`, [login]);
    return { ok: true, incluidas: novas.size - mantidas.size, removidas: remover.length, aviso: await avisoSemCodigoDelphi(c, login) };
  });
}

export async function incluirExcecao(usuario: string, login: string, e: {
  acao_id: number; efeito: 'PERMITIR' | 'NEGAR'; codigo_filial?: number | null; motivo: string; valido_ate?: string | null;
}) {
  if (!['PERMITIR', 'NEGAR'].includes(e.efeito)) throw new ErroAcesso('Efeito inválido.');
  if (!String(e.motivo || '').trim()) throw new ErroAcesso('Informe o motivo da exceção.');
  if (e.valido_ate && !/^\d{4}-\d{2}-\d{2}$/.test(e.valido_ate)) throw new ErroAcesso('Data de validade inválida.');
  return emTransacao(async (c) => {
    if (!(await c.query(`SELECT 1 FROM db_manaus.acs_usuario WHERE login = $1`, [login])).rowCount) {
      throw new ErroAcesso('Usuário ainda não está no modelo novo.');
    }
    const { rows } = await c.query(
      `INSERT INTO db_manaus.acs_usuario_excecao (login, acao_id, codigo_filial, efeito, motivo, valido_ate, criado_por)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [login, e.acao_id, e.codigo_filial ?? null, e.efeito, String(e.motivo).trim(), e.valido_ate || null, usuario])
      .catch((x) => {
        if (x.code === '23505') throw new ErroAcesso('Já existe exceção para essa ação nessa filial. Remova a anterior antes.');
        if (x.code === '23503') throw new ErroAcesso('Ação inexistente.');
        throw x;
      });
    await auditar(c, usuario, 'EXCECAO', `${login}:${rows[0].id}`, 'INCLUIR', null, { login, ...rows[0] });
    return rows[0];
  });
}

export async function removerExcecao(usuario: string, login: string, id: number) {
  return emTransacao(async (c) => {
    const { rows } = await c.query(`DELETE FROM db_manaus.acs_usuario_excecao WHERE id = $1 AND login = $2 RETURNING *`, [id, login]);
    if (!rows[0]) throw new ErroAcesso('Exceção não encontrada.', 404);
    await auditar(c, usuario, 'EXCECAO', `${login}:${id}`, 'EXCLUIR', rows[0], null);
    return { ok: true };
  });
}

export async function ativarAcessoNovo(usuario: string, login: string, ligar: boolean) {
  return emTransacao(async (c) => {
    const u = (await c.query(`SELECT usa_acesso_novo FROM db_manaus.acs_usuario WHERE login = $1 FOR UPDATE`, [login])).rows[0];
    if (!u) throw new ErroAcesso('Usuário ainda não está no modelo novo.');
    if (ligar) {
      const n = (await c.query(`SELECT count(*)::int n FROM db_manaus.acs_usuario_perfil WHERE login = $1`, [login])).rows[0].n;
      if (!n) throw new ErroAcesso('Defina o perfil em pelo menos uma filial antes de ligar o acesso novo.');
      if (login === usuario) throw new ErroAcesso('Você não pode ligar o acesso novo para você mesmo por aqui.');
    }
    await c.query(
      `UPDATE db_manaus.acs_usuario SET usa_acesso_novo = $2,
              ativado_em = CASE WHEN $2 THEN now() ELSE ativado_em END,
              ativado_por = CASE WHEN $2 THEN $3 ELSE ativado_por END, atualizado_em = now()
        WHERE login = $1`, [login, ligar, usuario]);
    await auditar(c, usuario, 'USUARIO', login, ligar ? 'ATIVAR' : 'DESATIVAR',
      { usa_acesso_novo: u.usa_acesso_novo }, { usa_acesso_novo: ligar });
    return { ok: true };
  });
}

export async function listarFiliais() {
  const { rows } = await getPgPool().query(
    `SELECT codigo_filial, nome_filial FROM db_manaus.tb_filial ORDER BY codigo_filial`);
  return rows.map((r) => ({ codigo_filial: Number(r.codigo_filial), nome_filial: r.nome_filial }));
}

/**
 * Novo usuário direto no modelo novo. Grava também no modelo atual (tb_login_user,
 * tb_user_perfil, tb_login_filiais), que é o que o login usa para senha e filiais:
 * - senha inicial = o próprio login (mesma regra da tela Acessos › Usuários);
 * - tb_user_perfil.perfil_name = 'ACESSO NOVO' (migration 110): perfil de reserva sem telas no
 *   modelo atual; se o acesso novo for desligado, o usuário fica sem acesso (e não com acesso
 *   indevido).
 * Vínculos por filial (vendedor, comprador, operador, código Delphi, armazéns) vão para
 * tb_user_perfil e tb_login_armazem_user, como na tela antiga. Funções valem pelo perfil novo.
 */
const PERFIL_RESERVA = 'ACESSO NOVO';

export type VinculoFilial = {
  codvend?: string | null; codcomprador?: string | null; cod_conta?: string | null;
  codusr_delphi?: string | null; armazens?: number[];
};

export async function criarUsuario(usuario: string, d: {
  login: string; nome: string; perfil_id: number; filiais: number[]; codusr_delphi?: string | null;
  codvend?: string | null; ligar?: boolean;
  /** Vínculos por filial (como na tela antiga): vendedor, comprador, operador de caixa, código Delphi, armazéns. */
  vinculos?: Record<string, VinculoFilial | undefined>;
}) {
  const login = String(d.login || '').trim().toUpperCase();
  const nome = String(d.nome || '').trim().toUpperCase();
  const filiais = [...new Set((d.filiais || []).map(Number).filter((x) => Number.isInteger(x) && x > 0))];
  if (!/^[A-Z0-9._-]{3,30}$/.test(login)) throw new ErroAcesso('Login inválido: de 3 a 30 caracteres, só letras, números, ponto, hífen e sublinhado.');
  if (nome.length < 3) throw new ErroAcesso('Informe o nome do usuário.');
  if (!filiais.length) throw new ErroAcesso('Escolha pelo menos uma filial.');
  if (!d.perfil_id) throw new ErroAcesso('Escolha o perfil.');
  const hash = await bcrypt.hash(login, 10);
  return emTransacao(async (c) => {
    if ((await c.query(`SELECT 1 FROM db_manaus.tb_login_user WHERE upper(login_user_login) = $1`, [login])).rowCount) {
      throw new ErroAcesso('Já existe um usuário com esse login.');
    }
    const p = (await c.query(`SELECT nome, ativo FROM db_manaus.acs_perfil WHERE id = $1`, [d.perfil_id])).rows[0];
    if (!p?.ativo) throw new ErroAcesso('Perfil inexistente ou desativado.');
    const fil = (await c.query(
      `SELECT codigo_filial, nome_filial FROM db_manaus.tb_filial WHERE codigo_filial = ANY($1::int[])`, [filiais])).rows;
    if (fil.length !== filiais.length) throw new ErroAcesso('Filial inválida.');
    await c.query(
      `INSERT INTO db_manaus.tb_login_user (login_user_login, login_user_name, login_user_password) VALUES ($1,$2,$3)`,
      [login, nome, hash]);
    const txt = (v: unknown, max: number) => {
      const t = String(v ?? '').trim();
      return t ? t.slice(0, max) : null;
    };
    const vinc: Record<number, { codvend: string | null; codcomprador: string | null; cod_conta: string | null; codusr_delphi: string | null; armazens: number[] }> = {};
    for (const f of fil) {
      const v = d.vinculos?.[String(f.codigo_filial)] ?? {};
      vinc[f.codigo_filial] = {
        codvend: txt(v.codvend ?? d.codvend, 10),
        codcomprador: txt(v.codcomprador, 10),
        cod_conta: txt(v.cod_conta, 10),
        codusr_delphi: await resolverCodigoDelphi(c, login, v.codusr_delphi ?? d.codusr_delphi),
        armazens: [...new Set((v.armazens ?? []).map(Number).filter((x) => Number.isInteger(x) && x > 0))],
      };
    }
    for (const f of fil) {
      const v = vinc[f.codigo_filial];
      await c.query(
        `INSERT INTO db_manaus.tb_user_perfil (user_login_id, perfil_name, codigo_filial, nome_filial, codvend, codcomprador, cod_conta, codusr_delphi)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [login, PERFIL_RESERVA, f.codigo_filial, f.nome_filial, v.codvend, v.codcomprador, v.cod_conta, v.codusr_delphi]);
      await c.query(
        `INSERT INTO db_manaus.tb_login_filiais (login_user_login, codigo_filial, nome_filial) VALUES ($1,$2,$3)`,
        [login, f.codigo_filial, f.nome_filial]);
      if (v.armazens.length) {
        // Só armazéns ativos daquela filial (dbarmazem.filial guarda o nome da filial).
        const ok = (await c.query(
          `SELECT id_armazem FROM db_manaus.dbarmazem
            WHERE id_armazem = ANY($1::int[]) AND upper(trim(filial)) = upper(trim($2))`,
          [v.armazens, f.nome_filial])).rows.map((r) => Number(r.id_armazem));
        if (ok.length !== v.armazens.length) throw new ErroAcesso(`Armazém que não é da filial ${f.nome_filial}.`);
        for (const a of ok) {
          await c.query(
            `INSERT INTO db_manaus.tb_login_armazem_user (id_armazem, login_user_login, login_perfil_name, codigo_filial)
             VALUES ($1,$2,$3,$4)`,
            [a, login, PERFIL_RESERVA, f.codigo_filial]);
        }
      }
    }
    // Código Delphi do modelo novo: o da primeira filial que tiver (normalmente Manaus).
    const delphi = fil.map((f) => vinc[f.codigo_filial].codusr_delphi).find(Boolean) ?? null;
    const ligar = d.ligar !== false;
    await c.query(
      `INSERT INTO db_manaus.acs_usuario (login, usa_acesso_novo, codusr_delphi, ativado_em, ativado_por)
       VALUES ($1,$2,$3, CASE WHEN $2 THEN now() END, CASE WHEN $2 THEN $4 END)`,
      [login, ligar, delphi, usuario]);
    for (const f of fil) {
      await c.query(`INSERT INTO db_manaus.acs_usuario_perfil (login, codigo_filial, perfil_id) VALUES ($1,$2,$3)`,
        [login, f.codigo_filial, d.perfil_id]);
    }
    await auditar(c, usuario, 'USUARIO', login, 'INCLUIR', null,
      { novo_login: true, nome, perfil: p.nome, filiais, vinculos: vinc, acesso_novo: ligar });
    return { login, senha_inicial: 'igual ao login', codusr_delphi: delphi, aviso: await avisoSemCodigoDelphi(c, login) };
  });
}

// ------------------------------------------------------------------ auditoria
export async function listarAuditoria(f: { usuario?: string; entidade?: string; alvo?: string; de?: string; ate?: string; limite?: number }) {
  const cond: string[] = [];
  const p: unknown[] = [];
  if (f.usuario) { p.push(f.usuario); cond.push(`usuario ILIKE '%' || $${p.length} || '%'`); }
  if (f.entidade) { p.push(f.entidade); cond.push(`entidade = $${p.length}`); }
  if (f.alvo) { p.push(f.alvo); cond.push(`entidade_id ILIKE '%' || $${p.length} || '%'`); }
  if (f.de) { p.push(f.de); cond.push(`quem_data >= $${p.length}::date`); }
  if (f.ate) { p.push(f.ate); cond.push(`quem_data <= $${p.length}::date`); }
  p.push(Math.min(Math.max(Number(f.limite) || 200, 1), 1000));
  const { rows } = await getPgPool().query(
    `SELECT * FROM (
        SELECT id, quando, (quando AT TIME ZONE 'America/Manaus')::date AS quem_data, usuario, entidade, entidade_id,
               operacao, antes, depois
          FROM db_manaus.acs_auditoria) a
      ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''}
      ORDER BY id DESC LIMIT $${p.length}`, p);
  return rows;
}
