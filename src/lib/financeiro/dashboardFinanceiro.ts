// Dashboard Financeiro — consultas por setor. Cada função devolve só a sua parte; a API decide o que o
// login pode ver (FDCR receber, FDCP pagar, FDCX caixa, FDFT faturamento, FDGE tudo + consolidado).
//
// Definições (as mesmas das telas de Contas a Receber / Contas a Pagar e do Delphi):
//  - Título a receber em aberto: dbreceb com cancel fora de 'S'/'C', rec <> 'S' e saldo
//    (valor_pgto − valor_rec) > 0. Recebimentos = baixas em dbfreceb (dt_pgto, valor, forma em tipo
//    → dbforma_pagto).
//  - Título a pagar em aberto: dbpgto com cancel <> 'S', paga <> 'S' e saldo (valor_pgto − valor_pago) > 0.
//    Pagamentos = dbfpgto não cancelados (dt_pgto, valor_pgto, forma tp_pgto). Contas a pagar é central
//    (db_manaus), como na tela de Contas a Pagar.
//  - Faturamento de venda: dbfatura com tipodoc 'V', tipodest 'C' e não cancelada (o filtro dos relatórios
//    portados do Delphi; ver lib/faturamento/classificacaoFatura.ts). tipodest 'M'/tipodoc 'I' = outras
//    saídas (transferências, remessas, documento interno).
//  - Caixa: sessões e movimentos do caixa do web (caixa_sessao / caixa_movimento).
//  - Prazos médios ponderados pelo valor: PMR = emissão → recebimento; PMP = emissão → pagamento.
//    Atraso médio = dias após o vencimento (0 quando pago em dia).
// Datas sempre como texto 'YYYY-MM-DD' (to_char), para não cair no dia anterior no navegador.
import type { Pool } from 'pg';
import { addDias, addMeses, inicioMes } from '@/lib/dashboard/periodo';

export type CtxFin = {
  pool: Pool; // filial (receber, caixa, faturamento)
  central: Pool; // db_manaus (pagar)
  hoje: string;
  ini: string;
  fim: string; // exclusivo
  antIni: string | null;
  antFim: string | null;
  filialNome: string;
};

const n = (v: unknown) => Number(v ?? 0) || 0;
const nn = (v: unknown) => (v == null ? null : Number(v));

const RECEBER_ABERTO = `COALESCE(r.cancel, 'N') NOT IN ('S', 'C') AND COALESCE(r.rec, 'N') <> 'S'
  AND r.valor_pgto - COALESCE(r.valor_rec, 0) > 0.005`;
const SALDO_RECEBER = `(r.valor_pgto - COALESCE(r.valor_rec, 0))`;
const PAGAR_ABERTO = `COALESCE(p.cancel, 'N') <> 'S' AND COALESCE(p.paga, 'N') <> 'S'
  AND p.valor_pgto - COALESCE(p.valor_pago, 0) > 0.005`;
const SALDO_PAGAR = `(p.valor_pgto - COALESCE(p.valor_pago, 0))`;
const FAT_VENDA = `f.tipodoc = 'V' AND f.tipodest = 'C' AND COALESCE(f.cancel, 'N') <> 'S'`;

/** Faixas de vencimento (aging). dias = hoje − vencimento (negativo = a vencer). */
export const FAIXAS = [
  { chave: 'avencer', nome: 'A vencer' },
  { chave: 'd1_30', nome: '1 a 30 dias' },
  { chave: 'd31_60', nome: '31 a 60 dias' },
  { chave: 'd61_90', nome: '61 a 90 dias' },
  { chave: 'd91_180', nome: '91 a 180 dias' },
  { chave: 'd181_365', nome: '181 a 365 dias' },
  { chave: 'mais365', nome: 'Mais de 1 ano' },
] as const;
const sqlFaixa = (dias: string) => `CASE
    WHEN ${dias} <= 0 THEN 'avencer' WHEN ${dias} <= 30 THEN 'd1_30' WHEN ${dias} <= 60 THEN 'd31_60'
    WHEN ${dias} <= 90 THEN 'd61_90' WHEN ${dias} <= 180 THEN 'd91_180' WHEN ${dias} <= 365 THEN 'd181_365'
    ELSE 'mais365' END`;

