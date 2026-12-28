// Calcula e grava a posição da Reposição de Estoque (módulo 4223 do SAV) de uma filial.
// Os dados de entrada seguem o que o SAV usa no Oracle (conferido no código em 06/12/2026):
//  - produtos: dbprod com codgpp preenchido e diferente de '00000' (SAV_UPDATE_PRODUTOS);
//  - estoque físico com reservado: dbprod.qtest;
//  - origem: dbprod.dolar ('S' = internacional, prazo 150; demais 45);
//  - vendas (SAV_MELO_GERA_SAIDAS): itens da venda (dbitvenda: qtd, prunit) das faturas de venda a cliente
//    não canceladas (tipodoc 'V', tipodest 'C', cfop1 em dbcfop_saida), na data da fatura; produto com
//    marca e grupo cadastrados. Total por mês; preço médio do mês = Σ(qtd × prunit) / Σ qtd;
//  - pedidos pendentes: itens das ordens de compra em aberto (orc_status 'A'), pedido − atendido, chegada
//    prevista da ordem (ou da requisição) e data da ordem.
// Pendências de validação com o CSV do SAV: quantos meses entram no preço histórico (parâmetro
// meses_preco, padrão 16) e se o SAV usa exatamente as mesmas ordens em aberto.
import type { Pool, PoolClient } from 'pg';
import * as m from './motor';
import { gravarFotoSemFalhar } from './foto';
import { carregarExcecoes, fornecedorDosProdutos, montarConjunto, resolver, type ConjuntoExcecoes } from './excecoes';

export type OpcoesCalculo = {
  filial?: string;
  /** "agora" do cálculo, hora local de Manaus como instante ingênuo (m.instante). Padrão: agora. */
  instante?: Date;
  /** recalcula só este produto (a posição dos demais fica como está) */
  codprod?: string;
  usuario?: string;
};

