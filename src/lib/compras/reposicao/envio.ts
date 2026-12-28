/**
 * Envio da Reposição de Estoque por e-mail (migration 148) — o "[SAV] Produtos Faltando e Sobrando" no web.
 *
 * Funcionamento:
 *  1. Um relógio chama /api/compras/reposicao/agenda/executar a cada 15 minutos (Vercel Cron ou cron do
 *     servidor, com o segredo CRON_SECRET).
 *  2. Para cada agenda ligada, cada dia/horário que já passou (até 6 h de atraso) e ainda não foi enviado
 *     vira um envio (único por agenda + horário, então não duplica).
 *  3. Se a agenda pede, a filial é recalculada antes, em partes, dentro do tempo de cada chamada; o que não
 *     couber continua na chamada seguinte (andamento em cmp_reposicao_envio.progresso).
 *  4. Gera os arquivos (relatorios.ts), guarda no histórico e manda o e-mail.
 *     Sem REPOSICAO_EMAIL_ENVIO=S no ambiente o envio agendado fica SIMULADO: arquivos gerados e guardados,
 *     nenhum e-mail sai. O teste da tela manda só para o endereço digitado por quem testa.
 */
import type { Pool } from 'pg';
import { enviarEmail } from '@/lib/emailService';
import { gerarArquivo, perdaPrevista, ROTULO_ARQUIVO, TIPOS_ARQUIVO, type Arquivo, type TipoArquivo } from './relatorios';
import { calcularParte, cancelarCalculoEmPartes, concluirCalculoEmPartes, iniciarCalculoEmPartes } from './posicao';
import { FILIAL_POSICAO } from './tela';
import { FREQUENCIAS, hojeManaus, periodoDaFrequencia, relatorioDiscrepancia, type Frequencia } from './discrepancia';

export const envioLigado = () => String(process.env.REPOSICAO_EMAIL_ENVIO || '').trim().toUpperCase() === 'S';

export class ErroEnvio extends Error {}

export type Agenda = {
  id: number;
  filial: string;
  nome: string;
  ativo: boolean;
  dias: number[];
  horarios: string[];
  destinatarios: string[];
  copia: string[];
  arquivos: TipoArquivo[];
  recalcular: boolean;
  /** SEMANAL = nos dias da semana escolhidos; QUINZENAL = dias 1 e 16; MENSAL = dia 1 */
  frequencia: Frequencia;
  assunto: string | null;
  criado_em: string;
  alterado_em: string | null;
  alterado_por: string | null;
};

const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const DIA_MS = 86400000;
const TOLERANCIA_MS = 6 * 3600000;
const MANAUS_MS = 4 * 3600000; // UTC−4, sem horário de verão

function listaEmails(v: unknown, campo: string): string[] {
  const itens = (Array.isArray(v) ? v : String(v ?? '').split(/[\s,;]+/))
    .map((x) => String(x).trim().toLowerCase())
    .filter(Boolean);
  const unicos = [...new Set(itens)];
  const ruins = unicos.filter((x) => !EMAIL.test(x));
  if (ruins.length) throw new ErroEnvio(`E-mail inválido em ${campo}: ${ruins.slice(0, 3).join(', ')}`);
  if (unicos.length > 50) throw new ErroEnvio(`No máximo 50 endereços em ${campo}.`);
  return unicos;
}

