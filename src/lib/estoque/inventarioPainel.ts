// src/lib/estoque/inventarioPainel.ts
//
// Painel Estoque › Inventário: abre o inventário (filtro avançado ou produtos marcados),
// acompanha, bloqueia/libera para venda e encerra. A contagem é na aba Contar
// (src/lib/estoque/inventario.ts). Um produto só entra em UM inventário aberto por armazém.
// Quem chama é dono da transação.

import { ErroEstacao } from '@/lib/estoque/estacaoRota';
import { definirBloqueio } from '@/lib/estoque/bloqueioInventario';
import { escLike, idValido, ms, primeiroNome, soltarContagem, sqlLocalPrincipal, type Db } from '@/lib/estoque/inventario';

type TipoInventario = 'PRODUTOS' | 'LOCALIZACAO' | 'MARCA' | 'GERAL';

/** Filtro avançado. Dentro de uma lista basta um; entre filtros diferentes, valem todos. */
export interface FiltrosInventario {
  /** palavras da referência ou descrição, ou o código */
  texto?: string;
  marcas?: string[];
  /** grupo de produto (codgpp) */
  grupos?: string[];
  /** grupo de função (codgpf) */
  funcoes?: string[];
  curvas?: string[];
  /** começo da localização */
  local?: string;
  /** só o que não é contado há mais de tantos dias (ou nunca foi) */
  diasSemContar?: number | null;
  semEstoque?: boolean;
}
export interface SelecaoInventario {
  armId: number;
  /** produtos marcados um a um; sem eles, vale o filtro inteiro menos os excluídos */
  codprods?: string[] | null;
  filtros?: FiltrosInventario;
  excluidos?: string[];
}
/** geral: confirma que é o armazém inteiro; sem produto marcado e sem filtro, só abre com isso. */
export interface AbrirInventario extends SelecaoInventario { descricao?: string; bloquear?: boolean; geral?: boolean }

const lista = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : []);

/** Produtos que entram, com ja_aberto = já está em outro inventário (ou contagem) aberto. */
function escopo(p: SelecaoInventario): { sql: string; params: unknown[] } {
  const arm = Number(p.armId);
  if (!arm) throw new ErroEstacao(400, 'ARMAZEM_INVALIDO', 'Escolha o armazém.');
  const params: unknown[] = [arm];
  const val = (v: unknown) => `$${params.push(v)}`;
  const cond = ['a.arp_arm_id = $1::numeric', 'COALESCE(p.excluido, 0) <> 1', `COALESCE(p.inf, '') <> 'D'`];
  if (p.codprods) {
    const cods = lista(p.codprods);
    if (!cods.length) throw new ErroEstacao(400, 'SEM_PRODUTOS', 'Marque ao menos um produto.');
    cond.push(`a.arp_codprod = ANY(${val(cods)}::text[])`);
  } else {
    const f = p.filtros ?? {};
    for (const palavra of String(f.texto ?? '').trim().toUpperCase().split(/\s+/).filter(Boolean).slice(0, 8)) {
      const t = `${val(`%${escLike(palavra)}%`)}::text`;
      cond.push(`(p.descr ILIKE ${t} OR p.ref ILIKE ${t} OR p.codprod = ${val(palavra)}::text)`);
    }
    for (const [coluna, valores] of [['codmarca', f.marcas], ['codgpp', f.grupos], ['codgpf', f.funcoes], ['curva', f.curvas]] as const) {
      if (lista(valores).length) cond.push(`p.${coluna} = ANY(${val(lista(valores))}::text[])`);
    }
    const local = String(f.local ?? '').trim().toUpperCase();
    if (local) {
      cond.push(`EXISTS (SELECT 1 FROM cad_armazem_produto_locacao l
                          WHERE l.apl_codprod = a.arp_codprod AND l.apl_arm_id = a.arp_arm_id
                            AND upper(btrim(l.apl_descricao)) LIKE ${val(`${escLike(local)}%`)}::text)`);
    }
    const dias = Number(f.diasSemContar);
    if (Number.isInteger(dias) && dias > 0 && dias < 10_000) {
      cond.push(`(p.dtinventario IS NULL OR p.dtinventario < (now() AT TIME ZONE 'America/Manaus')::date - ${val(dias)}::int)`);
    }
    if (f.semEstoque !== true) cond.push('COALESCE(a.arp_qtest, 0) <> 0');
    if (lista(p.excluidos).length) cond.push(`a.arp_codprod <> ALL(${val(lista(p.excluidos))}::text[])`);
  }
  const sql = `SELECT a.arp_codprod AS codprod, a.arp_arm_id AS arm_id,
        EXISTS (SELECT 1 FROM est_inventario_item i
                 WHERE i.codprod = a.arp_codprod AND i.arm_id = a.arp_arm_id AND i.situacao IN ('PENDENTE', 'CONTANDO')) AS ja_aberto
      FROM cad_armazem_produto a JOIN dbprod p ON p.codprod = a.arp_codprod
     WHERE ${cond.join(' AND ')}`;
  return { sql, params };
}

