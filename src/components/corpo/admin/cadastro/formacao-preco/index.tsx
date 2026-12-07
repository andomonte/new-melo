/**
 * Formação de Preço de Venda — CONSULTA.
 *
 * Uma linha por produto com o preço de cada tabela lado a lado, custo e estoque.
 * Um produto: "Ver detalhes" (Análise de Margem). Vários: marcar (ou todo o filtro) e
 * "Margem de preço" — abre a mesma Análise de Margem da tela de Produtos com os selecionados,
 * onde "Alterar margem em lote" aplica a todos.
 * Rotas: POST /api/formacao-preco/consulta e /api/produtos/politica-preco/lote.
 */
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { CheckSquare, Eye, ListChecks, Square, TrendingUp, X } from 'lucide-react';
import { AuthContext } from '@/contexts/authContexts';
import DataTable from '@/components/common/DataTablePadrao';
import AnaliseMargemModal from '@/components/corpo/admin/cadastro/produtos/AnaliseMargemModal';
import { TABELAS_PRECO, colunaPreco } from '@/lib/produtos/tabelasPreco';
import { usePode } from '@/hooks/usePode';
import { formatarBRL } from '@/utils/monetario';

type Filtro = { campo: string; tipo: string; valor: string };
type Status = 'ativo' | 'inativo' | 'todos';

type TabelaCol = { tipo: number; descricao: string; ativa?: 'S' | 'N' };
const TABELAS_PADRAO: TabelaCol[] = TABELAS_PRECO.map((t) => ({ tipo: t.tipo, descricao: t.rotulo }));

/** Cabeçalhos/rótulos da grade: colunas fixas + uma por tabela de preço do cadastro. */
function montarGrade(tabelas: TabelaCol[]) {
  const colsPreco = tabelas.map((t) => colunaPreco(t.tipo));
  return {
    colsPreco,
    headers: ['sel', 'ações', 'ref', 'codprod', 'descr', 'marca', 'grupo', 'custo', 'estoque', 'reservada', 'disponivel', ...colsPreco],
    rotulos: {
      sel: '✓',
      ações: 'Ações',
      ref: 'Referência',
      codprod: 'Código',
      descr: 'Descrição',
      marca: 'Marca',
      grupo: 'Grupo',
      custo: 'Custo',
      estoque: 'Estoque',
      reservada: 'Reservada',
      disponivel: 'Disponível',
      ...Object.fromEntries(tabelas.map((t) => [colunaPreco(t.tipo), `${t.descricao}${t.ativa === 'N' ? ' (inativa)' : ''}`])),
    } as Record<string, string>,
    moeda: new Set(['custo', ...colsPreco]),
  };
}
const INTEIRO = new Set(['estoque', 'reservada', 'disponivel']);
const MAX_EXPORT = 20000;

/** Padrão do sistema: R$ 1.234,56 */
const fmtMoeda = (v: number | null) => (v == null ? '' : formatarBRL(v));

const DICA = (
  <div className="space-y-2">
    <div className="font-semibold text-gray-900 dark:text-white">Dicas de Busca</div>
    <div>
      <b>Palavras juntas:</b> use espaço. <span className="text-gray-500">(Ex.: <span className="font-mono">alavanca fiat</span>)</span>
    </div>
    <div>
      <b>Uma palavra OU outra:</b> use ponto e vírgula. <span className="text-gray-500">(Ex.: <span className="font-mono">melo;imbo</span>)</span>
    </div>
    <div>
      <b>Sem preço numa tabela:</b> no filtro da coluna da tabela, escolha <b>É nulo</b>.
    </div>
    <div className="border-t border-gray-200 pt-1.5 text-gray-500 dark:border-zinc-700 dark:text-gray-400">
      Para alterar margem ou preço: um produto em <b>Ver detalhes</b> (Análise de Margem); vários, marque e use <b>Margem de preço</b>.
    </div>
  </div>
);

