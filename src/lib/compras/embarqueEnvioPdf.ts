// Relatório de embarque em PDF (Delphi: TFrmXmlEmbarque.ExportPDF / CONS_RELATORIO_EMBARQUE):
// cabeçalho com origem, destino e transporte; por NF, os itens e o total; no fim, volumes e total geral.
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { dadosEnvio, linhasRelatorioEnvio, origemEmpresa } from './embarqueOrigem';

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };

const moeda = (v: any) => (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const data = (v: any) => {
  if (!v) return '';
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR', { timeZone: 'UTC' });
};

export async function gerarPdfEmbarque(client: Db, codemb: number, nro?: number): Promise<Buffer> {
  const emp = await origemEmpresa(client);
  const t = await dadosEnvio(client, codemb, nro);
  const dest = (await client.query(
    `SELECT c.nome, c.cpfcgc, c.uf, MIN(e.data) AS data FROM dbembarque e JOIN dbclien c ON c.codcli = e.codcli
      WHERE e.codemb = $1 GROUP BY c.nome, c.cpfcgc, c.uf`,
    [codemb],
  )).rows[0];
  const linhas = await linhasRelatorioEnvio(client, codemb);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  doc.setFontSize(13);
  doc.text(`EMBARQUE Nº ${String(codemb).padStart(9, '0')}`, 14, 14);
  doc.setFontSize(8);
  doc.text(`${emp.nomecontribuinte || ''} · ${emp.logradouro || ''} Nº ${emp.numero || ''} - ${emp.bairro || ''} ${emp.municipio || ''} - ${emp.uf || ''}`, 14, 19);
  doc.text(`Data: ${data(dest?.data)}`, 160, 14);
  doc.text(`Origem: ${emp.nomecontribuinte || ''} · ${emp.cgc} ${emp.uf || ''}`, 14, 25);
  doc.text(`Destino: ${dest?.nome || ''} · ${String(dest?.cpfcgc || '').replace(/\D/g, '')} ${dest?.uf || ''}`, 14, 29);
  doc.text(`Transportadora: ${t.cpfcgc || ''} - ${t.nome || ''}`, 14, 33);
  doc.text(
    `Saída: ${data(t.dtsaida)}   Viaja: ${data(t.dtviaja)}   Previsão: ${t.previsao || ''}   Lacre: ${t.lacre || ''}   Contêiner: ${t.conteiner || ''}`,
    14, 37,
  );

  const body: any[] = [];
  let nf: string | null = null;
  let itens = 0;
  let totalNf = 0;
  let volume = 0;
  let totalGeral = 0;
  let volumeGeral = 0;
  const fechar = () => {
    if (nf === null) return;
    body.push([{ content: `${itens} ITENS.`, colSpan: 2, styles: { fontStyle: 'bold' } }, `${volume} VOLUME(S)`, '', 'TOTAL NF:', moeda(totalNf)]);
  };
  for (const l of linhas) {
    if (l.nf !== nf) {
      fechar();
      nf = l.nf;
      itens = 0;
      totalNf = Number(l.total) || 0;
      volume = Number(l.volume) || 0;
      totalGeral += totalNf;
      volumeGeral += volume;
      body.push([{ content: `NF ${l.nf}   DATA: ${data(l.data)}`, colSpan: 6, styles: { fontStyle: 'bold', fillColor: [235, 235, 235] } }]);
    }
    body.push([l.referencia || '', String(l.descricao || '').substring(0, 30), l.marca || '', String(Number(l.qtde)), moeda(l.prunit), moeda(l.prunitnf)]);
    itens++;
  }
  fechar();
  body.push([{ content: `TOTAL(IS) DE VOLUME(S): ${volumeGeral}`, colSpan: 4, styles: { fontStyle: 'bold' } }, 'TOTAL GERAL:', moeda(totalGeral)]);

  autoTable(doc, {
    startY: 41,
    head: [['Referência', 'Descrição', 'Marca', 'Qtde', 'Pr. transf.', 'Pr. NF']],
    body,
    styles: { fontSize: 7, cellPadding: 1 },
    headStyles: { fillColor: [52, 122, 182] },
    columnStyles: { 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' } },
    didDrawPage: () => {
      const n = doc.getNumberOfPages();
      doc.setFontSize(7);
      doc.text(`Página ${n}`, 190, 290, { align: 'right' });
    },
  });
  return Buffer.from(doc.output('arraybuffer'));
}