export type Faixa = {
  chave: string;
  nome: string;
  valor: number;
  titulos: number;
};
function montarFaixas(rows: any[]): Faixa[] {
  return FAIXAS.map((f) => {
    const r = rows.find((x) => x.faixa === f.chave);
    return {
      chave: f.chave,
      nome: f.nome,
      valor: n(r?.valor),
      titulos: n(r?.titulos),
    };
  });
}

/** Top N e o resto somado em "Outros". */
function topMaisOutros<T extends { valor: number }>(
  lista: T[],
  top: number,
  outros: (v: number) => T,
): T[] {
  if (lista.length <= top) return lista;
  const resto = lista.slice(top).reduce((t, x) => t + x.valor, 0);
  return [...lista.slice(0, top), outros(resto)];
}

// ───────────────────────────── Contas a receber ─────────────────────────────

export async function receber(ctx: CtxFin) {
  const { pool, hoje, ini, fim, antIni, antFim } = ctx;
  const dias = `($1::date - r.dt_venc)`;
  const [carteira, faixas, devedores, rec, recAnt, formas, prazos] =
    await Promise.all([
      pool.query(
        `SELECT COALESCE(SUM(${SALDO_RECEBER}), 0) total, COUNT(*) titulos,
              COALESCE(SUM(${SALDO_RECEBER}) FILTER (WHERE r.dt_venc < $1), 0) vencido,
              COUNT(*) FILTER (WHERE r.dt_venc < $1) titulos_vencidos,
              COUNT(DISTINCT r.codcli) FILTER (WHERE r.dt_venc < $1) clientes_vencidos,
              COALESCE(SUM(${SALDO_RECEBER}) FILTER (WHERE r.dt_venc < $1::date - 365), 0) vencido_ano,
              COALESCE(SUM(${SALDO_RECEBER}) FILTER (WHERE r.dt_venc = $1), 0) vence_hoje,
              COALESCE(SUM(${SALDO_RECEBER}) FILTER (WHERE r.dt_venc >= $1 AND r.dt_venc < $1::date + 7), 0) prox7,
              COALESCE(SUM(${SALDO_RECEBER}) FILTER (WHERE r.dt_venc >= $1 AND r.dt_venc < $1::date + 30), 0) prox30
         FROM dbreceb r WHERE ${RECEBER_ABERTO}`,
        [hoje],
      ),
      pool.query(
        `SELECT ${sqlFaixa(dias)} faixa, SUM(${SALDO_RECEBER}) valor, COUNT(*) titulos
         FROM dbreceb r WHERE ${RECEBER_ABERTO} GROUP BY 1`,
        [hoje],
      ),
      pool.query(
        `SELECT r.codcli, MAX(trim(c.nome)) nome, SUM(${SALDO_RECEBER}) valor, COUNT(*) titulos,
              MAX($1::date - r.dt_venc) maior_atraso
         FROM dbreceb r LEFT JOIN dbclien c ON c.codcli = r.codcli
        WHERE ${RECEBER_ABERTO} AND r.dt_venc < $1
        GROUP BY r.codcli ORDER BY 3 DESC LIMIT 10`,
        [hoje],
      ),
      pool.query(
        `SELECT COALESCE(SUM(b.valor), 0) valor, COUNT(*) baixas FROM dbfreceb b
        WHERE b.dt_pgto >= $1 AND b.dt_pgto < $2`,
        [ini, fim],
      ),
      antIni
        ? pool.query(
            `SELECT COALESCE(SUM(b.valor), 0) valor FROM dbfreceb b WHERE b.dt_pgto >= $1 AND b.dt_pgto < $2`,
            [antIni, antFim],
          )
        : Promise.resolve(null),
      pool.query(
        `SELECT COALESCE(trim(fp.descricao), 'FORMA ' || COALESCE(trim(b.tipo), '?')) forma, SUM(b.valor) valor, COUNT(*) baixas
         FROM dbfreceb b LEFT JOIN dbforma_pagto fp ON fp.codfpgt = b.tipo
        WHERE b.dt_pgto >= $1 AND b.dt_pgto < $2
        GROUP BY 1 ORDER BY 2 DESC`,
        [ini, fim],
      ),
      pool.query(
        `SELECT SUM(b.valor * (b.dt_pgto::date - b.dt_emissao::date)) / NULLIF(SUM(b.valor), 0) pmr,
              SUM(b.valor * GREATEST(b.dt_pgto::date - b.dt_venc::date, 0)) / NULLIF(SUM(b.valor), 0) atraso,
              SUM(b.valor) FILTER (WHERE b.dt_pgto::date <= b.dt_venc::date) / NULLIF(SUM(b.valor), 0) * 100 em_dia
         FROM dbfreceb b
        WHERE b.dt_pgto >= $1 AND b.dt_pgto < $2 AND b.valor > 0
          AND b.dt_emissao IS NOT NULL AND b.dt_venc IS NOT NULL AND b.dt_emissao::date <= b.dt_pgto::date`,
        [ini, fim],
      ),
    ]);
  const c = carteira.rows[0];
  const total = n(c.total);
  const vencido = n(c.vencido);
  const listaFormas = formas.rows.map((x) => ({
    forma: x.forma,
    valor: n(x.valor),
    baixas: n(x.baixas),
  }));
  return {
    carteira: {
      total,
      titulos: n(c.titulos),
      vencido,
      aVencer: total - vencido,
      titulosVencidos: n(c.titulos_vencidos),
      clientesVencidos: n(c.clientes_vencidos),
      venceHoje: n(c.vence_hoje),
      prox7: n(c.prox7),
      prox30: n(c.prox30),
      // vencidos há mais de 1 ano: em geral legado sem cobrança ativa; à parte para não mascarar o atual
      vencidoMaisAno: n(c.vencido_ano),
      // inadimplência = vencido / carteira (padrão de mercado); a "recente" tira o vencido há mais de 1 ano
      inadimplenciaPct: total ? (vencido / total) * 100 : null,
      inadimplenciaRecentePct:
        total - n(c.vencido_ano) > 0
          ? ((vencido - n(c.vencido_ano)) / (total - n(c.vencido_ano))) * 100
          : null,
    },
    faixas: montarFaixas(faixas.rows),
    devedores: devedores.rows.map((x) => ({
      codcli: x.codcli,
      nome: x.nome ?? x.codcli,
      valor: n(x.valor),
      titulos: n(x.titulos),
      maiorAtraso: n(x.maior_atraso),
    })),
    recebido: {
      valor: n(rec.rows[0].valor),
      baixas: n(rec.rows[0].baixas),
      anterior: recAnt ? n(recAnt.rows[0].valor) : null,
    },
    porForma: topMaisOutros(listaFormas, 7, (v) => ({
      forma: 'OUTRAS',
      valor: v,
      baixas: 0,
    })),
    prazos: {
      pmr: nn(prazos.rows[0].pmr),
      atrasoMedio: nn(prazos.rows[0].atraso),
      emDiaPct: nn(prazos.rows[0].em_dia),
    },
  };
}

