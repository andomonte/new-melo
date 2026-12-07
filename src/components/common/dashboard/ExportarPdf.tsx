// Exporta a tela de um dashboard para PDF (A4 deitado), do jeito que aparece na tela.
// Cada faixa do dashboard (filho direto da área) vira uma imagem; as faixas vão sendo colocadas nas
// páginas sem cortar no meio (só uma faixa maior que a página é fatiada). Listas com rolagem são
// abertas por inteiro durante a captura. Marque com data-sem-pdf o que não deve sair (botões, filtros).
import React, { useState } from 'react';
import { FileDown, Loader2 } from 'lucide-react';
import { DefaultButton } from '@/components/common/Buttons';
import { mostrarAlerta } from '@/components/common/AlertaCentralGlobal';

const CLASSE = 'dash-exportando-pdf';
const CSS = `
.${CLASSE} { height: auto !important; max-height: none !important; overflow: visible !important; }
.${CLASSE} .overflow-y-auto, .${CLASSE} .overflow-auto { overflow: visible !important; max-height: none !important; }
.${CLASSE} [class*="xl:h-["] { height: auto !important; }
.${CLASSE} [class*="xl:[&>*]:h-["] > * { height: auto !important; }
.${CLASSE} [data-sem-pdf] { display: none !important; }
`;

function garantirEstilo() {
  if (document.getElementById('estilo-dash-pdf')) return;
  const st = document.createElement('style');
  st.id = 'estilo-dash-pdf';
  st.textContent = CSS;
  document.head.appendChild(st);
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function exportarDashboardPdf(area: HTMLElement, titulo: string, subtitulo?: string) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
  garantirEstilo();
  area.classList.add(CLASSE);
  try {
    // dá tempo do layout expandir e dos gráficos se redesenharem
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await esperar(400);

    const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pw = pdf.internal.pageSize.getWidth();
    const ph = pdf.internal.pageSize.getHeight();
    const m = 8;
    const larg = pw - 2 * m;
    const topo = m + 12; // espaço do cabeçalho
    const base = ph - m - 5; // espaço do rodapé
    const gerado = new Date().toLocaleString('pt-BR');

    const cabecalho = () => {
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(12);
      pdf.setTextColor(52, 122, 182);
      pdf.text(titulo, m, m + 4);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      pdf.setTextColor(100);
      if (subtitulo) pdf.text(subtitulo, m, m + 9);
      pdf.text(`gerado em ${gerado}`, pw - m, m + 4, { align: 'right' });
    };
    cabecalho();
    let y = topo;

    const faixas = Array.from(area.children).filter(
      (el): el is HTMLElement =>
        el instanceof HTMLElement && !el.hasAttribute('data-sem-pdf') && el.offsetHeight > 0 &&
        getComputedStyle(el).position !== 'fixed',
    );

    for (const faixa of faixas) {
      const canvas = await html2canvas(faixa, {
        scale: 2,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
        windowWidth: document.documentElement.scrollWidth,
      });
      if (!canvas.width || !canvas.height) continue;
      const mmPorPx = larg / canvas.width;
      let alturaMm = canvas.height * mmPorPx;
      let origemPx = 0;

      // não corta a faixa: se não cabe no resto da página e cabe numa página inteira, vai para a próxima
      if (y + alturaMm > base && alturaMm <= base - topo && y > topo) {
        pdf.addPage();
        cabecalho();
        y = topo;
      }
      // faixa maior que a página: fatia
      while (alturaMm > 0) {
        const cabeMm = Math.min(alturaMm, base - y);
        const cabePx = Math.floor(cabeMm / mmPorPx);
        const pedaco = document.createElement('canvas');
        pedaco.width = canvas.width;
        pedaco.height = Math.max(cabePx, 1);
        pedaco.getContext('2d')!.drawImage(canvas, 0, origemPx, canvas.width, cabePx, 0, 0, canvas.width, cabePx);
        pdf.addImage(pedaco.toDataURL('image/jpeg', 0.92), 'JPEG', m, y, larg, cabePx * mmPorPx);
        y += cabePx * mmPorPx + 3;
        origemPx += cabePx;
        alturaMm -= cabePx * mmPorPx;
        if (alturaMm > 0.5) {
          pdf.addPage();
          cabecalho();
          y = topo;
        } else {
          alturaMm = 0;
        }
      }
    }

    const paginas = pdf.getNumberOfPages();
    for (let i = 1; i <= paginas; i++) {
      pdf.setPage(i);
      pdf.setFontSize(7);
      pdf.setTextColor(140);
      pdf.text(`Página ${i} de ${paginas}`, pw - m, ph - m, { align: 'right' });
    }
    const hoje = new Date().toLocaleDateString('pt-BR').replace(/\//g, '-');
    pdf.save(`${titulo} ${hoje}.pdf`);
  } finally {
    area.classList.remove(CLASSE);
  }
}

/** Botão "Exportar PDF" para o cabeçalho do dashboard. */
export function BotaoExportarPdf({
  alvo,
  titulo,
  subtitulo,
  disabled,
}: {
  alvo: React.RefObject<HTMLElement>;
  titulo: string;
  subtitulo?: string;
  disabled?: boolean;
}) {
  const [gerando, setGerando] = useState(false);
  const exportar = async () => {
    if (!alvo.current || gerando) return;
    setGerando(true);
    try {
      await exportarDashboardPdf(alvo.current, titulo, subtitulo);
    } catch (e) {
      console.error('Erro ao exportar PDF:', e);
      mostrarAlerta({ titulo: 'Exportar PDF', mensagem: 'Não foi possível gerar o PDF.', tipo: 'danger' });
    } finally {
      setGerando(false);
    }
  };
  return (
    <DefaultButton
      type="button"
      variant="secondary"
      size="sm"
      onClick={exportar}
      disabled={disabled || gerando}
      text={gerando ? 'Gerando...' : 'PDF'}
      icon={gerando ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
    />
  );
}
