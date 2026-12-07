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
import type { Pool } from 'pg';
import * as m from './motor';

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
  return { par, mesesPreco: Math.max(16, Number(x.meses_preco) || 16) };
}

export async function calcularPosicao(pool: Pool, op: OpcoesCalculo = {}) {
  const filial = (op.filial || 'MANAUS').toUpperCase();
  const agora = op.instante ?? agoraManaus();
  const inicio = Date.now();
  const { par, mesesPreco } = await carregarParametros(pool, filial);
  const exec = await pool.query(
    `INSERT INTO db_manaus.cmp_reposicao_execucao (filial, codprod, instante, usuario) VALUES ($1, $2, $3, $4) RETURNING id`,
    [filial, op.codprod ?? null, naive(agora), op.usuario ?? null],
  );
  const execucaoId: number = Number(exec.rows[0].id);

  try {
    // 1º dia do mês mais antigo que entra (16 meses para a previsão, ou mais se o preço usar mais)
    const ano = agora.getUTCFullYear();
    const mes = agora.getUTCMonth();
    const desde = iso(new Date(Date.UTC(ano, mes - (mesesPreco - 1), 1)));
    const ate = iso(agora); // faturas até o dia do cálculo (M0 = mês atual parcial)
    const filtroProd = op.codprod ? 'AND p.codprod = $1' : '';
    const argsProd = op.codprod ? [op.codprod] : [];

    const [produtos, vendas, pedidos] = await Promise.all([
      pool.query(
        `SELECT p.codprod, p.qtest, p.dolar, p.codmarca, p.codgpp, g.codseg
           FROM db_manaus.dbprod p LEFT JOIN db_manaus.dbgpprod g ON g.codgpp = p.codgpp
          WHERE p.codgpp IS NOT NULL AND p.codgpp <> '00000' ${filtroProd}`,
        argsProd,
      ),
      pool.query(
        `WITH f AS (
           SELECT f.codfat, f.data FROM db_manaus.dbfatura f
            WHERE f.data >= $1 AND f.data <= $2 AND f.cancel = 'N' AND f.tipodoc = 'V' AND f.tipodest = 'C'
              AND COALESCE(f.cfop1, '0') IN (SELECT cfop FROM db_manaus.dbcfop_saida)),
         pf AS (SELECT DISTINCT pf.codvenda, pf.codfat, pf.codprod FROM db_manaus.dbprodfat pf JOIN f ON f.codfat = pf.codfat
                 ${op.codprod ? 'WHERE pf.codprod = $3' : ''})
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
        op.codprod ? [desde, ate, op.codprod] : [desde, ate],
      ),
      pool.query(
        `SELECT it.itr_codprod codprod, it.itr_quantidade::text pedida, it.itr_quantidade_atendida::text entregue,
                to_char(COALESCE(o.orc_previsao_chegada::timestamp, r.req_previsao_chegada), 'YYYY-MM-DD HH24:MI:SS') prevista,
                to_char(o.orc_data, 'YYYY-MM-DD HH24:MI:SS') ultimo
           FROM db_manaus.cmp_ordem_compra o
           JOIN db_manaus.cmp_it_requisicao it ON it.itr_req_id = o.orc_req_id AND it.itr_req_versao = o.orc_req_versao
           LEFT JOIN db_manaus.cmp_requisicao r ON r.req_id = o.orc_req_id AND r.req_versao = o.orc_req_versao
          WHERE o.orc_status = 'A' ${op.codprod ? 'AND it.itr_codprod = $1' : ''}`,
        argsProd,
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

    const linhas: Record<string, unknown>[] = [];
    const resultados: m.Resultado[] = [];
    let erros = 0;
    let primeiroErro = '';
    for (const pr of produtos.rows) {
      const codigo = String(pr.codprod).trim();
      try {
        const r = m.calcular(
          {
            codigo,
            estoque: pr.qtest == null ? null : Number(pr.qtest),
            origem: pr.dolar == null ? null : String(pr.dolar).trim(),
            vendas: vendasPor.get(codigo) ?? [],
            pedidos: pedidosPor.get(codigo) ?? [],
            segmento: pr.codseg,
            marca: pr.codmarca,
            grupo: pr.codgpp,
          },
          agora,
          par,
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
          internacional: r.L === par.prazoInternacional,
        });
      } catch (e: any) {
        erros++;
        if (!primeiroErro) primeiroErro = `${codigo}: ${e.message}`;
      }
    }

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
      for (let i = 0; i < linhas.length; i += 5000) {
        await cli.query(
          `INSERT INTO db_manaus.cmp_reposicao_posicao
           SELECT * FROM json_populate_recordset(NULL::db_manaus.cmp_reposicao_posicao, $1::json)`,
          [JSON.stringify(linhas.slice(i, i + 5000))],
        );
      }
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