/** Confere e normaliza o que vem da tela. */
export function validarAgenda(b: any) {
  const nome = String(b?.nome ?? '').trim().slice(0, 80);
  if (!nome) throw new ErroEnvio('Dê um nome ao agendamento.');
  const frequencia = (FREQUENCIAS as string[]).includes(String(b?.frequencia)) ? (String(b.frequencia) as Frequencia) : 'SEMANAL';
  let dias = [...new Set<number>((Array.isArray(b?.dias) ? b.dias : []).map((x: any) => Number(x)))]
    .filter((x) => Number.isInteger(x) && x >= 0 && x <= 6)
    .sort() as number[];
  if (frequencia === 'SEMANAL' && !dias.length) throw new ErroEnvio('Escolha ao menos um dia da semana.');
  if (!dias.length) dias = [0]; // quinzenal/mensal não usam os dias da semana
  const horarios = [...new Set<string>((Array.isArray(b?.horarios) ? b.horarios : []).map((x: any) => String(x).trim()))]
    .filter((x) => HORA.test(x))
    .sort() as string[];
  if (!horarios.length) throw new ErroEnvio('Informe ao menos um horário no formato HH:MM.');
  if (horarios.length > 6) throw new ErroEnvio('No máximo 6 horários por agendamento.');
  const arquivos = [...new Set<string>((Array.isArray(b?.arquivos) ? b.arquivos : []).map((x: any) => String(x)))]
    .filter((x): x is TipoArquivo => (TIPOS_ARQUIVO as string[]).includes(x));
  if (!arquivos.length) throw new ErroEnvio('Escolha ao menos um arquivo para enviar.');
  const destinatarios = listaEmails(b?.destinatarios, 'Para');
  const copia = listaEmails(b?.copia, 'Cópia');
  const ativo = b?.ativo === true;
  if (ativo && !destinatarios.length) throw new ErroEnvio('Informe ao menos um destinatário para ligar o envio.');
  const filial = String(b?.filial || FILIAL_POSICAO).trim().toUpperCase();
  if (filial !== FILIAL_POSICAO) throw new ErroEnvio(`Por enquanto a reposição é calculada só para ${FILIAL_POSICAO}.`);
  const assunto = String(b?.assunto ?? '').trim().slice(0, 200) || null;
  return { nome, dias, horarios, arquivos, destinatarios, copia, ativo, filial, assunto, frequencia, recalcular: b?.recalcular !== false };
}

const CAMPOS_AGENDA = `id, filial, nome, ativo, dias, horarios, destinatarios, copia, arquivos, recalcular, assunto, frequencia,
  to_char(criado_em AT TIME ZONE 'America/Manaus', 'DD/MM/YYYY HH24:MI') criado_em,
  to_char(alterado_em AT TIME ZONE 'America/Manaus', 'DD/MM/YYYY HH24:MI') alterado_em, alterado_por`;

export async function listarAgendas(pool: Pool): Promise<Agenda[]> {
  const r = await pool.query(`SELECT ${CAMPOS_AGENDA} FROM db_manaus.cmp_reposicao_agenda ORDER BY filial, nome, id`);
  return r.rows;
}

export async function salvarAgenda(pool: Pool, login: string, b: any): Promise<Agenda> {
  const v = validarAgenda(b);
  const id = Number(b?.id) || 0;
  const vals = [v.filial, v.nome, v.ativo, v.dias, v.horarios, v.destinatarios, v.copia, v.arquivos, v.recalcular, v.assunto, login, v.frequencia];
  const r = id
    ? await pool.query(
        `UPDATE db_manaus.cmp_reposicao_agenda
            SET filial = $1, nome = $2, ativo = $3, dias = $4, horarios = $5, destinatarios = $6, copia = $7,
                arquivos = $8, recalcular = $9, assunto = $10, alterado_por = $11, alterado_em = now(), frequencia = $12
          WHERE id = $13 RETURNING ${CAMPOS_AGENDA}`,
        [...vals, id],
      )
    : await pool.query(
        `INSERT INTO db_manaus.cmp_reposicao_agenda
           (filial, nome, ativo, dias, horarios, destinatarios, copia, arquivos, recalcular, assunto, criado_por, frequencia)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING ${CAMPOS_AGENDA}`,
        vals,
      );
  if (!r.rows[0]) throw new ErroEnvio('Agendamento não encontrado.');
  return r.rows[0];
}

export async function excluirAgenda(pool: Pool, id: number) {
  const r = await pool.query(`DELETE FROM db_manaus.cmp_reposicao_agenda WHERE id = $1`, [id]);
  if (!r.rowCount) throw new ErroEnvio('Agendamento não encontrado.');
}

export async function historico(pool: Pool, limite = 30) {
  const r = await pool.query(
    `SELECT e.id, e.agenda_id, a.nome agenda, e.filial, e.tipo, e.status, e.destinatarios, e.copia, e.assunto, e.mensagem,
            e.usuario, to_char(e.previsto_para, 'DD/MM/YYYY HH24:MI') previsto_para,
            to_char(e.instante_calculo, 'DD/MM/YYYY HH24:MI') instante_calculo,
            to_char(e.criado_em AT TIME ZONE 'America/Manaus', 'DD/MM/YYYY HH24:MI') criado_em,
            to_char(e.finalizado_em AT TIME ZONE 'America/Manaus', 'DD/MM/YYYY HH24:MI') finalizado_em,
            COALESCE((SELECT json_agg(json_build_object('id', f.id, 'tipo', f.tipo, 'nome', f.nome, 'linhas', f.linhas,
                                                        'tamanho', f.tamanho) ORDER BY f.id)
                        FROM db_manaus.cmp_reposicao_envio_arquivo f WHERE f.envio_id = e.id), '[]') arquivos_gerados
       FROM db_manaus.cmp_reposicao_envio e
       LEFT JOIN db_manaus.cmp_reposicao_agenda a ON a.id = e.agenda_id
      ORDER BY e.id DESC LIMIT $1`,
    [Math.min(Math.max(limite, 1), 200)],
  );
  return r.rows;
}

