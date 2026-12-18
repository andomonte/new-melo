// src/lib/estoque/inventario.ts
//
// Inventário no web, etapas 1 e 2 (aprovado em 18/12/2026, migration 144). Porta o INVENTARIO.exe e
// o package Oracle INVENTARIO_MELO. Contagem em Estoque › Inventário › Contar:
// um produto num armazém por vez, com o usuário logado, digitando ou com leitor. Abrir e
// acompanhar inventários: src/lib/estoque/inventarioPainel.ts.
//
//   - Esperado na prateleira = arp_qtest − arp_qtest_reservada (entrada gerada e ainda não
//     alocada). A reserva da venda NÃO desconta: a peça reservada continua na prateleira até a
//     separação (modelo R, migration 141).
//   - Finalizar soma ao estoque a diferença (contada − esperado), numa transação, com o registro no
//     histórico do Delphi (dbinventario_melo, dbregistro_invent), dbprod.sit = 'S' e dtinventario.
//   - Se a prateleira mudou durante a contagem (separação, devolução, alocação), quem contou diz se
//     contou antes ou depois do movimento.
// Quem chama é dono da transação.

import type { PoolClient } from 'pg';
import { ErroEstacao } from '@/lib/estoque/estacaoRota';
import type { Contador } from '@/lib/estoque/inventarioUsuarios';
import { definirBloqueio } from '@/lib/estoque/bloqueioInventario';

export type Db = Pick<PoolClient, 'query'>;

/** Recontar um produto já contado há menos de tantos dias pede confirmação. */
export const DIAS_RECONTAGEM = 30;

const n = (v: unknown) => Number(v ?? 0) || 0;
/** Horário em milissegundos (a tela não depende do fuso do servidor). */
export const ms = (c: string) => `(extract(epoch FROM ${c}) * 1000)::float8`;
export const primeiroNome = (s: unknown) => String(s ?? '').split(' ')[0];
export const escLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

const ESPERADO = `(COALESCE(a.arp_qtest, 0) - COALESCE(a.arp_qtest_reservada, 0))`;
/** Localizações de preenchimento ("MELO COM", "#", "...") não dizem onde a peça está. */
export const localValido = (c: string) => `upper(btrim(COALESCE(${c}, ''))) NOT IN ('', '#', '.', '..', '...', 'MELO COM')`;
/** Localização principal (a primeira válida), para ordenar a fila. */
export const sqlLocalPrincipal = (cod: string, arm: string) =>
  `(SELECT upper(btrim(l.apl_descricao)) FROM cad_armazem_produto_locacao l
     WHERE l.apl_codprod = ${cod} AND l.apl_arm_id = ${arm} AND ${localValido('l.apl_descricao')}
     ORDER BY l.apl_id LIMIT 1)`;

export const idValido = (v: unknown): string => {
  const s = String(v ?? '');
  if (!/^\d{1,18}$/.test(s)) throw new ErroEstacao(400, 'ITEM_INVALIDO', 'Registro não informado.');
  return s;
};
const quantidade = (v: unknown): number => {
  const q = Number(v);
  if (v === '' || v == null || !Number.isInteger(q) || q < 0 || q > 9_999_999) {
    throw new ErroEstacao(400, 'QTD_INVALIDA', 'Informe a quantidade contada (0 se não houver nenhuma peça).');
  }
  return q;
};

/* =====================================================================
 * Entrar, achar o produto, iniciar
 * ===================================================================== */

export async function armazensAtivos(db: Db) {
  return (await db.query(
    `SELECT arm_id::int AS id, btrim(arm_descricao) AS nome FROM cad_armazem
      WHERE COALESCE(arm_status, 'A') = 'A' ORDER BY arm_id`,
  )).rows as { id: number; nome: string }[];
}

/** Contagem em andamento do funcionário, com tudo o que a tela precisa. */
export async function contagemAberta(db: Db, login: string) {
  const i = (await db.query(
    `SELECT i.id, i.inventario_id, v.descricao AS inventario, i.codprod, i.arm_id::int AS arm_id,
            btrim(arm.arm_descricao) AS armazem, i.bloqueado, ${ms('i.inicio')} AS inicio,
            i.contada::float8 AS parcial, btrim(p.ref) AS ref, btrim(p.descr) AS descr,
            btrim(m.descr) AS marca, btrim(COALESCE(p.codbar, '')) AS codbar
       FROM est_inventario_item i
       JOIN dbprod p ON p.codprod = i.codprod
       LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
       LEFT JOIN cad_armazem arm ON arm.arm_id = i.arm_id
       LEFT JOIN est_inventario v ON v.id = i.inventario_id
      WHERE i.situacao = 'CONTANDO' AND i.usuario = $1`,
    [login],
  )).rows[0];
  if (!i) return null;
  const locais = (await db.query(
    `SELECT apl_id::int AS id, btrim(apl_descricao) AS nome FROM cad_armazem_produto_locacao
      WHERE apl_codprod = $1 AND apl_arm_id = $2 AND ${localValido('apl_descricao')} ORDER BY apl_id`,
    [i.codprod, i.arm_id],
  )).rows;
  return { ...i, locais };
}

export async function inventariosAbertos(db: Db) {
  return (await db.query(
    `SELECT v.id, v.tipo, v.descricao, v.arm_id::int AS arm_id, v.bloquear_venda,
            count(i.id)::int AS total,
            count(*) FILTER (WHERE i.situacao = 'CONTADO')::int AS contados,
            count(*) FILTER (WHERE i.situacao = 'CONTANDO')::int AS contando
       FROM est_inventario v LEFT JOIN est_inventario_item i ON i.inventario_id = v.id
      WHERE v.situacao = 'A' GROUP BY v.id ORDER BY v.id DESC`,
  )).rows;
}