const POR_PAGINA = 100;
/** Lista do filtro avançado, na ordem do endereço. O que está em outro inventário aberto vem com ja_aberto. */
export async function listarProdutos(db: Db, p: SelecaoInventario & { pagina?: unknown }) {
  const e = escopo({ ...p, codprods: null, excluidos: [] });
  const { total, em_outro } = (await db.query(
    `SELECT count(*)::int AS total, count(*) FILTER (WHERE ja_aberto)::int AS em_outro FROM (${e.sql}) x`, e.params,
  )).rows[0] as { total: number; em_outro: number };
  const pagina = Math.max(0, Math.trunc(Number(p.pagina)) || 0);
  const itens = (await db.query(
    `SELECT y.codprod, y.ja_aberto, y.local, btrim(p.ref) AS ref, btrim(p.descr) AS descr, btrim(m.descr) AS marca,
            btrim(g.descr) AS grupo, p.curva, to_char(p.dtinventario, 'DD/MM/YYYY') AS ultima
       FROM (SELECT x.*, ${sqlLocalPrincipal('x.codprod', 'x.arm_id')} AS local FROM (${e.sql}) x) y
       JOIN dbprod p ON p.codprod = y.codprod
       LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
       LEFT JOIN dbgpprod g ON g.codgpp = p.codgpp
      ORDER BY y.local NULLS LAST, p.ref, y.codprod LIMIT ${POR_PAGINA} OFFSET ${pagina * POR_PAGINA}`,
    e.params,
  )).rows;
  return { total, em_outro, pagina, paginas: Math.ceil(total / POR_PAGINA), itens };
}

const OPCOES: Record<string, string> = {
  marcas: 'SELECT codmarca AS cod, btrim(descr) AS nome FROM dbmarcas',
  grupos: 'SELECT codgpp AS cod, btrim(descr) AS nome FROM dbgpprod',
  funcoes: 'SELECT codgpf AS cod, btrim(descr) AS nome FROM dbgpfunc',
};
/** Marcas e grupos para escolher no filtro. */
export async function buscarOpcoes(db: Db, tipo: unknown, texto: unknown) {
  if (!Object.hasOwn(OPCOES, String(tipo))) throw new ErroEstacao(400, 'TIPO_INVALIDO', 'Filtro inválido.');
  const t = escLike(String(texto ?? '').trim());
  return (await db.query(
    `SELECT cod, nome FROM (${OPCOES[String(tipo)]}) o WHERE nome ILIKE $1 ORDER BY (nome ILIKE $2) DESC, nome LIMIT 40`,
    [`%${t}%`, `${t}%`],
  )).rows as { cod: string; nome: string }[];
}

function tipoDaSelecao(p: SelecaoInventario): TipoInventario {
  if (p.codprods) return 'PRODUTOS';
  const f = p.filtros ?? {};
  const marca = lista(f.marcas).length > 0;
  const local = !!String(f.local ?? '').trim();
  const outros = !!String(f.texto ?? '').trim() || !!Number(f.diasSemContar)
    || [f.grupos, f.funcoes, f.curvas].some((v) => lista(v).length > 0);
  if (outros || (marca && local)) return 'PRODUTOS';
  if (marca) return 'MARCA';
  return local ? 'LOCALIZACAO' : 'GERAL';
}
const NOME_PADRAO: Record<TipoInventario, string> = {
  GERAL: 'Inventário geral', LOCALIZACAO: 'Inventário por localização', MARCA: 'Inventário por marca', PRODUTOS: 'Produtos escolhidos',
};