export async function arquivoDoEnvio(pool: Pool, id: number) {
  const r = await pool.query(
    `SELECT nome, content_type, conteudo FROM db_manaus.cmp_reposicao_envio_arquivo WHERE id = $1`,
    [id],
  );
  return r.rows[0] as { nome: string; content_type: string; conteudo: Buffer } | undefined;
}

// ───────────────────────────────────────────── geração e envio

async function resumoPosicao(pool: Pool, filial: string) {
  const r = await pool.query(
    `SELECT situacao, count(*)::int itens, round(sum(impacto))::float8 valor
       FROM db_manaus.cmp_reposicao_posicao
      WHERE filial = $1 AND (situacao IN ('Produto faltando', 'Produto sobrando') OR compra > 0)
      GROUP BY 1`,
    [filial],
  );
  const inst = await pool.query(
    `SELECT to_char(max(instante), 'YYYY-MM-DD HH24:MI:SS') i, to_char(max(instante), 'DD/MM/YYYY HH24:MI') f
       FROM db_manaus.cmp_reposicao_posicao WHERE filial = $1`,
    [filial],
  );
  return { situacoes: r.rows as { situacao: string; itens: number; valor: number }[], instante: inst.rows[0]?.i ?? null, instanteFmt: inst.rows[0]?.f ?? null };
}

const moeda = (n: number) => `R$ ${Math.round(n || 0).toLocaleString('pt-BR')}`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

type ResumoDisc = { de: string; ate: string; a_mais: number; a_menos: number; nao_comprou: number; valor: number } | null;
const br = (d: string) => d.split('-').reverse().join('/');

function corpoEmail(
  filial: string,
  resumo: Awaited<ReturnType<typeof resumoPosicao>>,
  perdaTotal: number,
  arqs: Arquivo[],
  disc: ResumoDisc = null,
) {
  const discHtml = disc
    ? `<p><b>Discrepância de ${br(disc.de)} a ${br(disc.ate)}:</b> ${disc.a_mais} comprado(s) a mais, ${disc.a_menos} a menos e ` +
      `${disc.nao_comprou} não comprado(s), somando ${moeda(disc.valor)} de diferença pelo custo.</p>`
    : '';
  const discTxt = disc
    ? `\n\nDiscrepância de ${br(disc.de)} a ${br(disc.ate)}: ${disc.a_mais} a mais, ${disc.a_menos} a menos, ${disc.nao_comprou} não comprados (${moeda(disc.valor)}).`
    : '';
  const ordem = ['Produto faltando', 'Reposição iminente', 'Comprar em breve', 'Produto sobrando'];
  const linhas = ordem
    .map((s) => resumo.situacoes.find((x) => x.situacao === s))
    .filter(Boolean)
    .map((x) => `<tr><td style="padding:2px 12px 2px 0">${esc(x!.situacao)}</td><td align="right" style="padding:2px 12px">${x!.itens.toLocaleString('pt-BR')}</td><td align="right">${moeda(x!.valor)}</td></tr>`)
    .join('');
  const html =
    `<div style="font-family:Arial,sans-serif;font-size:13px">` +
    `<p><b>Reposição de Estoque — ${esc(filial)}</b><br>Cálculo de ${esc(resumo.instanteFmt || '—')}</p>` +
    `<table style="border-collapse:collapse;font-size:13px"><tr><th align="left">Situação</th><th align="right" style="padding:0 12px">Produtos</th><th align="right">Valor</th></tr>${linhas}</table>` +
    `<p>Perda prevista por falta de estoque nos próximos 30 dias: <b>${moeda(perdaTotal)}</b></p>` +
    discHtml +
    `<p><b>No anexo:</b><br>${arqs.map((a) => `${esc(a.nome)}${a.linhas ? ` (${a.linhas.toLocaleString('pt-BR')} produtos)` : ''}`).join('<br>')}</p>` +
    `<p style="color:#666">Os mesmos arquivos estão em Compras › Reposição de Estoque › Envio por e-mail.</p></div>`;
  const text =
    `Reposição de Estoque — ${filial}\nCálculo de ${resumo.instanteFmt || '—'}\n\n` +
    resumo.situacoes.map((x) => `${x.situacao}: ${x.itens} produtos, ${moeda(x.valor)}`).join('\n') +
    `\n\nPerda prevista nos próximos 30 dias: ${moeda(perdaTotal)}` +
    discTxt +
    `\n\nNo anexo: ${arqs.map((a) => a.nome).join(', ')}`;
  return { html, text };
}