// ───────────────────────────── Contas a pagar ─────────────────────────────

const FORMA_PAGAR = `CASE f.tp_pgto
    WHEN 'C' THEN 'CHEQUE' WHEN 'D' THEN 'DINHEIRO' WHEN 'B' THEN 'BALCÃO' WHEN 'A' THEN 'DÉBITO EM CONTA'
    WHEN 'F' THEN 'FINANCIAMENTO' WHEN 'S' THEN 'SISPAG' WHEN 'R' THEN 'CARTÃO DE CRÉDITO' WHEN 'V' THEN 'VALE'
    WHEN 'N' THEN 'COMPENSAÇÃO' WHEN 'T' THEN 'TRANSFERÊNCIA' ELSE 'OUTROS' END`;
const PAGO = `COALESCE(f.cancel, 'N') <> 'S'`;
// Pagamentos de [$1, $2) com a conta financeira do título. Transferência entre contas da própria empresa
// (conta financeira "TRANSFERENCIA ENTRE CONTAS") não é saída de caixa: fica fora do pago, do PMP e do
// realizado, e aparece à parte.
const PAGOS = `(SELECT f.valor_pgto, f.dt_pgto, f.tp_pgto, cf.cof_descricao,
          COALESCE(p.dt_emissao, f.dt_emissao) emissao, COALESCE(f.dt_venc, p.dt_venc) venc,
          COALESCE(upper(cf.cof_descricao) LIKE 'TRANSFERENCIA ENTRE CONTAS%', false) transf
     FROM db_manaus.dbfpgto f
     LEFT JOIN db_manaus.dbpgto p ON p.cod_pgto = f.cod_pgto
     LEFT JOIN db_manaus.cad_conta_financeira cf ON cf.cof_id = COALESCE(f.fpg_cof_id, p.pag_cof_id)
    WHERE ${PAGO} AND f.dt_pgto >= $1 AND f.dt_pgto < $2)`;

