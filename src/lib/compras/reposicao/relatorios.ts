/**
 * Arquivos da Reposição de Estoque no formato do e-mail do SAV ("[SAV] Produtos Faltando e Sobrando"):
 *  - Produtos_Faltando.zip / Produtos_Sobrando.zip: uma planilha por Grupo Produto, aba DADOS, colunas
 *    Grupo Produto · Marca · Produto · Referência · Cód. Único · Não Conformidade · Impacto Financeiro,
 *    do maior impacto para o menor;
 *  - Comprar_em_Breve.xlsx / Reposicao_Iminente.xlsx: o que o SAV não manda (uma planilha só);
 *  - Perda_Prevista.pdf: demanda, vendas e perdas por falta de estoque dos próximos 30 dias por grupo.
 *
 * Textos conferidos com o e-mail de 20/12/2026 (ex.: "super-estocado em 783%" = (posição − necessidade)
 * ÷ necessidade). "Cód. Único" do SAV ainda não se sabe como é formado: aqui vai o código do produto.
 */
import type { Pool } from 'pg';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import autoTableImport from 'jspdf-autotable';
import { FILIAL_POSICAO, mensagem } from './tela';
import { hojeManaus, periodoDaFrequencia, planilhaDiscrepancia, relatorioDiscrepancia } from './discrepancia';

export type TipoArquivo = 'faltando' | 'sobrando' | 'breve' | 'iminente' | 'perda' | 'discrepancia';
export const TIPOS_ARQUIVO: TipoArquivo[] = ['faltando', 'sobrando', 'breve', 'iminente', 'perda', 'discrepancia'];

export const ROTULO_ARQUIVO: Record<TipoArquivo, string> = {
  faltando: 'Produtos faltando (zip, uma planilha por grupo)',
  sobrando: 'Produtos sobrando (zip, uma planilha por grupo)',
  breve: 'Comprar em breve (planilha)',
  iminente: 'Reposição iminente (planilha)',
  perda: 'Perda prevista nos próximos 30 dias (PDF)',
  discrepancia: 'Discrepância: comprou a mais, a menos ou não comprou no período (planilha)',
};

// default do CommonJS: no Next vem direto, no tsx vem em .default
const autoTable: typeof autoTableImport = ((autoTableImport as any).default ?? autoTableImport) as any;

const SITUACAO: Record<Exclude<TipoArquivo, 'perda' | 'discrepancia'>, string> = {
  faltando: 'Produto faltando',
  sobrando: 'Produto sobrando',
  breve: 'Comprar em breve',
  iminente: 'Reposição iminente',
};

/** Recorte: quem pede os arquivos pela tela vê só os grupos do seu comprador; o e-mail vai com tudo. */
export type Recorte = {
  filial?: string;
  comprador?: string | null;
  situacao?: string | null;
  /** período da discrepância (padrão: 7 dias até ontem) */
  periodo?: { de: string; ate: string };
};

const int = (n: unknown) => Math.round(Number(n || 0)).toLocaleString('pt-BR');

/** Percentual do SAV: inteiro com milhar; acima de 100.000% (ou sem necessidade) vira "mais de 100.000%". */
export function percentualSav(diferenca: number, base: number) {
  if (!(base > 0)) return 'mais de 100.000%';
  const p = Math.round((diferenca * 100) / base);
  return p > 100000 ? 'mais de 100.000%' : `${p.toLocaleString('pt-BR')}%`;
}

type LinhaPosicao = {
  codprod: string; ref: string; descr: string; marca: string | null; grupo: string | null; situacao: string;
  estoque: number; pendente: number; posicao: number; necessidade: number; compra: number; impacto: number;
  espera: number; prazo: number; consumo_ciclo: number; preco: number;
};

/** Não Conformidade e Impacto Financeiro como o SAV escreve. */
export function textoSav(r: LinhaPosicao): { naoConformidade: string; impacto: string } {
  const E = Number(r.estoque), P = Number(r.pendente), H = Number(r.posicao), N = Number(r.necessidade);
  const Q = Number(r.compra), imp = Number(r.impacto);
  if (r.situacao === 'Produto faltando') {
    const nc = E <= 0
      ? `Estoque zerado mesmo havendo demanda. Solicitar mais ${int(Q)} unidades`
      : `Produto sub-estocado em ${percentualSav(N - H, N)}. Solicitar mais ${int(Q)} unidades`;
    return { naoConformidade: nc, impacto: `Empresa deixará de vender R$ ${int(imp)}` };
  }
  if (r.situacao === 'Produto sobrando') {
    const sobra = H - N;
    const pct = percentualSav(sobra, N);
    const nc = P > 0
      ? `Há um pedido pendente de ${int(P)} unidade(s). Produto ficará super-estocado em ${pct}. Desfazer-se de ${int(sobra)} unidades ` +
        `(cancelar o pedido de ${int(Math.min(P, sobra))} unidade(s) e fazer ações promocionais no restante)`
      : `Produto super-estocado em ${pct}. Fazer ações promocionais para vender ${int(sobra)} unidades e, com isso, recuperar o R$ parado sem necessidade`;
    return { naoConformidade: nc, impacto: `R$ ${int(imp)} parado desnecessariamente` };
  }
  // Comprar em breve / Reposição iminente: o SAV não manda; usa a mensagem da tela.
  return { naoConformidade: mensagem(r), impacto: `R$ ${int(Number(r.compra) * Number(r.preco || 0))} a comprar` };
}