/** O que a tela precisa ao entrar: contagem em aberto e armazéns. */
export async function entrarContagem(db: Db, func: Contador) {
  return {
    contagem: await contagemAberta(db, func.login),
    armazens: await armazensAtivos(db),
    podeRecontar: func.podeRecontar,
  };
}

/** $2 = armazém. */
const COLS_BUSCA = `p.codprod, btrim(p.ref) AS ref, btrim(p.descr) AS descr, btrim(m.descr) AS marca,
  btrim(COALESCE(p.codbar, '')) AS codbar,
  COALESCE((SELECT json_agg(btrim(l.apl_descricao) ORDER BY l.apl_id) FROM cad_armazem_produto_locacao l
             WHERE l.apl_codprod = p.codprod AND l.apl_arm_id = $2::numeric AND ${localValido('l.apl_descricao')}), '[]'::json) AS locais,
  (COALESCE(p.inf, '') = 'D' OR COALESCE(p.excluido, 0) = 1) AS desativado,
  (SELECT json_build_object('situacao', i.situacao, 'nome', i.usuario)
     FROM est_inventario_item i
    WHERE i.codprod = p.codprod AND i.arm_id = $2::numeric AND i.situacao IN ('PENDENTE', 'CONTANDO')) AS aberto`;

const DE_PRODUTO = `FROM dbprod p LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca`;
function termoBusca(termo: unknown) {
  const t = String(termo ?? '').trim().toUpperCase();
  if (t.length < 2) throw new ErroEstacao(400, 'TERMO_CURTO', 'Leia o código ou digite ao menos 2 letras.');
  return { t, norm: t.replace(/[^A-Z0-9]/g, '') };
}
/** Código de barras, código do produto ou referência iguais ao texto. */
async function produtosExatos(db: Db, t: string, arm: number) {
  const { norm } = termoBusca(t);
  const numero = /^\d+$/.test(t);
  // UPC (12) e EAN (13) do mesmo produto diferem só no zero da frente
  const barras = numero && t.length >= 7 ? [t, t.replace(/^0+/, ''), `0${t}`] : [t];
  return (await db.query(
    `SELECT ${COLS_BUSCA} ${DE_PRODUTO}
      WHERE p.codbar = ANY($1::text[]) OR p.codprod = $3::text
         OR ($4::text <> '' AND regexp_replace(upper(p.ref), '[^A-Z0-9]', '', 'g') = $4::text)
      ORDER BY (p.codbar = ANY($1::text[])) DESC NULLS LAST, (p.codprod = $3::text) DESC, p.ref LIMIT 30`,
    [barras, arm, numero && t.length <= 6 ? t.padStart(6, '0') : t, norm],
  )).rows;
}

/**
 * Acha o produto pelo que foi lido ou digitado: código de barras, código do produto ou
 * referência exata; se nada bater, referência que começa com o texto ou descrição que o contém.
 */
export async function buscarProduto(db: Db, termo: unknown, armId: unknown) {
  const { t, norm } = termoBusca(termo);
  const arm = Number(armId) || 1001;
  const exato = await produtosExatos(db, t, arm);
  if (exato.length) return { exato: true, produtos: exato };
  const parecidos = (await db.query(
    `SELECT ${COLS_BUSCA} ${DE_PRODUTO}
      WHERE (($3::text <> '' AND regexp_replace(upper(p.ref), '[^A-Z0-9]', '', 'g') LIKE $3::text || '%') OR p.descr ILIKE $1)
        AND COALESCE(p.excluido, 0) <> 1
      ORDER BY (COALESCE(p.qtest, 0) > 0) DESC, p.ref LIMIT 30`,
    [`%${escLike(t)}%`, arm, norm],
  )).rows;
  return { exato: false, produtos: parecidos };
}

/** Endereço "DP1-P1/23 A 4": setor DP1-P1, rua 23. Sem localização = ''. */
export const sqlSetor = (loc: string) => `btrim(split_part(COALESCE(${loc}, ''), '/', 1))`;
export const sqlRua = (loc: string) =>
  `COALESCE(regexp_replace(substring(btrim(split_part(COALESCE(${loc}, ''), '/', 2)) FROM '^[A-Z]*[0-9]+'), '^0+(?=[0-9])', ''), '')`;
const SETOR = sqlSetor('i.locacao');
const RUA = sqlRua('i.locacao');

const COLS_LINHA = `i.id, i.codprod, i.arm_id::int AS arm_id, i.locacao, btrim(p.ref) AS ref, btrim(p.descr) AS descr,
  btrim(m.descr) AS marca, btrim(COALESCE(p.codbar, '')) AS codbar,
  COALESCE((SELECT json_agg(btrim(l.apl_descricao) ORDER BY l.apl_id) FROM cad_armazem_produto_locacao l
             WHERE l.apl_codprod = i.codprod AND l.apl_arm_id = i.arm_id AND ${localValido('l.apl_descricao')}), '[]'::json) AS locais`;

