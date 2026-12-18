// src/lib/estoque/devolucaoEstacao.ts
//
// Estação de Devolução: peças LIVRES na expedição (venda cancelada ou reduzida depois da
// separação, nota cancelada com a peça na loja) voltam para a prateleira. Mesmo padrão da
// Separação e da Conferência: matrícula + código, iniciar e finalizar por pedido.
// O estoque muda só ao finalizar (devolverLivrePrateleira, lib/vendas/estoqueVenda.ts).

import type { NextApiRequest, NextApiResponse } from 'next';
import type { PoolClient } from 'pg';
import { parseCookies } from 'nookies';
import { poolDaFilial } from '@/lib/estacaoDb';
import { autenticarSeparador } from '@/lib/separacao/estacaoAuth';
import { devolverLivrePrateleira } from '@/lib/vendas/estoqueVenda';

/** Peça livre há mais de tantos dias aparece em alerta (aprovado em 14/12/2026). */
export const DIAS_ALERTA = 3;

type Db = Pick<PoolClient, 'query'>;

/** Erro de regra: a mensagem vai para a tela. */
export class ErroEstacao extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export interface Funcionario { matricula: string; nome: string }

const primeiroNome = (s: string) => String(s).split(' ')[0];
/** Horário em milissegundos (a tela não depende do fuso do servidor). */
const ms = (c: string) => `(extract(epoch FROM ${c}) * 1000)::float8`;
const PEDIDO = `COALESCE(NULLIF(btrim(v.nrovenda), ''), `;

/** Rota da estação: filial, conexão, matrícula + código e transação. */
export function rotaEstacao(acao: (db: PoolClient, func: Funcionario, body: any) => Promise<unknown>) {
  return async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido' });
    const filial = String(req.body?.filial || parseCookies({ req }).filial_melo || 'MANAUS');
    let client: PoolClient | null = null;
    try {
      client = await poolDaFilial(filial).connect();
      const auth = await autenticarSeparador(client, req.body?.matricula, req.body?.codigo);
      if (!auth.ok) return res.status(auth.status).json({ error: auth.error, code: auth.code });
      if (auth.primeiroAcesso) {
        return res.status(200).json({ code: 'PRIMEIRO_ACESSO', matricula: auth.matricula, nome: auth.nome });
      }
      await client.query('BEGIN');
      const data = await acao(client, { matricula: auth.matricula, nome: auth.nome }, req.body || {});
      await client.query('COMMIT');
      return res.status(200).json({ nome: auth.nome, data });
    } catch (e: any) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      if (e instanceof ErroEstacao) return res.status(e.status).json({ error: e.message, code: e.code });
      console.error('Erro na estação de devolução:', e);
      return res.status(500).json({ error: 'Erro interno do servidor', code: 'INTERNAL_ERROR' });
    } finally {
      if (client) client.release();
    }
  };
}

/** Devolução em andamento do funcionário, com as peças ainda livres do pedido. */
export async function devolucaoAberta(db: Db, matricula: string) {
  const d = (await db.query(
    `SELECT d.id, d.codvenda_origem AS codvenda, ${PEDIDO} d.codvenda_origem) AS pedido, ${ms('d.inicio')} AS inicio
       FROM est_devolucao d LEFT JOIN dbvenda v ON v.codvenda = d.codvenda_origem
      WHERE d.matricula = $1 AND d.status = 'A'`,
    [matricula],
  )).rows[0];
  if (!d) return null;
  const itens = (await db.query(
    `SELECT e.id, e.codprod, p.ref, p.descr, m.descr AS marca, e.qtd::float8 AS qtd, e.motivo,
            a.arm_descricao AS armazem, ${PEDIDO.replace('v.', 'r.')} e.codvenda_reserva) AS reservada_por,
            COALESCE((SELECT json_agg(trim(l.apl_descricao) ORDER BY l.apl_id)
                        FROM cad_armazem_produto_locacao l
                       WHERE l.apl_codprod = e.codprod AND l.apl_arm_id = e.arm_id
                         AND COALESCE(trim(l.apl_descricao), '') <> ''), '[]'::json) AS locais
       FROM est_expedicao e
       LEFT JOIN dbprod p ON p.codprod = e.codprod
       LEFT JOIN dbmarcas m ON m.codmarca = p.codmarca
       LEFT JOIN cad_armazem a ON a.arm_id = e.arm_id
       LEFT JOIN dbvenda r ON r.codvenda = e.codvenda_reserva
      WHERE e.codvenda_origem = $1 AND e.situacao = 'LIVRE'
      ORDER BY p.ref, e.id`,
    [d.codvenda],
  )).rows;
  return { ...d, itens };
}