async function linhas(pool: Pool, situacao: string, rc: Recorte): Promise<LinhaPosicao[]> {
  const args: unknown[] = [rc.filial || FILIAL_POSICAO, situacao];
  let extra = '';
  if (rc.comprador) {
    args.push(rc.comprador);
    extra = ` AND g.codcomprador = $3`;
  }
  // iminente/breve só com compra a fazer (os ~300 mil produtos parados não entram)
  if (situacao === 'Comprar em breve' || situacao === 'Reposição iminente') extra += ' AND rp.compra > 0';
  const r = await pool.query(
    `SELECT trim(rp.codprod) codprod, trim(p.ref) ref, trim(p.descr) descr, trim(ma.descr) marca,
            COALESCE(trim(g.descr), '(SEM GRUPO)') grupo, rp.situacao, rp.estoque, rp.pendente, rp.posicao, rp.necessidade,
            rp.compra, rp.impacto::float8 impacto, rp.espera, rp.prazo, rp.consumo_ciclo, rp.preco::float8 preco
       FROM db_manaus.cmp_reposicao_posicao rp
       JOIN db_manaus.dbprod p ON p.codprod = rp.codprod
       LEFT JOIN db_manaus.dbgpprod g ON g.codgpp = rp.codgpp
       LEFT JOIN db_manaus.dbmarcas ma ON ma.codmarca = rp.codmarca
      WHERE rp.filial = $1 AND rp.situacao = $2${extra}
      ORDER BY 5, rp.impacto DESC, rp.codprod`,
    args,
  );
  return r.rows;
}

const CABECALHO = ['Grupo Produto', 'Marca', 'Produto', 'Referência', 'Cód. Único', 'Não Conformidade', 'Impacto Financeiro'];