/** O que falta contar num inventário (contados: o que já foi contado, do mais recente): setores, ruas do setor escolhido e produtos na ordem do endereço. */
export async function filaInventario(db: Db, inventarioId: unknown, filtro: { setor?: unknown; rua?: unknown; texto?: unknown; limite?: unknown; contados?: unknown } = {}) {
  const id = idValido(inventarioId);
  const setor = filtro.setor == null ? null : String(filtro.setor);
  const rua = setor == null || filtro.rua == null ? null : String(filtro.rua);
  const params: unknown[] = [id];
  // cada palavra na referência, descrição, marca ou começo da localização; ou a referência sem pontuação
  const palavras = String(filtro.texto ?? '').trim().toUpperCase().slice(0, 60).split(/\s+/).filter(Boolean).slice(0, 6);
  const cond = palavras.map((w) => {
    const tem = `$${params.push(`%${escLike(w)}%`)}::text`;
    return `(p.ref ILIKE ${tem} OR p.descr ILIKE ${tem} OR m.descr ILIKE ${tem} OR i.locacao LIKE $${params.push(`${escLike(w)}%`)}::text)`;
  }).join(' AND ');
  const refLimpa = palavras.join('').replace(/[^A-Z0-9]/g, '');
  const busca = !cond ? '' : `AND ((${cond})${refLimpa
    ? ` OR regexp_replace(upper(p.ref), '[^A-Z0-9]', '', 'g') LIKE $${params.push(`${refLimpa}%`)}::text` : ''})`;
  const contados = filtro.contados === true;
  const pendente = `FROM est_inventario_item i JOIN dbprod p ON p.codprod = i.codprod LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
      WHERE i.inventario_id = $1 AND i.situacao = '${contados ? 'CONTADO' : 'PENDENTE'}' ${busca}`;
  // setores e ruas só do que a busca encontrou
  const setores = (await db.query(
    `SELECT ${SETOR} AS nome, count(*)::int AS faltam ${pendente} GROUP BY 1 ORDER BY 2 DESC, 1`, params,
  )).rows as { nome: string; faltam: number }[];
  const noSetor = setor == null ? '' : `AND ${SETOR} = $${params.push(setor)}::text`;
  const ruas = setor == null ? [] : (await db.query(
    `SELECT ${RUA} AS nome, count(*)::int AS faltam ${pendente} ${noSetor} GROUP BY 1
      ORDER BY NULLIF(regexp_replace(${RUA}, '[^0-9]', '', 'g'), '')::numeric NULLS LAST, 1`, params,
  )).rows as { nome: string; faltam: number }[];
  const naRua = rua == null ? '' : `AND ${RUA} = $${params.push(rua)}::text`;
  const limite = Math.min(500, Math.max(1, Math.trunc(Number(filtro.limite)) || 100));
  const itens = (await db.query(
    `SELECT ${COLS_LINHA}, count(*) OVER ()::int AS faltam${contados ? ', i.contada::float8 AS contada, i.ajuste::float8 AS ajuste, i.usuario' : ''}
       ${pendente} ${noSetor} ${naRua}
      ORDER BY ${contados ? 'i.fim DESC,' : ''} (i.locacao IS NULL), ${SETOR}, NULLIF(regexp_replace(${RUA}, '[^0-9]', '', 'g'), '')::numeric NULLS LAST, i.locacao, p.ref
      LIMIT ${limite}`,
    params,
  )).rows;
  return { setores, ruas, faltam: (itens[0]?.faltam ?? 0) as number, itens: itens.map(({ faltam: _f, ...x }) => x) };
}

/** Código lido ou digitado na grade: os itens a contar deste inventário, de qualquer setor, ou por que não dá. */
export async function localizarNoInventario(db: Db, inventarioId: unknown, termo: unknown) {
  const id = idValido(inventarioId);
  const { t } = termoBusca(termo);
  const arm = (await db.query(`SELECT arm_id::int AS arm FROM est_inventario WHERE id = $1`, [id])).rows[0]?.arm;
  if (!arm) throw new ErroEstacao(404, 'NAO_ENCONTRADO', 'Inventário não encontrado.');
  let exatos = await produtosExatos(db, t, arm);
  // o código de barras vale mais que uma referência igual a ele
  const semZero = (s: string) => s.replace(/^0+/, '');
  const barras = exatos.filter((p) => p.codbar && semZero(p.codbar.toUpperCase()) === semZero(t));
  if (barras.length) exatos = barras;
  const cods = exatos.map((p) => p.codprod as string);
  const itens = (await db.query(
    `SELECT ${COLS_LINHA} FROM est_inventario_item i
       JOIN dbprod p ON p.codprod = i.codprod LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
      WHERE i.inventario_id = $1 AND i.codprod = ANY($2::text[]) AND i.situacao = 'PENDENTE' ORDER BY i.locacao, p.ref`,
    [id, cods],
  )).rows;
  const outros = (await db.query(
    `SELECT p.codprod, btrim(p.ref) AS ref, i.situacao, i.usuario AS nome, i.contada::float8 AS contada
       FROM dbprod p LEFT JOIN est_inventario_item i ON i.codprod = p.codprod AND i.inventario_id = $1
      WHERE p.codprod = ANY($2::text[]) AND i.situacao IS DISTINCT FROM 'PENDENTE'`,
    [id, cods],
  )).rows;
  return { barras: barras.length > 0, itens, outros };
}

/** Quem não pode recontar ainda corrige, no mesmo dia, o que contou. */
const CONTADO_HOJE = `i.fim >= (date_trunc('day', now() AT TIME ZONE 'America/Manaus') AT TIME ZONE 'America/Manaus')`;

export interface IniciarContagem { codprod: string; armId: number; bloquear?: boolean; recontar?: boolean }

