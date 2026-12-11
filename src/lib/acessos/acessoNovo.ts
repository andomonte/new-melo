/**
 * Modelo NOVO de acessos (tabelas acs_*, migrations 107/108). Plano:
 * documentacao/PLANO_ACESSOS_NOVO.md.
 *
 * Só vale para o usuário com acs_usuario.usa_acesso_novo = true. Para os demais, quem
 * chama continua no modelo atual (tb_user_perfil / tb_grupo_Permissao / tb_login_access_*).
 *
 * O resultado sai NO MESMO FORMATO do modelo atual, para o menu e as telas funcionarem
 * sem mudança:
 *   permissoes: [{ id, grupoId, editar, cadastrar, remover, exportar, tb_telas: {...} }]
 *               uma por tela com a ação "ver" (sem "ver", a tela não aparece);
 *   funcoes:    [{ id_functions, sigla, descricao }] a partir de acs_sigla_legada;
 * e acrescenta `acoes` ("<tela_path>:<chave>"), para a checagem por ação (usePode).
 */
import { getPgPool } from '@/lib/pg';

export type PermissaoLegada = {
  id: number;
  grupoId: string;
  editar: boolean;
  cadastrar: boolean;
  remover: boolean;
  exportar: boolean;
  tb_telas: { CODIGO_TELA: number; PATH_TELA: string; NOME_TELA: string };
};

export type FuncaoLegada = { id_functions: number | null; sigla: string; descricao: string };

export type AcessoEfetivo = {
  ativo: true;
  perfil: string | null;
  codigoFilial: number | null;
  permissoes: PermissaoLegada[];
  funcoes: FuncaoLegada[];
  acoes: string[];
};

export async function usaAcessoNovo(login: string): Promise<boolean> {
  if (!login) return false;
  const { rows } = await getPgPool().query(
    `SELECT usa_acesso_novo FROM db_manaus.acs_usuario WHERE login = $1`,
    [login],
  );
  return rows[0]?.usa_acesso_novo === true;
}

/**
 * Filial do usuário no modelo novo. `filial` pode vir como nome (MANAUS, cookie filial_melo)
 * ou código. Sem filial (login antes de escolher), usa a primeira em que ele tem perfil.
 */
async function resolverFilial(login: string, filial?: string | null): Promise<number | null> {
  const pool = getPgPool();
  const f = String(filial ?? '').trim();
  if (f) {
    if (/^\d+$/.test(f)) return Number(f);
    const { rows } = await pool.query(
      `SELECT codigo_filial FROM db_manaus.tb_user_perfil
        WHERE user_login_id = $1 AND upper(trim(nome_filial)) = upper($2)
       UNION ALL
       SELECT codigo_filial FROM db_manaus.tb_login_filiais
        WHERE login_user_login = $1 AND upper(trim(nome_filial)) = upper($2)
       LIMIT 1`,
      [login, f],
    );
    if (rows[0]) return Number(rows[0].codigo_filial);
  }
  const { rows } = await pool.query(
    `SELECT min(codigo_filial) AS c FROM db_manaus.acs_usuario_perfil WHERE login = $1`,
    [login],
  );
  return rows[0]?.c != null ? Number(rows[0].c) : null;
}

/** Acesso efetivo na filial (regra: perfil + PERMITIR − NEGAR, ver acs_acesso_efetivo). */
export async function acessoEfetivo(login: string, filial?: string | null): Promise<AcessoEfetivo> {
  const pool = getPgPool();
  const codigoFilial = await resolverFilial(login, filial);
  const perfil = codigoFilial == null ? null : (await pool.query(
    `SELECT p.nome FROM db_manaus.acs_usuario_perfil up JOIN db_manaus.acs_perfil p ON p.id = up.perfil_id
      WHERE up.login = $1 AND up.codigo_filial = $2`,
    [login, codigoFilial],
  )).rows[0]?.nome ?? null;

  const { rows } = codigoFilial == null ? { rows: [] as any[] } : await pool.query(
    `SELECT a.id, a.tela_path, a.tela_nome, a.chave, a.nivel
       FROM db_manaus.acs_acesso_efetivo($1, $2) e
       JOIN db_manaus.acs_acao a ON a.id = e.acao_id
      ORDER BY a.modulo, a.ordem`,
    [login, codigoFilial],
  );
  return { ativo: true, perfil, codigoFilial, ...(await montarFormatoLegado(rows, perfil)) };
}

/** Ações que só consultam: não contam para liberar editar/cadastrar no formato antigo. */
const CHAVES_CONSULTA = new Set(['ver', 'exportar', 'imprimir']);