export async function pagar(ctx: CtxFin) {
  const { central, hoje, ini, fim, antIni, antFim } = ctx;
  const venc = `p.dt_venc::date`;
  const dias = `($1::date - ${venc})`;
  const [
    aberto,
    faixas,
    credores,
    pago,
    pagoAnt,
    formas,
    contas,
    prazos,
    proximos,
  ] = await Promise.all([
    central.query(
      `SELECT COALESCE(SUM(${SALDO_PAGAR}), 0) total, COUNT(*) titulos,
              COALESCE(SUM(${SALDO_PAGAR}) FILTER (WHERE ${venc} < $1), 0) vencido,
              COUNT(*) FILTER (WHERE ${venc} < $1) titulos_vencidos,
              COALESCE(SUM(${SALDO_PAGAR}) FILTER (WHERE ${venc} < $1::date - 365), 0) vencido_ano,
              COALESCE(SUM(${SALDO_PAGAR}) FILTER (WHERE ${venc} = $1), 0) vence_hoje,
              COALESCE(SUM(${SALDO_PAGAR}) FILTER (WHERE ${venc} >= $1 AND ${venc} < $1::date + 7), 0) prox7,
              COALESCE(SUM(${SALDO_PAGAR}) FILTER (WHERE ${venc} >= $1 AND ${venc} < $1::date + 30), 0) prox30
         FROM db_manaus.dbpgto p WHERE ${PAGAR_ABERTO}`,
      [hoje],
    ),
    central.query(
      `SELECT ${sqlFaixa(dias)} faixa, SUM(${SALDO_PAGAR}) valor, COUNT(*) titulos
         FROM db_manaus.dbpgto p WHERE ${PAGAR_ABERTO} GROUP BY 1`,
      [hoje],
    ),
    central.query(
      `SELECT p.cod_credor, MAX(trim(c.nome)) nome, SUM(${SALDO_PAGAR}) valor, COUNT(*) titulos,
              COALESCE(SUM(${SALDO_PAGAR}) FILTER (WHERE ${venc} < $1), 0) vencido,
              to_char(MIN(${venc}), 'YYYY-MM-DD') proximo
         FROM db_manaus.dbpgto p LEFT JOIN db_manaus.dbcredor c ON c.cod_credor = p.cod_credor
        WHERE ${PAGAR_ABERTO}
        GROUP BY p.cod_credor ORDER BY 3 DESC LIMIT 10`,
      [hoje],
    ),
    central.query(
      `SELECT COALESCE(SUM(f.valor_pgto) FILTER (WHERE NOT f.transf), 0) valor,
              COUNT(*) FILTER (WHERE NOT f.transf) pagamentos,
              COALESCE(SUM(f.valor_pgto) FILTER (WHERE f.transf), 0) transferencias
         FROM ${PAGOS} f`,
      [ini, fim],
    ),
    antIni
      ? central.query(
          `SELECT COALESCE(SUM(f.valor_pgto), 0) valor FROM ${PAGOS} f WHERE NOT f.transf`,
          [antIni, antFim],
        )
      : Promise.resolve(null),
    central.query(
      `SELECT ${FORMA_PAGAR} forma, SUM(f.valor_pgto) valor, COUNT(*) pagamentos
         FROM ${PAGOS} f WHERE NOT f.transf GROUP BY 1 ORDER BY 2 DESC`,
      [ini, fim],
    ),
    // despesas pagas por conta financeira (plano de contas do título)
    central.query(
      `SELECT COALESCE(trim(f.cof_descricao), 'SEM CONTA FINANCEIRA') conta, SUM(f.valor_pgto) valor, COUNT(*) pagamentos
         FROM ${PAGOS} f WHERE NOT f.transf GROUP BY 1 ORDER BY 2 DESC`,
      [ini, fim],
    ),
    central.query(
      `SELECT SUM(f.valor_pgto * (f.dt_pgto::date - f.emissao::date)) / NULLIF(SUM(f.valor_pgto), 0) pmp,
              SUM(f.valor_pgto * GREATEST(f.dt_pgto::date - f.venc::date, 0)) / NULLIF(SUM(f.valor_pgto), 0) atraso,
              SUM(f.valor_pgto) FILTER (WHERE f.dt_pgto::date <= f.venc::date) / NULLIF(SUM(f.valor_pgto), 0) * 100 em_dia
         FROM ${PAGOS} f
        WHERE NOT f.transf AND f.valor_pgto > 0 AND f.emissao IS NOT NULL AND f.emissao::date <= f.dt_pgto::date`,
      [ini, fim],
    ),
    // agenda: o que vence nos próximos 7 dias (e os vencidos mais recentes), por título
    central.query(
      `SELECT p.cod_pgto, COALESCE(trim(c.nome), p.cod_credor) credor, NULLIF(trim(p.nro_nf), '') nf,
              to_char(${venc}, 'YYYY-MM-DD') vencimento, ${SALDO_PAGAR} valor, ($1::date - ${venc}) dias
         FROM db_manaus.dbpgto p LEFT JOIN db_manaus.dbcredor c ON c.cod_credor = p.cod_credor
        WHERE ${PAGAR_ABERTO} AND ${venc} >= $1::date - 30 AND ${venc} < $1::date + 7
        ORDER BY ${venc}, ${SALDO_PAGAR} DESC LIMIT 40`,
      [hoje],
    ),
  ]);
  const a = aberto.rows[0];
  const total = n(a.total);
  const vencido = n(a.vencido);
  const listaContas = contas.rows.map((x) => ({
    conta: x.conta,
    valor: n(x.valor),
    pagamentos: n(x.pagamentos),
  }));
  return {
    aberto: {
      total,
      titulos: n(a.titulos),
      vencido,
      aVencer: total - vencido,
      titulosVencidos: n(a.titulos_vencidos),
      vencidoMaisAno: n(a.vencido_ano),
      venceHoje: n(a.vence_hoje),
      prox7: n(a.prox7),
      prox30: n(a.prox30),
    },
    faixas: montarFaixas(faixas.rows),
    credores: credores.rows.map((x) => ({
      codigo: x.cod_credor,
      nome: x.nome ?? x.cod_credor,
      valor: n(x.valor),
      titulos: n(x.titulos),
      vencido: n(x.vencido),
      proximo: x.proximo,
    })),
    pago: {
      valor: n(pago.rows[0].valor),
      pagamentos: n(pago.rows[0].pagamentos),
      anterior: pagoAnt ? n(pagoAnt.rows[0].valor) : null,
      transferencias: n(pago.rows[0].transferencias),
    },
    porForma: formas.rows.map((x) => ({
      forma: x.forma,
      valor: n(x.valor),
      pagamentos: n(x.pagamentos),
    })),
    porConta: topMaisOutros(listaContas, 8, (v) => ({
      conta: 'OUTRAS CONTAS',
      valor: v,
      pagamentos: 0,
    })),
    prazos: {
      pmp: nn(prazos.rows[0].pmp),
      atrasoMedio: nn(prazos.rows[0].atraso),
      emDiaPct: nn(prazos.rows[0].em_dia),
    },
    agenda: proximos.rows.map((x) => ({
      codigo: x.cod_pgto,
      credor: x.credor,
      nf: x.nf,
      vencimento: x.vencimento,
      valor: n(x.valor),
      dias: n(x.dias),
    })),
  };
}