/** Inicia a contagem de um produto (aproveita o item pendente do inventário aberto, se houver). */
export async function iniciarContagem(db: Db, func: Contador, p: IniciarContagem) {
  const cod = String(p.codprod ?? '').trim();
  const arm = Number(p.armId);
  const minha = await contagemAberta(db, func.login);
  if (minha) {
    throw new ErroEstacao(409, 'CONTAGEM_JA_ATIVA',
      `${primeiroNome(func.nome)} já está contando ${minha.ref || minha.codprod}. Finalize ou cancele antes de iniciar outro.`);
  }
  if (!(await armazensAtivos(db)).some((a) => a.id === arm)) {
    throw new ErroEstacao(400, 'ARMAZEM_INVALIDO', 'Escolha um armazém ativo.');
  }
  const prod = (await db.query(
    `SELECT codprod, btrim(ref) AS ref, COALESCE(excluido, 0) = 1 AS excluido, COALESCE(inf, '') = 'D' AS desativado
       FROM dbprod WHERE codprod = $1`,
    [cod],
  )).rows[0];
  if (!prod) throw new ErroEstacao(404, 'PRODUTO_NAO_ENCONTRADO', 'Produto não encontrado.');
  const nome = prod.ref || cod;
  if (prod.excluido || prod.desativado) {
    throw new ErroEstacao(409, 'PRODUTO_DESATIVADO',
      `${nome} está ${prod.excluido ? 'excluído' : 'desativado'}. Para inventariar, reative no Cadastro de Produtos.`);
  }

  const aberto = (await db.query(
    `SELECT i.id, i.situacao, i.usuario AS nome FROM est_inventario_item i
      WHERE i.codprod = $1 AND i.arm_id = $2 AND i.situacao IN ('PENDENTE', 'CONTANDO') FOR UPDATE OF i`,
    [cod, arm],
  )).rows[0];
  if (aberto?.situacao === 'CONTANDO') {
    throw new ErroEstacao(409, 'JA_EM_CONTAGEM', `${nome} já está sendo contado por ${primeiroNome(aberto.nome) || 'outra pessoa'}.`);
  }
  const ultima = (await db.query(
    `SELECT i.contada::float8 AS contada, to_char(i.fim AT TIME ZONE 'America/Manaus', 'DD/MM/YYYY') AS dia, i.usuario AS nome, ${CONTADO_HOJE} AS hoje
       FROM est_inventario_item i
      WHERE i.codprod = $1 AND i.arm_id = $2 AND i.situacao = 'CONTADO' AND i.fim > now() - make_interval(days => $3)
      ORDER BY i.fim DESC LIMIT 1`,
    [cod, arm, DIAS_RECONTAGEM],
  )).rows[0];
  if (ultima && !func.podeRecontar && !(ultima.hoje && ultima.nome === func.login)) {
    throw new ErroEstacao(403, 'SEM_RECONTAGEM',
      `${nome} já foi contado em ${ultima.dia} por ${primeiroNome(ultima.nome)}. Você não está liberado para recontar.`);
  }
  if (ultima && !p.recontar) {
    throw new ErroEstacao(409, 'JA_CONTADO',
      `${nome} já foi contado em ${ultima.dia} por ${primeiroNome(ultima.nome)}: ${ultima.contada} peça(s). Contar de novo?`);
  }

  await db.query(
    `INSERT INTO cad_armazem_produto (arp_arm_id, arp_codprod, arp_qtest, arp_qtest_reservada, arp_bloqueado)
     SELECT $2::numeric, $1::varchar, 0, 0, 'N'
      WHERE NOT EXISTS (SELECT 1 FROM cad_armazem_produto WHERE arp_codprod = $1::varchar AND arp_arm_id = $2::numeric)`,
    [cod, arm],
  );
  const { esperado } = await saldo(db, cod, arm);

  let id: string | undefined = aberto?.id;
  if (id) {
    await db.query(
      `UPDATE est_inventario_item SET situacao = 'CONTANDO', usuario = $2, inicio = now(), esperado_inicio = $3,
              contada = NULL, metodo = NULL, reinventario = $4 WHERE id = $1`,
      [id, func.login, esperado, !!ultima],
    );
  } else {
    const ins = await db.query(
      `INSERT INTO est_inventario_item (codprod, arm_id, locacao, situacao, usuario, inicio, esperado_inicio, reinventario)
       SELECT $1::varchar, $2::numeric, ${sqlLocalPrincipal('$1::varchar', '$2::numeric')}, 'CONTANDO', $3::varchar, now(), $4::numeric, $5::boolean
       ON CONFLICT DO NOTHING RETURNING id`,
      [cod, arm, func.login, esperado, !!ultima],
    );
    id = ins.rows[0]?.id;
    if (!id) throw new ErroEstacao(409, 'JA_EM_CONTAGEM', `${nome} acabou de entrar em contagem. Busque de novo.`);
  }
  if (p.bloquear === true) await definirBloqueio(db, [id], true);
  return contagemAberta(db, func.login);
}

/* =====================================================================
 * Durante a contagem
 * ===================================================================== */

/** Item em contagem do funcionário, travado. */
async function itemDoFuncionario(db: Db, func: Contador, itemId: unknown) {
  const i = (await db.query(
    `SELECT id, inventario_id, codprod, arm_id, situacao, usuario, esperado_inicio::float8 AS esperado_inicio, reinventario
       FROM est_inventario_item WHERE id = $1 FOR UPDATE`,
    [idValido(itemId)],
  )).rows[0];
  if (!i) throw new ErroEstacao(404, 'NAO_ENCONTRADA', 'Contagem não encontrada.');
  if (i.situacao !== 'CONTANDO') throw new ErroEstacao(409, 'STATUS_INVALIDO', 'Esta contagem já foi encerrada.');
  if (i.usuario !== func.login) {
    throw new ErroEstacao(403, 'NAO_E_DONO', 'Apenas quem iniciou pode mexer nesta contagem.');
  }
  return i;
}

/** Guarda a contagem parcial (a pessoa pode parar e continuar em outro aparelho). */
export async function guardarParcial(db: Db, func: Contador, itemId: unknown, qtd: unknown) {
  const i = await itemDoFuncionario(db, func, itemId);
  await db.query(`UPDATE est_inventario_item SET contada = $2 WHERE id = $1`, [i.id, quantidade(qtd)]);
  return { ok: true };
}