/** Inicia a devolução de um pedido (nrovenda, sem contar zeros à esquerda). */
export async function iniciarDevolucao(db: Db, func: Funcionario, nroPedido: string) {
  const nro = String(nroPedido ?? '').trim();
  if (!nro) throw new ErroEstacao(400, 'PEDIDO_OBRIGATORIO', 'Informe o número do pedido.');

  const minha = await devolucaoAberta(db, func.matricula);
  if (minha) {
    throw new ErroEstacao(409, 'DEVOLUCAO_JA_ATIVA',
      `${primeiroNome(func.nome)} já está devolvendo o pedido ${minha.pedido}. Finalize antes de iniciar outro.`);
  }

  const alvo = (await db.query(
    `SELECT e.codvenda_origem AS codvenda, ${PEDIDO} e.codvenda_origem) AS pedido
       FROM est_expedicao e LEFT JOIN dbvenda v ON v.codvenda = e.codvenda_origem
      WHERE e.situacao = 'LIVRE'
        AND regexp_replace(${PEDIDO} e.codvenda_origem), '^0+', '') = regexp_replace($1, '^0+', '')
      ORDER BY e.id DESC LIMIT 1`,
    [nro],
  )).rows[0];
  if (!alvo) {
    throw new ErroEstacao(404, 'SEM_PECA_LIVRE', `O pedido ${nro} não tem peça para devolver à prateleira.`);
  }

  // Os índices únicos garantem uma devolução por pedido e uma por funcionário.
  const ins = await db.query(
    `INSERT INTO est_devolucao (codvenda_origem, matricula) VALUES ($1, $2)
     ON CONFLICT DO NOTHING RETURNING id`,
    [alvo.codvenda, func.matricula],
  );
  if (!ins.rows.length) {
    const outro = (await db.query(
      `SELECT COALESCE(f.nome, d.matricula) AS nome FROM est_devolucao d
         LEFT JOIN dbfunc_estoque f ON f.matricula = d.matricula
        WHERE d.codvenda_origem = $1 AND d.status = 'A'`,
      [alvo.codvenda],
    )).rows[0];
    throw new ErroEstacao(409, 'JA_EM_DEVOLUCAO',
      `O pedido ${alvo.pedido} já está em devolução${outro ? ` com ${primeiroNome(outro.nome)}` : ''}.`);
  }
  return devolucaoAberta(db, func.matricula);
}

export interface ItemDevolvido { id: string | number; qtd: string | number; local?: string | null }

/**
 * Finaliza: as peças informadas voltam à prateleira, no armazém de onde saíram. Quantidade 0
 * deixa a peça na expedição (o pedido volta para a fila de quem aguarda devolução).
 */