/** Gera os arquivos, guarda no histórico e manda (ou simula). Devolve o status final. */
async function gerarEEnviar(
  pool: Pool,
  envioId: number,
  filial: string,
  arquivos: TipoArquivo[],
  para: string[],
  copia: string[],
  assunto: string,
  mandar: boolean,
  frequencia: Frequencia = 'SEMANAL',
) {
  const periodo = periodoDaFrequencia(frequencia, hojeManaus());
  const geradas: Arquivo[] = [];
  for (const t of TIPOS_ARQUIVO) if (arquivos.includes(t)) geradas.push(await gerarArquivo(pool, t, { filial, periodo }));
  for (const a of geradas) {
    await pool.query(
      `INSERT INTO db_manaus.cmp_reposicao_envio_arquivo (envio_id, tipo, nome, content_type, linhas, tamanho, conteudo)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [envioId, a.tipo, a.nome, a.contentType, a.linhas, a.conteudo.length, a.conteudo],
    );
  }
  const [resumo, perda] = await Promise.all([resumoPosicao(pool, filial), perdaPrevista(pool, { filial })]);
  const perdaTotal = perda.reduce((s, g) => s + Number(g.perdas || 0), 0);
  let disc: ResumoDisc = null;
  if (arquivos.includes('discrepancia')) {
    const rel = await relatorioDiscrepancia(pool, { filial, de: periodo.de, ate: periodo.ate });
    const r = rel.resumo;
    disc = {
      de: periodo.de, ate: periodo.ate, a_mais: r.A_MAIS.itens, a_menos: r.A_MENOS.itens, nao_comprou: r.NAO_COMPROU.itens,
      valor: r.A_MAIS.valor + r.A_MENOS.valor + r.NAO_COMPROU.valor,
    };
  }
  await pool.query(`UPDATE db_manaus.cmp_reposicao_envio SET instante_calculo = $2 WHERE id = $1`, [envioId, resumo.instante]);
  if (!mandar) return { status: 'SIMULADO', mensagem: 'Envio desligado neste ambiente (REPOSICAO_EMAIL_ENVIO): arquivos gerados, e-mail não enviado.' };
  if (!para.length) return { status: 'ERRO', mensagem: 'Sem destinatários.' };
  const corpo = corpoEmail(filial, resumo, perdaTotal, geradas, disc);
  await enviarEmail({
    to: para,
    cc: copia,
    subject: assunto,
    text: corpo.text,
    html: corpo.html,
    attachments: geradas.map((a) => ({ filename: a.nome, content: a.conteudo, contentType: a.contentType })),
  });
  return { status: 'ENVIADO', mensagem: null as string | null };
}

const assuntoPadrao = (filial: string) => `[Reposição] Produtos Faltando e Sobrando (${filial})`;

async function finalizar(pool: Pool, id: number, status: string, mensagem: string | null) {
  await pool.query(
    `UPDATE db_manaus.cmp_reposicao_envio
        SET status = $2, mensagem = left(concat_ws(' | ', mensagem, $3::text), 2000), finalizado_em = now()
      WHERE id = $1`,
    [id, status, mensagem],
  );
}

/** Teste pela tela: sem recalcular, só para o endereço que quem testa digitou. */
export async function enviarTeste(pool: Pool, agendaId: number, email: string, usuario: string) {
  const para = listaEmails([email], 'Enviar teste para');
  if (para.length !== 1) throw new ErroEnvio('Informe um e-mail para o teste.');
  const a = (await pool.query(`SELECT * FROM db_manaus.cmp_reposicao_agenda WHERE id = $1`, [agendaId])).rows[0];
  if (!a) throw new ErroEnvio('Agendamento não encontrado. Salve antes de testar.');
  const assunto = `[TESTE] ${a.assunto || assuntoPadrao(a.filial)}`;
  const ins = await pool.query(
    `INSERT INTO db_manaus.cmp_reposicao_envio (agenda_id, filial, tipo, destinatarios, assunto, arquivos, usuario)
     VALUES ($1, $2, 'TESTE', $3, $4, $5, $6) RETURNING id`,
    [a.id, a.filial, para, assunto, a.arquivos, usuario],
  );
  const id = Number(ins.rows[0].id);
  try {
    const r = await gerarEEnviar(pool, id, a.filial, a.arquivos, para, [], assunto, true, a.frequencia);
    await finalizar(pool, id, r.status, r.mensagem);
    return { id, ...r };
  } catch (e: any) {
    await finalizar(pool, id, 'ERRO', String(e?.message || e).slice(0, 500));
    throw e;
  }
}

// ───────────────────────────────────────────── agendados

/** Horários devidos (Manaus, ingênuo) de uma agenda: passaram há até 6 h e depois de a agenda ser salva. */
export function horariosDevidos(
  a: Pick<Agenda, 'dias' | 'horarios'> & { frequencia?: Frequencia | null },
  agoraUtc: Date,
  salvaEmUtc: Date,
): Date[] {
  const agora = agoraUtc.getTime() - MANAUS_MS; // campos UTC = hora de Manaus
  const hoje = Math.floor(agora / DIA_MS) * DIA_MS;
  const out: Date[] = [];
  for (const base of [hoje - DIA_MS, hoje]) {
    const dt = new Date(base);
    const freq = a.frequencia || 'SEMANAL';
    if (freq === 'SEMANAL' && !a.dias.map(Number).includes(dt.getUTCDay())) continue;
    if (freq === 'QUINZENAL' && ![1, 16].includes(dt.getUTCDate())) continue;
    if (freq === 'MENSAL' && dt.getUTCDate() !== 1) continue;
    for (const h of a.horarios) {
      const [hh, mm] = h.split(':').map(Number);
      const slot = base + (hh * 60 + mm) * 60000;
      if (slot > agora || agora - slot > TOLERANCIA_MS) continue;
      if (slot + MANAUS_MS < salvaEmUtc.getTime()) continue; // não dispara horário anterior a ligar/alterar
      out.push(new Date(slot));
    }
  }
  return out;
}

const naive = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');

/** Uma passada do relógio. orcamentoMs = tempo que esta chamada pode usar. */
export async function executarAgendados(pool: Pool, orcamentoMs = 240000) {
  const ini = Date.now();
  const sobra = () => orcamentoMs - (Date.now() - ini);
  const log: string[] = [];

  await pool.query(`DELETE FROM db_manaus.cmp_reposicao_envio_arquivo WHERE criado_em < now() - interval '90 days'`);
  await pool.query(
    `UPDATE db_manaus.cmp_reposicao_envio SET status = 'ERRO', finalizado_em = now(),
            mensagem = left(concat_ws(' | ', mensagem, 'Não terminou em 6 horas'), 2000)
      WHERE status = 'GERANDO' AND criado_em < now() - interval '6 hours'`,
  );

  // 1) cria os envios devidos
  const agendas = await pool.query(
    `SELECT id, filial, dias, horarios, frequencia, destinatarios, copia, arquivos, assunto, COALESCE(alterado_em, criado_em) salva_em
       FROM db_manaus.cmp_reposicao_agenda WHERE ativo`,
  );
  for (const a of agendas.rows) {
    for (const slot of horariosDevidos(a, new Date(), new Date(a.salva_em))) {
      const r = await pool.query(
        `INSERT INTO db_manaus.cmp_reposicao_envio (agenda_id, filial, tipo, previsto_para, destinatarios, copia, assunto, arquivos, usuario)
         VALUES ($1, $2, 'AGENDADO', $3, $4, $5, $6, $7, 'AGENDA')
         ON CONFLICT (agenda_id, previsto_para) WHERE tipo = 'AGENDADO' DO NOTHING RETURNING id`,
        [a.id, a.filial, naive(slot), a.destinatarios, a.copia, a.assunto || assuntoPadrao(a.filial), a.arquivos],
      );
      if (r.rows[0]) log.push(`envio ${r.rows[0].id} criado (agenda ${a.id}, ${naive(slot)})`);
    }
  }

  // 2) anda com os envios pendentes, do mais antigo para o mais novo
  const pend = await pool.query(
    `SELECT e.*, a.recalcular, a.frequencia FROM db_manaus.cmp_reposicao_envio e
       LEFT JOIN db_manaus.cmp_reposicao_agenda a ON a.id = e.agenda_id
      WHERE e.status = 'GERANDO' AND e.tipo = 'AGENDADO' ORDER BY e.id`,
  );
  for (const e of pend.rows) {
    if (sobra() < 60000) break;
    try {
      const pronto = await recalcularParaEnvio(pool, e, sobra);
      if (!pronto) {
        log.push(`envio ${e.id}: recálculo continua na próxima chamada`);
        break;
      }
      const r = await gerarEEnviar(pool, e.id, e.filial, e.arquivos, e.destinatarios, e.copia, e.assunto, envioLigado(), e.frequencia || 'SEMANAL');
      await finalizar(pool, e.id, r.status, r.mensagem);
      log.push(`envio ${e.id}: ${r.status}`);
    } catch (x: any) {
      await finalizar(pool, e.id, 'ERRO', String(x?.message || x).slice(0, 500));
      log.push(`envio ${e.id}: ERRO ${x?.message || x}`);
    }
  }
  return { ligado: envioLigado(), log, duracao_ms: Date.now() - ini };
}

/** Recalcula a filial para o envio, em partes. true = pode gerar os arquivos. */
async function recalcularParaEnvio(pool: Pool, e: any, sobra: () => number): Promise<boolean> {
  if (e.recalcular === false) return true;
  let prog = e.progresso as { faixas: { de: string; ate: string }[]; proxima: number; concluido?: boolean } | null;
  if (prog?.concluido) return true;
  if (!e.execucao_id) {
    // já há cálculo terminado depois do horário previsto? então usa esse
    const recente = await pool.query(
      `SELECT 1 FROM db_manaus.cmp_reposicao_execucao
        WHERE filial = $1 AND codprod IS NULL AND status = 'OK'
          AND instante >= (SELECT previsto_para FROM db_manaus.cmp_reposicao_envio WHERE id = $2) LIMIT 1`,
      [e.filial, e.id],
    );
    if (recente.rows.length) {
      await pool.query(`UPDATE db_manaus.cmp_reposicao_envio SET progresso = '{"concluido":true}' WHERE id = $1`, [e.id]);
      return true;
    }
    try {
      const c = await iniciarCalculoEmPartes(pool, e.filial, 'AGENDA');
      prog = { faixas: c.faixas.map((f) => ({ de: f.de, ate: f.ate })), proxima: 0 };
      e.execucao_id = c.execucaoId;
      await pool.query(`UPDATE db_manaus.cmp_reposicao_envio SET execucao_id = $2, progresso = $3 WHERE id = $1`, [
        e.id, c.execucaoId, JSON.stringify(prog),
      ]);
    } catch (x: any) {
      if (/andamento/i.test(String(x?.message))) return false; // outro cálculo rodando: tenta depois
      throw x;
    }
  }
  if (!prog) return true;
  try {
    while (prog.proxima < prog.faixas.length) {
      if (sobra() < 45000) return false; // cada faixa leva ~15 s; o resto vai na próxima chamada
      const f = prog.faixas[prog.proxima];
      await calcularParte(pool, e.execucao_id, f.de, f.ate);
      prog.proxima++;
      await pool.query(`UPDATE db_manaus.cmp_reposicao_envio SET progresso = $2 WHERE id = $1`, [e.id, JSON.stringify(prog)]);
    }
    await concluirCalculoEmPartes(pool, e.execucao_id);
    prog.concluido = true;
    await pool.query(`UPDATE db_manaus.cmp_reposicao_envio SET progresso = $2 WHERE id = $1`, [e.id, JSON.stringify(prog)]);
    return true;
  } catch (x: any) {
    // cálculo falhou: descarta o lote e envia com a última posição calculada, avisando no histórico
    await cancelarCalculoEmPartes(pool, e.execucao_id, `Envio ${e.id}: ${x?.message || x}`).catch(() => undefined);
    await pool.query(
      `UPDATE db_manaus.cmp_reposicao_envio SET progresso = '{"concluido":true}',
              mensagem = left(concat_ws(' | ', mensagem, $2::text), 2000) WHERE id = $1`,
      [e.id, `Recálculo falhou (${String(x?.message || x).slice(0, 200)}); enviado com a última posição.`],
    );
    return true;
  }
}

export const ROTULOS = ROTULO_ARQUIVO;