/** Grava o código de barras lido no cadastro do produto (dbprod.codbar). */
export async function cadastrarCodigoBarras(db: Db, func: Contador, itemId: unknown, codigo: unknown, trocar: boolean) {
  const i = await itemDoFuncionario(db, func, itemId);
  const cod = String(codigo ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9.\-/]{4,15}$/.test(cod)) {
    throw new ErroEstacao(400, 'CODIGO_INVALIDO', 'Código de barras inválido: use de 4 a 15 letras ou números.');
  }
  const outro = (await db.query(
    `SELECT btrim(ref) AS ref, codprod FROM dbprod WHERE codbar = $1 AND codprod <> $2 LIMIT 1`, [cod, i.codprod],
  )).rows[0];
  if (outro) {
    throw new ErroEstacao(409, 'CODIGO_DE_OUTRO', `Este código já é do produto ${outro.ref || ''} (${outro.codprod}).`);
  }
  const atual = (await db.query(
    `SELECT btrim(COALESCE(codbar, '')) AS c FROM dbprod WHERE codprod = $1 FOR UPDATE`, [i.codprod],
  )).rows[0].c;
  if (atual && atual !== cod && !trocar) {
    throw new ErroEstacao(409, 'JA_TEM_CODIGO', `O produto já tem o código ${atual}. Trocar por ${cod}?`);
  }
  await db.query(`UPDATE dbprod SET codbar = $2 WHERE codprod = $1`, [i.codprod, cod]);
  return contagemAberta(db, func.login);
}

/** Acrescenta ou remove uma localização do produto no armazém. */
export async function mudarLocalizacao(db: Db, func: Contador, itemId: unknown, p: { incluir?: unknown; remover?: unknown }) {
  const i = await itemDoFuncionario(db, func, itemId);
  const novo = String(p.incluir ?? '').trim().toUpperCase().slice(0, 15);
  if (novo) {
    await db.query(
      `INSERT INTO cad_armazem_produto_locacao (apl_arm_id, apl_codprod, apl_id, apl_descricao)
       SELECT $1::numeric, $2::varchar, COALESCE(MAX(apl_id), 0) + 1, $3::varchar
         FROM cad_armazem_produto_locacao WHERE apl_arm_id = $1::numeric AND apl_codprod = $2::varchar
       HAVING NOT bool_or(upper(btrim(apl_descricao)) = $3::varchar) OR count(*) = 0`,
      [i.arm_id, i.codprod, novo],
    );
  }
  if (p.remover != null && p.remover !== '') {
    await db.query(
      `DELETE FROM cad_armazem_produto_locacao WHERE apl_arm_id = $1 AND apl_codprod = $2 AND apl_id = $3`,
      [i.arm_id, i.codprod, idValido(p.remover)],
    );
  }
  return contagemAberta(db, func.login);
}

/** Do inventário aberto volta a "a contar"; a avulsa é cancelada e deixa de bloquear a venda. */
export async function soltarContagem(db: Db, i: { id: string; inventario_id: string | null }) {
  if (i.inventario_id) {
    await db.query(
      `UPDATE est_inventario_item SET situacao = 'PENDENTE', usuario = NULL, inicio = NULL, esperado_inicio = NULL, contada = NULL
        WHERE id = $1`,
      [i.id],
    );
    return;
  }
  await definirBloqueio(db, [i.id], false);
  await db.query(`UPDATE est_inventario_item SET situacao = 'CANCELADO', fim = now() WHERE id = $1`, [i.id]);
}

export async function cancelarContagem(db: Db, func: Contador, itemId: unknown) {
  await soltarContagem(db, await itemDoFuncionario(db, func, itemId));
  return { ok: true };
}

/* =====================================================================
 * Conferir e finalizar
 * ===================================================================== */

async function saldo(db: Db, codprod: string, arm: unknown) {
  return (await db.query(
    `SELECT COALESCE(a.arp_qtest, 0)::float8 AS qtest, COALESCE(a.arp_qtest_reservada, 0)::float8 AS entrada,
            a.arp_qtest_reserva_venda::float8 AS reserva_venda, ${ESPERADO}::float8 AS esperado
       FROM cad_armazem_produto a WHERE a.arp_codprod = $1 AND a.arp_arm_id = $2 FOR UPDATE`,
    [codprod, arm],
  )).rows[0] as { qtest: number; entrada: number; reserva_venda: number; esperado: number };
}

/** Pedidos com peça reservada (ainda na prateleira) e vendas do modelo antigo não faturadas. */
async function pendencias(db: Db, codprod: string, arm: unknown) {
  const reservas = (await db.query(
    `SELECT COALESCE(NULLIF(btrim(v.nrovenda), ''), r.codvenda) AS pedido, r.qtd::float8 AS qtd
       FROM est_reserva_venda r LEFT JOIN dbvenda v ON v.codvenda = r.codvenda
      WHERE r.codprod = $1 AND r.arm_id = $2 ORDER BY v.data DESC NULLS LAST LIMIT 20`,
    [codprod, arm],
  )).rows;
  // Venda salva antes do modelo R já baixou o estoque, mas a peça pode estar na prateleira. O
  // Delphi também só lista (QTDE_PRODUTOS_PRE_PEDIDOS / _CAUTELAS); quem conta decide.
  const antigas = (await db.query(
    `SELECT COALESCE(NULLIF(btrim(v.nrovenda), ''), v.codvenda) AS pedido, SUM(i.qtd)::float8 AS qtd,
            CASE WHEN v.tipo = 'C' THEN 'Cautela' ELSE 'Pré-pedido' END AS tipo, to_char(v.data, 'DD/MM/YYYY') AS dia
       FROM dbitvenda i JOIN dbvenda v ON v.codvenda = i.codvenda
      WHERE i.codprod = $1 AND i.arm_id = $2 AND v.modelo_estoque IS NULL AND v.status <> 'F' AND v.cancel = 'N'
        AND v.tipo IN ('P', 'C') AND COALESCE(v.estoque_virtual, 'N') = 'N'
      GROUP BY v.codvenda, v.nrovenda, v.tipo, v.data ORDER BY v.data DESC LIMIT 20`,
    [codprod, arm],
  )).rows;
  return { reservas, antigas };
}