export async function abrirInventario(db: Db, p: AbrirInventario, usuario: string) {
  const e = escopo(p);
  const tipo = tipoDaSelecao({ ...p, excluidos: [] });
  if (tipo === 'GERAL' && p.geral !== true) {
    throw new ErroEstacao(400, 'SEM_FILTRO', 'Marque os produtos ou use um filtro. Para o armazém inteiro, use "Inventário geral".');
  }
  const id = (await db.query(
    `INSERT INTO est_inventario (tipo, descricao, filtro, arm_id, criado_por) VALUES ($1, $2, NULLIF($3, ''), $4, $5) RETURNING id`,
    [tipo, (String(p.descricao ?? '').trim() || NOME_PADRAO[tipo]).slice(0, 120),
      p.codprods ? '' : JSON.stringify(p.filtros ?? {}).slice(0, 200), p.armId, usuario.slice(0, 60)],
  )).rows[0].id as string;
  const r = await db.query(
    `INSERT INTO est_inventario_item (inventario_id, codprod, arm_id, locacao)
     SELECT $${e.params.length + 1}::bigint, x.codprod, x.arm_id, ${sqlLocalPrincipal('x.codprod', 'x.arm_id')}
       FROM (${e.sql}) x WHERE NOT x.ja_aberto
     ON CONFLICT DO NOTHING`,
    [...e.params, id],
  );
  if (!r.rowCount) {
    throw new ErroEstacao(409, 'SEM_ITENS', 'Nenhum produto para contar com essa escolha (ou todos já estão em outro inventário aberto).');
  }
  if (p.bloquear === true) await bloquearInventario(db, id, true);
  return { id, itens: r.rowCount };
}

async function travarAberto(db: Db, id: unknown) {
  const v = (await db.query(`SELECT situacao FROM est_inventario WHERE id = $1 FOR UPDATE`, [idValido(id)])).rows[0];
  if (!v) throw new ErroEstacao(404, 'NAO_ENCONTRADO', 'Inventário não encontrado.');
  if (v.situacao !== 'A') throw new ErroEstacao(409, 'JA_ENCERRADO', 'Este inventário já foi encerrado.');
}

/** Liga ou desliga o bloqueio para venda de tudo o que falta contar no inventário. */
export async function bloquearInventario(db: Db, id: unknown, bloquear: boolean) {
  await travarAberto(db, id);
  const ids = (await db.query(
    `SELECT id FROM est_inventario_item WHERE inventario_id = $1 AND situacao IN ('PENDENTE', 'CONTANDO') ORDER BY codprod`, [id],
  )).rows.map((r) => r.id);
  await db.query(`UPDATE est_inventario SET bloquear_venda = $2 WHERE id = $1`, [id, bloquear]);
  return { itens: await definirBloqueio(db, ids, bloquear) };
}

/** Encerra: o que falta contar sai do inventário e volta a vender; o que foi contado fica. */
export async function encerrarInventario(db: Db, id: unknown, usuario: string) {
  await travarAberto(db, id);
  const itens = (await db.query(
    `SELECT i.id, i.situacao, p.ref, i.usuario AS nome FROM est_inventario_item i LEFT JOIN dbprod p ON p.codprod = i.codprod
      WHERE i.inventario_id = $1 AND i.situacao IN ('PENDENTE', 'CONTANDO') ORDER BY i.codprod FOR UPDATE OF i`,
    [id],
  )).rows;
  const contando = itens.filter((i) => i.situacao === 'CONTANDO');
  if (contando.length) {
    const quem = contando.slice(0, 5).map((c) => `${c.ref} (${primeiroNome(c.nome)})`).join(', ');
    throw new ErroEstacao(409, 'EM_CONTAGEM', `Ainda em contagem: ${quem}. Finalize ou solte a contagem antes de encerrar.`);
  }
  const ids = itens.map((i) => i.id);
  await definirBloqueio(db, ids, false);
  await db.query(`UPDATE est_inventario_item SET situacao = 'CANCELADO', fim = now() WHERE id = ANY($1::bigint[])`, [ids]);
  const contados = (await db.query(
    `SELECT count(*)::int AS n FROM est_inventario_item WHERE inventario_id = $1 AND situacao = 'CONTADO'`, [id],
  )).rows[0].n as number;
  await db.query(
    `UPDATE est_inventario SET situacao = $2, encerrado_em = now(), encerrado_por = $3 WHERE id = $1`,
    [id, contados ? 'F' : 'C', usuario.slice(0, 60)],
  );
  return { contados, semContar: ids.length };
}