async function montarFormatoLegado(
  rows: { id: number; tela_path: string; tela_nome: string; chave: string; nivel?: number | null }[],
  perfil: string | null,
): Promise<{ permissoes: PermissaoLegada[]; funcoes: FuncaoLegada[]; acoes: string[] }> {
  const pool = getPgPool();
  const porTela = new Map<string, { nome: string; idVer?: number; chaves: Set<string>; operacional: boolean; completo: boolean }>();
  for (const r of rows) {
    const t = porTela.get(r.tela_path) ?? { nome: r.tela_nome, chaves: new Set<string>(), operacional: false, completo: false };
    t.chaves.add(r.chave);
    if (r.chave === 'ver') t.idVer = r.id;
    if (!CHAVES_CONSULTA.has(r.chave)) t.operacional = true;
    if (Number(r.nivel) >= 3) t.completo = true;
    porTela.set(r.tela_path, t);
  }
  const telasVisiveis = [...porTela.entries()].filter(([, t]) => t.chaves.has('ver'));

  const codigos = new Map<string, { codigo: number; nome: string }>();
  // Chaves que existem no catálogo de cada tela (para saber se a tela tem "editar"/"incluir"/"excluir").
  const catalogo = new Map<string, Set<string>>();
  if (telasVisiveis.length) {
    const caminhos = telasVisiveis.map(([p]) => p);
    const r = await pool.query(
      `SELECT "PATH_TELA" AS p, min("CODIGO_TELA") AS c, min("NOME_TELA") AS n
         FROM db_manaus.tb_telas WHERE "PATH_TELA" = ANY($1::text[]) GROUP BY "PATH_TELA"`,
      [caminhos],
    );
    for (const x of r.rows) codigos.set(x.p, { codigo: Number(x.c), nome: x.n });
    const cat = await pool.query(
      `SELECT tela_path, array_agg(chave) AS chaves FROM db_manaus.acs_acao
        WHERE ativo AND tela_path = ANY($1::text[]) GROUP BY tela_path`,
      [caminhos],
    );
    for (const x of cat.rows) catalogo.set(x.tela_path, new Set<string>(x.chaves));
  }
  // Sinais do modelo atual (editar/cadastrar/remover/exportar), que muitas telas ainda usam.
  // Se a tela tem a ação no catálogo, vale a ação. Se o catálogo da tela NÃO tem essa ação
  // (ex.: Entrada por XML não tem "editar"; as operações são ações específicas), o sinal
  // segue o que a pessoa pode fazer na tela: alguma ação além de consultar → editar/cadastrar;
  // alguma ação de nível Completo → remover. Assim a tela não esconde o que o perfil libera.
  const sinal = (path: string, t: { chaves: Set<string> }, chave: string, semNoCatalogo: boolean) =>
    t.chaves.has(chave) || (!(catalogo.get(path)?.has(chave)) && semNoCatalogo);
  const permissoes: PermissaoLegada[] = telasVisiveis.map(([path, t]) => ({
    id: t.idVer!,
    grupoId: perfil ?? '',
    editar: sinal(path, t, 'editar', t.operacional),
    cadastrar: sinal(path, t, 'incluir', t.operacional),
    remover: sinal(path, t, 'excluir', t.completo),
    exportar: sinal(path, t, 'exportar', true),
    tb_telas: {
      CODIGO_TELA: codigos.get(path)?.codigo ?? 0,
      PATH_TELA: path,
      NOME_TELA: codigos.get(path)?.nome ?? t.nome,
    },
  }));

  const ids = rows.map((r) => r.id);
  const funcoes: FuncaoLegada[] = ids.length ? (await pool.query(
    `SELECT DISTINCT s.sigla, f.id_functions, COALESCE(f.descricao, s.sigla) AS descricao
       FROM db_manaus.acs_sigla_legada s
       LEFT JOIN db_manaus.tb_login_functions f ON f.sigla = s.sigla
      WHERE s.acao_id = ANY($1::int[])
      ORDER BY s.sigla`,
    [ids],
  )).rows.map((f) => ({ id_functions: f.id_functions != null ? Number(f.id_functions) : null, sigla: f.sigla, descricao: f.descricao })) : [];

  return { permissoes, funcoes, acoes: rows.map((r) => `${r.tela_path}:${r.chave}`) };
}

/**
 * Checagens do servidor para quem está no modelo novo (usadas por lib/permissoes.ts).
 * Sem filial na requisição, vale qualquer filial do usuário, como no modelo atual.
 */
export async function acessoNovoPossuiSigla(login: string, sigla: string): Promise<boolean> {
  const { rows } = await getPgPool().query(
    `SELECT 1
       FROM db_manaus.acs_usuario_perfil up
       CROSS JOIN LATERAL db_manaus.acs_acesso_efetivo(up.login, up.codigo_filial) e
       JOIN db_manaus.acs_sigla_legada s ON s.acao_id = e.acao_id
      WHERE up.login = $1 AND s.sigla = $2
      LIMIT 1`,
    [login, sigla],
  );
  return rows.length > 0;
}

export async function acessoNovoPossuiAcao(login: string, telaPath: string, chave = 'ver'): Promise<boolean> {
  const { rows } = await getPgPool().query(
    `SELECT 1
       FROM db_manaus.acs_usuario_perfil up
       CROSS JOIN LATERAL db_manaus.acs_acesso_efetivo(up.login, up.codigo_filial) e
       JOIN db_manaus.acs_acao a ON a.id = e.acao_id
      WHERE up.login = $1 AND a.tela_path = $2 AND a.chave = $3
      LIMIT 1`,
    [login, telaPath, chave],
  );
  return rows.length > 0;
}