/** Compara a contagem com o esperado, sem mexer no estoque. */
export async function conferirContagem(db: Db, func: Contador, itemId: unknown, qtd: unknown) {
  const i = await itemDoFuncionario(db, func, itemId);
  const contada = quantidade(qtd);
  await db.query(`UPDATE est_inventario_item SET contada = $2 WHERE id = $1`, [i.id, contada]);
  const s = await saldo(db, i.codprod, i.arm_id);
  return {
    contada,
    esperado: s.esperado,
    entrada: s.entrada,
    /** quanto a prateleira mudou desde o início da contagem (0 = nada) */
    mudou: s.esperado - n(i.esperado_inicio),
    reservaVenda: s.reserva_venda,
    ...(await pendencias(db, i.codprod, i.arm_id)),
  };
}

export interface FinalizarContagem {
  qtd: unknown;
  metodo?: string;
  /** esperado que a pessoa viu na conferência; se mudou, confere de novo */
  esperadoVisto: unknown;
  /** prateleira mudou durante a contagem: contou ANTES ou DEPOIS do movimento */
  movimento?: 'ANTES' | 'DEPOIS';
}

export async function finalizarContagem(db: Db, func: Contador, itemId: unknown, p: FinalizarContagem) {
  const i = await itemDoFuncionario(db, func, itemId);
  const contou = quantidade(p.qtd);
  const s = await saldo(db, i.codprod, i.arm_id);
  if (p.esperadoVisto == null || Number(p.esperadoVisto) !== s.esperado) {
    throw new ErroEstacao(409, 'CONFERIR_DE_NOVO', 'A prateleira mudou agora há pouco. Confira de novo antes de finalizar.');
  }
  const mudou = s.esperado - n(i.esperado_inicio);
  if (mudou !== 0 && p.movimento !== 'ANTES' && p.movimento !== 'DEPOIS') {
    throw new ErroEstacao(409, 'INFORMAR_MOVIMENTO', 'A prateleira mudou durante a contagem. Diga se contou antes ou depois.');
  }
  // contou antes do movimento: a contagem acompanha o que entrou ou saiu depois
  const contada = Math.max(0, contou + (p.movimento === 'ANTES' ? mudou : 0));
  const ajuste = contada - s.esperado;
  const qtestFinal = s.qtest + ajuste;
  const metodo = p.metodo === 'LEITOR' ? 'CODIGO DE BARRAS' : 'MANUAL';

  if (ajuste !== 0) {
    await db.query(
      `UPDATE cad_armazem_produto SET arp_qtest = $3 WHERE arp_codprod = $1 AND arp_arm_id = $2`,
      [i.codprod, i.arm_id, qtestFinal],
    );
  }
  // como o INVENTARIO_MELO: o estoque do produto é a soma dos armazéns
  await db.query(
    `UPDATE dbprod
        SET qtest = (SELECT COALESCE(SUM(arp_qtest), 0) FROM cad_armazem_produto WHERE arp_codprod = $1::varchar),
            sit = 'S', dtinventario = (now() AT TIME ZONE 'America/Manaus')::date
      WHERE codprod = $1::varchar`,
    [i.codprod],
  );
  await definirBloqueio(db, [i.id], false);
  await db.query(
    `UPDATE est_inventario_item SET situacao = 'CONTADO', fim = now(), contada = $2, esperado = $3, ajuste = $4,
            qtest_anterior = $5, qtest_final = $6, metodo = $7 WHERE id = $1`,
    [i.id, contada, s.esperado, ajuste, s.qtest, qtestFinal, metodo],
  );

  // histórico nas tabelas do Delphi
  const operacao = ajuste > 0 ? 'INCREMENTOU' : ajuste < 0 ? 'DECREMENTOU' : 'SEM DIFERENÇA';
  await db.query(
    `INSERT INTO dbregistro_invent (data, usuario, codprod, ref, descr, qtd, locacao, inventariado, reinventariado, arm_id, inventario_item_id)
     SELECT i.inicio AT TIME ZONE 'America/Manaus', $2, p.codprod, p.ref, left(p.descr, 100), $3, i.locacao, 'S', $4, i.arm_id, i.id
       FROM est_inventario_item i JOIN dbprod p ON p.codprod = i.codprod WHERE i.id = $1`,
    [i.id, String(func.nome).slice(0, 50), s.qtest, i.reinventario ? 'S' : 'N'],
  );
  await db.query(
    `INSERT INTO dbinventario_melo (codprod, usuario, data, qtd_ant, qtd_cont, operacao, qtd_final, met_invetario, descr, ref,
                                    marca, c_merc, pr_venda, ajuste, arm_id, inventario_item_id)
     SELECT p.codprod, $2, i.fim AT TIME ZONE 'America/Manaus', $3, $4, $5, $6, $7, left(p.descr, 100), left(p.ref, 20),
            left(m.descr, 50), p.prcompra, p.prvenda, $8, i.arm_id, i.id
       FROM est_inventario_item i JOIN dbprod p ON p.codprod = i.codprod LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
      WHERE i.id = $1`,
    [i.id, String(func.nome).slice(0, 20), s.qtest, contada, operacao, qtestFinal, metodo, ajuste],
  );

  let inventarioConcluido = false;
  if (i.inventario_id) {
    const f = await db.query(
      `UPDATE est_inventario SET situacao = 'F', encerrado_em = now(), encerrado_por = $2
        WHERE id = $1 AND situacao = 'A'
          AND NOT EXISTS (SELECT 1 FROM est_inventario_item WHERE inventario_id = $1 AND situacao IN ('PENDENTE', 'CONTANDO'))`,
      [i.inventario_id, String(func.nome).slice(0, 60)],
    );
    inventarioConcluido = (f.rowCount ?? 0) > 0;
  }
  return {
    contada, esperado: s.esperado, ajuste, inventarioConcluido,
    /** peças prometidas a pedidos que não estão mais na prateleira */
    faltaReserva: Math.max(0, s.reserva_venda - contada),
  };
}

