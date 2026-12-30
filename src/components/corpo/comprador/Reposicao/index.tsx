/**
 * Compras › Reposição de Estoque (/compras/reposicao) — fase 2 do SAV 4223 no web.
 *
 * Painel por situação (itens, unidades, valor a preço de venda e a custo), quebras por segmento,
 * marca e grupo, as quatro listas (Faltando, Iminente, Comprar em breve, Sobrando) com histórico
 * de 16 meses e a mensagem de ação, detalhe do produto e geração de requisições por fornecedor.
 * Regras no servidor: src/lib/compras/reposicao/tela.ts (posição calculada por posicao.ts).
 */
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Ban, Check, CheckSquare, Loader2, Mail, PackageSearch, Plus, RefreshCw, Scale, Settings2, ShoppingCart, X } from 'lucide-react';
import { AuthContext } from '@/contexts/authContexts';
import { useConfirmarSalvar } from '@/hooks/useConfirmarSalvar';
import DataTable from '@/components/common/DataTablePadrao';
import DetalheProduto from './DetalheProduto';
import GerarRequisicoes from './GerarRequisicoes';
import Parametros from './Parametros';
import EnvioEmail from './EnvioEmail';
import Discrepancias from './Discrepancias';
import { MenuArquivos, QuadroPerda } from './Arquivos';
import {
  ABAS, api, COMPRAVEIS, dataHora, dataHoraTz, Historico, impedimento, inteiro, moeda, paraSelecao, primario, secundario,
  type ItemSel, type Linha,
} from './comum';

type Filtro = { campo: string; tipo: string; valor: string };
type Quebra = { tipo: 'codseg' | 'codmarca' | 'codgpp'; codigo: string; nome: string } | null;
type Painel = {
  escopo: { verTodos: boolean; podeParametros: boolean; podeGerar: boolean; meuComprador: string | null; comprador: string | null; semComprador: boolean };
  compradores: { codcomprador: string; nome: string }[];
  execucao?: { id: string; instante: string; iniciado_em: string; finalizado_em: string | null; status: string | null; produtos: number; usuario: string; mensagem: string | null } | null;
  parametros?: any;
  situacoes?: { situacao: string; itens: number; estoque: string; unidades: string; valor_venda: string; valor_custo: string; exposicao: string }[];
  segmentos?: LinhaQuebra[];
  marcas?: LinhaQuebra[];
  grupos?: LinhaQuebra[];
};
type LinhaQuebra = { codigo: string; nome: string; itens: number; valor_venda: string; valor_custo: string; faltando: number; sobrando: number };

const HEADERS_COMPRA = ['ref', 'codprod', 'descr', 'marca', 'grupo', 'estoque', 'pendente', 'media3', 'necessidade', 'compra', 'espera',
  'prazo', 'cobertura', 'dias_falta', 'perda_chegada', 'equiv', 'equiv_estoque', 'equiv_media3', 'custo', 'valor_custo', 'valor_venda', 'historico', 'fornecedor', 'mensagem', 'segmento', 'media12', 'preco', 'metodo'];
const HEADERS_SOBRA = ['ref', 'codprod', 'descr', 'marca', 'grupo', 'estoque', 'pendente', 'media3', 'necessidade', 'unidades',
  'equiv', 'equiv_estoque', 'equiv_media3', 'custo',
  'valor_custo', 'valor_venda', 'historico', 'mensagem', 'segmento', 'media12', 'preco', 'metodo'];
const ROTULOS: Record<string, string> = {
  codprod: 'Código', ref: 'Referência', descr: 'Descrição', marca: 'Marca', grupo: 'Grupo', segmento: 'Segmento',
  estoque: 'Estoque', pendente: 'Em pedido', media3: 'Média 3m', media12: 'Média 12m', necessidade: 'Necessidade',
  compra: 'Comprar', unidades: 'Sobra', espera: 'Comprar em (dias)', prazo: 'Prazo', custo: 'Custo un.', preco: 'Preço venda',
  valor_custo: 'Valor a custo', valor_venda: 'Valor a venda', historico: 'Vendas 16 meses', fornecedor: 'Fornecedor sugerido',
  mensagem: 'O que fazer', metodo: 'Método', cobertura: 'Cobertura (dias)', dias_falta: 'Dias em falta',
  perda_chegada: 'Perda até a chegada', equiv: 'Equivalentes', equiv_estoque: 'Estoque equiv.', equiv_media3: 'Média 3m equiv.',
};
const SEM_FILTRO = ['equiv', 'equiv_estoque', 'equiv_media3', 'historico', 'fornecedor', 'mensagem'];
const direita = 'whitespace-nowrap text-right tabular-nums';