// ───────────────────────────── Caixa ─────────────────────────────

export async function caixa(ctx: CtxFin) {
  const { pool, ini, fim, filialNome } = ctx;
  // o caixa do web existe só onde a tabela existe (hoje, Manaus)
  const existe = await pool.query(
    `SELECT to_regclass('caixa_sessao') IS NOT NULL ok`,
  );
  if (!existe.rows[0].ok) return null;
  const filtroFilial = `($3 = '' OR upper(trim(s.filial)) = upper(trim($3)))`;
  const [abertas, movs, sessoes, quebras] = await Promise.all([
    pool.query(
      `SELECT s.id, trim(s.operador_abertura) operador, trim(s.cod_conta) conta,
              to_char(s.aberto_em, 'YYYY-MM-DD HH24:MI') aberto_em, s.fundo_troco,
              (current_date - s.aberto_em::date) dias_aberto,
              COALESCE(SUM(m.valor) FILTER (WHERE m.forma_pagamento = 'DINHEIRO' AND m.sentido = 'ENTRADA' AND m.tipo <> 'ABERTURA'), 0)
                - COALESCE(SUM(m.valor) FILTER (WHERE m.forma_pagamento = 'DINHEIRO' AND m.sentido = 'SAIDA'), 0) mov_dinheiro,
              COALESCE(SUM(m.valor) FILTER (WHERE m.tipo = 'RECEBIMENTO'), 0) recebido
         FROM caixa_sessao s LEFT JOIN caixa_movimento m ON m.sessao_id = s.id
        WHERE s.status = 'ABERTO' AND ($1 = '' OR upper(trim(s.filial)) = upper(trim($1)))
        GROUP BY s.id ORDER BY s.aberto_em`,
      [filialNome],
    ),
    pool.query(
      `SELECT m.tipo, m.forma_pagamento forma, m.sentido, SUM(m.valor) valor, COUNT(*) qtd
         FROM caixa_movimento m JOIN caixa_sessao s ON s.id = m.sessao_id
        WHERE m.criado_em >= $1 AND m.criado_em < $2 AND ${filtroFilial}
        GROUP BY 1, 2, 3`,
      [ini, fim, filialNome],
    ),
    pool.query(
      `SELECT COUNT(*) FILTER (WHERE s.status = 'FECHADO') fechadas,
              COUNT(*) FILTER (WHERE s.status = 'FECHADO' AND COALESCE(s.quebra, 0) <> 0) com_quebra,
              COALESCE(SUM(s.quebra) FILTER (WHERE s.quebra < 0), 0) faltas,
              COALESCE(SUM(s.quebra) FILTER (WHERE s.quebra > 0), 0) sobras,
              COUNT(*) FILTER (WHERE s.fechamento_forcado) forcados
         FROM caixa_sessao s
        WHERE s.fechado_em >= $1 AND s.fechado_em < $2 AND ${filtroFilial}`,
      [ini, fim, filialNome],
    ),
    pool.query(
      `SELECT s.id, trim(COALESCE(s.operador_fechamento, s.operador_abertura)) operador,
              to_char(s.fechado_em, 'YYYY-MM-DD') fechado_em, s.saldo_esperado_dinheiro esperado,
              s.saldo_informado_dinheiro informado, s.quebra, COALESCE(s.fechamento_forcado, false) forcado
         FROM caixa_sessao s
        WHERE s.fechado_em >= $1 AND s.fechado_em < $2 AND COALESCE(s.quebra, 0) <> 0 AND ${filtroFilial}
        ORDER BY abs(s.quebra) DESC LIMIT 10`,
      [ini, fim, filialNome],
    ),
  ]);
  const mv = movs.rows.map((x) => ({
    tipo: String(x.tipo).trim(),
    forma: String(x.forma ?? '').trim(),
    sentido: String(x.sentido).trim(),
    valor: n(x.valor),
    qtd: n(x.qtd),
  }));
  const porForma = new Map<string, number>();
  for (const m of mv.filter((m) => m.tipo === 'RECEBIMENTO'))
    porForma.set(
      m.forma || 'OUTRAS',
      (porForma.get(m.forma || 'OUTRAS') ?? 0) + m.valor,
    );
  const soma = (tipo: string) =>
    mv.filter((m) => m.tipo === tipo).reduce((t, m) => t + m.valor, 0);
  const qtd = (tipo: string) =>
    mv.filter((m) => m.tipo === tipo).reduce((t, m) => t + m.qtd, 0);
  const s = sessoes.rows[0];
  return {
    abertas: abertas.rows.map((x) => ({
      id: String(x.id),
      operador: x.operador,
      conta: x.conta,
      abertoEm: x.aberto_em,
      diasAberto: n(x.dias_aberto),
      fundoTroco: n(x.fundo_troco),
      // dinheiro que deveria estar na gaveta: troco + entradas em dinheiro − sangrias
      dinheiroEsperado: n(x.fundo_troco) + n(x.mov_dinheiro),
      recebido: n(x.recebido),
    })),
    recebido: { valor: soma('RECEBIMENTO'), qtd: qtd('RECEBIMENTO') },
    porForma: [...porForma.entries()]
      .map(([forma, valor]) => ({ forma, valor }))
      .sort((a, b) => b.valor - a.valor),
    sangrias: { valor: soma('SANGRIA'), qtd: qtd('SANGRIA') },
    suprimentos: { valor: soma('SUPRIMENTO'), qtd: qtd('SUPRIMENTO') },
    fechamentos: {
      fechadas: n(s.fechadas),
      comQuebra: n(s.com_quebra),
      faltas: n(s.faltas),
      sobras: n(s.sobras),
      forcados: n(s.forcados),
    },
    quebras: quebras.rows.map((x) => ({
      id: String(x.id),
      operador: x.operador,
      fechadoEm: x.fechado_em,
      esperado: n(x.esperado),
      informado: n(x.informado),
      quebra: n(x.quebra),
      forcado: !!x.forcado,
    })),
  };
}