/**
 * Conta uma linha da grade. Só finaliza se a pessoa já viu e confirmou este mesmo esperado (também
 * quando bate); senão devolve a conferência e o item segue pendente.
 */
export async function contarLinha(db: Db, func: Contador, p: FinalizarContagem & { itemId: unknown; recontar?: boolean }) {
  const contada = quantidade(p.qtd);
  const i = (await db.query(
    `SELECT i.id, i.inventario_id, i.codprod, i.arm_id::int AS arm_id, i.situacao, i.usuario FROM est_inventario_item i
       JOIN est_inventario v ON v.id = i.inventario_id AND v.situacao = 'A' WHERE i.id = $1 FOR UPDATE OF i`,
    [idValido(p.itemId)],
  )).rows[0];
  if (!i) throw new ErroEstacao(409, 'INVENTARIO_FECHADO', 'Este inventário já foi encerrado.');
  if (i.situacao !== 'PENDENTE') {
    throw new ErroEstacao(409, 'STATUS_INVALIDO', `${i.situacao === 'CONTADO' ? 'Já foi contado' : 'Está sendo contado'} por ${primeiroNome(i.usuario) || 'outra pessoa'}.`);
  }
  await iniciarContagem(db, func, { codprod: i.codprod, armId: i.arm_id, recontar: p.recontar === true });
  const conf = await conferirContagem(db, func, i.id, contada);
  if (p.esperadoVisto == null || Number(p.esperadoVisto) !== conf.esperado) {
    await soltarContagem(db, { id: i.id, inventario_id: i.inventario_id });
    return { feito: false, ...conf };
  }
  return { feito: true, ...conf, ...(await finalizarContagem(db, func, i.id, { qtd: contada, metodo: p.metodo, esperadoVisto: conf.esperado })) };
}

function podeMexerNoContado(func: Contador, i: { hoje: boolean; usuario: string }) {
  if (func.podeRecontar || (i.hoje && i.usuario === func.login)) return;
  throw new ErroEstacao(403, 'SEM_RECONTAGEM', `Contado por ${primeiroNome(i.usuario)}. Só quem contou, no mesmo dia, ou quem pode recontar muda isso.`);
}
async function semOutraAberta(db: Db, i: { codprod: string; arm_id: number; ref: string }) {
  const r = await db.query(
    `SELECT 1 FROM est_inventario_item WHERE codprod = $1 AND arm_id = $2 AND situacao IN ('PENDENTE', 'CONTANDO')`, [i.codprod, i.arm_id],
  );
  if (r.rowCount) throw new ErroEstacao(409, 'JA_EM_CONTAGEM', `${i.ref || i.codprod} está em outra contagem aberta.`);
}

/**
 * Desfaz uma contagem finalizada: tira do estoque o que ela ajustou (o que foi vendido ou entrou depois
 * não muda) e o produto volta a "a contar", reabrindo o inventário se ele já tinha terminado. Avulsa: cancelada.
 */