/** Agora em Manaus (UTC−4), como instante ingênuo. */
export function agoraManaus(): Date {
  const d = new Date(Date.now() - 4 * 3600000);
  d.setUTCMilliseconds(0);
  return d;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const naive = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');
/** timestamp/date do PG lido como texto → instante ingênuo */
const lerInstante = (s: string | null) => (s ? new Date(`${s.replace(' ', 'T').slice(0, 19)}Z`) : null);

export async function carregarParametros(pool: Pool, filial: string) {
  const r = await pool.query(`SELECT * FROM db_manaus.cmp_reposicao_parametro WHERE filial = $1`, [filial]);
  const x = r.rows[0];
  if (!x) throw new Error(`Sem parâmetros de reposição para a filial ${filial} (cmp_reposicao_parametro).`);
  const par: m.Parametros = {
    prazoNacional: Number(x.prazo_nacional),
    prazoInternacional: Number(x.prazo_internacional),
    pctSobra: Number(x.pct_sobra),
    pctFalta: Number(x.pct_falta),
    valorMinimo: m.valor(String(x.valor_minimo)),
    diasIminente: Number(x.dias_iminente),
    diasBreve: Number(x.dias_breve),
  };
  return { par, mesesPreco: Math.max(16, Number(x.meses_preco) || 16), usarExcecoes: x.usar_excecoes === true };
}

/** Exceções ativas da filial, só se a chave "usar exceções" estiver ligada (desligada = cálculo de sempre). */
async function excecoesDoCalculo(pool: Pool, filial: string, usar: boolean): Promise<ConjuntoExcecoes | null> {
  if (!usar) return null;
  const cx = montarConjunto(await carregarExcecoes(pool, filial));
  return cx.total ? cx : null;
}


/** Quais produtos entram: um só, uma lista (simulação), uma faixa de códigos (cálculo em partes) ou todos. */
type Recorte = { codprod?: string; de?: string; ate?: string; cods?: string[] };

function filtroRecorte(r: Recorte, coluna: string, inicio: number): { sql: string; args: any[] } {
  if (r.codprod) return { sql: `AND ${coluna} = $${inicio}`, args: [r.codprod] };
  if (r.cods) return { sql: `AND ${coluna} = ANY($${inicio})`, args: [r.cods] };
  if (r.de && r.ate) return { sql: `AND ${coluna} BETWEEN $${inicio} AND $${inicio + 1}`, args: [r.de, r.ate] };
  return { sql: '', args: [] };
}

/** Carrega os dados do recorte e calcula as linhas da posição (não grava). */
async function calcularLinhas(
  pool: Pool,
  filial: string,
  agora: Date,
  execucaoId: number,
  par: m.Parametros,
  mesesPreco: number,
  recorte: Recorte,
  cx: ConjuntoExcecoes | null = null,
) {
  // 1º dia do mês mais antigo que entra (16 meses para a previsão, ou mais se o preço usar mais)
  const ano = agora.getUTCFullYear();
  const mes = agora.getUTCMonth();
  const desde = iso(new Date(Date.UTC(ano, mes - (mesesPreco - 1), 1)));
  const ate = iso(agora); // faturas até o dia do cálculo (M0 = mês atual parcial)
  const fp = filtroRecorte(recorte, 'p.codprod', 1);
  const fv = filtroRecorte(recorte, 'pf.codprod', 3);
  const fo = filtroRecorte(recorte, 'it.itr_codprod', 1);

  const [produtos, vendas, pedidos] = await Promise.all([
    pool.query(
      `SELECT p.codprod, p.qtest, p.dolar, p.codmarca, p.codgpp, g.codseg
         FROM db_manaus.dbprod p LEFT JOIN db_manaus.dbgpprod g ON g.codgpp = p.codgpp
        WHERE p.codgpp IS NOT NULL AND p.codgpp <> '00000' ${fp.sql}`,
      fp.args,
    ),
    pool.query(
      `WITH f AS (
         SELECT f.codfat, f.data FROM db_manaus.dbfatura f
          WHERE f.data >= $1 AND f.data <= $2 AND f.cancel = 'N' AND f.tipodoc = 'V' AND f.tipodest = 'C'
            AND COALESCE(f.cfop1, '0') IN (SELECT cfop FROM db_manaus.dbcfop_saida)),
       pf AS (SELECT DISTINCT pf.codvenda, pf.codfat, pf.codprod FROM db_manaus.dbprodfat pf JOIN f ON f.codfat = pf.codfat
               WHERE true ${fv.sql})
       SELECT iv.codprod, to_char(date_trunc('month', f.data), 'YYYY-MM-DD') mes,
              SUM(iv.qtd)::text qtd,
              (SUM(iv.qtd * iv.prunit) / NULLIF(SUM(iv.qtd), 0))::text preco
         FROM f
         JOIN pf ON pf.codfat = f.codfat
         JOIN db_manaus.dbitvenda iv ON iv.codvenda = pf.codvenda AND iv.codprod = pf.codprod
         JOIN db_manaus.dbvenda v ON v.codvenda = iv.codvenda
         JOIN db_manaus.dbprod prod ON prod.codprod = pf.codprod
         JOIN db_manaus.dbmarcas ma ON ma.codmarca = prod.codmarca
         JOIN db_manaus.dbgpprod g ON g.codgpp = prod.codgpp
        GROUP BY 1, 2`,
      [desde, ate, ...fv.args],
    ),
    pool.query(
      `SELECT it.itr_codprod codprod, it.itr_quantidade::text pedida, it.itr_quantidade_atendida::text entregue,
              to_char(COALESCE(o.orc_previsao_chegada::timestamp, r.req_previsao_chegada), 'YYYY-MM-DD HH24:MI:SS') prevista,
              to_char(o.orc_data, 'YYYY-MM-DD HH24:MI:SS') ultimo
         FROM db_manaus.cmp_ordem_compra o
         JOIN db_manaus.cmp_it_requisicao it ON it.itr_req_id = o.orc_req_id AND it.itr_req_versao = o.orc_req_versao
         LEFT JOIN db_manaus.cmp_requisicao r ON r.req_id = o.orc_req_id AND r.req_versao = o.orc_req_versao
        WHERE o.orc_status = 'A' ${fo.sql}`,
      fo.args,
    ),
  ]);

  const vendasPor = new Map<string, m.Venda[]>();
  for (const v of vendas.rows) {
    const k = String(v.codprod).trim();
    if (!vendasPor.has(k)) vendasPor.set(k, []);
    vendasPor.get(k)!.push([v.mes, Math.trunc(Number(v.qtd)), v.preco]);
  }
  const pedidosPor = new Map<string, m.Pedido[]>();
  for (const p of pedidos.rows) {
    const k = String(p.codprod).trim();
    if (!pedidosPor.has(k)) pedidosPor.set(k, []);
    pedidosPor.get(k)!.push([
      p.pedida == null ? null : Math.trunc(Number(p.pedida)),
      p.entregue == null ? null : Math.trunc(Number(p.entregue)),
      lerInstante(p.prevista),
      lerInstante(p.ultimo),
    ]);
  }

  // fornecedor do produto: só quando há exceção por fornecedor ou por grupo + fornecedor
  const fornecedores = cx && (cx.fornecedor.size || cx.grupoForn.size)
    ? await fornecedorDosProdutos(pool, produtos.rows.map((p) => String(p.codprod).trim()))
    : new Map<string, string>();

  const linhas: Record<string, unknown>[] = [];
  const resultados: m.Resultado[] = [];
  let erros = 0;
  let primeiroErro = '';
  for (const pr of produtos.rows) {
    const codigo = String(pr.codprod).trim();
    try {
      const origemProd = pr.dolar == null ? null : String(pr.dolar).trim();
      const peds = pedidosPor.get(codigo) ?? [];
      const internacional = m.ehInternacional(origemProd, peds.length > 0);
      // parâmetros do produto pela cascata (sem exceção aplicável = o próprio geral)
      const rp = resolver(par, cx, { codprod: codigo, codgpp: pr.codgpp, fornecedor: fornecedores.get(codigo) ?? null, internacional });
      const r = m.calcular(
        {
          codigo,
          estoque: pr.qtest == null ? null : Number(pr.qtest),
          origem: origemProd,
          vendas: vendasPor.get(codigo) ?? [],
          pedidos: peds,
          segmento: pr.codseg,
          marca: pr.codmarca,
          grupo: pr.codgpp,
        },
        agora,
        rp.par,
      );
      resultados.push(r);
      linhas.push({
        filial,
        codprod: codigo,
        instante: naive(agora),
        execucao_id: execucaoId,
        estoque: r.E,
        pendente: r.P,
        chegando30: r.R30,
        prazo: r.L,
        preco: m.decTexto(r.p),
        vendas: r.M,
        metodo: r.metodo,
        variacao: r.variacao,
        d30: r.horizontes[30],
        d60: r.horizontes[60],
        d90: r.horizontes[90],
        d120: r.horizontes[120],
        d150: r.horizontes[150],
        d180: r.horizontes[180],
        cobertura: r.C,
        espera: r.W,
        consumo_ciclo: r.V,
        compra: r.Q,
        demanda_prazo: r.DL,
        posicao: r.H,
        necessidade: r.N,
        situacao: r.situacao,
        impacto: m.decTexto(r.impacto),
        exposicao: r.exposicao === null ? null : m.decTexto(r.exposicao),
        compra_valor: m.decTexto(r.compra_valor),
        consumo_valor: m.decTexto(r.consumo_valor),
        vendas_valor: m.decTexto(r.vendas_valor),
        perdas_valor: m.decTexto(r.perdas_valor),
        media3: m.decNum(r.media3),
        media12: m.decNum(r.media12),
        codseg: pr.codseg,
        codmarca: pr.codmarca,
        codgpp: pr.codgpp,
        internacional,
        param_origem: rp.origem,
      });
    } catch (e: any) {
      erros++;
      if (!primeiroErro) primeiroErro = `${codigo}: ${e.message}`;
    }
  }
  return { linhas, resultados, erros, primeiroErro };
}

/** Grava linhas numa tabela com a estrutura da posição (a própria ou a de lotes), em blocos. */
async function gravarLinhas(cli: Pool | PoolClient, tabela: string, linhas: Record<string, unknown>[]) {
  for (let i = 0; i < linhas.length; i += 5000) {
    await cli.query(
      `INSERT INTO db_manaus.${tabela}
       SELECT * FROM json_populate_recordset(NULL::db_manaus.${tabela}, $1::json)`,
      [JSON.stringify(linhas.slice(i, i + 5000))],
    );
  }
}

/** Cálculo inteiro numa chamada só (script e "Recalcular" de um produto). */
export async function calcularPosicao(pool: Pool, op: OpcoesCalculo = {}) {
  const filial = (op.filial || 'MANAUS').toUpperCase();
  const agora = op.instante ?? agoraManaus();
  const inicio = Date.now();
  const { par, mesesPreco, usarExcecoes } = await carregarParametros(pool, filial);
  const cx = await excecoesDoCalculo(pool, filial, usarExcecoes);
  const exec = await pool.query(
    `INSERT INTO db_manaus.cmp_reposicao_execucao (filial, codprod, instante, usuario) VALUES ($1, $2, $3, $4) RETURNING id`,
    [filial, op.codprod ?? null, naive(agora), op.usuario ?? null],
  );
  const execucaoId: number = Number(exec.rows[0].id);

  try {
    const { linhas, resultados, erros, primeiroErro } = await calcularLinhas(
      pool, filial, agora, execucaoId, par, mesesPreco, { codprod: op.codprod }, cx,
    );

    // resumo por situação (como o painel do SAV)
    const resumo: Record<string, { itens: number; estoque: number; compra: number; exposicao: string | null }> = {};
    m.agrupar(resultados, ['situacao']).forEach((g, chave) => {
      resumo[JSON.parse(chave)[0]] = {
        itens: g.itens,
        estoque: g.estoque,
        compra: g.compra,
        exposicao: g.exposicao === null ? null : m.decTexto(g.exposicao),
      };
    });

    // grava tudo numa transação: as telas veem a posição anterior ou a nova, nunca metade
    const cli = await pool.connect();
    try {
      await cli.query('BEGIN');
      if (op.codprod) {
        await cli.query(`DELETE FROM db_manaus.cmp_reposicao_posicao WHERE filial = $1 AND codprod = $2`, [filial, op.codprod]);
      } else {
        await cli.query(`DELETE FROM db_manaus.cmp_reposicao_posicao WHERE filial = $1`, [filial]);
      }
      await gravarLinhas(cli, 'cmp_reposicao_posicao', linhas);
      await cli.query('COMMIT');
    } catch (e) {
      await cli.query('ROLLBACK');
      throw e;
    } finally {
      cli.release();
    }

    const duracaoMs = Date.now() - inicio;
    await pool.query(
      `UPDATE db_manaus.cmp_reposicao_execucao
          SET finalizado_em = now(), status = 'OK', produtos = $2, duracao_ms = $3, resumo = $4,
              mensagem = $5
        WHERE id = $1`,
      [
        execucaoId,
        linhas.length,
        duracaoMs,
        JSON.stringify(resumo),
        erros ? `${erros} produtos com erro; 1º: ${primeiroErro}` : null,
      ],
    );
    // foto diária da discrepância: só no cálculo da filial inteira, depois de gravar (não muda o cálculo)
    if (!op.codprod) await gravarFotoSemFalhar(pool, filial, execucaoId);
    return { execucaoId, produtos: linhas.length, erros, duracaoMs, resumo, resultados };
  } catch (e: any) {
    await pool.query(
      `UPDATE db_manaus.cmp_reposicao_execucao SET finalizado_em = now(), status = 'ERRO', mensagem = $2,
              duracao_ms = $3 WHERE id = $1`,
      [execucaoId, String(e?.message ?? e).slice(0, 2000), Date.now() - inicio],
    );
    throw e;
  }
}

// ───────────── cálculo da filial em partes (tela) ─────────────
// Na Vercel a função é congelada quando responde e cada chamada tem limite de tempo: o cálculo
// em segundo plano morria em EXECUTANDO. A tela conduz: iniciar → uma chamada por faixa de
// códigos (grava em cmp_reposicao_posicao_lote) → concluir (troca a posição numa transação).

/** Começa um cálculo da filial em partes; devolve a execução e as faixas de códigos. */
export async function iniciarCalculoEmPartes(pool: Pool, filial: string, usuario: string, partes = 12) {
  const f = filial.toUpperCase();
  await carregarParametros(pool, f); // falha cedo se não houver parâmetros
  const rodando = await pool.query(
    `SELECT id FROM db_manaus.cmp_reposicao_execucao
      WHERE filial = $1 AND codprod IS NULL AND status = 'EXECUTANDO' AND iniciado_em > now() - interval '15 minutes'`,
    [f],
  );
  if (rodando.rows.length) throw new Error('Já há um cálculo da filial em andamento. Aguarde terminar.');
  // cálculos largados no meio (aba fechada, queda): encerra e limpa os lotes
  await pool.query(
    `UPDATE db_manaus.cmp_reposicao_execucao SET status = 'ABANDONADO', finalizado_em = now(),
            mensagem = COALESCE(mensagem, 'Interrompido antes de terminar')
      WHERE filial = $1 AND codprod IS NULL AND status = 'EXECUTANDO'`,
    [f],
  );
  await pool.query(`DELETE FROM db_manaus.cmp_reposicao_posicao_lote WHERE filial = $1`, [f]);

  const agora = agoraManaus();
  const exec = await pool.query(
    `INSERT INTO db_manaus.cmp_reposicao_execucao (filial, codprod, instante, usuario) VALUES ($1, NULL, $2, $3) RETURNING id`,
    [f, naive(agora), usuario],
  );
  const faixas = await pool.query(
    `SELECT min(codprod) de, max(codprod) ate, count(*)::int produtos
       FROM (SELECT codprod, ntile($1) OVER (ORDER BY codprod) parte
               FROM db_manaus.dbprod WHERE codgpp IS NOT NULL AND codgpp <> '00000') x
      GROUP BY parte ORDER BY 1`,
    [partes],
  );
  return { execucaoId: Number(exec.rows[0].id), faixas: faixas.rows as { de: string; ate: string; produtos: number }[] };
}

async function execucaoEmAndamento(pool: Pool, execucaoId: number) {
  const r = await pool.query(
    `SELECT filial, status, to_char(instante, 'YYYY-MM-DD HH24:MI:SS') instante
       FROM db_manaus.cmp_reposicao_execucao WHERE id = $1 AND codprod IS NULL`,
    [execucaoId],
  );
  const x = r.rows[0];
  if (!x) throw new Error('Cálculo não encontrado.');
  if (x.status !== 'EXECUTANDO') throw new Error(`Este cálculo não está mais em andamento (${x.status}).`);
  return { filial: String(x.filial), agora: lerInstante(x.instante)! };
}

/** Calcula uma faixa de códigos [de, ate] e grava no lote da execução. */
export async function calcularParte(pool: Pool, execucaoId: number, de: string, ate: string) {
  const { filial, agora } = await execucaoEmAndamento(pool, execucaoId);
  const { par, mesesPreco, usarExcecoes } = await carregarParametros(pool, filial);
  const cx = await excecoesDoCalculo(pool, filial, usarExcecoes);
  const { linhas, erros, primeiroErro } = await calcularLinhas(pool, filial, agora, execucaoId, par, mesesPreco, { de, ate }, cx);
  await pool.query(`DELETE FROM db_manaus.cmp_reposicao_posicao_lote WHERE execucao_id = $1 AND codprod BETWEEN $2 AND $3`, [
    execucaoId, de, ate,
  ]);
  await gravarLinhas(pool, 'cmp_reposicao_posicao_lote', linhas);
  if (erros) {
    await pool.query(
      `UPDATE db_manaus.cmp_reposicao_execucao
          SET mensagem = left(COALESCE(mensagem || ' | ', '') || $2, 2000) WHERE id = $1`,
      [execucaoId, `${erros} com erro em ${de}–${ate}; 1º: ${primeiroErro}`],
    );
  }
  return { produtos: linhas.length, erros };
}

/** Troca a posição da filial pelo lote calculado, numa transação, e fecha a execução. */
export async function concluirCalculoEmPartes(pool: Pool, execucaoId: number) {
  const { filial } = await execucaoEmAndamento(pool, execucaoId);
  const cli = await pool.connect();
  let produtos = 0;
  const r: Record<string, unknown> = {};
  try {
    await cli.query('BEGIN');
    const n = await cli.query(`SELECT count(*)::int n FROM db_manaus.cmp_reposicao_posicao_lote WHERE execucao_id = $1`, [execucaoId]);
    produtos = n.rows[0].n;
    if (!produtos) throw new Error('Nenhum produto calculado.');
    await cli.query(`DELETE FROM db_manaus.cmp_reposicao_posicao WHERE filial = $1`, [filial]);
    await cli.query(
      `INSERT INTO db_manaus.cmp_reposicao_posicao SELECT * FROM db_manaus.cmp_reposicao_posicao_lote WHERE execucao_id = $1`,
      [execucaoId],
    );
    const resumo = await cli.query(
      `SELECT situacao, count(*)::int itens, COALESCE(sum(estoque), 0)::bigint estoque, COALESCE(sum(compra), 0)::bigint compra,
              sum(exposicao)::text exposicao
         FROM db_manaus.cmp_reposicao_posicao_lote WHERE execucao_id = $1 GROUP BY 1`,
      [execucaoId],
    );
    for (const x of resumo.rows) r[x.situacao] = { itens: x.itens, estoque: Number(x.estoque), compra: Number(x.compra), exposicao: x.exposicao };
    await cli.query(`DELETE FROM db_manaus.cmp_reposicao_posicao_lote WHERE execucao_id = $1`, [execucaoId]);
    await cli.query(
      `UPDATE db_manaus.cmp_reposicao_execucao
          SET finalizado_em = now(), status = 'OK', produtos = $2, resumo = $3,
              duracao_ms = (extract(epoch FROM now() - iniciado_em) * 1000)::int
        WHERE id = $1`,
      [execucaoId, produtos, JSON.stringify(r)],
    );
    await cli.query('COMMIT');
  } catch (e) {
    await cli.query('ROLLBACK');
    throw e;
  } finally {
    cli.release();
  }
  // foto diária da discrepância, depois da troca da posição (não muda o cálculo)
  await gravarFotoSemFalhar(pool, filial, execucaoId);
  return { produtos, resumo: r };
}

/** Marca o cálculo em partes como ERRO e descarta o lote (a posição anterior continua). */
export async function cancelarCalculoEmPartes(pool: Pool, execucaoId: number, motivo: string) {
  await pool.query(
    `UPDATE db_manaus.cmp_reposicao_execucao
        SET status = 'ERRO', finalizado_em = now(), mensagem = left($2, 2000),
            duracao_ms = (extract(epoch FROM now() - iniciado_em) * 1000)::int
      WHERE id = $1 AND status = 'EXECUTANDO'`,
    [execucaoId, motivo],
  );
  await pool.query(`DELETE FROM db_manaus.cmp_reposicao_posicao_lote WHERE execucao_id = $1`, [execucaoId]);
}

// ───────────── simulação (não grava) ─────────────

/**
 * Calcula uma lista de produtos no instante dado, com as exceções informadas (null = só o geral), sem
 * gravar nada. Usado pela simulação das exceções da tela de Parâmetros.
 */
export async function calcularProdutosSemGravar(
  pool: Pool,
  filial: string,
  agora: Date,
  cods: string[],
  cx: ConjuntoExcecoes | null,
) {
  const f = filial.toUpperCase();
  const { par, mesesPreco } = await carregarParametros(pool, f);
  if (!cods.length) return [];
  const { linhas } = await calcularLinhas(pool, f, agora, 0, par, mesesPreco, { cods }, cx);
  return linhas;
}

export { lerInstante };