/** Legenda das cores e selos da grade, no padrão do rodapé do DataTable (botão + lista). */
function LegendaReposicao({ compravel }: { compravel: boolean }) {
  const [aberta, setAberta] = useState(false);
  const selo = 'whitespace-nowrap rounded px-1 text-[11px]';
  const itens: { marca: React.ReactNode; texto: string }[] = [
    ...(compravel
      ? [
          {
            marca: <span className="inline-block h-3 w-5 rounded-sm border border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/40" />,
            texto: 'Linha rosa: vai faltar estoque antes de uma compra feita hoje chegar (veja Dias em falta e Perda até a chegada)',
          },
          {
            marca: <span className="rounded border border-blue-300 px-1 text-[11px] text-blue-700">Requisição</span>,
            texto: 'Adiciona o produto à requisição; azul cheio (Na req.) = já marcado',
          },
          { marca: <AlertTriangle className="h-4 w-4 text-amber-600" />, texto: 'Já está em requisição ou ordem de compra aberta' },
          { marca: <Ban className="h-4 w-4 text-amber-600" />, texto: 'Não pode ir para requisição (desativado, excluído ou nada a comprar); passe o mouse para ver o motivo' },
          { marca: <span className={`${selo} bg-green-100 text-green-800`}>cobrem</span>, texto: 'O estoque dos equivalentes já cobre a compra sugerida' },
        ]
      : []),
    { marca: <span className={`${selo} bg-amber-100 text-amber-800`}>parado(s)</span>, texto: 'Equivalentes com estoque e sem venda nos últimos 3 meses' },
    { marca: <span className={`${selo} bg-blue-100 text-blue-800`}>vende mais</span>, texto: 'Um equivalente vende pelo menos o dobro deste produto' },
  ];
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setAberta((v) => !v)}
        className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-2 py-1 text-xs text-gray-700 transition-colors hover:border-gray-400 dark:border-zinc-600 dark:bg-zinc-700 dark:text-gray-200"
        title="Legenda das cores e selos da grade"
      >
        <span className="flex items-center gap-0.5">
          <span className="h-2 w-2 rounded-full bg-red-300" />
          <span className="h-2 w-2 rounded-full bg-amber-400" />
          <span className="h-2 w-2 rounded-full bg-blue-400" />
        </span>
        <span className="hidden lg:inline">Legenda</span>
      </button>
      {aberta && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setAberta(false)} />
          <div className="absolute bottom-full left-0 z-50 mb-2 w-96 rounded-lg border border-gray-200 bg-white p-2 shadow-xl dark:border-zinc-700 dark:bg-zinc-800">
            {itens.map((i, k) => (
              <div key={k} className="flex items-start gap-2 px-2 py-1.5 text-xs text-gray-700 dark:text-gray-200">
                <span className="flex w-20 shrink-0 justify-center">{i.marca}</span>
                <span>{i.texto}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Resumo dos equivalentes na linha: quantos, avisos de parados, de quem vende mais e se cobrem a compra. */
function Equivalentes({ r, compravel }: { r: Linha; compravel: boolean }) {
  const q = r.equiv;
  if (!q) return <span className="text-xs text-gray-400">-</span>;
  const cobre = compravel && Number(r.compra) > 0 && q.estoque >= Number(r.compra);
  const vendeMais = q.top_media3 > 0 && q.top_media3 >= 2 * (Number(r.media3) || 0);
  const dica = [
    `${q.n} equivalente(s): estoque ${inteiro(q.estoque)}, média 3m ${inteiro(q.media3)}`,
    q.parados ? `${q.parados} parado(s) com ${inteiro(q.estoque_parado)} un em estoque sem venda em 3 meses` : '',
    q.top && q.top_media3 > 0 ? `Mais vendido: ${q.top} (${inteiro(q.top_media3)}/mês)` : '',
    cobre ? 'O estoque dos equivalentes cobre a compra sugerida' : '',
  ].filter(Boolean).join('\n');
  const selo = 'whitespace-nowrap rounded px-1 text-[11px]';
  return (
    <div className="flex items-center gap-1" title={dica}>
      <span className="tabular-nums">{q.n}</span>
      {cobre && <span className={`${selo} bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200`}>cobrem</span>}
      {q.parados > 0 && <span className={`${selo} bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200`}>{q.parados} parado(s)</span>}
      {vendeMais && <span className={`${selo} bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200`}>vende mais</span>}
    </div>
  );
}

export default function ReposicaoEstoque() {
  const { user } = useContext(AuthContext) as any;
  const [aba, setAba] = useState<string>('Produto faltando');
  const [comprador, setComprador] = useState<string>('');
  const [todos, setTodos] = useState(false);
  // quadros de quebra (segmento/marca/grupo/perda): o usuário pode esconder; lembra no navegador
  const [quadrosVisiveis, setQuadrosVisiveis] = useState(true);
  useEffect(() => {
    if (localStorage.getItem('reposicao-quadros') === 'ocultos') setQuadrosVisiveis(false);
  }, []);
  const alternarQuadros = () =>
    setQuadrosVisiveis((v) => {
      localStorage.setItem('reposicao-quadros', v ? 'ocultos' : 'visiveis');
      return !v;
    });
  const [quebra, setQuebra] = useState<Quebra>(null);
  const [busca, setBusca] = useState('');
  const [buscaAplicada, setBuscaAplicada] = useState('');
  const [filtros, setFiltros] = useState<Filtro[]>([]);
  const [ordem, setOrdem] = useState<{ col: string; dir: 'asc' | 'desc' } | null>(null);
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(50);

  const [painel, setPainel] = useState<Painel | null>(null);
  const [carregandoPainel, setCarregandoPainel] = useState(false);
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [total, setTotal] = useState(0);
  const [carregando, setCarregando] = useState(false);

  const [sel, setSel] = useState<Record<string, ItemSel>>({});
  const [detalhe, setDetalhe] = useState<string | null>(null);
  const [gerarAberto, setGerarAberto] = useState(false);
  const [paramAberto, setParamAberto] = useState(false);
  const [envioAberto, setEnvioAberto] = useState(false);
  const [discAberto, setDiscAberto] = useState(false);
  const [versaoPerda, setVersaoPerda] = useState(0);
  const [marcandoTodos, setMarcandoTodos] = useState(false);
  const [recalculando, setRecalculando] = useState(false);
  const [progresso, setProgresso] = useState('');
  const versaoLista = useRef(0);
  const { pedirConfirmacao, ConfirmacaoSalvarModal } = useConfirmarSalvar();

  const escopo = painel?.escopo;
  // Nome do comprador pelo código (selo "grupo de …" e aviso de compra cruzada).
  const nomeComprador = useMemo(
    () => new Map((painel?.compradores || []).map((c) => [String(c.codcomprador).trim(), c.nome])),
    [painel?.compradores],
  );
  // Filtro efetivo: vazio = meus grupos (ou todos, se o login não tem comprador).
  const compradorEfetivo = comprador || escopo?.meuComprador || 'todos';

  // filtros comuns a painel e lista (a situação só na lista)
  const qs = useCallback(
    (extra: Record<string, string | number | undefined> = {}) => {
      const p = new URLSearchParams();
      if (comprador) p.set('comprador', comprador);
      if (todos) p.set('todos', '1');
      if (quebra) p.set(quebra.tipo, quebra.codigo);
      if (buscaAplicada) p.set('busca', buscaAplicada);
      if (filtros.length) p.set('colunas', JSON.stringify(filtros));
      for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== '') p.set(k, String(v));
      return p.toString();
    },
    [comprador, todos, quebra, buscaAplicada, filtros],
  );

  // Cartões sempre com as quatro situações; os quadros (segmento/marca/grupo) seguem o cartão escolhido.
  const versaoPainel = useRef(0);
  const carregarPainel = useCallback(async () => {
    const v = ++versaoPainel.current;
    setCarregandoPainel(true);
    try {
      const p = await api<Painel>(`/api/compras/reposicao/painel?${qs({ situacaoQuebras: aba })}`);
      if (v !== versaoPainel.current) return null;
      setPainel(p);
      return p;
    } catch (e: any) {
      if (v === versaoPainel.current) toast.error(e.message);
      return null;
    } finally {
      if (v === versaoPainel.current) setCarregandoPainel(false);
    }
  }, [qs, aba]);

  const carregarLista = useCallback(async () => {
    const v = ++versaoLista.current;
    setCarregando(true);
    try {
      const r = await api<{ total: number; rows: Linha[] }>(
        `/api/compras/reposicao/lista?${qs({ situacao: aba, pagina, porPagina, ordem: ordem?.col, dir: ordem?.dir })}`,
      );
      if (v !== versaoLista.current) return;
      setLinhas(r.rows);
      setTotal(r.total);
    } catch (e: any) {
      if (v === versaoLista.current) toast.error(e.message);
    } finally {
      if (v === versaoLista.current) setCarregando(false);
    }
  }, [qs, aba, pagina, porPagina, ordem]);

  useEffect(() => {
    carregarPainel();
  }, [carregarPainel]);
  useEffect(() => {
    carregarLista();
  }, [carregarLista]);

  const recarregar = () => {
    carregarPainel();
    carregarLista();
    setVersaoPerda((v) => v + 1);
  };

  // ── seleção
  const marcar = (r: Linha) => {
    const imp = impedimento(r);
    if (imp) return toast.warning(`${r.codprod}: ${imp}`);
    setSel((s) => ({ ...s, [r.codprod]: paraSelecao(r) }));
  };
  const desmarcar = (cods: string[]) =>
    setSel((s) => {
      const n = { ...s };
      cods.forEach((c) => delete n[c]);
      return n;
    });
  const alterar = (codprod: string, mud: Partial<ItemSel>) =>
    setSel((s) => (s[codprod] ? { ...s, [codprod]: { ...s[codprod], ...mud } } : s));

  const marcarTodosDoFiltro = async () => {
    setMarcandoTodos(true);
    try {
      const r = await api<{ rows: Linha[]; limitado: boolean }>(`/api/compras/reposicao/lista?${qs({ situacao: aba, modo: 'selecao' })}`);
      let ok = 0;
      let fora = 0;
      const novos: Record<string, ItemSel> = {};
      for (const l of r.rows) {
        if (impedimento(l)) fora++;
        else {
          novos[l.codprod] = paraSelecao(l);
          ok++;
        }
      }
      setSel((s) => ({ ...novos, ...s }));
      toast.success(
        `${ok} produto(s) marcado(s)` +
          (fora ? `; ${fora} ficaram de fora (bloqueados ou já em pedido aberto)` : '') +
          (r.limitado ? '. Limite de 3.000: refine o filtro para pegar o resto.' : '.'),
      );
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setMarcandoTodos(false);
    }
  };

  // ── recálculo da filial (RPPA): roda no servidor; acompanha pela última execução
  const recalcularFilial = () =>
    pedirConfirmacao(executarRecalculo, {
      title: 'Recalcular reposição',
      message: 'Recalcular a reposição da filial inteira agora? Leva alguns minutos; mantenha esta tela aberta até terminar.',
      type: 'warning',
      confirmText: 'Sim, recalcular',
      cancelText: 'Cancelar',
    });
  // A tela conduz o cálculo em partes (na Vercel a função congela ao responder: nada roda depois).
  const executarRecalculo = async () => {
    const url = '/api/compras/reposicao/parametros';
    const post = <T,>(corpo: object) => api<T>(url, { method: 'POST', body: JSON.stringify(corpo) });
    let execucaoId = 0;
    setRecalculando(true);
    setProgresso('iniciando…');
    try {
      const ini = await post<{ execucaoId: number; faixas: { de: string; ate: string; produtos: number }[] }>({ etapa: 'iniciar' });
      execucaoId = ini.execucaoId;
      let erros = 0;
      for (let i = 0; i < ini.faixas.length; i++) {
        setProgresso(`parte ${i + 1} de ${ini.faixas.length}`);
        const f = ini.faixas[i];
        const r = await post<{ produtos: number; erros: number }>({ etapa: 'parte', execucaoId, de: f.de, ate: f.ate });
        erros += r.erros;
      }
      setProgresso('gravando…');
      const fim = await post<{ produtos: number }>({ etapa: 'concluir', execucaoId });
      toast.success(`Reposição recalculada: ${inteiro(fim.produtos)} produtos${erros ? ` (${erros} com erro)` : ''}.`);
      recarregar();
    } catch (e: any) {
      if (execucaoId) await post({ etapa: 'cancelar', execucaoId, motivo: e.message }).catch(() => undefined);
      toast.error(`Não foi possível recalcular: ${e.message}. A posição anterior foi mantida.`);
      carregarPainel();
    } finally {
      setRecalculando(false);
      setProgresso('');
    }
  };

  // ── grade
  const compravel = COMPRAVEIS.includes(aba);
  const headers = compravel ? HEADERS_COMPRA : HEADERS_SOBRA;
  const podeGerar = !!escopo?.podeGerar;
  const rows = useMemo(
    () =>
      linhas.map((r) => {
        const imp = impedimento(r);
        const marcado = !!sel[r.codprod];
        return {
          ...r,
          __codprod: r.codprod,
          __diasFalta: r.dias_falta,
          // Referência é a 1ª coluna e leva a opção de requisição; o código vem logo depois.
          codprod: r.codprod,
          ref:
            podeGerar && compravel ? (
              <div className="flex items-center gap-2 whitespace-nowrap">
                {imp ? (
                  <span title={imp} className="inline-flex w-[74px] justify-center text-amber-600">
                    {r.em_aberto ? <AlertTriangle className="h-4 w-4" /> : <Ban className="h-4 w-4" />}
                  </span>
                ) : (
                  <button
                    title={marcado ? 'Está na requisição — clique para tirar' : 'Adicionar este produto à requisição'}
                    className={`inline-flex w-[74px] items-center justify-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium ${
                      marcado
                        ? 'border-blue-600 bg-blue-600 text-white hover:bg-blue-700'
                        : 'border-blue-300 text-blue-700 hover:bg-blue-50 dark:border-blue-700 dark:text-blue-300 dark:hover:bg-blue-900/30'
                    }`}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (marcado) desmarcar([r.codprod]);
                      else marcar(r);
                    }}
                  >
                    {marcado ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                    {marcado ? 'Na req.' : 'Requisição'}
                  </button>
                )}
                <span className="max-w-[160px] truncate" title={r.ref || ''}>{r.ref}</span>
              </div>
            ) : (
              <div className="max-w-[160px] truncate" title={r.ref || ''}>{r.ref}</div>
            ),
          descr: (
            <div className="max-w-[280px] truncate text-left" title={r.descr || ''}>
              {r.descr}
            </div>
          ),
          marca: <div className="max-w-[120px] truncate" title={r.marca || ''}>{r.marca}</div>,
          grupo: (
            <div className="flex max-w-[200px] items-center gap-1">
              <span className="truncate" title={r.grupo || ''}>{r.grupo}</span>
              {r.grupo_comprador && escopo?.meuComprador && r.grupo_comprador !== escopo.meuComprador && (
                <span
                  className="shrink-0 rounded bg-amber-100 px-1 text-[10px] font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
                  title="Grupo de outro comprador: pode comprar, mas o grupo é dele (e-mail e “não comprou” seguem com ele)"
                >
                  de {nomeComprador.get(r.grupo_comprador) || r.grupo_comprador}
                </span>
              )}
            </div>
          ),
          estoque: <div className={direita}>{inteiro(r.estoque)}</div>,
          pendente: <div className={direita}>{r.pendente ? inteiro(r.pendente) : '-'}</div>,
          media3: <div className={direita}>{inteiro(r.media3)}</div>,
          media12: <div className={direita}>{inteiro(r.media12)}</div>,
          necessidade: <div className={direita}>{inteiro(r.necessidade)}</div>,
          compra: (
            <div className={`${direita} font-semibold`} title={r.multiplo > 1 ? `Múltiplo de compra ${r.multiplo}: sugerido ${inteiro(r.sugerido)}` : ''}>
              {inteiro(r.compra)}
            </div>
          ),
          unidades: <div className={`${direita} font-semibold`}>{inteiro(r.unidades)}</div>,
          espera: <div className={direita}>{r.compra > 0 ? r.espera : '-'}</div>,
          prazo: <div className={direita}>{r.prazo}</div>,
          cobertura: (
            <div className={direita} title="Dias que o estoque físico dura na previsão de vendas">
              {Number(r.cobertura) >= 30000 ? '30.000+' : inteiro(Math.floor(Number(r.cobertura) || 0))}
            </div>
          ),
          dias_falta: (
            <div
              className={`${direita} ${r.dias_falta > 0 ? 'font-semibold text-red-700 dark:text-red-400' : ''}`}
              title={
                r.dias_falta > 0
                  ? `Mesmo comprando hoje, faltam cerca de ${inteiro(r.falta_chegada)} un até a compra chegar (prazo ${r.prazo} dias). Conta o estoque e os pedidos que chegam em até 30 dias.`
                  : 'O estoque e os pedidos que chegam em até 30 dias cobrem o prazo de entrega'
              }
            >
              {r.dias_falta > 0 ? inteiro(r.dias_falta) : '-'}
            </div>
          ),
          equiv: <Equivalentes r={r} compravel={compravel} />,
          equiv_estoque: <div className={direita}>{r.equiv ? inteiro(r.equiv.estoque) : '-'}</div>,
          equiv_media3: <div className={direita}>{r.equiv ? inteiro(r.equiv.media3) : '-'}</div>,
          perda_chegada: (
            <div className={`${direita} ${r.dias_falta > 0 ? 'text-red-700 dark:text-red-400' : ''}`}>
              {Number(r.perda_chegada) > 0 ? moeda(r.perda_chegada) : '-'}
            </div>
          ),
          custo: <div className={direita}>{moeda(r.custo)}</div>,
          preco: <div className={direita}>{moeda(r.preco)}</div>,
          valor_custo: <div className={direita}>{moeda(r.valor_custo)}</div>,
          valor_venda: <div className={direita}>{moeda(r.valor_venda)}</div>,
          historico: <Historico vendas={r.vendas} instante={r.instante} />,
          fornecedor: r.fornecedor ? (
            <div className="max-w-[180px] truncate" title={`${r.fornecedor} ${r.fornecedor_nome || ''} (última ${r.fornecedor_origem})`}>
              {r.fornecedor} {r.fornecedor_nome}
            </div>
          ) : (
            <span className="text-xs text-gray-400">sem histórico</span>
          ),
          mensagem: (
            <div className="max-w-[380px] truncate text-left text-xs" title={r.mensagem + (r.em_aberto ? `\nEm aberto: ${r.em_aberto}` : '')}>
              {r.em_aberto && <span className="mr-1 rounded bg-amber-100 px-1 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">em pedido</span>}
              {r.mensagem}
            </div>
          ),
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [linhas, sel, podeGerar, compravel],
  );

  const meta = { total, currentPage: pagina, perPage: porPagina, lastPage: Math.max(1, Math.ceil(total / porPagina)) };
  const itensSel = Object.values(sel);
  const situacoes = painel?.situacoes || [];
  const porSit = (s: string) => situacoes.find((x) => x.situacao === s);
  const ok = porSit('Produto ok');
  const execucao = painel?.execucao;

  const trocarAba = (s: string) => {
    setAba(s);
    setPagina(1);
    setOrdem(null);
  };
  const escolherQuebra = (q: Quebra) => {
    setQuebra(q);
    setPagina(1);
  };

  if (painel?.escopo?.semComprador) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center text-gray-600 dark:text-gray-300">
        <PackageSearch className="h-10 w-10" />
        <div className="text-lg font-medium">Seu usuário não está ligado a um comprador nesta filial.</div>
        <div className="text-sm">
          Peça ao administrador para informar o comprador em Controle de Acesso › Usuários (ou a função “Reposição de
          Estoque: ver todos os compradores”).
        </div>
      </div>
    );
  }

  const quebras = (titulo: string, tipo: 'codseg' | 'codmarca' | 'codgpp', dados?: LinhaQuebra[]) => (
    <div className="min-w-0 rounded-md border border-gray-200 dark:border-zinc-700">
      <div className="border-b border-gray-200 px-2 py-1 text-xs font-semibold text-gray-600 dark:border-zinc-700 dark:text-gray-300">
        {titulo}{' '}
        <span className="font-normal text-gray-400">
          ({ABAS.find((a) => a.situacao === aba)?.nome} · valor a venda · clique para filtrar)
        </span>
      </div>
      <div className="max-h-24 overflow-y-auto">
        <table className="w-full text-xs">
          <tbody>
            {(dados || []).map((q) => (
              <tr
                key={q.codigo ?? q.nome}
                className={`cursor-pointer border-b border-gray-100 hover:bg-blue-50 dark:border-zinc-800 dark:hover:bg-zinc-800 ${quebra?.tipo === tipo && quebra.codigo === q.codigo ? 'bg-blue-100 dark:bg-zinc-700' : ''}`}
                onClick={() => escolherQuebra(quebra?.tipo === tipo && quebra.codigo === q.codigo ? null : { tipo, codigo: q.codigo, nome: q.nome })}
              >
                <td className="max-w-[160px] truncate px-2 py-0.5" title={q.nome}>
                  {q.nome}
                </td>
                <td className="px-1 text-right tabular-nums text-gray-500">{inteiro(q.itens)}</td>
                <td className="px-2 text-right tabular-nums">{moeda(q.valor_venda)}</td>
              </tr>
            ))}
            {!dados?.length && (
              <tr>
                <td className="px-2 py-2 text-gray-400">—</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <div className="flex h-full flex-grow flex-col overflow-hidden border border-gray-300 bg-white dark:bg-slate-900">
      <main className="flex min-h-0 flex-1 flex-col p-4 text-gray-900 dark:text-gray-100">
        <header className="mb-2 flex shrink-0 flex-wrap items-start justify-between gap-2 px-1">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold text-[#347AB6] dark:text-gray-200">
              <PackageSearch className="h-5 w-5" /> Reposição de Estoque
            </h1>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {execucao
                ? `Posição de ${dataHora(execucao.instante)} · ${inteiro(execucao.produtos)} produtos · calculada em ${dataHoraTz(execucao.finalizado_em || execucao.iniciado_em)}${execucao.usuario ? ` por ${execucao.usuario}` : ''}`
                : 'Sem cálculo da posição.'}
              {recalculando && <span className="ml-2 inline-flex items-center gap-1 text-blue-600"><Loader2 className="h-3 w-3 animate-spin" /> recalculando {progresso} (não feche a tela)</span>}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {/* Todo comprador escolhe: abre nos grupos dele, mas pode ver e comprar de qualquer grupo. */}
            <select
              className="h-8 rounded-md border border-gray-300 bg-white px-2 text-sm dark:border-zinc-600 dark:bg-zinc-800"
              value={comprador}
              onChange={(e) => {
                setComprador(e.target.value);
                setPagina(1);
              }}
              title="Grupos de produto de qual comprador"
            >
              {escopo?.meuComprador ? (
                <>
                  <option value="">Meus grupos ({nomeComprador.get(escopo.meuComprador) || escopo.meuComprador})</option>
                  <option value="todos">Todos os compradores</option>
                </>
              ) : (
                <option value="">Todos os compradores</option>
              )}
              {(painel?.compradores || [])
                .filter((c) => String(c.codcomprador).trim() !== escopo?.meuComprador)
                .map((c) => (
                  <option key={c.codcomprador} value={c.codcomprador}>
                    {c.nome}
                  </option>
                ))}
            </select>
            <button className={secundario} onClick={recarregar} disabled={carregando || carregandoPainel} title="Atualizar">
              <RefreshCw className={`h-4 w-4 ${carregandoPainel ? 'animate-spin' : ''}`} />
            </button>
            <MenuArquivos comprador={comprador} />
            <button className={secundario} onClick={() => setDiscAberto(true)} title="Comprou a mais, a menos ou não comprou o sugerido no período">
              <Scale className="h-4 w-4" /> Discrepâncias
            </button>
            <button className={secundario} onClick={() => setEnvioAberto(true)} title="Agendar o e-mail com as planilhas e o PDF">
              <Mail className="h-4 w-4" /> Envio por e-mail
            </button>
            {escopo?.podeParametros && (
              <>
                <button className={secundario} onClick={() => setParamAberto(true)}>
                  <Settings2 className="h-4 w-4" /> Parâmetros
                </button>
                <button className={secundario} onClick={recalcularFilial} disabled={recalculando}>
                  <RefreshCw className="h-4 w-4" /> Recalcular filial
                </button>
              </>
            )}
            {podeGerar && (
              <button className={primario} disabled={!itensSel.length} onClick={() => setGerarAberto(true)}>
                <ShoppingCart className="h-4 w-4" /> Gerar requisições{itensSel.length ? ` (${itensSel.length})` : ''}
              </button>
            )}
          </div>
        </header>

        {/* painel por situação */}
        <div className="mb-2 grid shrink-0 grid-cols-2 gap-2 lg:grid-cols-4">
          {ABAS.map((a) => {
            const s = porSit(a.situacao);
            const ativo = aba === a.situacao;
            return (
              <button
                key={a.situacao}
                onClick={() => trocarAba(a.situacao)}
                className={`rounded-lg border px-3 py-1.5 text-left transition ${a.fundo} ${ativo ? 'ring-2 ring-blue-500' : 'opacity-90 hover:opacity-100'}`}
                title={a.descricao}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className={`text-sm font-semibold ${a.cor}`}>{a.nome}</span>
                  <span className="text-xl font-bold tabular-nums">{inteiro(s?.itens)}</span>
                </div>
                <div className="flex flex-wrap justify-between gap-x-2 text-[11px] text-gray-600 dark:text-gray-300">
                  <span>
                    {inteiro(s?.unidades)} un {a.situacao === 'Produto sobrando' ? 'sobrando' : 'a comprar'}
                  </span>
                  <span>
                    venda <b className="tabular-nums">{moeda(s?.valor_venda)}</b> · custo{' '}
                    <b className="tabular-nums">{moeda(s?.valor_custo)}</b>
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {quadrosVisiveis && (
        <div className="mb-2 grid shrink-0 grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-4">
          {quebras('Segmento', 'codseg', painel?.segmentos)}
          {quebras('Marca', 'codmarca', painel?.marcas)}
          {quebras('Grupo', 'codgpp', painel?.grupos)}
          <QuadroPerda
            comprador={comprador}
            situacao={aba}
            versao={versaoPerda}
            grupoAtivo={quebra?.tipo === 'codgpp' ? quebra.codigo : null}
            onGrupo={(g) => escolherQuebra(g ? { tipo: 'codgpp', ...g } : null)}
          />
        </div>
        )}

        <div className="mb-2 flex shrink-0 flex-wrap items-center gap-3 px-1 text-xs text-gray-600 dark:text-gray-300">
          <button
            className="text-blue-600 hover:underline dark:text-blue-400"
            title="Mostra ou esconde os quadros de segmento, marca, grupo e perda prevista para a lista ganhar espaço"
            onClick={() => alternarQuadros()}
          >
            {quadrosVisiveis ? 'Ocultar quadros' : 'Mostrar quadros'}
          </button>
          <span>
            Lista: <b>{ABAS.find((a) => a.situacao === aba)?.nome}</b> · {inteiro(total)} produto(s)
          </span>
          {quebra && (
            <span className="inline-flex items-center gap-1 rounded bg-blue-100 px-2 py-0.5 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200">
              {quebra.tipo === 'codseg' ? 'Segmento' : quebra.tipo === 'codmarca' ? 'Marca' : 'Grupo'}: {quebra.nome}
              <button onClick={() => escolherQuebra(null)} title="Tirar filtro">
                <X className="h-3 w-3" />
              </button>
            </span>
          )}
          <label className="inline-flex items-center gap-1" title="Mostra também os produtos sem estoque, sem pedido, sem venda nos 16 meses e sem compra a fazer (o SAV também não mostra)">
            <input type="checkbox" checked={todos} onChange={(e) => { setTodos(e.target.checked); setPagina(1); }} />
            incluir produtos parados
          </label>
          {ok && <span className="text-gray-400">Produto ok: {inteiro(ok.itens)}</span>}
          {itensSel.length > 0 && (
            <span className="ml-auto inline-flex items-center gap-2">
              <b>{itensSel.length}</b> marcado(s) ·{' '}
              {moeda(itensSel.reduce((t, i) => t + i.qtd * i.custo, 0))} a custo
              <button className="text-blue-600 hover:underline" onClick={() => setSel({})}>
                limpar
              </button>
            </span>
          )}
        </div>

        <div className="flex min-h-[260px] min-w-0 flex-1 flex-col overflow-hidden">
          <DataTable
            screenKey={`compras-reposicao-${compravel ? 'compra' : 'sobra'}-v4`}
            userName={user?.usuario}
            carregando={carregando}
            headers={headers}
            columnLabels={ROTULOS}
            rows={rows}
            meta={meta}
            getRowKey={(r: any) => String(r.__codprod)}
            semColunaDeAcaoPadrao
            mostrarFiltrosSempre
            nonsortableColumns={SEM_FILTRO}
            colunasSemFiltro={SEM_FILTRO}
            ordenacaoServidor
            onSort={(col, dir) => { setOrdem({ col, dir }); setPagina(1); }}
            onFiltroChange={(f) => { setFiltros(f.filter((x) => x.valor !== '' || x.tipo === 'nulo' || x.tipo === 'nao_nulo')); setPagina(1); }}
            onLimparFiltros={() => { setFiltros([]); setBusca(''); setBuscaAplicada(''); setPagina(1); }}
            onPageChange={(p) => setPagina(p)}
            onPerPageChange={(pp) => { setPorPagina(pp); setPagina(1); }}
            searchValue={busca}
            onSearch={(e) => setBusca(e.target.value)}
            onSearchKeyDown={(e) => { if (e.key === 'Enter') { setBuscaAplicada(busca.trim()); setPagina(1); } }}
            searchInputPlaceholder="Código, referência ou descrição (Enter)"
            searchCompacto
            filtrarSomenteAoConfirmar
            onRowClick={(r: any) => setDetalhe(String(r.__codprod))}
            footerLeftSlot={<LegendaReposicao compravel={compravel} />}
            rowClassName={(r: any) => (compravel && r.__diasFalta > 0 ? 'bg-red-50/70 dark:bg-red-950/30' : '')}
            headerLeftSlot={
              podeGerar && compravel ? (
                <button className={`${secundario} h-8 text-xs`} onClick={marcarTodosDoFiltro} disabled={marcandoTodos || !total}>
                  {marcandoTodos ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckSquare className="h-4 w-4" />} Marcar todos do filtro
                </button>
              ) : undefined
            }
            noDataMessage={carregando ? 'Carregando…' : 'Nenhum produto nesta situação com os filtros atuais.'}
          />
        </div>
      </main>

      {ConfirmacaoSalvarModal}
      <DetalheProduto
        codprod={detalhe}
        parametros={painel?.parametros}
        podeGerar={podeGerar}
        selecionado={!!(detalhe && sel[detalhe])}
        onFechar={() => setDetalhe(null)}
        onSelecionar={marcar}
        onRecalculado={recarregar}
      />
      <GerarRequisicoes
        aberto={gerarAberto}
        itens={itensSel}
        compradores={painel?.compradores || []}
        // A requisição fica no nome de quem está logado; só quem tem RPTD gera para outro comprador.
        compradorPadrao={
          escopo?.verTodos && comprador && comprador !== 'todos' ? comprador : escopo?.meuComprador || null
        }
        nomeComprador={nomeComprador}
        pctFaixa={Number(painel?.parametros?.pct_discrepancia ?? 10)}
        podeEscolherComprador={!!escopo?.verTodos}
        onFechar={() => setGerarAberto(false)}
        onAlterar={alterar}
        onRemover={desmarcar}
        onConcluido={recarregar}
      />
      <EnvioEmail aberto={envioAberto} verTodos={!!escopo?.verTodos} onFechar={() => setEnvioAberto(false)} />
      <Discrepancias aberto={discAberto} comprador={compradorEfetivo} onFechar={() => setDiscAberto(false)} />
      {escopo?.podeParametros && (
        <Parametros
          aberto={paramAberto}
          parametros={painel?.parametros}
          onFechar={() => setParamAberto(false)}
          onSalvo={(rec) => {
            setParamAberto(false);
            carregarPainel();
            if (rec) recalcularFilial();
          }}
        />
      )}
    </div>
  );
}