// ───────────────────────────── Faturamento ─────────────────────────────

export async function faturamento(ctx: CtxFin) {
  const { pool, hoje, ini, fim, antIni, antFim } = ctx;
  const ini12 = addMeses(inicioMes(hoje), -11);
  const totais = (a: string, b: string) =>
    pool.query(
      `SELECT COALESCE(SUM(f.totalnf) FILTER (WHERE ${FAT_VENDA}), 0) valor,
              COUNT(*) FILTER (WHERE ${FAT_VENDA}) notas,
              COUNT(DISTINCT f.codcli) FILTER (WHERE ${FAT_VENDA}) clientes,
              COALESCE(SUM(f.totalnf) FILTER (WHERE f.tipodoc = 'V' AND f.tipodest = 'C' AND f.cancel = 'S'), 0) canc_valor,
              COUNT(*) FILTER (WHERE f.tipodoc = 'V' AND f.tipodest = 'C' AND f.cancel = 'S') canc_notas,
              COALESCE(SUM(f.totalnf) FILTER (WHERE COALESCE(f.cancel, 'N') <> 'S'
                AND (f.tipodoc = 'I' OR (f.tipodoc = 'V' AND f.tipodest = 'M'))), 0) outras
         FROM dbfatura f WHERE f.data >= $1 AND f.data < $2`,
      [a, b],
    );
  const [atual, ant, porTipo, impostos, serie, hojeQ] = await Promise.all([
    totais(ini, fim),
    antIni ? totais(antIni, antFim!) : Promise.resolve(null),
    pool.query(
      `SELECT CASE WHEN f.tipofat = '3' THEN 'F.A.G.' WHEN f.tiponf = 'C' THEN 'NFC-e' ELSE 'NF-e' END tipo,
              SUM(f.totalnf) valor, COUNT(*) notas
         FROM dbfatura f WHERE ${FAT_VENDA} AND f.data >= $1 AND f.data < $2 GROUP BY 1 ORDER BY 2 DESC`,
      [ini, fim],
    ),
    pool.query(
      `SELECT COALESCE(SUM(f.valor_icms), 0) icms, COALESCE(SUM(f.valoricms_subst), 0) st,
              COALESCE(SUM(f.totalipi), 0) ipi, COALESCE(SUM(f.valor_pis), 0) pis,
              COALESCE(SUM(f.valor_cofins), 0) cofins, COALESCE(SUM(f.valor_fcp), 0) fcp
         FROM dbfatura f WHERE ${FAT_VENDA} AND f.data >= $1 AND f.data < $2`,
      [ini, fim],
    ),
    pool.query(
      `SELECT to_char(date_trunc('month', f.data), 'YYYY-MM-DD') mes,
              COALESCE(SUM(f.totalnf) FILTER (WHERE ${FAT_VENDA}), 0) valor,
              COUNT(*) FILTER (WHERE ${FAT_VENDA}) notas,
              COALESCE(SUM(f.totalnf) FILTER (WHERE f.tipodoc = 'V' AND f.tipodest = 'C' AND f.cancel = 'S'), 0) cancelado
         FROM dbfatura f WHERE f.data >= $1 AND f.data < $2 GROUP BY 1`,
      [ini12, addDias(hoje, 1)],
    ),
    pool.query(
      `SELECT COALESCE(SUM(f.totalnf), 0) valor, COUNT(*) notas FROM dbfatura f WHERE ${FAT_VENDA} AND f.data = $1`,
      [hoje],
    ),
  ]);
  const t = atual.rows[0];
  const a = ant?.rows[0];
  const meses: string[] = [];
  for (let m = ini12; m <= hoje; m = addMeses(m, 1)) meses.push(m);
  const imp = impostos.rows[0];
  return {
    periodo: {
      valor: n(t.valor),
      notas: n(t.notas),
      clientes: n(t.clientes),
      ticket: n(t.notas) ? n(t.valor) / n(t.notas) : 0,
      canceladas: { valor: n(t.canc_valor), notas: n(t.canc_notas) },
      outrasSaidas: n(t.outras),
    },
    anterior: a
      ? {
          valor: n(a.valor),
          notas: n(a.notas),
          ticket: n(a.notas) ? n(a.valor) / n(a.notas) : 0,
        }
      : null,
    hoje: { valor: n(hojeQ.rows[0].valor), notas: n(hojeQ.rows[0].notas) },
    porTipo: porTipo.rows.map((x) => ({
      tipo: x.tipo,
      valor: n(x.valor),
      notas: n(x.notas),
    })),
    impostos: {
      icms: n(imp.icms),
      st: n(imp.st),
      ipi: n(imp.ipi),
      pis: n(imp.pis),
      cofins: n(imp.cofins),
      fcp: n(imp.fcp),
    },
    serie: meses.map((m) => {
      const r = serie.rows.find((x) => x.mes === m);
      return {
        mes: m,
        valor: n(r?.valor),
        notas: n(r?.notas),
        cancelado: n(r?.cancelado),
      };
    }),
  };
}