/** Solta a contagem parada de alguém (aparelho desligado, pessoa saiu). */
export async function liberarContagem(db: Db, itemId: unknown) {
  const i = (await db.query(
    `SELECT id, inventario_id, situacao FROM est_inventario_item WHERE id = $1 FOR UPDATE`, [idValido(itemId)],
  )).rows[0];
  if (i?.situacao !== 'CONTANDO') throw new ErroEstacao(409, 'STATUS_INVALIDO', 'Esta contagem já foi encerrada.');
  await soltarContagem(db, i);
  return { ok: true };
}

/** Inventários, em contagem, bloqueados para venda e últimas contagens. */
export async function painelInventario(db: Db) {
  const inventarios = (await db.query(
    `SELECT v.id, v.tipo, v.descricao, v.situacao, v.bloquear_venda, btrim(a.arm_descricao) AS armazem,
            v.criado_por, ${ms('v.criado_em')} AS criado_em, ${ms('v.encerrado_em')} AS encerrado_em,
            count(i.id)::int AS total, count(*) FILTER (WHERE i.situacao = 'CONTADO')::int AS contados,
            count(*) FILTER (WHERE i.situacao = 'CONTANDO')::int AS contando,
            count(*) FILTER (WHERE i.situacao = 'CONTADO' AND i.ajuste <> 0)::int AS com_diferenca,
            count(*) FILTER (WHERE i.bloqueado)::int AS bloqueados
       FROM est_inventario v LEFT JOIN est_inventario_item i ON i.inventario_id = v.id LEFT JOIN cad_armazem a ON a.arm_id = v.arm_id
      GROUP BY v.id, a.arm_descricao ORDER BY (v.situacao = 'A') DESC, v.id DESC LIMIT 50`,
  )).rows;
  const itens = async (cond: string, ordem: string) => (await db.query(
    `SELECT i.id, i.codprod, btrim(p.ref) AS ref, btrim(p.descr) AS descr, btrim(a.arm_descricao) AS armazem, i.situacao,
            i.bloqueado, i.locacao, v.descricao AS inventario, i.usuario AS nome, i.metodo, i.contada::float8 AS contada,
            i.esperado::float8 AS esperado, i.ajuste::float8 AS ajuste,
            (i.ajuste * COALESCE(p.prcompra, 0))::float8 AS valor_ajuste,
            ${ms('i.bloqueado_em')} AS bloqueado_em, ${ms('i.inicio')} AS inicio, ${ms('i.fim')} AS fim, count(*) OVER ()::int AS total
       FROM est_inventario_item i LEFT JOIN dbprod p ON p.codprod = i.codprod LEFT JOIN cad_armazem a ON a.arm_id = i.arm_id
       LEFT JOIN est_inventario v ON v.id = i.inventario_id
      WHERE ${cond} ORDER BY ${ordem} LIMIT 200`,
  )).rows;
  const bloqueados = await itens('i.bloqueado', 'i.bloqueado_em, i.id');
  return {
    inventarios,
    bloqueados,
    contando: await itens(`i.situacao = 'CONTANDO'`, 'i.inicio'),
    contados: await itens(`i.situacao = 'CONTADO'`, 'i.fim DESC'),
    totalBloqueados: (bloqueados[0]?.total ?? 0) as number,
  };
}