export default function FormacaoPrecoVendaPage() {
  const { user } = useContext(AuthContext) as any;
  const [busca, setBusca] = useState('');
  const [buscaAplicada, setBuscaAplicada] = useState('');
  const [filtros, setFiltros] = useState<Filtro[]>([]);
  const [ordem, setOrdem] = useState<{ col: string; dir: 'asc' | 'desc' } | null>(null);
  const [status, setStatus] = useState<Status>('ativo');
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(20);
  const [dados, setDados] = useState<{ data: any[]; meta: any }>({
    data: [],
    meta: { total: 0, currentPage: 1, perPage: 20, lastPage: 1 },
  });
  const [carregando, setCarregando] = useState(false);
  const [detalhe, setDetalhe] = useState<string[] | null>(null);
  const [tabelas, setTabelas] = useState<TabelaCol[]>(TABELAS_PADRAO);
  const { colsPreco: COLS_PRECO, headers: HEADERS, rotulos: ROTULOS, moeda: MOEDA } = useMemo(() => montarGrade(tabelas), [tabelas]);
  const [colunasVisiveis, setColunasVisiveis] = useState<{ key: string; label: string }[]>([]);
  const seq = useRef(0);
  // seleção para o ajuste em lote (fica entre páginas e filtros, como na tela de Produtos)
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [marcandoFiltro, setMarcandoFiltro] = useState(false);
  const permissaoTela = (user?.permissoes || []).find((p: any) => p?.tb_telas?.PATH_TELA === '/admin/cadastros/preco');
  const pode = usePode('/admin/cadastros/preco');
  const podeAjustar = pode('editar', !!permissaoTela?.editar);

  const consultar = useCallback(
    async (extra: { page: number; perPage: number }) => {
      const resp = await fetch('/api/formacao-preco/consulta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...extra, busca: buscaAplicada, filtros, ordem, status }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json?.error || 'Erro ao consultar os preços.');
      return json as { data: any[]; meta: any };
    },
    [buscaAplicada, filtros, ordem, status],
  );

  const carregar = useCallback(async () => {
    const meu = ++seq.current;
    setCarregando(true);
    try {
      const r = await consultar({ page: pagina, perPage: porPagina });
      if (meu === seq.current) {
        setDados(r);
        if (Array.isArray((r as any).tabelas) && (r as any).tabelas.length) {
          const novas: TabelaCol[] = (r as any).tabelas;
          setTabelas((atual) => (JSON.stringify(atual) === JSON.stringify(novas) ? atual : novas));
        }
      }
    } catch (e) {
      if (meu === seq.current) toast.error(e instanceof Error ? e.message : 'Erro ao consultar os preços.');
    } finally {
      if (meu === seq.current) setCarregando(false);
    }
  }, [consultar, pagina, porPagina]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const alternar = (cod: string) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(cod)) n.delete(cod);
      else n.add(cod);
      return n;
    });
  const marcarPagina = () => setSel((s) => new Set([...s, ...dados.data.map((r) => String(r.codprod))]));
  const marcarFiltro = async () => {
    setMarcandoFiltro(true);
    try {
      const resp = await fetch('/api/formacao-preco/consulta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ somenteCodigos: true, busca: buscaAplicada, filtros, ordem, status }),
      });
      const j = await resp.json();
      if (!resp.ok) throw new Error(j?.error || 'Erro ao selecionar.');
      setSel(new Set(j.codigos));
      if (j.limitado) toast.warning(`Selecionados ${j.codigos.length.toLocaleString('pt-BR')} de ${Number(j.total).toLocaleString('pt-BR')} (limite ${Number(j.limite).toLocaleString('pt-BR')}). Refine o filtro para pegar o resto.`);
      else toast.success(`${j.codigos.length.toLocaleString('pt-BR')} produto(s) selecionado(s) (todo o filtro).`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao selecionar.');
    } finally {
      setMarcandoFiltro(false);
    }
  };

  const aplicarBusca = (valor = busca) => {
    setBuscaAplicada(valor.trim());
    setPagina(1);
  };

  const linhas = dados.data.map((r) => {
    const cod = String(r.codprod);
    const marcado = sel.has(cod);
    const o: Record<string, React.ReactNode> = {
      codprod: r.codprod,
      sel: (
        <button
          type="button"
          title={marcado ? 'Tirar da seleção' : 'Selecionar para ajuste em lote'}
          onClick={(e) => { e.stopPropagation(); alternar(cod); }}
          className="flex w-full justify-center"
        >
          {marcado ? <CheckSquare className="h-4 w-4 text-blue-600" /> : <Square className="h-4 w-4 text-gray-400" />}
        </button>
      ),
      ações: (
        <div className="flex justify-center">
          <button
            type="button"
            title="Ver detalhes: custo, margem e impostos de cada tabela (Análise de Margem)"
            onClick={() => setDetalhe([String(r.codprod)])}
            className="inline-flex items-center gap-1 rounded border border-blue-300 px-2 py-1 text-xs text-blue-700 hover:bg-blue-50 dark:border-blue-700 dark:text-blue-300 dark:hover:bg-blue-900/30"
          >
            <Eye className="h-3.5 w-3.5" /> Ver detalhes
          </button>
        </div>
      ),
      ref: <span className="whitespace-nowrap font-mono">{r.ref}</span>,
      descr: <div className="max-w-[320px] truncate text-left" title={r.descr}>{r.descr}</div>,
      marca: <div className="max-w-[180px] truncate text-left" title={r.marca}>{r.marca}</div>,
      grupo: <div className="max-w-[180px] truncate text-left" title={r.grupo}>{r.grupo}</div>,
    };
    for (const k of MOEDA) {
      const v = r[k] as number | null;
      const semPreco = COLS_PRECO.includes(k) && !(Number(v) > 0);
      o[k] = (
        <div className={`whitespace-nowrap text-right tabular-nums ${semPreco ? 'text-red-500' : ''}`} title={semPreco ? 'Sem preço nesta tabela' : undefined}>
          {semPreco ? '—' : fmtMoeda(v)}
        </div>
      );
    }
    for (const k of INTEIRO) {
      const v = Number(r[k] ?? 0);
      o[k] = <div className={`text-right tabular-nums ${k === 'disponivel' && v < 0 ? 'text-red-500' : ''}`}>{v.toLocaleString('pt-BR')}</div>;
    }
    return o;
  });

  // ---- Exportação (todas as linhas do filtro atual, colunas visíveis) ----
  const colunasExport = () =>
    (colunasVisiveis.length ? colunasVisiveis : HEADERS.map((h) => ({ key: h, label: ROTULOS[h] || h })))
      .filter((c) => c.key !== 'ações' && c.key !== 'sel');

  const linhasExport = async () => {
    const total = Number(dados.meta?.total || 0);
    if (!total) return [];
    if (total > MAX_EXPORT) toast.warning(`São ${total.toLocaleString('pt-BR')} produtos; serão exportados os primeiros ${MAX_EXPORT.toLocaleString('pt-BR')}. Use a busca ou os filtros para reduzir.`);
    const r = await consultar({ page: 1, perPage: Math.min(total, MAX_EXPORT) });
    return r.data;
  };

  const valorExport = (key: string, raw: any, comoTexto: boolean) => {
    if (MOEDA.has(key)) {
      if (!(Number(raw) > 0) && COLS_PRECO.includes(key)) return comoTexto ? '—' : null;
      return comoTexto ? fmtMoeda(Number(raw ?? 0)) : Number(raw ?? 0);
    }
    if (INTEIRO.has(key)) return comoTexto ? Number(raw ?? 0).toLocaleString('pt-BR') : Number(raw ?? 0);
    return raw ?? '';
  };

  const exportarExcel = async () => {
    const cols = colunasExport();
    try {
      const itens = await linhasExport();
      if (!itens.length) return toast.error('Nenhum produto para exportar.');
      const ExcelJS = await import('exceljs');
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Preços');
      ws.columns = [
        { header: 'Nº', key: '__seq', width: 7 },
        ...cols.map((c) => ({
          header: c.label,
          key: c.key,
          width: c.key === 'descr' ? 45 : c.key === 'marca' || c.key === 'grupo' ? 28 : 15,
          style: MOEDA.has(c.key) ? { numFmt: '"R$" #,##0.00' } : INTEIRO.has(c.key) ? { numFmt: '#,##0' } : {},
        })),
      ];
      ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4472C4' } };
      itens.forEach((r, i) => {
        const row: Record<string, any> = { __seq: i + 1 };
        cols.forEach((c) => { row[c.key] = valorExport(c.key, r[c.key], false); });
        ws.addRow(row);
      });
      ws.views = [{ state: 'frozen', ySplit: 1 }];
      const buf = await wb.xlsx.writeBuffer();
      const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'precos-por-tabela.xlsx';
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Exportados ${itens.length} produto(s) para Excel.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao exportar para Excel.');
    }
  };

  const exportarPDF = async () => {
    const cols = colunasExport();
    try {
      const itens = await linhasExport();
      if (!itens.length) return toast.error('Nenhum produto para exportar.');
      const { jsPDF } = await import('jspdf');
      const autoTable = (await import('jspdf-autotable')).default;
      const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
      const fs = cols.length > 16 ? 5.5 : cols.length > 12 ? 6.5 : 7.5;
      autoTable(doc, {
        head: [['Nº', ...cols.map((c) => c.label)]],
        body: itens.map((r, i) => [String(i + 1), ...cols.map((c) => String(valorExport(c.key, r[c.key], true)))]),
        startY: 40,
        margin: { top: 40, left: 16, right: 16, bottom: 24 },
        styles: { fontSize: fs, cellPadding: 2, overflow: 'linebreak', valign: 'middle' },
        headStyles: { fillColor: [68, 114, 196], textColor: 255, fontStyle: 'bold', fontSize: fs },
        didParseCell: (d: any) => {
          if (d.section !== 'body') return;
          const key = d.column.index === 0 ? '' : cols[d.column.index - 1]?.key;
          if (d.column.index === 0 || MOEDA.has(key) || INTEIRO.has(key)) d.cell.styles.halign = 'right';
        },
        didDrawPage: (d: any) => {
          doc.setFontSize(10);
          doc.text('Preços por tabela', d.settings.margin.left, 26);
          doc.setFontSize(7);
          doc.text(`Emitido em ${new Date().toLocaleString('pt-BR')}`, doc.internal.pageSize.getWidth() - 16, 26, { align: 'right' });
        },
      });
      doc.save('precos-por-tabela.pdf');
      toast.success(`Exportados ${itens.length} produto(s) para PDF.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao exportar para PDF.');
    }
  };

  return (
    <div className="flex h-full flex-col px-4 py-3">
      <div className="mb-2">
        <h1 className="text-xl font-bold text-gray-800 dark:text-gray-100">Consulta de Preços</h1>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Consulta do preço de cada tabela. Um produto: <b>Ver detalhes</b>. Vários: marque os produtos (ou todo o filtro) e use <b>Margem de preço</b>.
        </p>
      </div>
      <div className="flex min-h-20 flex-1 flex-col">
        <DataTable
          screenKey="cadastro-formacao-preco"
          userName={user?.usuario}
          carregando={carregando}
          headers={HEADERS}
          columnLabels={ROTULOS}
          rows={linhas}
          meta={dados.meta}
          getRowKey={(r: any) => String(r.codprod)}
          semColunaDeAcaoPadrao
          mostrarFiltrosSempre
          filtrarSomenteAoConfirmar
          nonsortableColumns={['ações', 'sel']}
          colunasSemFiltro={['ações', 'sel']}
          rowClassName={(r: any) => (sel.has(String(r.codprod)) ? 'bg-blue-50 dark:bg-blue-950/30' : '')}
          headerLeftSlot={
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button type="button" onClick={marcarPagina} className="inline-flex h-8 items-center gap-1 rounded border border-gray-300 px-2 hover:bg-gray-100 dark:border-zinc-600 dark:hover:bg-zinc-700" title="Marca os produtos desta página">
                <CheckSquare className="h-4 w-4" /> Marcar página
              </button>
              <button type="button" onClick={marcarFiltro} disabled={marcandoFiltro || !dados.meta?.total} className="inline-flex h-8 items-center gap-1 rounded border border-gray-300 px-2 hover:bg-gray-100 disabled:opacity-50 dark:border-zinc-600 dark:hover:bg-zinc-700" title="Marca todos os produtos do filtro atual (todas as páginas)">
                <ListChecks className="h-4 w-4" /> {marcandoFiltro ? 'Marcando…' : 'Marcar todo o filtro'}
              </button>
              {sel.size > 0 && (
                <>
                  <span className="whitespace-nowrap"><b>{sel.size.toLocaleString('pt-BR')}</b> selecionado(s)</span>
                  <button type="button" onClick={() => setSel(new Set())} className="inline-flex items-center gap-0.5 text-blue-600 hover:underline" title="Limpar a seleção">
                    <X className="h-3.5 w-3.5" /> limpar
                  </button>
                  {podeAjustar && (
                    <button type="button" onClick={() => setDetalhe([...sel])} title="Abre a Análise de Margem com os produtos selecionados (alterar margem em lote, exportar tabela)" className="inline-flex h-8 items-center gap-1 rounded bg-blue-600 px-3 font-medium text-white hover:bg-blue-700">
                      <TrendingUp className="h-4 w-4" /> Margem de preço
                    </button>
                  )}
                </>
              )}
            </div>
          }
          ordenacaoServidor
          onSort={(col, dir) => { setOrdem({ col, dir }); setPagina(1); }}
          onFiltroChange={(f) => { setFiltros(f); setPagina(1); }}
          onLimparFiltros={() => { setFiltros([]); setBusca(''); setBuscaAplicada(''); setPagina(1); }}
          onPageChange={(pg) => setPagina(pg)}
          onPerPageChange={(pp) => { setPorPagina(pp); setPagina(1); }}
          searchValue={busca}
          onSearch={(e) => setBusca(e.target.value)}
          onSearchKeyDown={(e) => { if (e.key === 'Enter') aplicarBusca(); }}
          onSearchBlur={() => { if (busca.trim() !== buscaAplicada) aplicarBusca(); }}
          searchInputPlaceholder="Código, referência ou descrição (Enter)"
          dicaFiltro={DICA}
          searchRightSlot={
            <select
              className="h-9 rounded border border-gray-300 bg-white px-2 text-xs dark:border-zinc-600 dark:bg-zinc-800 dark:text-gray-100"
              value={status}
              onChange={(e) => { setStatus(e.target.value as Status); setPagina(1); }}
              title="Situação do produto"
            >
              <option value="ativo">ATIVOS</option>
              <option value="inativo">INATIVOS</option>
              <option value="todos">TODOS</option>
            </select>
          }
          onExportarExcel={exportarExcel}
          onExportarPDF={exportarPDF}
          onColunasVisiveisChange={setColunasVisiveis}
          noDataMessage={carregando ? 'Carregando…' : 'Nenhum produto encontrado.'}
        />
      </div>

      <AnaliseMargemModal
        isOpen={!!detalhe}
        codprods={detalhe || undefined}
        onClose={() => { setDetalhe(null); carregar(); }}
      />
    </div>
  );
}