export async function finalizarDevolucao(db: Db, func: Funcionario, devolucaoId: unknown, itens: ItemDevolvido[]) {
  const id = String(devolucaoId ?? '');
  if (!/^\d+$/.test(id)) throw new ErroEstacao(400, 'DEVOLUCAO_OBRIGATORIA', 'Devolução não informada.');
  const d = (await db.query(
    `SELECT d.codvenda_origem, d.matricula, d.status, ${PEDIDO} d.codvenda_origem) AS pedido
       FROM est_devolucao d LEFT JOIN dbvenda v ON v.codvenda = d.codvenda_origem
      WHERE d.id = $1 FOR UPDATE OF d`,
    [id],
  )).rows[0];
  if (!d) throw new ErroEstacao(404, 'NAO_ENCONTRADA', 'Devolução não encontrada.');
  if (d.matricula !== func.matricula) {
    throw new ErroEstacao(403, 'NAO_E_DONO', 'Apenas quem iniciou pode finalizar esta devolução.');
  }
  if (d.status !== 'A') throw new ErroEstacao(409, 'STATUS_INVALIDO', 'Esta devolução já foi finalizada.');

  const lista = Array.isArray(itens) ? itens : [];
  if (lista.some((i) => !/^\d+$/.test(String(i?.id))) || new Set(lista.map((i) => String(i.id))).size !== lista.length) {
    throw new ErroEstacao(400, 'ITENS_INVALIDOS', 'Lista de peças inválida. Busque a devolução de novo.');
  }
  const dele = new Set((await db.query(
    `SELECT id FROM est_expedicao WHERE codvenda_origem = $1 AND situacao = 'LIVRE'`, [d.codvenda_origem],
  )).rows.map((r) => String(r.id)));

  let pecas = 0;
  for (const it of [...lista].sort((a, b) => Number(a.id) - Number(b.id))) {
    if (Number(it.qtd) === 0) continue;
    if (!dele.has(String(it.id))) {
      throw new ErroEstacao(409, 'PECA_INDISPONIVEL',
        'Uma das peças não está mais livre (outra venda pode tê-la separado). Busque a devolução de novo.');
    }
    try {
      pecas += (await devolverLivrePrateleira(db, { ...it, armId: null, devolucaoId: id }, func.nome)).qtd;
    } catch (e: any) {
      if (e?.code) throw e; // erro do banco: não vai para a tela
      throw new ErroEstacao(409, 'ITEM_RECUSADO', e?.message || 'Não foi possível devolver.');
    }
  }
  const f = (await db.query(
    `UPDATE est_devolucao SET status = $2, fim = now(), pecas = $3 WHERE id = $1
     RETURNING ${ms('inicio')} AS inicio, ${ms('fim')} AS fim`,
    [id, pecas > 0 ? 'F' : 'C', pecas],
  )).rows[0];
  return { pedido: d.pedido, pecas, ...f };
}

/** Painel ao vivo: pedidos aguardando, em devolução e devolvidos hoje. */
export async function painelDevolucao(db: Db) {
  const aguardando = (await db.query(
    `SELECT e.codvenda_origem AS codvenda, ${PEDIDO} e.codvenda_origem) AS pedido,
            SUM(e.qtd)::float8 AS pecas, MIN(e.motivo) AS motivo,
            GREATEST(0, floor(extract(epoch FROM now() - MIN(e.livre_em)) / 86400))::int AS dias,
            COALESCE(MIN(e.livre_em) < now() - make_interval(days => $1), false) AS atrasada
       FROM est_expedicao e LEFT JOIN dbvenda v ON v.codvenda = e.codvenda_origem
      WHERE e.situacao = 'LIVRE'
        AND NOT EXISTS (SELECT 1 FROM est_devolucao d WHERE d.codvenda_origem = e.codvenda_origem AND d.status = 'A')
      GROUP BY e.codvenda_origem, v.nrovenda
      ORDER BY MIN(e.livre_em), 1`,
    [DIAS_ALERTA],
  )).rows;
  const linhas = (cond: string, ordem: string) => db.query(
    `SELECT d.id, ${PEDIDO} d.codvenda_origem) AS pedido, COALESCE(f.nome, d.matricula) AS nome,
            d.pecas::float8 AS pecas, ${ms('d.inicio')} AS inicio, ${ms('d.fim')} AS fim
       FROM est_devolucao d
       LEFT JOIN dbvenda v ON v.codvenda = d.codvenda_origem
       LEFT JOIN dbfunc_estoque f ON f.matricula = d.matricula
      WHERE ${cond} ORDER BY ${ordem}`,
  );
  const emDevolucao = (await linhas(`d.status = 'A'`, 'd.inicio')).rows;
  const finalizadas = (await linhas(
    `d.status = 'F' AND (d.fim AT TIME ZONE 'America/Manaus')::date = (now() AT TIME ZONE 'America/Manaus')::date`,
    'd.fim DESC',
  )).rows;
  return { aguardando, emDevolucao, finalizadas, diasAlerta: DIAS_ALERTA };
}