export async function desfazerContagem(db: Db, func: Contador, itemId: unknown) {
  const i = (await db.query(
    `SELECT i.id, i.inventario_id, i.codprod, i.arm_id::int AS arm_id, i.situacao, i.usuario, i.ajuste, btrim(x.ref) AS ref, ${CONTADO_HOJE} AS hoje
       FROM est_inventario_item i JOIN dbprod x ON x.codprod = i.codprod WHERE i.id = $1 FOR UPDATE OF i`,
    [idValido(itemId)],
  )).rows[0];
  if (!i || i.situacao !== 'CONTADO') throw new ErroEstacao(409, 'STATUS_INVALIDO', 'Esta contagem não está finalizada.');
  podeMexerNoContado(func, i);
  const v = i.inventario_id ? (await db.query(
    `SELECT id, descricao, situacao, bloquear_venda FROM est_inventario WHERE id = $1 FOR UPDATE`, [i.inventario_id],
  )).rows[0] : null;
  if (v) await semOutraAberta(db, i);

  const s = await saldo(db, i.codprod, i.arm_id);
  const ajuste = n(i.ajuste);
  const qtest = s.qtest - ajuste;
  if (qtest < 0) {
    throw new ErroEstacao(409, 'SEM_SALDO', `Não dá para desfazer: já saiu estoque de ${i.ref || i.codprod} depois da contagem. Use Corrigir.`);
  }
  if (ajuste) await db.query(`UPDATE cad_armazem_produto SET arp_qtest = $3 WHERE arp_codprod = $1 AND arp_arm_id = $2`, [i.codprod, i.arm_id, qtest]);
  if (v) {
    await db.query(
      `UPDATE est_inventario_item SET situacao = 'PENDENTE', usuario = NULL, inicio = NULL, fim = NULL, esperado_inicio = NULL, contada = NULL,
              esperado = NULL, ajuste = NULL, qtest_anterior = NULL, qtest_final = NULL, metodo = NULL, reinventario = false WHERE id = $1`,
      [i.id],
    );
    if (v.situacao !== 'A') {
      await db.query(`UPDATE est_inventario SET situacao = 'A', encerrado_em = NULL, encerrado_por = NULL WHERE id = $1`, [v.id]);
    }
    if (v.bloquear_venda) await definirBloqueio(db, [i.id], true);
  } else {
    await db.query(`UPDATE est_inventario_item SET situacao = 'CANCELADO' WHERE id = $1`, [i.id]);
  }
  // volta a valer a contagem anterior, do web ou do Delphi
  await db.query(
    `UPDATE dbprod p SET qtest = (SELECT COALESCE(SUM(arp_qtest), 0) FROM cad_armazem_produto WHERE arp_codprod = p.codprod),
            dtinventario = u.dia, sit = CASE WHEN u.dia IS NULL THEN 'N' ELSE 'S' END
       FROM (SELECT GREATEST(
               (SELECT max(fim AT TIME ZONE 'America/Manaus')::date FROM est_inventario_item WHERE codprod = $1::varchar AND situacao = 'CONTADO'),
               (SELECT max(data)::date FROM dbinventario_melo WHERE codprod = $1::varchar AND inventario_item_id IS NULL)) AS dia) u
      WHERE p.codprod = $1::varchar`,
    [i.codprod],
  );
  await db.query(
    `INSERT INTO dbinventario_melo (codprod, usuario, data, qtd_ant, qtd_cont, operacao, qtd_final, met_invetario, descr, ref,
                                    marca, c_merc, pr_venda, ajuste, arm_id, inventario_item_id)
     SELECT p.codprod, $2, now() AT TIME ZONE 'America/Manaus', $3, $4, $5, $6, 'CONTAGEM DESFEITA', left(p.descr, 100), left(p.ref, 20),
            left(m.descr, 50), p.prcompra, p.prvenda, $7, $8, $9
       FROM dbprod p LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca WHERE p.codprod = $1`,
    [i.codprod, String(func.nome).slice(0, 20), s.qtest, s.esperado - ajuste,
      ajuste > 0 ? 'DECREMENTOU' : ajuste < 0 ? 'INCREMENTOU' : 'SEM DIFERENÇA', qtest, -ajuste, i.arm_id, i.id],
  );
  return { inventarioId: (v?.id ?? null) as string | null, inventario: (v?.descricao ?? null) as string | null, reaberto: !!v && v.situacao !== 'A', estoque: qtest };
}

/**
 * Corrige um item já contado de um inventário aberto: conta de novo sobre o estoque de agora. O item
 * fica com a última quantidade e a soma dos ajustes; o histórico do Delphi guarda cada contagem.
 */
export async function corrigirLinha(db: Db, func: Contador, p: FinalizarContagem & { itemId: unknown }) {
  const contada = quantidade(p.qtd);
  const i = (await db.query(
    `SELECT i.id, i.codprod, i.arm_id::int AS arm_id, i.situacao, i.usuario, i.ajuste, i.qtest_anterior, btrim(x.ref) AS ref, ${CONTADO_HOJE} AS hoje
       FROM est_inventario_item i JOIN est_inventario v ON v.id = i.inventario_id AND v.situacao = 'A'
       JOIN dbprod x ON x.codprod = i.codprod WHERE i.id = $1 FOR UPDATE OF i`,
    [idValido(p.itemId)],
  )).rows[0];
  if (!i) throw new ErroEstacao(409, 'INVENTARIO_FECHADO', 'Este inventário já foi encerrado. Conte o produto de novo, como avulso.');
  if (i.situacao !== 'CONTADO') throw new ErroEstacao(409, 'STATUS_INVALIDO', 'Este produto ainda não foi contado.');
  podeMexerNoContado(func, i);
  const minha = await contagemAberta(db, func.login);
  if (minha) throw new ErroEstacao(409, 'CONTAGEM_JA_ATIVA', `Você está contando ${minha.ref || minha.codprod}. Finalize ou cancele antes.`);
  await semOutraAberta(db, i);

  const s = await saldo(db, i.codprod, i.arm_id);
  const { esperado } = s;
  if (p.esperadoVisto == null || Number(p.esperadoVisto) !== esperado) {
    return { feito: false, contada, esperado, entrada: s.entrada, mudou: 0, reservaVenda: s.reserva_venda, ...(await pendencias(db, i.codprod, i.arm_id)) };
  }
  await db.query(
    `UPDATE est_inventario_item SET situacao = 'CONTANDO', usuario = $2, inicio = now(), esperado_inicio = $3, reinventario = true WHERE id = $1`,
    [i.id, func.login, esperado],
  );
  const r = await finalizarContagem(db, func, i.id, { qtd: contada, metodo: p.metodo, esperadoVisto: esperado });
  await db.query(
    `UPDATE est_inventario_item SET ajuste = ajuste + $2::numeric, esperado = contada - ajuste - $2::numeric, qtest_anterior = $3 WHERE id = $1`,
    [i.id, n(i.ajuste), i.qtest_anterior],
  );
  return { feito: true, ...r };
}

/** Inventários abertos e as contagens de hoje de quem está contando. */
export async function painelContagem(db: Db, func: Contador) {
  const hoje = (await db.query(
    `SELECT i.id, btrim(p.ref) AS ref, btrim(p.descr) AS descr, i.codprod, i.arm_id::int AS arm_id, i.contada::float8 AS contada, i.ajuste::float8 AS ajuste,
            ${ms('i.fim')} AS fim, count(*) OVER ()::int AS total
       FROM est_inventario_item i LEFT JOIN dbprod p ON p.codprod = i.codprod
      WHERE i.situacao = 'CONTADO' AND i.usuario = $1
        AND ${CONTADO_HOJE}
      ORDER BY i.fim DESC LIMIT 30`,
    [func.login],
  )).rows;
  return { inventarios: await inventariosAbertos(db), hoje, totalHoje: (hoje[0]?.total ?? 0) as number };
}