async function planilha(rows: LinhaPosicao[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('DADOS');
  ws.columns = [
    { width: 28 }, { width: 18 }, { width: 60 }, { width: 18 }, { width: 12 }, { width: 90 }, { width: 36 },
  ];
  const h = ws.addRow(CABECALHO);
  h.font = { bold: true, name: 'Arial', size: 10 };
  h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCE6F1' } };
  for (const r of rows) {
    const t = textoSav(r);
    ws.addRow([r.grupo, r.marca ?? '', r.descr ?? '', r.ref ?? '', r.codprod, t.naoConformidade, t.impacto]).font = { name: 'Arial', size: 10 };
  }
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: 'A1', to: 'G1' };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Nome de arquivo seguro a partir do nome do grupo (o SAV usa o nome do grupo). */
export function nomeArquivo(s: string) {
  const n = String(s || 'SEM GRUPO').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
  return n.slice(0, 80) || 'SEM GRUPO';
}

async function zipPorGrupo(rows: LinhaPosicao[]): Promise<Buffer> {
  const porGrupo = new Map<string, LinhaPosicao[]>();
  for (const r of rows) {
    const g = r.grupo || '(SEM GRUPO)';
    if (!porGrupo.has(g)) porGrupo.set(g, []);
    porGrupo.get(g)!.push(r);
  }
  const zip = new JSZip();
  const usados = new Set<string>();
  for (const [g, rs] of porGrupo) {
    let nome = nomeArquivo(g);
    for (let i = 2; usados.has(nome.toUpperCase()); i++) nome = `${nomeArquivo(g)} (${i})`;
    usados.add(nome.toUpperCase());
    zip.file(`${nome}.xlsx`, await planilha(rs));
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

// ───────────────────────────────────────────── perda prevista

export type PerdaGrupo = { codgpp: string | null; grupo: string; demanda: number; vendas: number; perdas: number; itens_falta: number };

/**
 * Perda por grupo nos próximos 30 dias. Regra do SAV (PDF do e-mail): (demanda 30d − estoque) × preço,
 * sem contar o que chega. comChegada (tela): desconta também o que chega em até 30 dias, como a
 * coluna "Perda até a chegada" — evita perda num item com pedido grande chegando dentro do mês.
 */
export async function perdaPrevista(pool: Pool, rc: Recorte, comChegada = false): Promise<PerdaGrupo[]> {
  const perdaItem = comChegada
    ? 'GREATEST(0, COALESCE(rp.d30, 0) - GREATEST(rp.estoque, 0) - rp.chegando30) * rp.preco'
    : 'rp.perdas_valor';
  const args: unknown[] = [rc.filial || FILIAL_POSICAO];
  let extra = '';
  if (rc.comprador) {
    args.push(rc.comprador);
    extra += ` AND g.codcomprador = $${args.length}`;
  }
  if (rc.situacao) {
    args.push(rc.situacao);
    extra += ` AND rp.situacao = $${args.length}`;
  }
  const r = await pool.query(
    `SELECT rp.codgpp, COALESCE(trim(g.descr), '(SEM GRUPO)') grupo,
            sum(rp.consumo_valor)::numeric(16,2)::float8 demanda, sum(rp.vendas_valor)::numeric(16,2)::float8 vendas,
            sum(${perdaItem})::numeric(16,2)::float8 perdas, count(*) FILTER (WHERE ${perdaItem} > 0)::int itens_falta
       FROM db_manaus.cmp_reposicao_posicao rp
       LEFT JOIN db_manaus.dbgpprod g ON g.codgpp = rp.codgpp
      WHERE rp.filial = $1${extra}
      GROUP BY 1, 2
     HAVING sum(rp.consumo_valor) > 0 OR sum(${perdaItem}) > 0
      ORDER BY 5 DESC, 3 DESC`,
    args,
  );
  return r.rows;
}

/** Instante da posição já formatado no banco (timestamp sem fuso = hora de Manaus). */
async function instanteCalculo(pool: Pool, filial: string): Promise<string | null> {
  const r = await pool.query(
    `SELECT to_char(max(instante), 'DD/MM/YYYY HH24:MI') i FROM db_manaus.cmp_reposicao_posicao WHERE filial = $1`,
    [filial],
  );
  return r.rows[0]?.i ?? null;
}

export async function pdfPerdaPrevista(pool: Pool, rc: Recorte): Promise<Buffer> {
  const filial = rc.filial || FILIAL_POSICAO;
  const [grupos, inst] = await Promise.all([perdaPrevista(pool, rc), instanteCalculo(pool, filial)]);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  doc.setFontSize(13);
  doc.text('Perda prevista nos próximos 30 dias', 105, 14, { align: 'center' });
  doc.setFontSize(8.5);
  doc.text(`Cálculo de ${inst ?? '—'}   ·   Empresa: Melo Distribuidora de Peças   ·   Filial: ${filial}`, 105, 20, { align: 'center' });
  const tot = grupos.reduce((a, g) => ({ d: a.d + g.demanda, v: a.v + g.vendas, p: a.p + g.perdas }), { d: 0, v: 0, p: 0 });
  autoTable(doc, {
    startY: 25,
    head: [['Grupo Produto', 'Demanda próx. 30d (R$)', 'Vendas próx. 30d (R$)', 'Perdas por falta de estoque próx. 30d (R$)']],
    body: grupos.map((g) => [g.grupo, int(g.demanda), int(g.vendas), int(g.perdas)]),
    foot: [['TOTAL', int(tot.d), int(tot.v), int(tot.p)]],
    styles: { fontSize: 7.5, cellPadding: 1.2 },
    headStyles: { fillColor: [29, 78, 137], fontSize: 7.5 },
    footStyles: { fillColor: [220, 230, 241], textColor: 20, fontStyle: 'bold' },
    columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' } },
    didDrawPage: () => {
      const n = doc.getNumberOfPages();
      doc.setFontSize(7);
      doc.text(`${n}`, 200, 290, { align: 'right' });
    },
  });
  return Buffer.from(doc.output('arraybuffer'));
}

// ───────────────────────────────────────────── geração

export type Arquivo = { nome: string; tipo: TipoArquivo; contentType: string; conteudo: Buffer; linhas: number };

export async function gerarArquivo(pool: Pool, tipo: TipoArquivo, rc: Recorte): Promise<Arquivo> {
  if (tipo === 'perda') {
    const conteudo = await pdfPerdaPrevista(pool, rc);
    return { nome: 'Perda_Prevista.pdf', tipo, contentType: 'application/pdf', conteudo, linhas: 0 };
  }
  if (tipo === 'discrepancia') {
    const per = rc.periodo ?? periodoDaFrequencia('SEMANAL', hojeManaus());
    const rel = await relatorioDiscrepancia(pool, { filial: rc.filial, de: per.de, ate: per.ate, comprador: rc.comprador });
    const conteudo = await planilhaDiscrepancia(rel);
    const linhas = rel.linhas.filter((l) => !['DENTRO', 'AGUARDANDO'].includes(l.caso)).length;
    return {
      nome: `Discrepancia_${per.de}_a_${per.ate}.xlsx`,
      tipo, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', conteudo, linhas,
    };
  }
  const rows = await linhas(pool, SITUACAO[tipo], rc);
  if (tipo === 'faltando' || tipo === 'sobrando') {
    const conteudo = await zipPorGrupo(rows);
    return {
      nome: tipo === 'faltando' ? 'Produtos_Faltando.zip' : 'Produtos_Sobrando.zip',
      tipo, contentType: 'application/zip', conteudo, linhas: rows.length,
    };
  }
  const conteudo = await planilha(rows);
  return {
    nome: tipo === 'breve' ? 'Comprar_em_Breve.xlsx' : 'Reposicao_Iminente.xlsx',
    tipo, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', conteudo, linhas: rows.length,
  };
}