// ───────────────────────────── Consolidado (gerência) ─────────────────────────────

/**
 * Fluxo de caixa projetado por vencimento, 13 semanas a partir de hoje (padrão de tesouraria):
 * entradas = títulos a receber em aberto, saídas = títulos a pagar em aberto. Sem saldo bancário
 * no sistema (dbconta não guarda saldo), o acumulado é a geração de caixa do período, não o saldo.
 * Os vencidos ficam à parte: não entram na projeção porque não se sabe quando serão pagos.
 * Realizado: recebido × pago × faturado, mês a mês, nos últimos 12 meses.
 */
export async function consolidado(ctx: CtxFin) {
  const { pool, central, hoje } = ctx;
  const fimProj = addDias(hoje, 7 * 13);
  const ini12 = addMeses(inicioMes(hoje), -11);
  const amanha = addDias(hoje, 1);
  const [entradas, saidas, recMes, pagMes] = await Promise.all([
    pool.query(
      `SELECT (r.dt_venc - $1::date) / 7 semana, SUM(${SALDO_RECEBER}) valor
         FROM dbreceb r WHERE ${RECEBER_ABERTO} AND r.dt_venc >= $1 AND r.dt_venc < $2 GROUP BY 1`,
      [hoje, fimProj],
    ),
    central.query(
      `SELECT (p.dt_venc::date - $1::date) / 7 semana, SUM(${SALDO_PAGAR}) valor
         FROM db_manaus.dbpgto p WHERE ${PAGAR_ABERTO} AND p.dt_venc >= $1 AND p.dt_venc < $2 GROUP BY 1`,
      [hoje, fimProj],
    ),
    pool.query(
      `SELECT to_char(date_trunc('month', b.dt_pgto), 'YYYY-MM-DD') mes, SUM(b.valor) valor
         FROM dbfreceb b WHERE b.dt_pgto >= $1 AND b.dt_pgto < $2 GROUP BY 1`,
      [ini12, amanha],
    ),
    central.query(
      `SELECT to_char(date_trunc('month', f.dt_pgto), 'YYYY-MM-DD') mes, SUM(f.valor_pgto) valor
         FROM ${PAGOS} f WHERE NOT f.transf GROUP BY 1`,
      [ini12, amanha],
    ),
  ]);
  let acumulado = 0;
  const projecao = Array.from({ length: 13 }, (_, i) => {
    const ent = n(entradas.rows.find((x) => n(x.semana) === i)?.valor);
    const sai = n(saidas.rows.find((x) => n(x.semana) === i)?.valor);
    acumulado += ent - sai;
    return {
      semana: i + 1,
      ini: addDias(hoje, 7 * i),
      fim: addDias(hoje, 7 * i + 6),
      entradas: ent,
      saidas: sai,
      saldo: ent - sai,
      acumulado,
    };
  });
  const meses: string[] = [];
  for (let m = ini12; m <= hoje; m = addMeses(m, 1)) meses.push(m);
  const realizado = meses.map((m) => {
    const recebido = n(recMes.rows.find((x) => x.mes === m)?.valor);
    const pago = n(pagMes.rows.find((x) => x.mes === m)?.valor);
    return { mes: m, recebido, pago, saldo: recebido - pago };
  });
  return { projecao, realizado };
}
