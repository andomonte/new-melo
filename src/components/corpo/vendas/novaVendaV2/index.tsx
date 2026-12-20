'use client';

import React, { useState, useEffect, useCallback, useRef, useContext, useMemo } from 'react';
import {
  X, Loader2, Plus, Trash2, Keyboard, ShoppingCart,
  CheckCircle, AlertTriangle, Search, Send, Clock,
} from 'lucide-react';
import ModalSolicitarCredito, { type SolicitacaoCredito, type MotivoCredito } from './ModalSolicitarCredito';
import {
  ContextMenu, ContextMenuTrigger, ContextMenuContent,
  ContextMenuItem, ContextMenuSeparator, ContextMenuLabel,
} from '@/components/ui/context-menu';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { AuthContext } from '@/contexts/authContexts';
import { usePode } from '@/hooks/usePode';
import { AgGridReact } from 'ag-grid-react';
import { AllCommunityModule, ModuleRegistry, themeQuartz } from 'ag-grid-community';
import type { CellValueChangedEvent } from 'ag-grid-community';
import ProductZoomModal from '@/components/common/ProductZoomModal';
import ModalAdicionarItemRapido from '../bloqueadas/ModalAdicionarItemRapido';
import ModalEquivalentes from '../bloqueadas/ModalEquivalentes';
import ModalHistoricoProduto from '../bloqueadas/ModalHistoricoProduto';
import ModalPrazoParcelas from '../novaVenda/prazo';
import { calcularIBSCBS as calcImposto } from '@/lib/calc_engine_ibs_cbs';
import { clienteDoImposto } from '@/lib/vendas/localEntrega';
import api from '@/components/services/api';
import { useRegraTabelaPreco } from '@/hooks/useRegraTabelaPreco';
import {
  avaliarPreco,
  precoComPromocao,
  precoMargemMinima,
  precoMinimoPermitido,
  type ItemPreco,
  type PermissaoPreco,
} from '@/lib/vendas/regraPreco';
import { faixaPromocao, foraDoLimite, limiteDaPromocao } from '@/lib/vendas/limitePromocao';
import { limitarDescontoVista, MAX_DESCONTO_VISTA, percentualVista, precoComDescontoVista, totalItemVenda } from '@/lib/vendas/descontoVista';

/** O que os outros itens da venda já levam da mesma promoção (o limite é da promoção inteira). */
const promoNosOutros = (itens: any[], item: any) =>
  itens.reduce((a, i) => (i.codprod !== item.codprod && i.promoAtiva && i.promocao?.id_promocao === item.promocao?.id_promocao ? a + (Number(i.qtd) || 0) : a), 0);

/** Dados do item para a regra de preço (lib/vendas/regraPreco). */
const itemParaRegra = (r: any): ItemPreco => {
  const tabela = Number(r?.prvenda_original) || 0;
  const promo = r?.promoAtiva && r?.promocao
    ? precoComPromocao(tabela, r.promocao.tipo_desconto_item || r.promocao.tipo_desconto, r.promocao.valor_desconto_item ?? r.promocao.valor_desconto)
    : null;
  return {
    precoTabela: tabela,
    preco: Number(r?.prunit) || 0,
    custo: Number(r?.custo ?? 0) || 0,
    importado: (r?.origem || 'N') === 'S',
    precoPromocao: promo,
  };
};
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Dias do título vencido mais antigo do cliente (0 = sem atraso). */
const buscarDiasAtraso = async (codcli: string): Promise<number> => {
  const r = await api.post('/api/vendas/postgresql/buscarAtraso', { codClient: codcli });
  return Number(r.data?.[0]?.DIAS_ATRASO || 0);
};

ModuleRegistry.registerModules([AllCommunityModule]);

// ===================== Tipos =====================
type Permissao = {
  cadastrar?: boolean;
  editar?: boolean;
  remover?: boolean;
  consultar?: boolean;
  grupoId: string;
  id: number;
  tb_telas: { CODIGO_TELA: number; PATH_TELA: string; NOME_TELA: string };
};

interface AuthContextProps {
  user: {
    usuario: string;
    perfil: string;
    codusr: string;
    filial: string;
    permissoes?: Permissao[];
    funcoes?: string[];
    armazens?: { value: string; label: string }[];
  } | null;
}

// ===================== Helpers =====================
const formatCurrency = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// Classes Material Input (label flutuante)
const MI_INPUT = 'peer h-full w-full rounded-[7px] border border-gray-300 dark:border-gray-400 bg-transparent px-3 py-2.5 !pr-9 font-sans text-sm font-normal text-gray-900 dark:text-white outline outline-0 transition-all focus:border-blue-500 focus:border-2 dark:focus:border-blue-400 focus:border-t-transparent dark:focus:border-t-transparent dark:border-t-transparent border-t-transparent placeholder-shown:border-t placeholder-shown:border-gray-300 dark:placeholder-shown:border-gray-400';
const MI_LABEL = 'text-gray-900 dark:text-white before:content-[" "] after:content-[" "] pointer-events-none absolute left-0 -top-1.5 flex h-full w-full select-none text-[11px] font-bold leading-tight transition-all before:pointer-events-none before:mt-[6.5px] before:mr-1 before:box-border before:block before:h-1.5 before:w-2.5 before:rounded-tl-md before:border-t before:border-l before:border-gray-300 before:transition-all after:pointer-events-none after:mt-[6.5px] after:ml-1 after:box-border after:block after:h-1.5 after:w-2.5 after:flex-grow after:rounded-tr-md after:border-t after:border-r after:border-gray-300 after:transition-all peer-placeholder-shown:text-sm peer-placeholder-shown:leading-[3.75] peer-placeholder-shown:text-gray-600 dark:peer-placeholder-shown:text-gray-300 peer-placeholder-shown:before:border-transparent peer-placeholder-shown:after:border-transparent peer-focus:text-[11px] peer-focus:leading-tight peer-focus:text-blue-600 dark:peer-focus:text-blue-400 peer-focus:before:border-t-1 peer-focus:before:border-l-2 peer-focus:before:border-blue-500 dark:peer-focus:before:border-blue-400 peer-focus:after:border-t-1 peer-focus:after:border-r-2 peer-focus:after:border-blue-500 dark:peer-focus:after:border-blue-400';
const MI_BTN = 'absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded hover:bg-gray-200 dark:hover:bg-zinc-600 text-gray-700 hover:text-gray-900 z-10';

// ===================== Editor de Moeda (AG Grid v36 — reactiveCustomComponents) =====================
const CurrencyEditor = ({ value, onValueChange, stopEditing, eventKey }: any) => {
  // Digitou direto na célula selecionada: a tecla que abriu o editor já é o primeiro dígito.
  const primeiro = /^[0-9]$/.test(String(eventKey ?? '')) ? String(eventKey) : '';
  const [digits, setDigits] = React.useState(primeiro);
  const pristineRef = React.useRef(!primeiro);
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!pristineRef.current) {
      onValueChange(parseInt(digits || '0', 10) / 100);
    }
  }, [digits, onValueChange]);

  React.useEffect(() => {
    inputRef.current?.focus();
    if (pristineRef.current) inputRef.current?.select();
  }, []);

  const numVal = pristineRef.current ? (Number(value) || 0) : parseInt(digits || '0', 10) / 100;
  const display = numVal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  return (
    <input ref={inputRef} value={display}
      onChange={() => {}}
      onKeyDown={(e) => {
        if (e.key >= '0' && e.key <= '9') {
          e.preventDefault(); e.stopPropagation();
          if (pristineRef.current) { pristineRef.current = false; setDigits(e.key); }
          else { setDigits(prev => (prev + e.key).replace(/^0+/, '') || '0'); }
        } else if (e.key === 'Backspace') {
          e.preventDefault(); e.stopPropagation();
          if (pristineRef.current) { pristineRef.current = false; setDigits('0'); }
          else { setDigits(prev => prev.length > 1 ? prev.slice(0, -1) : '0'); }
        } else if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault(); e.stopPropagation();
          stopEditing();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          stopEditing(true);
        } else {
          e.preventDefault();
        }
      }}
      style={{ width: '100%', height: '100%', textAlign: 'center', fontSize: 13, fontWeight: 600, border: 0, outline: 'none', background: 'transparent' }}
    />
  );
};

// ===================== Componente Principal =====================
const NovaVendaV2 = ({ onSaved }: { onSaved?: () => void }) => {
  const { toast } = useToast();
  const { user } = useContext(AuthContext) as AuthContextProps;
  // Modelo novo de acessos: desconto à vista só com a ação (os demais: como hoje).
  const pode = usePode('/vendas/centralVendasV2');
  const podeDescVista = pode('desc-a-vista');

  // ---------- Persistência sessionStorage ----------
  const draftIdRef = useRef<string | null>(null);
  const SS_KEY = `novaVendaV2_draft_${user?.usuario || 'anon'}`;
  const saveDraftRef = useRef<any>(null);
  const draft = useRef<any>(null);
  if (draft.current === null) {
    try {
      sessionStorage.removeItem('novaVendaV2_draft');
      const raw = sessionStorage.getItem(SS_KEY);
      draft.current = raw ? JSON.parse(raw) : {};
      // Restaurar draftId se veio de um orçamento existente
      if (draft.current?.draftId) draftIdRef.current = draft.current.draftId;
    } catch { draft.current = {}; }
  }

  // ---------- Estados do cliente ----------
  const [clienteSelecionado, setClienteSelecionado] = useState<any>(() => draft.current?.clienteSelecionado || null);
  const [buscaCliente, setBuscaCliente] = useState(() => draft.current?.buscaCliente || '');
  const [loadingCliente, setLoadingCliente] = useState(false);
  const [resultadosCliente, setResultadosCliente] = useState<any[]>([]);
  const [showResultadosCliente, setShowResultadosCliente] = useState(false);
  const [clienteIdx, setClienteIdx] = useState(-1);
  const clienteInputRef = useRef<HTMLInputElement>(null);
  const resultadosRef = useRef<HTMLDivElement>(null);

  // ---------- Estados do vendedor ----------
  const [vendedorSel, setVendedorSel] = useState<{ codigo: string; nome: string }>(() => draft.current?.vendedorSel || { codigo: '', nome: '' });
  const [buscaVendedor, setBuscaVendedor] = useState(() => draft.current?.buscaVendedor || '');
  const [resultadosVendedor, setResultadosVendedor] = useState<any[]>([]);
  const [showResultadosVendedor, setShowResultadosVendedor] = useState(false);
  const [vendedorIdx, setVendedorIdx] = useState(-1);
  const [loadingVendedor, setLoadingVendedor] = useState(false);
  const vendedorInputRef = useRef<HTMLInputElement>(null);
  const resultadosVendedorRef = useRef<HTMLDivElement>(null);

  // ---------- Estados do operador ----------
  const [operadorSel, setOperadorSel] = useState<{ codigo: string; nome: string }>(() => draft.current?.operadorSel || { codigo: '', nome: '' });
  const [buscaOperador, setBuscaOperador] = useState(() => draft.current?.buscaOperador || '');
  const [resultadosOperador, setResultadosOperador] = useState<any[]>([]);
  const [showResultadosOperador, setShowResultadosOperador] = useState(false);
  const [operadorIdx, setOperadorIdx] = useState(-1);
  const [loadingOperador, setLoadingOperador] = useState(false);
  const operadorInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const transpInputRef = useRef<HTMLInputElement>(null);
  const resultadosOperadorRef = useRef<HTMLDivElement>(null);

  // ---------- Backup para restaurar no Escape após double-click ----------
  const prevInputRef = useRef<{
    armazem?: any; cliente?: any; buscaCliente?: string;
    vendedor?: any; buscaVendedor?: string;
    operador?: any; buscaOperador?: string;
    prazo?: string; prazosArray?: any[];
    fPagamento?: string;
    transporteSel?: any;
  }>({});
  const [editingField, setEditingField] = useState<string | null>(null);

  const startEdit = useCallback((field: string, backup: Record<string, any>) => {
    prevInputRef.current = { ...prevInputRef.current, ...backup };
    setEditingField(field);
  }, []);

  // Limpar editingField quando o valor é selecionado novamente
  useEffect(() => {
    if (!editingField) return;
    if (editingField === 'armazem' && selectedArmazem) setEditingField(null);
    if (editingField === 'cliente' && clienteSelecionado) setEditingField(null);
    if (editingField === 'vendedor' && vendedorSel.codigo) setEditingField(null);
    if (editingField === 'operador' && operadorSel.codigo) setEditingField(null);
    if (editingField === 'prazo' && prazo) setEditingField(null);
    if (editingField === 'fPagamento' && fPagamento) setEditingField(null);
    if (editingField === 'transportadora' && transporteSel.CODTPTRANSP) setEditingField(null);
  });

  const cancelEdit = useCallback(() => {
    const prev = prevInputRef.current;
    if (!editingField) return;
    if (editingField === 'armazem' && prev.armazem !== undefined) setSelectedArmazem(prev.armazem);
    if (editingField === 'cliente' && prev.cliente !== undefined) { setClienteSelecionado(prev.cliente); setBuscaCliente(prev.buscaCliente || ''); }
    if (editingField === 'vendedor' && prev.vendedor !== undefined) { setVendedorSel(prev.vendedor); setBuscaVendedor(prev.buscaVendedor || ''); }
    if (editingField === 'operador' && prev.operador !== undefined) { setOperadorSel(prev.operador); setBuscaOperador(prev.buscaOperador || ''); }
    if (editingField === 'prazo' && prev.prazo !== undefined) { setPrazo(prev.prazo); setPrazosArray(prev.prazosArray || []); }
    if (editingField === 'fPagamento' && prev.fPagamento !== undefined) setFPagamento(prev.fPagamento);
    if (editingField === 'transportadora' && prev.transporteSel !== undefined) setTransporteSel(prev.transporteSel);
    setEditingField(null);
  }, [editingField]);

  // ---------- Armazém ----------
  const armazens = useMemo(() => (user?.armazens || []).map((a: any) => ({ value: String(a.id_armazem ?? a.value ?? ''), label: String(a.nome ?? a.label ?? 'Sem armazém') })), [user]);
  const [selectedArmazem, setSelectedArmazem] = useState<{ value: string; label: string } | null>(() => draft.current?.selectedArmazem || null);

  // Auto-selecionar primeiro armazém
  useEffect(() => {
    if (!selectedArmazem && armazens.length > 0) setSelectedArmazem(armazens[0]);
  }, [armazens, selectedArmazem]);

  // ---------- Estados do grid ----------
  const [itensGrid, setItensGrid] = useState<any[]>(() => draft.current?.itensGrid || []);
  const [addItemOpen, setAddItemOpen] = useState(false);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [zoomProduto, setZoomProduto] = useState<any>(null);
  const [modalEquivalentes, setModalEquivalentes] = useState(false);
  const [produtoEquivalente, setProdutoEquivalente] = useState<any>(null);
  const [modalHistProduto, setModalHistProduto] = useState(false);
  const [produtoHist, setProdutoHist] = useState<any>(null);
  // Item do menu do botão direito: guardado ao ABRIR o menu. O clique numa opção
  // do menu conta como "clique fora da planilha" e limpa ultimaCelulaRef antes do
  // onClick — por isso Zoom/Equivalentes/Histórico pelo menu não faziam nada.
  const [itemMenu, setItemMenu] = useState<any>(null);

  // ---------- Estados da finalização ----------
  const [documento, setDocumento] = useState<{ COD_OPERACAO: string; DESCR: string }>(() => draft.current?.documento || { COD_OPERACAO: '1', DESCR: 'VENDA' });
  const [tipoMovimentacao, setTipoMovimentacao] = useState(() => draft.current?.tipoMovimentacao || 'SAIDA');
  const [tipoOperacao, setTipoOperacao] = useState(() => draft.current?.tipoOperacao || 'VENDA');
  const [showTipoMov, setShowTipoMov] = useState(false);
  const [buscaTipoMov, setBuscaTipoMov] = useState('');
  const [tipoMovIdx, setTipoMovIdx] = useState(0);
  const [showTipoOp, setShowTipoOp] = useState(false);
  const [buscaTipoOp, setBuscaTipoOp] = useState('');
  const [tipoOpIdx, setTipoOpIdx] = useState(0);

  // Opções de movimentação (fixas — só SAIDA e ENTRADA)
  const OPCOES_TIPO_MOV = [
    { value: 'SAIDA', label: 'SAÍDA' },
    { value: 'ENTRADA', label: 'ENTRADA' },
  ];

  // Opções de operação carregadas do banco, filtradas por tipo de movimentação
  const [todasOperacoes, setTodasOperacoes] = useState<{ value: string; label: string; tipo_movimentacao: string }[]>([]);
  useEffect(() => {
    api.get('/api/tipoOperacaoFiscal?perPage=100').then(r => {
      const rows = r.data?.data || [];
      setTodasOperacoes(rows.filter((o: any) => o.ativo).map((o: any) => ({
        value: o.codigo,
        label: o.descricao,
        tipo_movimentacao: o.tipo_movimentacao,
      })));
    }).catch(() => {});
  }, []);

  const OPCOES_TIPO_OP = useMemo(() =>
    todasOperacoes.filter(o => o.tipo_movimentacao === tipoMovimentacao),
  [todasOperacoes, tipoMovimentacao]);

  const tipoMovFiltrados = useMemo(() => {
    if (!buscaTipoMov.trim()) return OPCOES_TIPO_MOV;
    const v = buscaTipoMov.toUpperCase();
    return OPCOES_TIPO_MOV.filter(o => o.label.toUpperCase().includes(v));
  }, [buscaTipoMov]);

  const tipoOpFiltrados = useMemo(() => {
    if (!buscaTipoOp.trim()) return OPCOES_TIPO_OP;
    const v = buscaTipoOp.toUpperCase();
    return OPCOES_TIPO_OP.filter(o => o.label.toUpperCase().includes(v) || o.value.toUpperCase().includes(v));
  }, [buscaTipoOp, OPCOES_TIPO_OP]);

  // Quando muda tipo de movimentação, resetar operação pro primeiro da lista
  useEffect(() => {
    if (OPCOES_TIPO_OP.length > 0 && !OPCOES_TIPO_OP.some(o => o.value === tipoOperacao)) {
      setTipoOperacao(OPCOES_TIPO_OP[0].value);
    }
  }, [OPCOES_TIPO_OP, tipoOperacao]);

  // Mapear tipoOperacao → COD_OPERACAO do documento automaticamente
  useEffect(() => {
    const cod = tipoOperacao === 'VENDA' ? '1' : tipoOperacao.charAt(0);
    const label = OPCOES_TIPO_OP.find(o => o.value === tipoOperacao)?.label || tipoOperacao;
    setDocumento({ COD_OPERACAO: cod, DESCR: label });
  }, [tipoOperacao, OPCOES_TIPO_OP]);
  const [dadosDocumento, setDadosDocumento] = useState<{ COD_OPERACAO: string; DESCR: string }[]>([]);
  const [buscaDoc, setBuscaDoc] = useState('');
  const [showDoc, setShowDoc] = useState(false);
  const [docIdx, setDocIdx] = useState(0);
  const [buscaTransp, setBuscaTransp] = useState('');
  const [showTransp, setShowTransp] = useState(false);
  const [transpIdx, setTranspIdx] = useState(0);
  const [buscaFP, setBuscaFP] = useState('');
  const [showFP, setShowFP] = useState(false);
  const [fpIdx, setFpIdx] = useState(0);
  const fpInputRef = useRef<HTMLInputElement>(null);
  const [prazo, setPrazo] = useState(() => draft.current?.prazo || '');
  const [prazosArray, setPrazosArray] = useState<{ id: number; dataVencimento: Date; dias: number }[]>(() => {
    const saved = draft.current?.prazosArray;
    if (Array.isArray(saved)) return saved.map((p: any) => ({ ...p, dataVencimento: new Date(p.dataVencimento) }));
    return [];
  });
  const [openModalPrazo, setOpenModalPrazo] = useState(false);
  const [opcoesPrazo, setOpcoesPrazo] = useState<{ prazo: string; dias: number[]; qtdParcelas: number }[]>([]);
  const [buscaPrazo, setBuscaPrazo] = useState('');
  const prazoOpcoesFiltradas = useMemo(() => {
    if (!buscaPrazo.trim()) return opcoesPrazo;
    const v = buscaPrazo.toUpperCase();
    return opcoesPrazo.filter(op => op.prazo.includes(v) || String(op.qtdParcelas).includes(v));
  }, [buscaPrazo, opcoesPrazo]);
  const [showPrazoDropdown, setShowPrazoDropdown] = useState(false);
  const [prazoIdx, setPrazoIdx] = useState(0);
  const [fPagamento, setFPagamento] = useState(() => draft.current?.fPagamento || '');
  const [opcoesFP, setOpcoesFP] = useState<{ id: string; descricao: string }[]>([]);
  const [parcelasCartao, setParcelasCartao] = useState<number>(() => draft.current?.parcelasCartao || 0);
  const [showParcelasDropdown, setShowParcelasDropdown] = useState(false);
  const [parcelasIdx, setParcelasIdx] = useState(0);

  // Listas suspensas: a barra de rolagem acompanha a seleção feita pelas setas do teclado.
  useEffect(() => {
    document.querySelector('[data-kbd-ativo="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [clienteIdx, vendedorIdx, operadorIdx, tipoMovIdx, tipoOpIdx, docIdx, transpIdx, fpIdx, prazoIdx, parcelasIdx]);
  const [transporteSel, setTransporteSel] = useState<{ CODTPTRANSP: string; DESCR: string }>(() => draft.current?.transporteSel || { CODTPTRANSP: '002', DESCR: 'CARRO (MELO)' });
  const [dadosTransporte, setDadosTransporte] = useState<{ CODTPTRANSP: string; DESCR: string }[]>([]);
  // Local de entrega: outro cliente do cadastro. Só vale para o cliente em que foi escolhido.
  const [localEntregaSel, setLocalEntregaSel] = useState<{ codigo: string; nome: string; codcli: string } | null>(() => draft.current?.localEntregaSel || null);
  const [buscaLocal, setBuscaLocal] = useState('');
  const [resultadosLocal, setResultadosLocal] = useState<any[]>([]);
  const [localIdx, setLocalIdx] = useState(0);
  const permiteLocalEntrega = !!clienteSelecionado?.permiteLocalEntrega;
  const localEntrega = permiteLocalEntrega && localEntregaSel?.codigo && String(localEntregaSel.codcli) === String(clienteSelecionado?.codcli)
    ? localEntregaSel : null;
  const localEntregaTexto = localEntrega ? `${localEntrega.codigo} - ${localEntrega.nome}` : null;
  const [valTransp, setValTransp] = useState(() => draft.current?.valTransp || 'R$ 0,00');
  const [valTranspDec, setValTranspDec] = useState(() => draft.current?.valTranspDec || 0);
  const [obsFat, setObsFat] = useState(() => draft.current?.obsFat || '');
  const [pedido, setPedido] = useState(() => draft.current?.pedido || '');
  const [obs, setObs] = useState(() => draft.current?.obs || '');
  const [requisicao, setRequisicao] = useState(() => draft.current?.requisicao || '');

  const gridRef = useRef<any>(null);
  const gridWrapperRef = useRef<HTMLDivElement>(null);
  const ultimaCelulaRef = useRef<any>(null);
  const modaisAbertosRef = useRef(false);
  const navegarFocalvelRef = useRef<((d: 'next' | 'prev') => void) | null>(null);

  // ---------- Permissões ----------
  const [userPermissions, setUserPermissions] = useState({ cadastrar: false, editar: false, remover: false });

  useEffect(() => {
    if (user?.permissoes) {
      let telaHref = sessionStorage.getItem('telaAtualMelo');
      try { telaHref = telaHref ? JSON.parse(telaHref) : null; } catch {}
      const telaPerfil = user.permissoes.find((p) => p.tb_telas?.PATH_TELA === telaHref);
      if (telaPerfil) {
        setUserPermissions({ cadastrar: telaPerfil.cadastrar || false, editar: telaPerfil.editar || false, remover: telaPerfil.remover || false });
      }
    }
  }, [user]);

  // ---------- Layout das colunas por usuário (ordem e largura) ----------
  // Fonte: tb_user_screen_preferences (servidor) + cópia no localStorage, aplicada
  // assim que a tela monta (fechar/abrir a Nova Venda remonta o componente).
  // Regras:
  //  - só grava ação do USUÁRIO (eventos com source 'ui...'); resets do grid não;
  //  - nunca grava antes de as preferências terem sido aplicadas (senão o layout
  //    padrão ia por cima do salvo — era o que acontecia ao fechar/abrir);
  //  - reaplica sempre que o grid recarrega as colunas (troca de cliente, rascunho).
  const SCREEN_KEY = 'nova-venda-v2';
  type PrefsGrid = { colOrder?: string[]; colWidths?: Record<string, number> };
  const saveColTimeoutRef = useRef<any>(null);
  const prefsGridRef = useRef<PrefsGrid | null>(null);
  const prefsAplicadasRef = useRef(false);
  const chaveLocalPrefs = user?.usuario ? `gridprefs:${SCREEN_KEY}:${user.usuario}` : null;

  const aplicarPrefsGrid = useCallback(() => {
    const a = gridRef.current?.api;
    const prefs = prefsGridRef.current;
    if (!a || !prefs) return;
    const ordem = Array.isArray(prefs.colOrder) ? prefs.colOrder : [];
    const larg = prefs.colWidths && typeof prefs.colWidths === 'object' ? prefs.colWidths : {};
    const ids = ordem.length ? ordem : Object.keys(larg);
    if (!ids.length) return;
    try {
      a.applyColumnState({
        // largura salva desliga o flex da coluna (descr/marca são flex e
        // ignoravam a largura restaurada)
        state: ids.map((colId) => (larg[colId] ? { colId, width: larg[colId], flex: null } : { colId })),
        applyOrder: ordem.length > 0,
      });
      prefsAplicadasRef.current = true;
    } catch {
      /* coluna inexistente nesta versão: ignora */
    }
  }, []);

  // Carrega: localStorage na hora (sem esperar a rede) e depois o servidor.
  useEffect(() => {
    if (!user?.usuario) return;
    try {
      const local = chaveLocalPrefs ? localStorage.getItem(chaveLocalPrefs) : null;
      if (local) {
        prefsGridRef.current = JSON.parse(local);
        aplicarPrefsGrid();
      }
    } catch {
      /* localStorage indisponível */
    }
    let ativo = true;
    fetch(`/api/userPreferences?user=${encodeURIComponent(user.usuario)}&screen=${encodeURIComponent(SCREEN_KEY)}`)
      .then((r) => r.json())
      .then((data) => {
        if (!ativo) return;
        const prefs = data?.preferences;
        if (prefs) {
          prefsGridRef.current = prefs;
          try {
            if (chaveLocalPrefs) localStorage.setItem(chaveLocalPrefs, JSON.stringify(prefs));
          } catch {
            /* ignore */
          }
          aplicarPrefsGrid();
        } else if (!prefsGridRef.current) {
          // usuário sem layout salvo: o padrão vale e já pode gravar
          prefsAplicadasRef.current = true;
        }
      })
      .catch(() => {
        if (!prefsGridRef.current) prefsAplicadasRef.current = true;
      });
    return () => {
      ativo = false;
    };
  }, [user?.usuario, chaveLocalPrefs, aplicarPrefsGrid]);

  const salvarPrefsGrid = useCallback(() => {
    if (!user?.usuario || !prefsAplicadasRef.current) return;
    if (saveColTimeoutRef.current) clearTimeout(saveColTimeoutRef.current);
    saveColTimeoutRef.current = setTimeout(() => {
      const a = gridRef.current?.api;
      if (!a) return;
      const colWidths: Record<string, number> = {};
      const colOrder: string[] = [];
      a.getAllDisplayedColumns().forEach((col: any) => {
        const id = col.getColId();
        colWidths[id] = col.getActualWidth();
        colOrder.push(id);
      });
      const prefs = { colWidths, colOrder };
      prefsGridRef.current = prefs;
      try {
        if (chaveLocalPrefs) localStorage.setItem(chaveLocalPrefs, JSON.stringify(prefs));
      } catch {
        /* ignore */
      }
      fetch('/api/userPreferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: user.usuario, screen: SCREEN_KEY, preferences: prefs }),
      }).catch(() => {});
    }, 800);
  }, [user, chaveLocalPrefs]);

  const acaoDoUsuario = (e: any) => String(e?.source || '').startsWith('ui');

  const onColumnResized = useCallback((e: any) => {
    if (e.finished && e.column && acaoDoUsuario(e)) salvarPrefsGrid();
  }, [salvarPrefsGrid]);

  const onColumnMoved = useCallback((e: any) => {
    if (e.finished !== false && acaoDoUsuario(e)) salvarPrefsGrid();
  }, [salvarPrefsGrid]);

  const onGridReady = useCallback(() => {
    aplicarPrefsGrid();
  }, [aplicarPrefsGrid]);

  // Grid recarregou as colunas (columnDefs novos: troca de cliente/tipo de preço,
  // rascunho restaurado...): reaplica o layout do usuário.
  const onNewColumnsLoaded = useCallback(() => {
    aplicarPrefsGrid();
  }, [aplicarPrefsGrid]);

  // Objeto estável: um defaultColDef novo a cada render fazia o grid reaplicar as
  // colunas e voltar ordem/largura ao padrão (ex.: ao clicar no "P" da promoção).
  const defaultColDefItens = useMemo(
    () => ({ sortable: true, resizable: true, wrapHeaderText: true, autoHeaderHeight: true, sortingOrder: ['asc', 'desc'] as any }),
    [],
  );

  // ---------- Carregar dados de finalização ----------
  useEffect(() => {
    // Parâmetros
    api.get('/api/parametros/get?chave=prazo_validade_orcamento').then(r => {
      if (r.data?.valor) setPrazoValidadeMax(Number(r.data.valor) || 7);
    }).catch(() => {});
    // Transportadoras (com dedupe)
    api.post('/api/dbOracle/buscarTransporte').then(r => {
      const rows = Array.isArray(r.data) ? r.data : [];
      const seen = new Map<string, any>();
      for (const row of rows) {
        const key = String(row.CODTPTRANSP || '').trim();
        if (key && !seen.has(key)) seen.set(key, row);
      }
      setDadosTransporte(Array.from(seen.values()));
    }).catch(() => {});
    // Formas de pagamento
    api.get('/api/vendas/fpagamento').then(r => {
      const fp = r.data?.data || r.data;
      if (Array.isArray(fp)) setOpcoesFP(fp);
    }).catch(() => {});
    // Documentos (com dedupe)
    api.post('/api/dbOracle/buscarDocumento').then(r => {
      const rows = Array.isArray(r.data) ? r.data : [];
      const seen = new Map<string, any>();
      for (const row of rows) {
        const key = String(row.COD_OPERACAO || '').trim();
        if (key && !seen.has(key)) seen.set(key, row);
      }
      setDadosDocumento(Array.from(seen.values()));
    }).catch(() => {});
  }, []);

  // Filtro de documentos e transportadoras por busca
  const docsFiltrados = useMemo(() => {
    if (!buscaDoc.trim()) return dadosDocumento;
    const v = buscaDoc.toUpperCase();
    return dadosDocumento.filter(d => (d.DESCR || '').toUpperCase().includes(v) || String(d.COD_OPERACAO || '').includes(v));
  }, [dadosDocumento, buscaDoc]);

  const transpFiltrados = useMemo(() => {
    if (!buscaTransp.trim()) return dadosTransporte;
    const v = buscaTransp.toUpperCase();
    return dadosTransporte.filter(t => (t.DESCR || '').toUpperCase().includes(v) || String(t.CODTPTRANSP || '').includes(v));
  }, [dadosTransporte, buscaTransp]);

  // (isAvista, opcoesFPFiltradas, fpFiltradosPorBusca movidos para depois de totalVenda)

  // ---------- Persistir draft no sessionStorage ----------
  const vendaSalvaRef = useRef(false);
  useEffect(() => {
    if (vendaSalvaRef.current) return; // Não persistir após salvar/finalizar
    if (saveDraftRef.current) clearTimeout(saveDraftRef.current);
    saveDraftRef.current = setTimeout(() => {
      if (vendaSalvaRef.current) return;
      try {
        sessionStorage.setItem(SS_KEY, JSON.stringify({
          draftId: draftIdRef.current, // reabriu a página: continua no mesmo orçamento
          selectedArmazem, clienteSelecionado, buscaCliente,
          vendedorSel, buscaVendedor,
          operadorSel, buscaOperador,
          itensGrid,
          documento, prazo, prazosArray, fPagamento,
          transporteSel, valTransp, valTranspDec, localEntregaSel,
          obsFat, pedido, obs, requisicao,
          tipoMovimentacao, tipoOperacao, parcelasCartao,
        }));
      } catch {}
    }, 500);
  }, [selectedArmazem, clienteSelecionado, buscaCliente, vendedorSel, buscaVendedor, operadorSel, buscaOperador, itensGrid, documento, prazo, prazosArray, fPagamento, transporteSel, valTransp, valTranspDec, localEntregaSel, obsFat, pedido, obs, requisicao, tipoMovimentacao, tipoOperacao, parcelasCartao]);

  // ---------- Completar dados do cliente se veio do draft ----------
  const precosCopiaPendentesRef = useRef<string | null>(null);
  useEffect(() => {
    if (clienteSelecionado?.codcli && !clienteSelecionado.cpfcgc) {
      // Cliente veio do draft sem dados completos — buscar
      api.post('/api/vendas/postgresql/buscarCliente', { descricao: clienteSelecionado.codcli, pagina: 0, tamanhoPagina: 1 })
        .then(res => {
          const data = res.data?.data || [];
          if (data.length > 0) {
            const cli = data[0];
            setClienteSelecionado((prev: any) => ({
              ...prev,
              cpfcgc: cli.CPFCGC || cli.cpfcgc || '',
              tipo: cli.TIPO || cli.tipo || '',
              limite: Number(cli.LIMITE_TOTAL || cli.LIMITE || cli.limite || 0),
              debito: Number(cli.DEBITO_ATUAL || cli.DEBITO || cli.debito || 0),
              saldo: Number(cli.LIMITE_DISPONIVEL || cli.limite_disponivel || 0),
              tipoPreco: (['BALCÃO','ZFM','INTERIOR','ALC','AMAZ. OCIDENTAL','FORA ESTADO','FORA ESTADO VAREJO','RORAIMA'][Number(cli.PRVENDA || cli.prvenda || 0)] || ''),
              prvenda: String(cli.PRVENDA || cli.prvenda || '0'),
              codvend: cli.CODVEND || cli.codvend || prev?.codvend || '',
              diasAtrasado: 0,
              limiteAtraso: Number(cli.ATRASO || cli.atraso || 0),
              kickback: cli.KICKBACK || cli.kickback || false,
              permiteLocalEntrega: (cli.LOCAL_ENTREGA || cli.local_entrega) === 'S',
            }));
            const codAtraso = String(cli.CODCLI || cli.codcli || '').trim();
            buscarDiasAtraso(codAtraso)
              .then((dias) => setClienteSelecionado((prev: any) => (String(prev?.codcli || '').trim() === codAtraso ? { ...prev, diasAtrasado: dias } : prev)))
              .catch(() => {});
            // Venda copiada: os itens trazem o preço da venda antiga — passa a valer o
            // preço atual da tabela do cliente (na edição, o preço negociado fica).
            let copia = false;
            try {
              copia = sessionStorage.getItem('novaVendaV2_copiaAtualizarPrecos') === '1';
              sessionStorage.removeItem('novaVendaV2_copiaAtualizarPrecos');
            } catch {}
            if (copia) precosCopiaPendentesRef.current = String(cli.PRVENDA || cli.prvenda || '0');
          }
        })
        .catch(() => {});
    }
  }, []);

  // ---------- Foco inicial no input cliente ----------
  useEffect(() => {
    setTimeout(() => clienteInputRef.current?.focus(), 200);
  }, []);

  // ---------- Permissão EV (trocar vendedor) ----------
  const temPVO = useMemo(() => {
    if (!user?.funcoes) return false;
    return user.funcoes.some((f: any) => (typeof f === 'string' ? f : f?.sigla) === 'PVO');
  }, [user]);
  const [prazoValidadeMax, setPrazoValidadeMax] = useState(7); // tb_parametros.prazo_validade_orcamento (7 desde a migration 083)

  const temEV = useMemo(() => {
    if (!user?.funcoes) return false;
    return user.funcoes.some((f: any) => (typeof f === 'string' ? f : f?.sigla) === 'EV');
  }, [user]);
  const temBPV = useMemo(() => {
    if (!user?.funcoes) return false;
    return user.funcoes.some((f: any) => (typeof f === 'string' ? f : f?.sigla) === 'BPV');
  }, [user]);
  const temMPV = useMemo(() => {
    if (!user?.funcoes) return false;
    return user.funcoes.some((f: any) => (typeof f === 'string' ? f : f?.sigla) === 'MPV');
  }, [user]);
  // Regra de preço: permissão do usuário + "Editar preço"/margens da tabela do cliente
  const permPreco: PermissaoPreco = temMPV ? 'MPV' : temBPV ? 'BPV' : null;
  const regraTabela = useRegraTabelaPreco(clienteSelecionado?.prvenda);
  const temTMO = useMemo(() => {
    if (!user?.funcoes) return false;
    return user.funcoes.some((f: any) => (typeof f === 'string' ? f : f?.sigla) === 'TMO');
  }, [user]);
  const temRIV = useMemo(() => {
    if (!user?.funcoes) return false;
    return user.funcoes.some((f: any) => (typeof f === 'string' ? f : f?.sigla) === 'RIV');
  }, [user]);

  // ---------- Auto-set operador do usuário logado ----------
  useEffect(() => {
    if (user?.codusr && operadorSel.codigo === '') {
      api.post('/api/dbOracle/buscarVendedorCod', { descricao: user.codusr }).then((res) => {
        const data = res.data || [];
        const found = data.find((v: any) => v.CODVEND === user.codusr);
        if (found) {
          setOperadorSel({ codigo: found.CODVEND, nome: found.NOME });
          setBuscaOperador(`${found.CODVEND} - ${found.NOME}`);
        }
      }).catch(() => {});
    }
  }, [user]);

  // ---------- Buscar vendedor/operador (mesma API, com debounce) ----------
  const buscaVendOpRef = useRef<any>(null);
  const buscarVendedorOperador = useCallback((termo: string, tipo: 'vendedor' | 'operador') => {
    if (buscaVendOpRef.current) clearTimeout(buscaVendOpRef.current);
    buscaVendOpRef.current = setTimeout(() => buscarVendedorOperadorExec(termo, tipo), 300);
  }, []);
  const buscarVendedorOperadorExec = useCallback(async (termo: string, tipo: 'vendedor' | 'operador') => {
    if (termo.trim().length < 3) return;
    const setLoading = tipo === 'vendedor' ? setLoadingVendedor : setLoadingOperador;
    const setResultados = tipo === 'vendedor' ? setResultadosVendedor : setResultadosOperador;
    const setShow = tipo === 'vendedor' ? setShowResultadosVendedor : setShowResultadosOperador;
    const setIdx = tipo === 'vendedor' ? setVendedorIdx : setOperadorIdx;

    setLoading(true);
    try {
      const res = await api.post('/api/dbOracle/buscarVendedorCod', { descricao: termo.trim() });
      const data = res.data || [];
      setResultados(data.map((v: any) => ({ codigo: v.CODVEND, nome: v.NOME || '' })));
      setShow(true);
      setIdx(0);
    } catch {
      toast({ title: `Erro ao buscar ${tipo}`, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  const selecionarVendedor = useCallback((v: { codigo: string; nome: string }) => {
    setVendedorSel(v);
    setBuscaVendedor(`${v.codigo} - ${v.nome}`);
    setShowResultadosVendedor(false);
    setTimeout(() => navegarFocalvelRef.current?.('next'), 50);
  }, []);

  const selecionarOperador = useCallback((v: { codigo: string; nome: string }) => {
    setOperadorSel(v);
    setBuscaOperador(`${v.codigo} - ${v.nome}`);
    setShowResultadosOperador(false);
    setTimeout(() => navegarFocalvelRef.current?.('next'), 50);
  }, []);

  // ---------- Sync modais abertos ----------
  modaisAbertosRef.current = addItemOpen || !!zoomProduto || modalEquivalentes || modalHistProduto || confirmDeleteAll;

  // Refs para dropdowns (evitar stale closures no handler global)
  const dropdownAbertoRef = useRef(false);
  dropdownAbertoRef.current = showResultadosCliente || showResultadosVendedor || showResultadosOperador || showDoc || showTransp || showPrazoDropdown || showFP || showTipoMov || showTipoOp || showParcelasDropdown;

  // ---------- Navegação por teclado (Tab + Setas) ----------
  const cabecalhoRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const painelFinRef = useRef<HTMLDivElement>(null);
  const COLUNAS_EDITAVEIS = useMemo(() => ['desconto_percentual', 'qtd', 'prunit'], []);

  // Coleta focáveis de um container
  const getFocaveisEm = useCallback((container: HTMLElement | null): HTMLElement[] => {
    if (!container) return [];
    return Array.from(container.querySelectorAll<HTMLElement>(
      'input:not([tabindex="-1"]):not([disabled]), button:not([tabindex="-1"]):not([disabled]), select:not([tabindex="-1"]):not([disabled])'
    )).filter(el => el.offsetParent !== null);
  }, []);

  // Navega: cabeçalho → toolbar → GRID → painel → cabeçalho (ciclo)
  const navegarFocavel = useCallback((direcao: 'next' | 'prev') => {
    const a = gridRef.current?.api;
    const temItensGrid = a && a.getDisplayedRowCount() > 0;
    const active = document.activeElement as HTMLElement;

    // Descobrir em qual zona estamos
    const emCabecalho = cabecalhoRef.current?.contains(active);
    const emToolbar = toolbarRef.current?.contains(active);
    const emGrid = gridWrapperRef.current?.contains(active);
    const emPainel = painelFinRef.current?.contains(active);

    // Focáveis de cada zona
    const focCab = getFocaveisEm(cabecalhoRef.current);
    const focTb = getFocaveisEm(toolbarRef.current);
    const focPn = getFocaveisEm(painelFinRef.current);

    const entrarGrid = () => {
      if (temItensGrid) { a.setFocusedCell(0, 'ref'); return true; }
      return false;
    };
    const entrarGridFim = () => {
      if (temItensGrid) {
        const cols = a.getAllDisplayedColumns();
        const lastCol = cols[cols.length - 1]?.getColId() || 'ref';
        a.setFocusedCell(a.getDisplayedRowCount() - 1, lastCol);
        return true;
      }
      return false;
    };

    if (direcao === 'next') {
      if (emCabecalho) {
        const idx = focCab.indexOf(active);
        if (idx < focCab.length - 1) { focCab[idx + 1].focus(); return; }
        if (focTb.length > 0) { focTb[0].focus(); return; }
        if (entrarGrid()) return;
        if (focPn.length > 0) { focPn[0].focus(); return; }
        focCab[0]?.focus();
      } else if (emToolbar) {
        const idx = focTb.indexOf(active);
        if (idx < focTb.length - 1) { focTb[idx + 1].focus(); return; }
        if (entrarGrid()) return;
        if (focPn.length > 0) { focPn[0].focus(); return; }
        focCab[0]?.focus();
      } else if (emGrid) {
        if (focPn.length > 0) { focPn[0].focus(); return; }
        focCab[0]?.focus();
      } else if (emPainel) {
        const idx = focPn.indexOf(active);
        if (idx < focPn.length - 1) { focPn[idx + 1].focus(); return; }
        focCab[0]?.focus();
      } else {
        focCab[0]?.focus();
      }
    } else {
      if (emCabecalho) {
        const idx = focCab.indexOf(active);
        if (idx > 0) { focCab[idx - 1].focus(); return; }
        if (focPn.length > 0) { focPn[focPn.length - 1].focus(); return; }
        if (entrarGridFim()) return;
        if (focTb.length > 0) { focTb[focTb.length - 1].focus(); return; }
      } else if (emToolbar) {
        const idx = focTb.indexOf(active);
        if (idx > 0) { focTb[idx - 1].focus(); return; }
        focCab[focCab.length - 1]?.focus();
      } else if (emGrid) {
        if (focTb.length > 0) { focTb[focTb.length - 1].focus(); return; }
        focCab[focCab.length - 1]?.focus();
      } else if (emPainel) {
        const idx = focPn.indexOf(active);
        if (idx > 0) { focPn[idx - 1].focus(); return; }
        if (entrarGridFim()) return;
        if (focTb.length > 0) { focTb[focTb.length - 1].focus(); return; }
      }
    }
  }, [getFocaveisEm]);
  navegarFocalvelRef.current = navegarFocavel;

  // Setas dentro do grid: navega entre células, pula linha, sai do grid nos extremos
  const navigateToNextCellHandler = useCallback((params: any) => {
    const { previousCellPosition, nextCellPosition, key } = params;
    if (!previousCellPosition) return nextCellPosition;
    const a = gridRef.current?.api;
    if (!a) return nextCellPosition;

    const totalRows = a.getDisplayedRowCount();
    const cols = a.getAllDisplayedColumns();
    const currentColIdx = cols.findIndex((c: any) => c.getColId() === previousCellPosition.column?.getColId());

    if (key === 'ArrowRight') {
      if (currentColIdx < cols.length - 1) {
        return { rowIndex: previousCellPosition.rowIndex, column: cols[currentColIdx + 1] };
      }
      // Última coluna: próxima linha, primeira coluna
      if (previousCellPosition.rowIndex + 1 < totalRows) {
        return { rowIndex: previousCellPosition.rowIndex + 1, column: cols[0] };
      }
      // Última célula do grid: sai para painel
      setTimeout(() => navegarFocavel('next'), 0);
      return previousCellPosition;
    }

    if (key === 'ArrowLeft') {
      if (currentColIdx > 0) {
        return { rowIndex: previousCellPosition.rowIndex, column: cols[currentColIdx - 1] };
      }
      // Primeira coluna: linha anterior, última coluna
      if (previousCellPosition.rowIndex > 0) {
        return { rowIndex: previousCellPosition.rowIndex - 1, column: cols[cols.length - 1] };
      }
      // Primeira célula do grid: sai para toolbar
      setTimeout(() => navegarFocavel('prev'), 0);
      return previousCellPosition;
    }

    if (key === 'ArrowDown') {
      if (previousCellPosition.rowIndex + 1 < totalRows) {
        return { rowIndex: previousCellPosition.rowIndex + 1, column: previousCellPosition.column };
      }
      // Última linha: sai para painel
      setTimeout(() => navegarFocavel('next'), 0);
      return previousCellPosition;
    }

    if (key === 'ArrowUp') {
      if (previousCellPosition.rowIndex > 0) {
        return { rowIndex: previousCellPosition.rowIndex - 1, column: previousCellPosition.column };
      }
      // Primeira linha: sai para toolbar
      setTimeout(() => navegarFocavel('prev'), 0);
      return previousCellPosition;
    }

    return nextCellPosition;
  }, [navegarFocavel]);

  // Tab dentro do grid: pula entre células editáveis
  const tabToNextCellHandler = useCallback((params: any) => {
    const { backwards, previousCellPosition } = params;
    const a = gridRef.current?.api;
    if (!a || !previousCellPosition) return previousCellPosition;

    const totalRows = a.getDisplayedRowCount();
    if (totalRows === 0) return previousCellPosition;

    const row = previousCellPosition.rowIndex ?? 0;
    const col = previousCellPosition.column?.getColId?.() ?? '';
    const editIdx = COLUNAS_EDITAVEIS.indexOf(col);

    if (!backwards) {
      if (editIdx >= 0 && editIdx < COLUNAS_EDITAVEIS.length - 1) {
        return { rowIndex: row, column: a.getColumn(COLUNAS_EDITAVEIS[editIdx + 1]) };
      }
      if (row + 1 < totalRows) {
        return { rowIndex: row + 1, column: a.getColumn(COLUNAS_EDITAVEIS[0]) };
      }
      // Fim do grid: vai para o painel
      setTimeout(() => navegarFocavel('next'), 0);
      return previousCellPosition;
    } else {
      if (editIdx > 0) {
        return { rowIndex: row, column: a.getColumn(COLUNAS_EDITAVEIS[editIdx - 1]) };
      }
      if (row > 0) {
        return { rowIndex: row - 1, column: a.getColumn(COLUNAS_EDITAVEIS[COLUNAS_EDITAVEIS.length - 1]) };
      }
      // Início do grid: volta pro toolbar
      setTimeout(() => navegarFocavel('prev'), 0);
      return previousCellPosition;
    }
  }, [COLUNAS_EDITAVEIS, navegarFocavel]);

  // ---------- Selecionar cliente — busca crédito e atraso como tela original ----------
  const selecionarCliente = useCallback(async (cli: any) => {
    const codcli = cli.CODCLI || cli.codcli;
    const nome = cli.NOMEFANT || cli.NOME || cli.nomefant || cli.nome || '';
    const cpfcgc = cli.CPFCGC || cli.cpfcgc || '';

    setBuscaCliente(`${codcli} - ${nome}`);
    setShowResultadosCliente(false);

    let saldo = Number(cli.LIMITE_DISPONIVEL || cli.limite_disponivel || 0);
    let diasAtrasado = 0;

    try {
      const [resCredito, resAtraso] = await Promise.allSettled([
        api.post('/api/dbOracle/buscarCreditoTemp', { codcli }),
        buscarDiasAtraso(codcli),
      ]);

      if (resCredito.status === 'fulfilled' && resCredito.value.data) {
        const cred = resCredito.value.data;
        const creditoTemp = Number(cred.CREDITO_DISPONIVEL || cred.credito_disponivel || 0);
        saldo += creditoTemp;
      }

      if (resAtraso.status === 'fulfilled') diasAtrasado = resAtraso.value;
    } catch {}

    setClienteSelecionado({
      codcli,
      nome: cli.NOME || cli.nome || '',
      nomefant: nome,
      cpfcgc,
      limite: Number(cli.LIMITE_TOTAL || cli.LIMITE || cli.limite || 0),
      debito: Number(cli.DEBITO_ATUAL || cli.DEBITO || cli.debito || 0),
      saldo,
      tipo: cli.TIPO || cli.tipo || '',
      tipoPreco: (['BALCÃO','ZFM','INTERIOR','ALC','AMAZ. OCIDENTAL','FORA ESTADO','FORA ESTADO VAREJO','RORAIMA'][Number(cli.PRVENDA || cli.prvenda || 0)] || ''),
      prvenda: String(cli.PRVENDA || cli.prvenda || '0'),
      codvend: cli.CODVEND || cli.codvend || '',
      claspgto: cli.CLASPGTO || cli.claspgto || '',
      statusCli: cli.STATUS || cli.status || '1',
      diasAtrasado,
      limiteAtraso: Number(cli.ATRASO || cli.atraso || 0),
      kickback: cli.KICKBACK || cli.kickback || false,
      permiteLocalEntrega: (cli.LOCAL_ENTREGA || cli.local_entrega) === 'S',
    });

    // Auto-set vendedor do cliente
    const codvend = cli.CODVEND || cli.codvend || '';
    if (codvend) {
      try {
        const resVend = await api.post('/api/dbOracle/buscarVendedorCod', { descricao: codvend });
        const vendedores = resVend.data || [];
        const found = vendedores.find((v: any) => v.CODVEND === codvend);
        if (found) {
          setVendedorSel({ codigo: found.CODVEND, nome: found.NOME });
          setBuscaVendedor(`${found.CODVEND} - ${found.NOME}`);
        }
      } catch {}
    }

    // Atualizar preços dos itens do carrinho para o tipo de preço do novo cliente
    const prvenda = cli.PRVENDA || cli.prvenda || '0';
    atualizarPrecosCarrinho(prvenda);

    toast({ title: `Cliente ${nome} selecionado` });
    setTimeout(() => navegarFocalvelRef.current?.('next'), 50);
  }, [toast]);

  // ---------- Buscar cliente ----------
  // Buscar cliente — IGUAL tela original (usa /api/vendas/postgresql/buscarCliente)
  // Se número puro (até 5 dígitos): busca por código exato
  // Se texto: busca por nome, CNPJ ou código
  const buscarCliente = useCallback(async (termo: string) => {
    const t = termo.trim();
    if (t.length < 1) return;

    // Número puro até 5 dígitos: busca direta por código (igual Delphi)
    const isCodigoPuro = /^\d{1,5}$/.test(t);
    if (isCodigoPuro) {
      const codFormatado = t.padStart(5, '0');
      setLoadingCliente(true);
      try {
        const res = await api.post('/api/vendas/postgresql/buscarCliente', {
          descricao: codFormatado,
          pagina: 0,
          tamanhoPagina: 1,
        });
        const data = res.data?.data || [];
        if (data.length === 1) {
          // Encontrou direto — seleciona sem mostrar dropdown
          selecionarCliente(data[0]);
          return;
        }
        // Não encontrou — mostra dropdown
        setResultadosCliente(data);
        setShowResultadosCliente(true);
        setClienteIdx(0);
      } catch {
        toast({ title: 'Erro ao buscar cliente', variant: 'destructive' });
      } finally {
        setLoadingCliente(false);
      }
      return;
    }

    // Texto: busca por nome/CNPJ/código (mín 3 chars)
    if (t.length < 3) return;
    setLoadingCliente(true);
    try {
      const res = await api.post('/api/vendas/postgresql/buscarCliente', {
        descricao: t,
        pagina: 0,
        tamanhoPagina: 20,
      });
      const data = res.data?.data || [];
      const campo = res.data?.campoBusca || 'nome';
      setResultadosCliente(Array.isArray(data) ? data.map((c: any) => ({ ...c, _campoBusca: campo })) : []);
      setShowResultadosCliente(true);
      setClienteIdx(0);
    } catch {
      toast({ title: 'Erro ao buscar clientes', variant: 'destructive' });
    } finally {
      setLoadingCliente(false);
    }
  }, [toast, selecionarCliente]);

  // ---------- Restaurar foco no grid ----------
  const restaurarFocoGrid = useCallback(() => {
    setTimeout(() => {
      const a = gridRef.current?.api;
      if (!a || a.getDisplayedRowCount() === 0) return;
      const fc = a.getFocusedCell();
      if (fc) { a.setFocusedCell(fc.rowIndex, fc.column?.getColId?.() || 'ref'); return; }
      if (ultimaCelulaRef.current) {
        const idx = itensGrid.findIndex((r) => r.codprod === ultimaCelulaRef.current.codprod);
        if (idx >= 0) { a.setFocusedCell(idx, 'ref'); return; }
      }
      // Fallback: focar no primeiro item
      a.setFocusedCell(0, 'ref');
    }, 100);
  }, [itensGrid]);

  // ---------- Salvar Orçamento ----------
  const [salvarOpen, setSalvarOpen] = useState(false);
  const [salvarStep, setSalvarStep] = useState<'validade' | 'montando' | 'enviando' | 'ok' | 'erro'>('validade');
  const [salvarMsg, setSalvarMsg] = useState('');
  const [salvarResp, setSalvarResp] = useState<any>(null);
  const [diasValidade, setDiasValidade] = useState('7');

  // Sem useCallback: com ele, executarSalvarOrcamento ficava com os dados antigos da tela.
  const handleSalvarOrcamento = () => {
    if (temPVO) {
      // Com permissão PVO: mostra modal para definir prazo
      setSalvarOpen(true);
      setSalvarStep('validade');
      setDiasValidade(String(prazoValidadeMax));
      setSalvarMsg('');
    } else {
      // Sem PVO: salva direto com prazo padrão da tabela
      setDiasValidade(String(prazoValidadeMax));
      setSalvarOpen(true);
      executarSalvarOrcamento();
    }
  };

  const executarSalvarOrcamento = async (): Promise<{ ok: boolean; draft_id?: string; erro?: string }> => {
    setSalvarStep('montando');
    setSalvarMsg('Preparando os dados do orçamento...');

    const codcliSalvar = clienteSelecionado?.codcli || clienteSelecionado?.CODCLI || '';
    if (!codcliSalvar) { setSalvarStep('erro'); setSalvarMsg('Selecione pelo menos um cliente.'); console.error('[SalvarOrc] clienteSelecionado:', clienteSelecionado); return { ok: false, erro: 'Selecione pelo menos um cliente.' }; }
    if (itensGrid.length === 0) { setSalvarStep('erro'); setSalvarMsg('Carrinho vazio.'); return { ok: false, erro: 'Carrinho vazio.' }; }

    try {
      const prazosPayload = prazosArray.map((p: any) => ({ data: p.dataVencimento, dia: Number(p.dias) }));
      const armId = Number(selectedArmazem?.value) || 1;

      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + Math.min(Math.max(parseInt(diasValidade) || prazoValidadeMax, 1), prazoValidadeMax));

      const payload = {
        draft_id: draftIdRef.current || undefined,
        expires_at: expiresAt.toISOString(),
        header: {
          operacao: Number(documento?.COD_OPERACAO) || 1,
          codcli: String(clienteSelecionado?.codcli || clienteSelecionado?.CODCLI || ''),
          codusr: Number(user?.codusr) || 0,
          pedido: pedido || '',
          tipo: 'P',
          tele: operadorSel?.nome ? 'S' : 'N',
          transp: transporteSel?.DESCR || '',
          codtptransp: transporteSel?.CODTPTRANSP ? Number(transporteSel.CODTPTRANSP) : null,
          vlrfrete: valTranspDec || 0,
          localentregacliente: localEntregaTexto,
          prazo: prazo || '',
          obs: obs || '',
          obsfat: obsfatTexto || obsFat || '',
          bloqueada: '0',
          estoque_virtual: 'N',
          uName: user?.usuario || '',
          nomecf: clienteSelecionado.nomefant || clienteSelecionado.nome || null,
          vendedor: vendedorSel?.codigo || null,
          vendedorNome: vendedorSel?.nome || null,
          operador: operadorSel?.codigo || null,
          operadorNome: operadorSel?.nome || null,
          arm_id: armId,
          formaPagamento: fPagamento ? (opcoesFP.find(f => f.id === fPagamento)?.descricao || fPagamento) : null,
          parcelasCartao: isCartaoCredito ? (parcelasCartao > 0 ? parcelasCartao : 1) : null,
          avista: isAvista,
          avistaMotivo: isAvista ? avistaMotivo : null,
          requisicao: requisicao || '',
          statusVenda: 'VENDA LIBERADA',
          draft_id: draftIdRef.current || undefined,
        },
        itens: itensGrid.map((it: any) => ({
          codprod: it.codprod, ref: it.ref, descr: it.descr,
          qtd: it.qtd, quantidade: it.qtd, prunit: it.prunit, precoItemEditado: it.prunit,
          prvenda_original: it.prvenda_original, desconto: it.desconto_percentual || 0,
          total_item: it.total_item, prcompra: it.prcompra || 0, custo: it.custo || 0,
          codmarca: it.codmarca || '', marca_nome: it.marca_nome || '', origem: it.origem || 'N',
          estoque: it.estoque || 0, arm_id: armId, ...(it.campos_fiscais || {}),
        })),
        prazos: prazosPayload,
      };

      setSalvarStep('enviando');
      setSalvarMsg('Salvando orçamento...');

      const resp = await fetch('/api/vendas/salvar-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();

      if (!resp.ok) { setSalvarStep('erro'); setSalvarMsg(data?.error || 'Falha ao salvar.'); return { ok: false, erro: data?.error || 'Falha ao salvar.' }; }

      if (data?.draft_id) draftIdRef.current = data.draft_id;
      setSalvarResp(data);
      setSalvarStep('ok');
      setSalvarMsg('');
      return { ok: true, draft_id: data?.draft_id ? String(data.draft_id) : undefined };
    } catch (err: any) {
      setSalvarStep('erro');
      setSalvarMsg(err?.message || 'Erro ao salvar orçamento');
      return { ok: false, erro: err?.message || 'Erro ao salvar orçamento' };
    }
  };

  // ---------- Finalizar Venda ----------
  const [envioOpen, setEnvioOpen] = useState(false);
  const [envioStep, setEnvioStep] = useState<'montando' | 'enviando' | 'ok' | 'erro'>('montando');
  const [envioMsg, setEnvioMsg] = useState('');
  const [envioResp, setEnvioResp] = useState<any>(null);

  // Sem useCallback: com a lista de dependências, a venda podia sair com parcelas, operação ou
  // observação de antes da última alteração.
  const handleFinalizarVenda = async () => {
    setEnvioOpen(true);
    setEnvioStep('montando');
    setEnvioMsg('Preparando os dados para envio...');

    // Se cartão e parcelas não definida, auto-setar 1x (timing do useEffect pode não ter executado)
    const parcelasEfetivas = isCartaoCredito ? (parcelasCartao > 0 ? parcelasCartao : 1) : 0;

    try {
      const prazosPayload = prazosArray.map((p: any) => ({ data: p.dataVencimento, dia: Number(p.dias) }));
      const armId = Number(selectedArmazem?.value) || 1;
      const temPrecoAbaixo = itensGrid.some(i => avaliarPreco(permPreco, regraTabela, itemParaRegra(i)).situacao === 'liberacao');
      const bloqueada = temPrecoAbaixo ? 'S' : '0';

      const payload = {
        header: {
          operacao: Number(documento?.COD_OPERACAO) || 1,
          codcli: String(clienteSelecionado?.codcli || clienteSelecionado?.CODCLI || ''),
          codusr: Number(user?.codusr) || 0,
          pedido: pedido || '',
          tipo: 'P',
          tele: operadorSel?.nome ? 'S' : 'N',
          transp: transporteSel?.DESCR || '',
          codtptransp: transporteSel?.CODTPTRANSP ? Number(transporteSel.CODTPTRANSP) : null,
          vlrfrete: valTranspDec || 0,
          localentregacliente: localEntregaTexto,
          prazo: prazo || '',
          obs: obs || '',
          obsfat: obsfatTexto || obsFat || '',
          bloqueada,
          estoque_virtual: 'N',
          uName: user?.usuario || '',
          nomecf: clienteSelecionado.nomefant || clienteSelecionado.nome || null,
          vendedor: vendedorSel?.codigo || null,
          operador: operadorSel?.codigo || null,
          formaPagamento: fPagamento ? (opcoesFP.find(f => f.id === fPagamento)?.descricao || fPagamento) : null,
          parcelasCartao: isCartaoCredito ? (parcelasCartao > 0 ? parcelasCartao : 1) : null,
          avista: isAvista,
          avistaMotivo: isAvista ? avistaMotivo : null,
          requisicao: requisicao || '',
          tipo_movimentacao: tipoMovimentacao,
          tipo_operacao: tipoOperacao,
          draft_id: draftIdRef.current || undefined, // orçamento que virou venda sai da lista
        },
        itens: itensGrid.map((it: any, idx: number) => ({
          codprod: it.codprod,
          qtd: it.qtd,
          prunit: it.prunit,
          arm_id: armId,
          ref: it.ref || '',
          descr: it.descr || '',
          desconto: it.desconto_percentual || 0,
          codvend: vendedorSel?.codigo || null,
          codoperador: operadorSel?.codigo || null,
          nritem: it.nritem || String(idx + 1),
          nrequis: it.nrequis || '',
          demanda: it.demanda || 'S',
          qtdpnd: it.qtdpnd || 0,
          ...(it.promoAtiva && it.promocao ? {
            id_promocao_item: it.promocao.id_promocao_item,
            promocao_id: it.promocao.id_promocao,
            promoQty: it.qtd,
            quantidade_promocional: it.qtd,
          } : {}),
          ...(it.campos_fiscais || {}),
        })),
        prazos: prazosPayload,
      };

      // Validações
      if (payload.itens.some((i: any) => !i.arm_id || i.arm_id <= 0)) {
        setEnvioStep('erro'); setEnvioMsg('Defina o armazém de todos os itens.'); return;
      }
      if (payload.itens.some((i: any) => i.qtd <= 0 || i.prunit <= 0)) {
        setEnvioStep('erro'); setEnvioMsg('Quantidade e preço unitário devem ser > 0.'); return;
      }

      setEnvioStep('enviando');
      setEnvioMsg('Enviando venda para o servidor...');

      const resp = await api.post('/api/vendas/postgresql/finalizarVenda', payload);
      const data = resp.data;

      if (data?.ok) {
        setEnvioStep('ok');
        setEnvioResp(data);
        setEnvioMsg(`Venda salva: Nº ${data.nrovenda} (status ${data.status}).`);
        // Limpar draft
        try { Object.keys(sessionStorage).forEach(k => { if (k.startsWith('novaVendaV2_draft')) sessionStorage.removeItem(k); }); } catch {}
        if (draftIdRef.current) draftIdRef.current = null;
      } else {
        setEnvioStep('erro');
        setEnvioMsg(data?.error || 'Falha ao finalizar venda.');
      }
    } catch (err: any) {
      setEnvioStep('erro');
      setEnvioMsg(err?.response?.data?.error || err?.message || 'Erro ao finalizar venda');
    }
  };

  // ---------- Calcular impostos de um item ----------
  const calcularImpostoItem = useCallback(async (item: any) => {
    const codcli = clienteSelecionado?.codcli || '';
    if (!codcli || !item.codprod) return item;
    try {
      const result = await calcImposto({
        codProd: item.codprod,
        // Com local de entrega, o imposto é o do cliente do local (igual ao Delphi).
        codCli: clienteDoImposto(codcli, localEntrega?.codigo, tipoMovimentacao, tipoOperacao),
        quantidade: item.qtd,
        valorUnitario: precoComDescontoVista(item.prunit, item.desconto_percentual),
        tipoMovimentacao: tipoMovimentacao,
        tipoOperacao: tipoOperacao,
        tipoFatura: 'NOTA_FISCAL',
        zerarSubstituicao: 'N',
        usarAuto: true,
      });
      return {
        ...item,
        impostos: result.impostosRs,
        total_com_impostos: result.impostosRs?.totalComImpostos || item.total_item,
        campos_fiscais: result.raw?.campos || {},
      };
    } catch {
      return item;
    }
  }, [clienteSelecionado, localEntrega?.codigo, tipoMovimentacao, tipoOperacao]);

  // Refaz o imposto do item e ignora a resposta se ele mudou enquanto calculava.
  const recalcularImposto = useCallback((item: any) => {
    if (!clienteSelecionado?.codcli) return;
    calcularImpostoItem(item).then((imp) => {
      setItensGrid((prev) => prev.map((r) => r.codprod === item.codprod && r.qtd === item.qtd && r.prunit === item.prunit
        && (Number(r.desconto_percentual) || 0) === (Number(item.desconto_percentual) || 0)
        ? { ...r, impostos: imp.impostos, total_com_impostos: imp.total_com_impostos, campos_fiscais: imp.campos_fiscais } : r));
    });
  }, [calcularImpostoItem, clienteSelecionado?.codcli]);

  // Desconto à vista no item: 0 a 2%, sem passar da margem mínima (exceto MPV). Promoção e
  // desconto à vista não valem juntos: com o desconto, a promoção sai e volta o preço de tabela.
  const comDescontoVista = (row: any, pct: unknown) => {
    const tiraPromo = percentualVista(pct) > 0 && row.promoAtiva && row.promocao;
    const prunit = tiraPromo ? Number(row.prvenda_original) || row.prunit : row.prunit;
    const margem = precoMargemMinima(regraTabela, Number(row.custo) || 0, (row.origem || 'N') === 'S');
    const desc = limitarDescontoVista(prunit, pct, margem, temMPV);
    return { ...row, prunit, promoAtiva: tiraPromo ? false : row.promoAtiva, desconto_percentual: desc, total_item: totalItemVenda(row.qtd, prunit, desc) };
  };
  const alternarDescontoVista = (codprods: string[]) => {
    if (!podeDescVista) { toast({ title: 'Sem permissão para desconto à vista' }); return; }
    const alvo = itensGrid.filter((r) => codprods.includes(r.codprod));
    if (!alvo.length) return;
    const ligar = !alvo.every((r) => (Number(r.desconto_percentual) || 0) > 0);
    const novos = new Map<string, any>(alvo.map((r) => [r.codprod, comDescontoVista(r, ligar ? MAX_DESCONTO_VISTA : 0)]));
    setItensGrid((prev) => prev.map((r) => novos.get(r.codprod) ?? r));
    novos.forEach((r) => recalcularImposto(r));
    const limitados = Array.from(novos.values()).filter((r) => ligar && r.desconto_percentual < MAX_DESCONTO_VISTA);
    if (limitados.length) toast({ title: 'Desconto limitado pela margem mínima', description: limitados.map((r) => `${r.ref || r.codprod}: ${fmtPerc(r.desconto_percentual)}`).join(' · ') });
  };
  const descontoVistaTodosRef = useRef<() => void>(() => {});
  descontoVistaTodosRef.current = () => alternarDescontoVista(itensGrid.map((r) => r.codprod));

  // Informou, trocou ou tirou o local de entrega: recalcula o imposto dos itens da grade.
  const localCalculadoRef = useRef<string>(localEntregaSel?.codigo || '');
  useEffect(() => {
    const atual = localEntrega?.codigo || '';
    // Rascunho reaberto: espera os dados do cliente chegarem antes de comparar.
    if (clienteSelecionado && clienteSelecionado.permiteLocalEntrega === undefined) return;
    if (atual === localCalculadoRef.current) return;
    localCalculadoRef.current = atual;
    if (!clienteSelecionado) return;
    let vivo = true;
    itensGrid.forEach((item: any) => {
      calcularImpostoItem(item).then((imp) => {
        if (vivo) setItensGrid((pr: any[]) => pr.map((r) => r.codprod === item.codprod && r.qtd === item.qtd && r.prunit === item.prunit
          ? { ...r, impostos: imp.impostos, total_com_impostos: imp.total_com_impostos, campos_fiscais: imp.campos_fiscais } : r));
      });
    });
    return () => { vivo = false; };
    // só quando muda o local (ou chega o cliente do rascunho)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localEntrega?.codigo, clienteSelecionado?.codcli, permiteLocalEntrega]);

  const escolherLocalEntrega = (cli: any) => {
    setLocalEntregaSel({
      codigo: String(cli.CODCLI || cli.codcli).trim(),
      nome: String(cli.NOME || cli.nome || cli.NOMEFANT || '').trim(),
      codcli: String(clienteSelecionado?.codcli || ''),
    });
    setBuscaLocal('');
    setResultadosLocal([]);
    setTimeout(() => navegarFocavel('next'), 50);
  };

  // Código traz direto; texto (3 letras ou mais) abre a lista — igual à busca do cliente.
  const buscarLocalEntrega = async () => {
    const t = buscaLocal.trim();
    const porCodigo = /^\d{1,5}$/.test(t);
    if (!porCodigo && t.length < 3) return;
    try {
      const res = await api.post('/api/vendas/postgresql/buscarCliente', {
        descricao: porCodigo ? t.padStart(5, '0') : t, pagina: 0, tamanhoPagina: porCodigo ? 1 : 20,
      });
      const lista: any[] = (Array.isArray(res.data?.data) ? res.data.data : [])
        .filter((c: any) => String(c.CODCLI || c.codcli).trim() !== String(clienteSelecionado?.codcli));
      if (porCodigo && lista.length) { escolherLocalEntrega(lista[0]); return; }
      setResultadosLocal(lista);
      setLocalIdx(0);
      if (!lista.length) toast({ title: 'Local de entrega inválido', description: 'Nenhum outro cliente encontrado com esse código ou nome.', variant: 'destructive' });
    } catch {
      toast({ title: 'Erro ao buscar o local de entrega', variant: 'destructive' });
    }
  };
  const limparLocalEntrega = () => { setLocalEntregaSel(null); setBuscaLocal(''); setResultadosLocal([]); };

  // ---------- Handlers de itens ----------
  const handleAdicionarItens = useCallback((itensNovos: any[]) => {
    itensNovos.forEach((item) => {
      if (item.qtd === 0) {
        setItensGrid((prev) => prev.filter((r) => r.codprod !== item.codprod));
      } else {
        setItensGrid((prev) => {
          const idx = prev.findIndex((r) => r.codprod === item.codprod);
          if (idx >= 0) {
            const novos = [...prev];
            const descAtVista = novos[idx].desconto_percentual || 0;
            novos[idx] = {
              ...novos[idx],
              qtd: item.qtd,
              prunit: item.prunit,
              prvenda_original: item.prvenda_original ?? novos[idx].prvenda_original,
              desconto_percentual: descAtVista,
              total_item: totalItemVenda(item.qtd, item.prunit, descAtVista),
              demanda: item.demanda ?? novos[idx].demanda ?? 'S',
              qtdpnd: item.qtdpnd ?? novos[idx].qtdpnd ?? 0,
              promocao: item.promocao ?? novos[idx].promocao ?? null,
              promoAtiva: item.promoAtiva ?? novos[idx].promoAtiva ?? false,
            };
            return novos;
          }
          return [{ ...item, _novo: true, desconto_percentual: 0, demanda: item.demanda ?? 'S', qtdpnd: item.qtdpnd ?? 0, promocao: item.promocao ?? null, promoAtiva: item.promoAtiva ?? false }, ...prev];
        });
        // Calcular impostos em background
        if (clienteSelecionado?.codcli) {
          const descAtual = itensGrid.find((r) => r.codprod === item.codprod)?.desconto_percentual || 0;
          calcularImpostoItem({ ...item, desconto_percentual: descAtual }).then(itemComImposto => {
            setItensGrid((prev) => prev.map(r => r.codprod === item.codprod ? { ...r, impostos: itemComImposto.impostos, total_com_impostos: itemComImposto.total_com_impostos, campos_fiscais: itemComImposto.campos_fiscais } : r));
          });
        }
      }
    });
  }, [clienteSelecionado, calcularImpostoItem, itensGrid]);

  // Atualizar preços dos itens do carrinho por tipo de preço + recalcular impostos
  const atualizarPrecosCarrinho = useCallback((tipoPreco: string) => {
    setItensGrid((prev) => {
      if (prev.length === 0) return prev;
      const codprods = prev.map(i => i.codprod);
      api.post('/api/vendas/postgresql/atualizarPrecos', { codprods, tipoPreco })
        .then(res => {
          const precos = res.data?.precos || {};
          setItensGrid(p => {
            const atualizados = p.map(item => {
              const novoPreco = Number(precos[item.codprod]) || 0;
              if (novoPreco > 0) {
                const desc = Number(item.desconto_percentual) || 0;
                // item com a promoção ligada: o desconto é refeito sobre a tabela nova
                const prunit = itemParaRegra({ ...item, prvenda_original: novoPreco }).precoPromocao ?? novoPreco;
                return { ...item, prvenda_original: novoPreco, prunit, total_item: totalItemVenda(item.qtd, prunit, desc) };
              }
              return item;
            });
            // Recalcular impostos com os novos preços
            atualizados.forEach(item => {
              calcularImpostoItem(item).then(imp => {
                setItensGrid(pr => pr.map(r => r.codprod === item.codprod ? { ...r, impostos: imp.impostos, total_com_impostos: imp.total_com_impostos, campos_fiscais: imp.campos_fiscais } : r));
              });
            });
            return atualizados;
          });
        })
        .catch(() => {});
      return prev;
    });
  }, [calcularImpostoItem]);

  // Trocou o cliente: confere a promoção dos itens que já estão na grade. A que não vale para
  // este cliente sai do item, e o preço volta para o da tabela.
  const codcliPromo = String(clienteSelecionado?.codcli || '').trim();
  useEffect(() => {
    const codprods = itensGrid.map((i: any) => i.codprod);
    if (!codcliPromo || !codprods.length) return;
    let vivo = true;
    api.post('/api/produtos/verificar-promocao-batch', { codprods, codcli: codcliPromo })
      .then((res) => {
        if (!vivo) return;
        const mapa = res.data || {};
        setItensGrid((prev: any[]) => prev.map((item) => {
          if (!codprods.includes(item.codprod)) return item;
          const promocao = mapa[item.codprod] || null;
          if (!item.promoAtiva) return { ...item, promocao };
          if (promocao && promocao.id_promocao_item === item.promocao?.id_promocao_item
            && !foraDoLimite(limiteDaPromocao(promocao), Number(item.qtd) || 0, promoNosOutros(prev, item))) return { ...item, promocao };
          const prunit = Number(item.prvenda_original) || Number(item.prunit);
          const novo = { ...item, promocao, promoAtiva: false, prunit, total_item: totalItemVenda(item.qtd, prunit, item.desconto_percentual) };
          calcularImpostoItem(novo).then((imp) => {
            if (vivo) setItensGrid((pr: any[]) => pr.map((r) => r.codprod === item.codprod ? { ...r, impostos: imp.impostos, total_com_impostos: imp.total_com_impostos, campos_fiscais: imp.campos_fiscais } : r));
          });
          return novo;
        }));
      })
      .catch(() => {});
    return () => { vivo = false; };
    // só quando muda o cliente
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codcliPromo]);

  // Venda copiada: depois que o cliente foi completado, atualiza os preços pela tabela dele.
  useEffect(() => {
    const tipo = precosCopiaPendentesRef.current;
    if (tipo === null || !clienteSelecionado?.cpfcgc) return;
    precosCopiaPendentesRef.current = null;
    atualizarPrecosCarrinho(tipo);
  }, [clienteSelecionado, atualizarPrecosCarrinho]);

  const handleRemoverItem = useCallback((codprod: string) => {
    setItensGrid((prev) => prev.filter((r) => r.codprod !== codprod));
    toast({ title: `Item ${codprod} removido.` });
  }, [toast]);

  // ---------- AG Grid helpers ----------
  const fmtMoeda = (v: any) => v != null ? `R$ ${Number(v).toFixed(2)}` : '-';
  const fmtPerc = (v: any) => v != null ? `${parseFloat(Number(v).toFixed(2))}%` : '-';

  const onItemCellChanged = useCallback((event: CellValueChangedEvent) => {
    const field = event.colDef.field;
    const rowIndex = event.rowIndex;
    if (rowIndex == null || !field) return;
    // Regra de preço: abaixo do mínimo permitido volta para o mínimo (editar desativa a promoção)
    let precoEditado = Math.max(Number(event.newValue) || 0, 0);
    if (field === 'prunit' && event.data) {
      const min = precoMinimoPermitido(permPreco, regraTabela, itemParaRegra({ ...event.data, promoAtiva: false }));
      if (precoEditado < min - 0.005) {
        const av = avaliarPreco(permPreco, regraTabela, { ...itemParaRegra({ ...event.data, promoAtiva: false }), preco: precoEditado });
        toast({ title: `Preço ajustado para ${brl(min)}`, description: av.motivo, variant: 'destructive' });
        precoEditado = min;
      }
    }
    // Promoção ligada: acima do limite a quantidade volta para o máximo; abaixo do mínimo a promoção desliga
    let qtdEditada = Number(event.newValue) || 0;
    let desligarPromo = false;
    if (field === 'qtd' && event.data?.promoAtiva && event.data?.promocao) {
      const fora = foraDoLimite(limiteDaPromocao(event.data.promocao), qtdEditada, promoNosOutros(itensGrid, event.data));
      if (fora) {
        const cabe = fora.tipo === 'maximo' && (fora.maximo ?? 0) >= limiteDaPromocao(event.data.promocao).minimo;
        if (cabe) qtdEditada = fora.maximo!;
        else desligarPromo = true;
        toast({
          title: cabe ? `Quantidade ajustada para ${qtdEditada}` : 'Promoção desativada neste item',
          description: cabe ? `${fora.texto} Para vender mais, desative a promoção do item (P).` : `${fora.texto} O preço voltou ao da tabela.`,
          variant: 'destructive',
        });
      }
    }
    const precoSemPromo = Number(event.data?.prvenda_original) || Number(event.data?.prunit) || 0;
    setItensGrid((prev) => {
      const novos = [...prev];
      const idx = prev.findIndex((r) => r.codprod === event.data?.codprod); // a grade pode estar ordenada
      if (idx < 0) return prev;
      const row = { ...novos[idx] };

      if (field === 'qtd') {
        row.qtd = qtdEditada;
        if (desligarPromo) {
          row.promoAtiva = false;
          row.prunit = precoSemPromo;
        }
      } else if (field === 'prunit') {
        row.prunit = precoEditado;
      } else if (field === 'desconto_percentual') {
        row.desconto_percentual = percentualVista(event.newValue);
      }

      // Promoção e desconto à vista são mutuamente exclusivos
      if (row.promoAtiva && row.promocao) {
        if (field === 'desconto_percentual') {
          // Aplicou desconto → desativa promo e volta preço original
          row.promoAtiva = false;
          row.prunit = Number(row.prvenda_original) || row.prunit;
        } else if (field === 'prunit') {
          // Editou preço → desativa promo (preço já é o novo digitado)
          row.promoAtiva = false;
        }
      }
      if (row.desconto_percentual > 0 && row.promoAtiva) {
        // Segurança: nunca ter os dois ativos ao mesmo tempo
        row.promoAtiva = false;
        row.prunit = Number(row.prvenda_original) || row.prunit;
      }

      // Desconto à vista não passa da margem mínima da tabela do cliente
      const margem = precoMargemMinima(regraTabela, Number(row.custo) || 0, (row.origem || 'N') === 'S');
      row.desconto_percentual = limitarDescontoVista(row.prunit, row.desconto_percentual, margem, temMPV);
      row.total_item = totalItemVenda(row.qtd, row.prunit, row.desconto_percentual);

      novos[idx] = row;
      return novos;
    });
    // Recalcular impostos em background após edição de qtd ou preço
    if (field === 'qtd' || field === 'prunit' || field === 'desconto_percentual') {
      const rowData = event.data;
      if (rowData) {
        const qtd = field === 'qtd' ? qtdEditada : rowData.qtd;
        const prunit = field === 'prunit' ? precoEditado : desligarPromo ? precoSemPromo : rowData.prunit;
        const margem = precoMargemMinima(regraTabela, Number(rowData.custo) || 0, (rowData.origem || 'N') === 'S');
        recalcularImposto({ ...rowData, qtd, prunit, desconto_percentual: limitarDescontoVista(prunit, rowData.desconto_percentual, margem, temMPV) });
      }
    }
  }, [temMPV, permPreco, regraTabela, toast, recalcularImposto, itensGrid]);

  const ProdutoCellRenderer = useCallback((props: any) => {
    const d = props.data;
    if (!d) return null;
    return (
      <div style={{ lineHeight: 1.4, padding: '4px 8px', width: '100%', textAlign: 'left' }}>
        <div title={d.descr || ''} style={{ fontWeight: 600, fontSize: 13, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' as const, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'normal', wordBreak: 'break-word' }}>{d.descr || '-'}</div>
        <div style={{ fontSize: 11, color: '#6b7280', display: 'flex', alignItems: 'center', gap: 4 }}>
          <img src={d.origem === 'N' ? '/images/brasil.png' : '/images/importado.png'} alt={d.origem === 'N' ? 'Nacional' : 'Importado'} style={{ width: 16, height: 11, objectFit: 'contain' }} />
        </div>
      </div>
    );
  }, []);

  const DeleteItemRenderer = useCallback((props: any) => {
    const codprod = props.data?.codprod;
    if (!codprod) return null;
    return (
      <button onClick={() => handleRemoverItem(codprod)} className="p-1 text-red-500 hover:text-red-700 hover:bg-red-50 rounded" title="Remover item">
        <Trash2 size={15} />
      </button>
    );
  }, [handleRemoverItem]);

  const itensColumnDefs = useMemo((): any[] => [
    { headerName: '', field: '_delete', width: 40, maxWidth: 40, sortable: false,
      cellStyle: { display: 'flex', alignItems: 'center', justifyContent: 'center' },
      cellRendererSelector: () => ({ component: DeleteItemRenderer }),
      headerComponent: () => (
        <button onClick={() => { if (itensGrid.length > 0) setConfirmDeleteAll(true); }}
          className="p-0.5 text-red-400 hover:text-red-600" title="Remover todos os itens">
          <Trash2 size={14} />
        </button>
      ),
    },
    { headerName: 'Ref', field: 'ref', width: 100, editable: true,
      cellStyle: { backgroundColor: '#dbeafe', fontWeight: 600 },
    },
    { headerName: 'Promo', field: 'promoAtiva', width: 65, minWidth: 50, sortable: false,
      // o valor muda junto com a promoção do item: senão a grade não redesenha o P ao trocar de cliente
      valueGetter: (p: any) => (p.data?.promocao ? `${p.data.promocao.id_promocao_item}|${!!p.data.promoAtiva}|${faixaPromocao(limiteDaPromocao(p.data.promocao))}` : ''),
      cellStyle: { display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' },
      cellRenderer: (p: any) => {
        if (!p.data?.promocao) return null;
        const ativa = p.data?.promoAtiva;
        const faixa = faixaPromocao(limiteDaPromocao(p.data.promocao));
        return (
          <span title={`${p.data.promocao.nome_promocao || 'Promoção'}${faixa ? ` (${faixa})` : ''} — clique para ${ativa ? 'desativar' : 'ativar'}`}
            className={`inline-flex items-center justify-center w-5 h-5 text-[9px] font-bold rounded-full ${ativa ? 'text-white bg-green-500' : 'text-gray-400 bg-gray-200 dark:bg-zinc-700'}`}>
            P
          </span>
        );
      },
    },
    { headerName: 'Produto', field: 'descr', flex: 2, minWidth: 150, autoHeight: true,
      editable: temRIV,
      cellStyle: temRIV
        ? { textAlign: 'left', justifyContent: 'flex-start', alignItems: 'flex-start', padding: 0, backgroundColor: '#dbeafe' }
        : { textAlign: 'left', justifyContent: 'flex-start', alignItems: 'flex-start', padding: 0 },
      cellRendererSelector: () => ({ component: ProdutoCellRenderer }),
    },
    { headerName: 'Marca', field: 'marca_nome', flex: 1, minWidth: 80, autoHeight: true,
      cellRenderer: (p: any) => {
        const val = p.value || '-';
        return <div title={val} style={{ lineHeight: 1.3, padding: '4px 0', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' as const, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'normal', wordBreak: 'break-word', fontSize: 12 }}>{val}</div>;
      },
    },
    { headerName: 'Estoque', field: 'estoque', width: 80, minWidth: 80,
      cellStyle: { fontWeight: 600, color: '#2563eb' },
    },
    { headerName: 'Qtd', field: 'qtd', width: 60, editable: true,
      cellStyle: { backgroundColor: '#dbeafe', fontWeight: 600 },
      valueParser: (p: any) => parseInt(String(p.newValue)) || 0,
    },
    { headerName: 'Preço Tabela', field: 'prvenda_original', width: 100, valueFormatter: (p: any) => (Number(p.value) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) },
    { headerName: clienteSelecionado?.tipoPreco ? `Preço ${clienteSelecionado.tipoPreco}` : 'Preço Vendido', field: 'prunit', width: 110, editable: true,
      cellStyle: { backgroundColor: '#dbeafe', fontWeight: 600 },
      cellEditor: CurrencyEditor,
      cellRenderer: (p: any) => {
        const prunit = Number(p.value) || 0;
        const original = Number(p.data?.prvenda_original) || 0;
        const editado = original > 0 && Math.abs(prunit - original) > 0.01;
        const abaixo = prunit < original;
        return (
          <span style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
            {prunit.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
            {editado ? (
              <span style={{ fontSize: 10, color: abaixo ? '#dc2626' : '#16a34a' }}>{abaixo ? '▼' : '▲'}</span>
            ) : null}
          </span>
        );
      },
    },
    { headerName: 'Desc. à Vista', field: 'desconto_percentual', width: 85, editable: podeDescVista, sortable: false,
      cellStyle: { backgroundColor: '#f5f3ff', fontWeight: 600 },
      valueFormatter: (p: any) => fmtPerc(p.value),
    },
    { headerName: 'Total c/ Imp.', field: 'total_com_impostos', width: 100,
      cellStyle: { fontWeight: 500, color: '#6b7280' },
      valueGetter: (p: any) => {
        const d = p.data;
        if (!d) return 0;
        return Number(d.total_com_impostos || d.total_item || 0);
      },
      cellRenderer: (p: any) => {
        const d = p.data;
        if (!d) return '-';
        const imp = d.impostos;
        const val = Number(d.total_com_impostos || d.total_item || 0);
        const title = imp ? `ICMS: R$ ${(imp.valorICMS || 0).toFixed(2)}\nIPI: R$ ${(imp.valorIPI || 0).toFixed(2)}\nST: R$ ${(imp.valorICMS_Subst || 0).toFixed(2)}\nPIS: R$ ${(imp.valorPIS || 0).toFixed(2)}\nCOFINS: R$ ${(imp.valorCOFINS || 0).toFixed(2)}\nTotal Imp: R$ ${(imp.valorImpostos || 0).toFixed(2)}` : '';
        return <span title={title} style={{ cursor: imp ? 'help' : 'default' }}>{fmtMoeda(val)}</span>;
      },
    },
    { headerName: 'Subtotal', field: 'total_item', width: 100,
      cellStyle: { fontWeight: 700, color: '#16a34a' },
      valueFormatter: (p: any) => (Number(p.value) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }),
    },
  ], [clienteSelecionado?.tipoPreco, temRIV, podeDescVista]);

  // ---------- Cálculos ----------
  const totalVenda = itensGrid.reduce((acc, i) => acc + (Number(i.total_item) || 0), 0);
  const totalItens = itensGrid.length;

  // Desconto à vista ativo em algum item → força "À VISTA"
  const temDescontoAvista = useMemo(() => itensGrid.some(i => (Number(i.desconto_percentual) || 0) > 0), [itensGrid]);
  const todosDescontoAvista = useMemo(() => itensGrid.length > 0 && itensGrid.every(i => (Number(i.desconto_percentual) || 0) > 0), [itensGrid]);

  // Buscar opções de prazo quando totalVenda muda
  const prazoFetchRef = useRef<any>(null);
  useEffect(() => {
    if (prazoFetchRef.current) clearTimeout(prazoFetchRef.current);
    if (totalVenda <= 0) { setOpcoesPrazo([]); return; }
    prazoFetchRef.current = setTimeout(() => {
      api.post('/api/vendas/tabelaPrazos', { valor: totalVenda })
        .then(r => { if (r.data?.opcoes) setOpcoesPrazo(r.data.opcoes); })
        .catch(() => {});
    }, 500);
  }, [totalVenda]);

  // Classe de pagamento do cliente (V, D, Z = forçar à vista)
  const claspgto = useMemo(() => String(clienteSelecionado?.claspgto || '').trim().toUpperCase(), [clienteSelecionado]);
  // Validação financeira via API (equivalente REGRAS_VENDAS.SUBMETER_REGRA do Oracle)
  const [restricaoFinanceira, setRestricaoFinanceira] = useState<{ passou: string; mensagem: string; status?: string } | null>(null);
  const validarCreditoRef = useRef<any>(null);
  const clienteAnteriorRef = useRef<string | null>(null);
  useEffect(() => {
    if (validarCreditoRef.current) clearTimeout(validarCreditoRef.current);
    const codcliAtual = clienteSelecionado?.codcli || clienteSelecionado?.CODCLI || null;
    if (!codcliAtual) { setRestricaoFinanceira(null); clienteAnteriorRef.current = null; return; }
    // Só limpa imediatamente quando TROCA de cliente, não quando muda valor/forma
    if (codcliAtual !== clienteAnteriorRef.current) {
      setRestricaoFinanceira(null);
      clienteAnteriorRef.current = codcliAtual;
    }
    validarCreditoRef.current = setTimeout(() => {
      const codcli = clienteSelecionado.codcli || clienteSelecionado.CODCLI;
      api.post('/api/vendas/postgresql/validarCredito', {
        codcli,
        valorSolicitado: totalVenda,
        formaPagamento: fPagamento ? (opcoesFP.find(f => f.id === fPagamento)?.descricao || fPagamento) : '',
      }).then(r => {
        setRestricaoFinanceira(r.data);
      }).catch(() => setRestricaoFinanceira(null));
    }, 300);
  }, [clienteSelecionado, totalVenda, fPagamento]);

  const clienteBloqueado = restricaoFinanceira?.passou === 'NOK';

  // ---------- Solicitação de crédito ao Financeiro (migration 116) ----------
  // Cliente com atraso / sem saldo para prazo: a venda vira orçamento e o vendedor pede o crédito.
  // A aprovação cria um crédito temporário, que entra no saldo (buscarCliente) e no validarCredito.
  const [solicitacaoCredito, setSolicitacaoCredito] = useState<SolicitacaoCredito | null>(null);
  const [modalCreditoOpen, setModalCreditoOpen] = useState(false);
  if (modalCreditoOpen) modaisAbertosRef.current = true; // atalhos da tela ficam parados com o modal aberto
  const codcliCredito = String(clienteSelecionado?.codcli || clienteSelecionado?.CODCLI || '').trim();
  const codcliCreditoRef = useRef('');
  codcliCreditoRef.current = codcliCredito;
  const situacaoCreditoAntRef = useRef<string | null>(null);

  const carregarSolicitacaoCredito = useCallback(async (codcli: string) => {
    try {
      const r = await fetch(`/api/vendas/solicitacao-credito?codcli=${encodeURIComponent(codcli)}`);
      const d = await r.json();
      if (codcliCreditoRef.current !== codcli) return; // trocou de cliente no meio
      setSolicitacaoCredito(d?.solicitacao || null);
    } catch { /* sem aviso: só informativo */ }
  }, []);

  const recarregarSaldoCliente = useCallback(async (codcli: string) => {
    try {
      const res = await api.post('/api/vendas/postgresql/buscarCliente', { descricao: codcli, pagina: 0, tamanhoPagina: 1 });
      const cli = (res.data?.data || [])[0];
      if (!cli || String(cli.CODCLI || cli.codcli || '').trim() !== codcli) return;
      const saldo = Number(cli.LIMITE_DISPONIVEL || cli.limite_disponivel || 0);
      setClienteSelecionado((prev: any) => (prev && String(prev.codcli || '').trim() === codcli && Number(prev.saldo) !== saldo ? { ...prev, saldo } : prev));
    } catch { /* mantém o saldo atual */ }
  }, []);

  useEffect(() => {
    setSolicitacaoCredito(null);
    situacaoCreditoAntRef.current = null;
    if (codcliCredito) carregarSolicitacaoCredito(codcliCredito);
  }, [codcliCredito, carregarSolicitacaoCredito]);

  // Pendente: confere a cada 30 s se o Financeiro já respondeu
  useEffect(() => {
    if (solicitacaoCredito?.situacao !== 'PENDENTE' || !codcliCredito) return;
    const t = setInterval(() => carregarSolicitacaoCredito(codcliCredito), 30000);
    return () => clearInterval(t);
  }, [solicitacaoCredito?.situacao, codcliCredito, carregarSolicitacaoCredito]);

  // Aprovada: atualiza o saldo (o crédito temporário acabou de ser criado) e avisa
  useEffect(() => {
    const sit = solicitacaoCredito?.situacao || null;
    const ant = situacaoCreditoAntRef.current;
    situacaoCreditoAntRef.current = sit;
    if (!solicitacaoCredito || !codcliCredito) return;
    if (sit === 'APROVADA') {
      recarregarSaldoCliente(codcliCredito);
      if (ant === 'PENDENTE') {
        const ate = String(solicitacaoCredito.validade || '').split('-').reverse().join('/');
        const valorAprov = Number(solicitacaoCredito.valor_aprovado || 0);
        toast(valorAprov > 0
          ? { title: 'Crédito aprovado pelo Financeiro', description: `R$ ${valorAprov.toFixed(2)} até ${ate}. Já pode finalizar a venda.` }
          : { title: 'Atraso liberado pelo Financeiro', description: `Sem crédito adicional, até ${ate}. Já pode finalizar a venda.` });
      }
    } else if (sit === 'RECUSADA' && ant === 'PENDENTE') {
      toast({ title: 'Solicitação de crédito recusada', description: solicitacaoCredito.resposta || '', variant: 'destructive' });
    }
  }, [solicitacaoCredito, codcliCredito, recarregarSaldoCliente, toast]);

  const creditoAprovadoVigente = solicitacaoCredito?.situacao === 'APROVADA' && !!solicitacaoCredito.vigente;

  // A solicitação vira UTILIZADA no servidor, quando a venda consome o crédito (finalizarVenda).
  const clienteTempAvista = useMemo(() => String(clienteSelecionado?.statusCli || '').trim() === '4', [clienteSelecionado]);
  const isClienteBalcao = useMemo(() => String(clienteSelecionado?.codcli || '').trim() === '99999', [clienteSelecionado]);

  // À vista forçado: classe V/D, desconto à vista
  // Z = cobrança judicial (bloqueia, não força à vista)
  // I = inativo (bloqueia, não força à vista)
  const avistaForcado = useMemo(() => {
    if (!clienteSelecionado) return false;
    if (temDescontoAvista) return true;
    if (['V', 'D'].includes(claspgto)) return true;
    if (clienteTempAvista) return true;
    return false;
  }, [temDescontoAvista, clienteSelecionado, claspgto, clienteTempAvista]);

  // Motivo do à vista forçado (para montar obsfat no padrão Delphi)
  const avistaMotivo = useMemo(() => {
    if (!clienteSelecionado) return '';
    if (claspgto === 'Z') return 'Z';
    if (claspgto === 'V') return 'V';
    if (claspgto === 'D') return 'D';
    if (clienteTempAvista) return 'V'; // status 4 = temp à vista, usa (V)
    return 'VE'; // vendedor escolheu
  }, [clienteSelecionado, claspgto, clienteTempAvista]);

  // À vista determinado pela FORMA DE PAGAMENTO (não pelo prazo)
  const isAvista = useMemo(() => {
    if (avistaForcado) return true;
    if (!fPagamento) return false;
    const desc = (opcoesFP.find(f => f.id === fPagamento)?.descricao || '').toUpperCase();
    return desc.includes('DINHEIRO') || desc.includes('PIX') || desc.includes('DEBITO') || desc.includes('DÉBITO');
  }, [avistaForcado, fPagamento, opcoesFP]);

  // Auto-set transportadora "CLIENTE RETIRA" para classe V (sem status 4)
  useEffect(() => {
    if (claspgto === 'V' && !clienteTempAvista) {
      setTransporteSel({ CODTPTRANSP: '001', DESCR: 'CLIENTE RETIRA' });
    }
  }, [claspgto, clienteTempAvista]);

  // ---------- Cartão de crédito ----------
  const isCartaoCredito = useMemo(() => {
    if (!fPagamento) return false;
    const desc = (opcoesFP.find(f => f.id === fPagamento)?.descricao || '').toUpperCase();
    return desc.includes('CREDITO') || desc.includes('CRÉDITO');
  }, [fPagamento, opcoesFP]);

  // ---------- Boleto ----------
  const isBoleto = useMemo(() => {
    if (!fPagamento) return false;
    const desc = (opcoesFP.find(f => f.id === fPagamento)?.descricao || '').toUpperCase();
    return desc.includes('BOLETO');
  }, [fPagamento, opcoesFP]);

  // Prazo bloqueado por regra do cliente — independente da forma de pagamento
  // Usa dados do cliente direto, não a resposta da API (que varia conforme forma)
  const saldoCliente = useMemo(() => {
    if (!clienteSelecionado) return 0;
    return Number(clienteSelecionado.saldo || 0);
  }, [clienteSelecionado]);

  const prazoBloqueado = useMemo(() => {
    if (!clienteSelecionado) return false;
    if (avistaForcado) return true; // classe V/D, desconto à vista
    if (totalVenda > 0 && saldoCliente < totalVenda) return true; // sem crédito pra prazo
    return false;
  }, [clienteSelecionado, avistaForcado, totalVenda, saldoCliente]);

  const prazoBloqueadoMsg = useMemo(() => {
    if (!clienteSelecionado) return '';
    if (['V', 'D'].includes(claspgto)) return `Cliente à vista obrigatório (${claspgto})`;
    if (temDescontoAvista) return 'Desconto à vista aplicado';
    if (totalVenda > 0 && saldoCliente < totalVenda) return 'Sem crédito para prazo';
    return '';
  }, [clienteSelecionado, claspgto, temDescontoAvista, restricaoFinanceira]);

  // Prazo desabilitado: por regra, por fechamento na semana, ou por forma que não é boleto
  const prazoDesabilitado = useMemo(() => {
    if (prazoBloqueado) return true;
    if (prazo === 'FECHAMENTO NA SEMANA') return true;
    // Se tem forma selecionada e NÃO é boleto → prazo desabilitado (à vista)
    if (fPagamento && !isBoleto) return true;
    return false;
  }, [prazoBloqueado, prazo, fPagamento, isBoleto]);

  // Forma de pagamento controla o prazo:
  // - Boleto → ativa prazo (usuário escolhe)
  // - Qualquer outra (dinheiro, pix, débito, crédito) → prazo = "À VISTA", limpa prazos
  // - Fechamento na semana → limpa forma de pagamento
  // Orçamento reaberto (Central de Vendas, solicitação de crédito) guarda a forma pelo NOME
  // ("BOLETO"); a tela trabalha com o id de dbtipo_documento. Sem isso isBoleto ficava falso,
  // o efeito abaixo apagava o prazo salvo e o Prazo aparecia travado em "À VISTA".
  useEffect(() => {
    if (!fPagamento || !opcoesFP.length) return;
    if (opcoesFP.some(f => f.id === fPagamento)) return;
    const alvo = String(fPagamento).trim().toUpperCase();
    const fp = opcoesFP.find(f => (f.descricao || '').trim().toUpperCase() === alvo);
    if (fp) setFPagamento(fp.id);
  }, [fPagamento, opcoesFP]);

  useEffect(() => {
    if (!fPagamento) return;
    // Só decide depois que as formas carregaram e a forma é um id conhecido (senão apagaria o prazo salvo).
    if (!opcoesFP.length || !opcoesFP.some(f => f.id === fPagamento)) return;
    if (isBoleto) {
      // Boleto: prazo fica livre para o usuário escolher
      return;
    }
    // Qualquer outra forma: limpa prazo (é à vista)
    if (prazo && prazo !== 'FECHAMENTO NA SEMANA') {
      setPrazo(''); setPrazosArray([]);
    }
  }, [fPagamento, isBoleto]);

  // Cliente precisa solicitar crédito (saldo insuficiente + prazo não é à vista + NÃO é cartão)
  const precisaCreditoExtra = useMemo(() => {
    if (!clienteSelecionado || totalVenda <= 0) return false;
    if (isCartaoCredito) return false; // cartão não consome limite de crédito
    return Number(clienteSelecionado.saldo || 0) - totalVenda < 0 && !isAvista;
  }, [clienteSelecionado, totalVenda, isAvista, isCartaoCredito]);

  // Formas de pagamento visíveis: DINHEIRO, PIX, DÉBITO, CRÉDITO + BOLETO (só se cliente tem crédito para prazo)
  const opcoesFPFiltradas = useMemo(() => {
    if (!opcoesFP.length) return [];
    return opcoesFP.filter(fp => {
      const d = (fp.descricao || '').toUpperCase();
      if (d.includes('BOLETO')) return !prazoBloqueado; // Boleto só para quem pode comprar a prazo
      return d.includes('DINHEIRO') || d === 'PIX' || d.includes('DEBITO') || d.includes('DÉBITO') || d.includes('CREDITO') || d.includes('CRÉDITO');
    });
  }, [opcoesFP, prazoBloqueado]);

  // Forma de pagamento travada quando já tem prazo definido (não pode mudar FP depois de definir prazo)
  const fpTravadoBoleto = useMemo(() => {
    if (!prazo || prazo === 'FECHAMENTO NA SEMANA') return false;
    return isBoleto && prazosArray.length > 0;
  }, [prazo, isBoleto, prazosArray]);

  const fpFiltradosPorBusca = useMemo(() => {
    if (!buscaFP.trim()) return opcoesFPFiltradas;
    const v = buscaFP.toUpperCase();
    return opcoesFPFiltradas.filter(fp => (fp.descricao || '').toUpperCase().includes(v));
  }, [opcoesFPFiltradas, buscaFP]);

  // ---------- Cartão de crédito ----------

  const maxParcelasCartao = useMemo(() => {
    if (!isCartaoCredito || totalVenda <= 0) return 1;
    return Math.max(1, Math.min(10, Math.floor(totalVenda / 100)));
  }, [isCartaoCredito, totalVenda]);

  // Reset parcelas quando muda forma de pagamento ou excede max
  useEffect(() => {
    if (!isCartaoCredito) { setParcelasCartao(0); return; }
    if (parcelasCartao === 0) setParcelasCartao(1);
    if (parcelasCartao > maxParcelasCartao) setParcelasCartao(maxParcelasCartao);
  }, [isCartaoCredito, maxParcelasCartao]);

  // Texto do obsfat montado automaticamente (mesmo padrão Delphi)
  const obsfatTexto = useMemo(() => {
    const fpDesc = fPagamento ? (opcoesFP.find(f => f.id === fPagamento)?.descricao || '') : '';
    const fpUpper = fpDesc.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

    if (isCartaoCredito && parcelasCartao > 0) {
      return `CARTAO DE CREDITO ${String(parcelasCartao).padStart(2, '0')}x`;
    }
    if (isAvista) {
      const motivo = avistaMotivo || 'VE';
      if (motivo === 'Z') return 'A VISTA (Z) - DINHEIRO';
      return `A VISTA (${motivo})`;
    }
    if (prazo === 'FECHAMENTO NA SEMANA') return 'FECHAMENTO NA SEMANA';
    if (isBoleto && prazo) return `BOLETO ${prazo}`;
    if (isBoleto) return 'BOLETO';
    if (fpDesc) return fpDesc;
    return '';
  }, [fPagamento, opcoesFP, isCartaoCredito, parcelasCartao, isAvista, avistaMotivo, isBoleto, prazo]);

  // ---------- Status da venda ----------
  const statusVenda = useMemo(() => {
    if (!clienteSelecionado || totalItens === 0) return 'RASCUNHO';

    // Bloqueio financeiro: cliente com atraso acima do permitido. Cartão e à vista isentam;
    // crédito aprovado pelo Financeiro (ou temporário que cobre a venda: validarCredito OK) libera.
    if (!isCartaoCredito && !isAvista && !creditoAprovadoVigente && restricaoFinanceira?.passou !== 'OK') {
      const diasAtraso = Number(clienteSelecionado.diasAtrasado || 0);
      const limAtraso = Number(clienteSelecionado.limiteAtraso || 0);
      if (diasAtraso > 0 && diasAtraso > limAtraso) return 'BLOQUEIO_FINANCEIRO';
    }

    // Bloqueio por preço: sem permissão, tabela "Editar preço" = S, preço reduzido até a margem
    if (itensGrid.some(i => avaliarPreco(permPreco, regraTabela, itemParaRegra(i)).situacao === 'liberacao')) return 'BLOQUEIO_PRECO';

    return 'LIBERADA';
  }, [clienteSelecionado, totalItens, itensGrid, permPreco, regraTabela, isCartaoCredito, isAvista, creditoAprovadoVigente, restricaoFinanceira]);

  // Solicitar crédito: atraso / sem saldo para prazo (o validarCredito recusa a prazo) e não é
  // cliente balcão nem "somente à vista".
  const restricaoDeCredito = restricaoFinanceira?.passou === 'NOK'
    && ['Títulos Atrasados', 'Sem Crédito'].includes(String(restricaoFinanceira?.status || ''));
  const atrasoAcimaPermitido = !!clienteSelecionado
    && Number(clienteSelecionado.diasAtrasado || 0) > Math.max(Number(clienteSelecionado.limiteAtraso || 0), 0);
  const semSaldoParaPrazo = totalVenda > 0 && saldoCliente < totalVenda;
  const podeSolicitarCredito = !!clienteSelecionado && totalItens > 0 && totalVenda >= 30
    && !isClienteBalcao && !avistaForcado
    && (restricaoDeCredito || statusVenda === 'BLOQUEIO_FINANCEIRO' || semSaldoParaPrazo);
  const temAtrasoParaCredito = restricaoFinanceira?.status === 'Títulos Atrasados' || (atrasoAcimaPermitido && !creditoAprovadoVigente);
  const motivoCredito: MotivoCredito = temAtrasoParaCredito && semSaldoParaPrazo ? 'ATRASO_SALDO'
    : temAtrasoParaCredito ? 'ATRASO' : 'SALDO';

  // Item com preço que a regra não aceita (ex.: rascunho antigo, cliente trocado para tabela que não deixa reduzir)
  const precoRecusado = useMemo(() => {
    for (const i of itensGrid) {
      const av = avaliarPreco(permPreco, regraTabela, itemParaRegra(i));
      if (av.situacao === 'recusado') return `PREÇO NÃO PERMITIDO: ${i.ref || i.codprod} — ${av.motivo || ''}`.toUpperCase();
    }
    return null;
  }, [itensGrid, permPreco, regraTabela]);

  // Mensagem de impedimento + disabled do botão — fonte única de verdade
  const MSG_BLOQUEIO_PRECO = 'PREÇO ABAIXO DA TABELA — SERÁ ENVIADA PARA ANÁLISE';
  const impedimentoVenda = useMemo(() => {
    if (!clienteSelecionado) return 'INFORME O CLIENTE';
    if (clienteBloqueado && restricaoDeCredito && solicitacaoCredito?.situacao === 'PENDENTE') {
      return `CRÉDITO SOLICITADO AO FINANCEIRO (Nº ${solicitacaoCredito.id}) — AGUARDANDO RESPOSTA`;
    }
    if (clienteBloqueado && restricaoDeCredito) {
      return `${String(restricaoFinanceira?.status === 'Títulos Atrasados' ? 'CLIENTE COM TÍTULO EM ATRASO' : 'CRÉDITO INSUFICIENTE PARA PRAZO')} — SOLICITE CRÉDITO AO FINANCEIRO OU VENDA À VISTA / CARTÃO`;
    }
    if (clienteBloqueado) return 'CLIENTE BLOQUEADO — CONSULTE O SETOR DE COBRANÇA';
    if (totalItens === 0) return 'ESCOLHA PRODUTOS!';
    if (totalVenda > 0 && totalVenda < 30) return 'VENDA MÍNIMA DE R$ 30,00';
    if (isClienteBalcao && totalVenda > 10000) return 'CLIENTE BALCÃO. LIMITE DE 10.000,00 EXCEDIDO.';
    if (isClienteBalcao && !isAvista && !isCartaoCredito) return 'CLIENTE BALCÃO. PAGAMENTO SOMENTE À VISTA OU C. CRÉDITO.';
    if (isCartaoCredito && parcelasCartao <= 0) return 'INFORME O PARCELAMENTO DO CARTÃO';
    // Forma de pagamento é obrigatória (antes a venda saía sem ela). Única exceção:
    // "FECHAMENTO NA SEMANA", que limpa a forma de propósito.
    if (!fPagamento && prazo !== 'FECHAMENTO NA SEMANA') return 'INFORME A FORMA DE PAGAMENTO';
    // Boleto é venda a prazo: não vale para cliente só à vista / sem crédito, e precisa
    // de prazo. (O boleto podia ficar de um rascunho anterior e a venda saía com BOLETO
    // sem prazo para cliente "Somente à vista".)
    if (isBoleto && prazoBloqueado) return `BOLETO NÃO PERMITIDO: ${prazoBloqueadoMsg || 'CLIENTE SOMENTE À VISTA'} — ESCOLHA OUTRA FORMA DE PAGAMENTO`;
    if (isBoleto && !prazo) return 'INFORME O PRAZO DO BOLETO';
    if (precoRecusado) return precoRecusado;
    if (statusVenda === 'BLOQUEIO_PRECO') return MSG_BLOQUEIO_PRECO;
    return null;
  }, [clienteSelecionado, clienteBloqueado, totalItens, totalVenda, isClienteBalcao, isAvista, isCartaoCredito, parcelasCartao, statusVenda, fPagamento, prazo, isBoleto, prazoBloqueado, prazoBloqueadoMsg, precoRecusado, restricaoDeCredito, restricaoFinanceira, solicitacaoCredito]);

  // Só o bloqueio de preço deixa seguir (vira "Solicitar Desbloqueio"); qualquer outro
  // impedimento — inclusive forma de pagamento — trava os dois botões.
  const vendaBloqueada = impedimentoVenda !== null && impedimentoVenda !== MSG_BLOQUEIO_PRECO;

  // ---------- Atalhos de teclado ----------
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const emInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (modaisAbertosRef.current) return;

      const dropdownAberto = dropdownAbertoRef.current;
      const estaNoGrid = gridWrapperRef.current?.contains(e.target as Node) || gridWrapperRef.current?.contains(document.activeElement as Node);

      // Tab fora do grid: usa navegarFocavel
      if (e.key === 'Tab' && !dropdownAberto && !estaNoGrid) {
        e.preventDefault();
        navegarFocavel(e.shiftKey ? 'prev' : 'next');
        return;
      }

      // ← → ↑ ↓ fora do grid: mesmo que Tab
      // Só bloqueia se input editável COM texto (cursor precisa mover)
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') && !dropdownAberto && !estaNoGrid) {
        const inputEl = e.target as HTMLInputElement;
        const inputEditavelComTexto = emInput && !inputEl?.readOnly && (inputEl?.value || '').length > 0;
        if (inputEditavelComTexto) return;
        e.preventDefault(); e.stopImmediatePropagation();
        navegarFocavel((e.key === 'ArrowRight' || e.key === 'ArrowDown') ? 'next' : 'prev');
        return;
      }

      // Ctrl+Z zoom
      if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') {
        if (emInput || (e.target as HTMLElement)?.isContentEditable) return;
        e.preventDefault(); e.stopImmediatePropagation();
        const rd = ultimaCelulaRef.current;
        if (rd) setZoomProduto({ codprod: rd.codprod, ref: rd.ref, descr: rd.descr });
        else toast({ title: 'Selecione um item na planilha' });
        return;
      }

      // Ctrl+D desconto à vista em todos
      if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'd') {
        e.preventDefault(); e.stopImmediatePropagation();
        descontoVistaTodosRef.current();
        return;
      }

      // Ctrl++ adicionar (funciona mesmo em input)
      if (e.ctrlKey && (e.key === '+' || e.key === '=' || e.key === 'Add')) {
        e.preventDefault(); e.stopImmediatePropagation();
        setAddItemOpen(true);
        return;
      }

      if (emInput) return;

      // F9 equivalentes
      if (e.key === 'F9') {
        e.preventDefault(); e.stopImmediatePropagation();
        const item = ultimaCelulaRef.current;
        if (item) {
          if (item.codgpe) { setProdutoEquivalente(item); setModalEquivalentes(true); }
          else {
            fetch(`/api/produtos/get/${item.codprod}`).then(r => r.json()).then(data => {
              const gpe = (data.codgpe || '').trim();
              if (gpe) { setProdutoEquivalente({ ...item, codgpe: gpe }); setModalEquivalentes(true); }
              else toast({ title: 'Produto sem grupo de equivalência' });
            }).catch(() => toast({ title: 'Erro ao buscar equivalência' }));
          }
        } else toast({ title: 'Selecione um item na planilha' });
        return;
      }

      // F10 histórico
      if (e.key === 'F10') {
        e.preventDefault(); e.stopImmediatePropagation();
        const item = ultimaCelulaRef.current;
        if (item) { setProdutoHist({ codprod: item.codprod, ref: item.ref, descr: item.descr }); setModalHistProduto(true); }
        else toast({ title: 'Selecione um item na planilha' });
        return;
      }

      // F3 vendedor
      if (e.key === 'F3') {
        e.preventDefault(); e.stopImmediatePropagation();
        if (temEV) vendedorInputRef.current?.focus();
        else toast({ title: 'Sem permissão para trocar vendedor' });
        return;
      }

      // F4 operador
      if (e.key === 'F4') {
        e.preventDefault(); e.stopImmediatePropagation();
        operadorInputRef.current?.focus();
        return;
      }
    };

    const clickHandler = (e: MouseEvent) => {
      if (modaisAbertosRef.current) return;
      const wrapper = gridWrapperRef.current;
      if (wrapper && !wrapper.contains(e.target as Node)) {
        gridRef.current?.api?.clearFocusedCell();
        ultimaCelulaRef.current = null;
      }
      // Fechar resultados cliente ao clicar fora
      if (resultadosRef.current && !resultadosRef.current.contains(e.target as Node) && clienteInputRef.current && !clienteInputRef.current.contains(e.target as Node)) {
        setShowResultadosCliente(false);
      }
    };

    window.addEventListener('keydown', handler, true);
    window.addEventListener('mousedown', clickHandler, true);
    return () => {
      window.removeEventListener('keydown', handler, true);
      window.removeEventListener('mousedown', clickHandler, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Toggle promoção: ativa → aplica desconto (zera desc à vista), desativa → volta preço original
  const togglePromo = (e: any) => {
    const novoEstado = !e.data.promoAtiva;
    const promo = e.data.promocao;
    const precoOriginal = Number(e.data.prvenda_original) || Number(e.data.prunit);
    let novoPreco = precoOriginal;
    let novoDesconto = Number(e.data.desconto_percentual) || 0;

    if (novoEstado && promo) {
      const fora = foraDoLimite(limiteDaPromocao(promo), Number(e.data.qtd) || 0, promoNosOutros(itensGrid, e.data));
      if (fora) {
        toast({ title: 'Promoção não aplicada', description: `${fora.texto} Ajuste a quantidade e clique no P de novo.`, variant: 'destructive' });
        return;
      }
      // Ativando promoção: aplica desconto da promoção + zera desconto à vista
      novoPreco = precoComPromocao(precoOriginal, promo.tipo_desconto_item || promo.tipo_desconto, promo.valor_desconto_item ?? promo.valor_desconto);
      novoDesconto = 0; // Promoção e desconto à vista são mutuamente exclusivos
    }

    const totalItem = totalItemVenda(e.data.qtd, novoPreco, novoDesconto);
    const updated = { ...e.data, promoAtiva: novoEstado, prunit: novoPreco, desconto_percentual: novoDesconto, total_item: totalItem };
    e.node.setData(updated);
    setItensGrid((prev: any[]) => prev.map((r) => r.codprod === updated.codprod ? { ...r, ...updated } : r));
    recalcularImposto(updated); // senão o Total c/ Imp. fica com o preço de antes
  };

  return (
    <ContextMenu onOpenChange={(aberto) => { if (aberto) setItemMenu(ultimaCelulaRef.current); }}>
      <ContextMenuTrigger asChild>
        <div className="nova-venda-v2 h-full flex flex-col flex-grow border border-gray-300 bg-white dark:bg-slate-900">
          {/* Mensagem de status */}
          {statusVenda === 'BLOQUEIO_PRECO' ? (
            <div className="px-4 py-2 bg-amber-50 dark:bg-amber-900/30 border-b border-amber-200 dark:border-amber-700 flex items-center gap-2">
              <AlertTriangle size={16} className="text-amber-600 shrink-0" />
              <span className="text-sm font-semibold text-amber-800 dark:text-amber-200">Venda bloqueada por preço — O preço de um ou mais itens foi alterado abaixo da tabela. A venda será enviada para análise de desbloqueio.</span>
            </div>
          ) : statusVenda === 'BLOQUEIO_FINANCEIRO' ? (
            <div className="px-4 py-2 bg-red-50 dark:bg-red-900/30 border-b border-red-200 dark:border-red-700 flex items-center gap-2">
              <AlertTriangle size={16} className="text-red-600 shrink-0" />
              <span className="text-sm font-semibold text-red-800 dark:text-red-200">Cliente com restrição financeira — O cliente possui atraso acima do limite permitido. Venda à vista / cartão, ou use “Solicitar Crédito”: a venda fica salva como orçamento e o pedido vai para o Financeiro.</span>
            </div>
          ) : null}
          {solicitacaoCredito ? (
            <div className={`px-4 py-1.5 border-b flex items-center gap-2 text-sm ${
              solicitacaoCredito.situacao === 'PENDENTE' ? 'bg-sky-50 dark:bg-sky-900/30 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200'
              : solicitacaoCredito.situacao === 'APROVADA' ? 'bg-green-50 dark:bg-green-900/30 border-green-200 dark:border-green-800 text-green-800 dark:text-green-200'
              : 'bg-red-50 dark:bg-red-900/30 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'}`}>
              {solicitacaoCredito.situacao === 'PENDENTE' ? <Clock size={15} className="shrink-0" />
                : solicitacaoCredito.situacao === 'APROVADA' ? <CheckCircle size={15} className="shrink-0" />
                : <AlertTriangle size={15} className="shrink-0" />}
              <span className="font-semibold">
                {solicitacaoCredito.situacao === 'PENDENTE'
                  ? `Crédito solicitado ao Financeiro (nº ${solicitacaoCredito.id}, R$ ${Number(solicitacaoCredito.valor_solicitado).toFixed(2)}${solicitacaoCredito.draft_id ? `, orçamento ${solicitacaoCredito.draft_id}` : ''}) — aguardando resposta.`
                  : solicitacaoCredito.situacao === 'APROVADA'
                    ? `${Number(solicitacaoCredito.valor_aprovado || 0) > 0
                        ? `Crédito aprovado pelo Financeiro: R$ ${Number(solicitacaoCredito.valor_aprovado || 0).toFixed(2)}`
                        : 'Atraso liberado pelo Financeiro (sem crédito adicional)'} até ${String(solicitacaoCredito.validade || '').split('-').reverse().join('/')}${solicitacaoCredito.resposta ? ` — ${solicitacaoCredito.resposta}` : ''}.`
                    : `Solicitação de crédito nº ${solicitacaoCredito.id} recusada pelo Financeiro${solicitacaoCredito.resposta ? `: ${solicitacaoCredito.resposta}` : '.'}`}
              </span>
            </div>
          ) : null}

          {/* Cabeçalho */}
          <div className="px-3 py-3 border-b border-gray-200 dark:border-zinc-700 bg-white dark:bg-slate-900">
            {/* Linha do armazém + cliente + vendedor + operador */}
            <div ref={cabecalhoRef} className="flex items-start gap-3">
              {/* Armazém */}
              <div className="w-[15%] relative min-w-[100px]">
                  {!selectedArmazem ? (
                    <Search size={14} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-700 z-10 pointer-events-none" />
                  ) : null}
                  <input type="text" readOnly tabIndex={0}
                    value={selectedArmazem ? selectedArmazem.label : ''}
                    onFocus={() => { if (!selectedArmazem && armazens.length === 1) { setSelectedArmazem(armazens[0]); } }}
                    onDoubleClick={() => { if (selectedArmazem) { startEdit('armazem', { armazem: selectedArmazem }); setSelectedArmazem(null); } }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' && editingField === 'armazem') { e.preventDefault(); cancelEdit(); return; }
                      if (selectedArmazem) { if (e.key === 'Enter') { e.preventDefault(); startEdit('armazem', { armazem: selectedArmazem }); setSelectedArmazem(null); } else navegarFocavel('next'); return; }
                      if (e.key === 'ArrowDown' && armazens.length > 0) {
                        e.preventDefault();
                        setSelectedArmazem(armazens[0]);
                      }
                      if (e.key === 'Enter' && armazens.length > 0) {
                        e.preventDefault();
                        setSelectedArmazem(armazens[0]);
                        setTimeout(() => navegarFocalvelRef.current?.('next'), 50);
                      }
                    }}
                    placeholder=" "
                    className={`${MI_INPUT} ${selectedArmazem ? 'bg-gray-100 dark:bg-zinc-900 cursor-default' : 'cursor-pointer'}`}
                  />
                  <label className={MI_LABEL}>Armazém</label>
              </div>

              {/* Busca cliente */}
              <div className="flex-1 relative min-w-[200px]">
                  {!clienteSelecionado ? (
                    <Search size={14} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-700 z-10 pointer-events-none" />
                  ) : null}
                  <input ref={clienteInputRef} tabIndex={0} type="text"
                    value={buscaCliente} readOnly={!!clienteSelecionado}
                    onChange={(e) => { if (!clienteSelecionado) { setBuscaCliente(e.target.value); setShowResultadosCliente(false); setResultadosCliente([]); } }}
                    onDoubleClick={() => { if (clienteSelecionado) { startEdit('cliente', { cliente: clienteSelecionado, buscaCliente, vendedor: vendedorSel, buscaVendedor }); setClienteSelecionado(null); setBuscaCliente(''); setVendedorSel({ codigo: '', nome: '' }); setBuscaVendedor(''); atualizarPrecosCarrinho('0'); } }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' && editingField === 'cliente') { e.preventDefault(); cancelEdit(); return; }
                      if (e.key === 'Enter') {
                        if (clienteSelecionado) { e.preventDefault(); startEdit('cliente', { cliente: clienteSelecionado, buscaCliente, vendedor: vendedorSel, buscaVendedor }); setClienteSelecionado(null); setBuscaCliente(''); setVendedorSel({ codigo: '', nome: '' }); setBuscaVendedor(''); atualizarPrecosCarrinho('0'); return; }
                        if (showResultadosCliente && clienteIdx >= 0 && resultadosCliente[clienteIdx]) { e.preventDefault(); selecionarCliente(resultadosCliente[clienteIdx]); return; }
                        if (buscaCliente.trim().length >= 1) buscarCliente(buscaCliente);
                        return;
                      }
                      if (e.key === 'ArrowDown' && showResultadosCliente && resultadosCliente.length > 0) { e.preventDefault(); setClienteIdx((prev) => Math.min(prev + 1, resultadosCliente.length - 1)); }
                      if (e.key === 'ArrowUp' && showResultadosCliente) { e.preventDefault(); setClienteIdx((prev) => Math.max(prev - 1, 0)); }
                      if (e.key === 'Escape') setShowResultadosCliente(false);
                    }}
                    placeholder=" "
                    className={`${MI_INPUT} ${clienteSelecionado ? 'bg-gray-100 dark:bg-zinc-900 cursor-default' : ''}`}
                  />
                  <label className={MI_LABEL}>Cliente</label>
                  {loadingCliente ? <Loader2 size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 animate-spin text-blue-500" /> : null}
                  {showResultadosCliente && resultadosCliente.length > 0 ? (
                    <div ref={resultadosRef} className="absolute top-full left-0 right-0 z-50 mt-1 max-h-60 overflow-auto bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-600 rounded-lg shadow-xl">
                      {resultadosCliente.map((cli, idx) => {
                        const nome = cli.NOMEFANT || cli.NOME || '';
                        const razao = cli.NOMEFANT && cli.NOME && cli.NOMEFANT.toUpperCase() !== cli.NOME.toUpperCase() ? cli.NOME : '';
                        const campo = cli._campoBusca || 'nome';
                        return (
                          <div key={cli.CODCLI || idx}
                            tabIndex={0} role="button"
                            data-kbd-ativo={(idx === clienteIdx) || undefined} className={`px-3 py-2 cursor-pointer border-b border-gray-100 dark:border-zinc-700 ${idx === clienteIdx ? 'bg-blue-50 dark:bg-blue-950' : 'hover:bg-gray-50 dark:hover:bg-zinc-700'}`}
                            onClick={() => selecionarCliente(cli)}
                            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); selecionarCliente(cli); } }}
                          >
                            <div className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                              <span className={campo === 'codcli' ? 'text-blue-600' : ''}>{cli.CODCLI}</span>
                              <span className="mx-1 text-gray-300">—</span>
                              <span className={campo === 'nome' ? 'text-blue-600' : ''}>{nome}</span>
                            </div>
                            <div className="flex items-center gap-3 text-xs text-gray-800 dark:text-gray-200">
                              {razao ? <span className={campo === 'nome' ? 'text-blue-500' : ''}>{razao}</span> : null}
                              {cli.CPFCGC ? <span className={campo === 'cpfcgc' ? 'text-blue-600 font-semibold' : ''}>{cli.CPFCGC}</span> : null}
                              {cli.UF ? <span className={campo === 'uf' ? 'text-blue-600 font-semibold' : ''}>{cli.CIDADE ? `${cli.CIDADE}/${cli.UF}` : cli.UF}</span> : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
              </div>

              {/* Busca vendedor */}
              <div className="w-[22%] relative min-w-[150px]">
                  {!vendedorSel.codigo ? (
                    <Search size={14} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-700 z-10 pointer-events-none" />
                  ) : null}
                  <input ref={vendedorInputRef} tabIndex={0} type="text"
                    value={buscaVendedor}
                    onChange={(e) => { if (temEV && !vendedorSel.codigo) { setBuscaVendedor(e.target.value); if (e.target.value.trim().length >= 3) buscarVendedorOperador(e.target.value, 'vendedor'); else { setResultadosVendedor([]); setShowResultadosVendedor(false); } } }}
                    readOnly={!temEV || !!vendedorSel.codigo}
                    onDoubleClick={() => { if (temEV && vendedorSel.codigo) { startEdit('vendedor', { vendedor: vendedorSel, buscaVendedor }); setVendedorSel({ codigo: '', nome: '' }); setBuscaVendedor(''); } }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' && editingField === 'vendedor') { e.preventDefault(); cancelEdit(); return; }
                      if (vendedorSel.codigo) { if (e.key === 'Enter' && temEV) { e.preventDefault(); startEdit('vendedor', { vendedor: vendedorSel, buscaVendedor }); setVendedorSel({ codigo: '', nome: '' }); setBuscaVendedor(''); } return; }
                      if (!temEV) return;
                      if (e.key === 'Enter') {
                        if (showResultadosVendedor && vendedorIdx >= 0 && resultadosVendedor[vendedorIdx]) { e.preventDefault(); selecionarVendedor(resultadosVendedor[vendedorIdx]); return; }
                        if (buscaVendedor.trim().length >= 3) buscarVendedorOperador(buscaVendedor, 'vendedor');
                        return;
                      }
                      if (e.key === 'ArrowDown' && showResultadosVendedor) { e.preventDefault(); setVendedorIdx(p => Math.min(p + 1, resultadosVendedor.length - 1)); }
                      if (e.key === 'ArrowUp' && showResultadosVendedor) { e.preventDefault(); setVendedorIdx(p => Math.max(p - 1, 0)); }
                      if (e.key === 'Escape') setShowResultadosVendedor(false);
                    }}
                    placeholder=" "
                    className={`${MI_INPUT} ${!temEV || vendedorSel.codigo ? 'bg-gray-100 dark:bg-zinc-900 cursor-default' : ''}`}
                  />
                  <label className={MI_LABEL}>Vendedor</label>
                  {loadingVendedor ? <Loader2 size={14} className="absolute right-2 top-1/2 -translate-y-1/2 animate-spin text-indigo-500 z-10" /> : null}
                  {showResultadosVendedor && resultadosVendedor.length > 0 ? (
                    <div ref={resultadosVendedorRef} className="absolute top-full left-0 right-0 z-50 mt-1 max-h-60 overflow-auto bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-600 rounded-lg shadow-xl">
                      {resultadosVendedor.map((v, idx) => (
                        <div key={v.codigo || idx}
                          tabIndex={0} role="button"
                          data-kbd-ativo={(idx === vendedorIdx) || undefined} className={`px-3 py-2 cursor-pointer border-b border-gray-100 dark:border-zinc-700 text-sm font-semibold text-gray-900 dark:text-gray-100 ${idx === vendedorIdx ? 'bg-indigo-50 dark:bg-indigo-950' : 'hover:bg-gray-50 dark:hover:bg-zinc-700'}`}
                          onClick={() => selecionarVendedor(v)}
                          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); selecionarVendedor(v); } }}
                        >
                          {v.codigo} - {v.nome}
                        </div>
                      ))}
                    </div>
                  ) : null}
              </div>

              {/* Busca operador */}
              <div className="w-[22%] relative min-w-[150px]">
                  {!operadorSel.codigo ? (
                    <Search size={14} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-700 z-10 pointer-events-none" />
                  ) : null}
                  <input ref={operadorInputRef} tabIndex={0} type="text"
                    value={buscaOperador} readOnly={!!operadorSel.codigo}
                    onDoubleClick={() => { if (operadorSel.codigo) { startEdit('operador', { operador: operadorSel, buscaOperador }); setOperadorSel({ codigo: '', nome: '' }); setBuscaOperador(''); } }}
                    onChange={(e) => { if (!operadorSel.codigo) { setBuscaOperador(e.target.value); if (e.target.value.trim().length >= 3) buscarVendedorOperador(e.target.value, 'operador'); else { setResultadosOperador([]); setShowResultadosOperador(false); } } }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' && editingField === 'operador') { e.preventDefault(); cancelEdit(); return; }
                      if (operadorSel.codigo) { if (e.key === 'Enter') { e.preventDefault(); startEdit('operador', { operador: operadorSel, buscaOperador }); setOperadorSel({ codigo: '', nome: '' }); setBuscaOperador(''); } return; }
                      if (e.key === 'Enter') {
                        if (showResultadosOperador && operadorIdx >= 0 && resultadosOperador[operadorIdx]) { e.preventDefault(); selecionarOperador(resultadosOperador[operadorIdx]); return; }
                        if (buscaOperador.trim().length >= 3) buscarVendedorOperador(buscaOperador, 'operador');
                        return;
                      }
                      if (e.key === 'ArrowDown' && showResultadosOperador) { e.preventDefault(); setOperadorIdx(p => Math.min(p + 1, resultadosOperador.length - 1)); }
                      if (e.key === 'ArrowUp' && showResultadosOperador) { e.preventDefault(); setOperadorIdx(p => Math.max(p - 1, 0)); }
                      if (e.key === 'Escape') setShowResultadosOperador(false);
                    }}
                    placeholder=" "
                    className={`${MI_INPUT} ${operadorSel.codigo ? 'bg-gray-100 dark:bg-zinc-900 cursor-default' : ''}`}
                  />
                  <label className={MI_LABEL}>Operador</label>
                  {loadingOperador ? <Loader2 size={14} className="absolute right-2 top-1/2 -translate-y-1/2 animate-spin text-lime-500 z-10" /> : null}
                  {showResultadosOperador && resultadosOperador.length > 0 ? (
                    <div ref={resultadosOperadorRef} className="absolute top-full left-0 right-0 z-50 mt-1 max-h-60 overflow-auto bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-600 rounded-lg shadow-xl">
                      {resultadosOperador.map((v, idx) => (
                        <div key={v.codigo || idx}
                          tabIndex={0} role="button"
                          data-kbd-ativo={(idx === operadorIdx) || undefined} className={`px-3 py-2 cursor-pointer border-b border-gray-100 dark:border-zinc-700 text-sm font-semibold text-gray-900 dark:text-gray-100 ${idx === operadorIdx ? 'bg-lime-50 dark:bg-lime-950' : 'hover:bg-gray-50 dark:hover:bg-zinc-700'}`}
                          onClick={() => selecionarOperador(v)}
                          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); selecionarOperador(v); } }}
                        >
                          {v.codigo} - {v.nome}
                        </div>
                      ))}
                    </div>
                  ) : null}
              </div>
            </div>

            {/* Info do cliente selecionado + alerta financeiro */}
            {clienteSelecionado ? (
              <div className="flex items-center justify-between mt-2">
                <div className="flex items-center gap-4 text-xs text-gray-800 dark:text-gray-200">
                  <span><span className="font-semibold">Saldo:</span> <span className={`font-bold ${Number(clienteSelecionado.saldo || 0) > 0 ? 'text-green-600' : 'text-red-600'}`}>{formatCurrency(Number(clienteSelecionado.saldo || 0))}</span></span>
                  <span className="text-gray-300 dark:text-zinc-600">|</span>
                  <span><span className="font-semibold">Limite:</span> <span className="font-medium">{formatCurrency(Number(clienteSelecionado.limite || 0))}</span></span>
                  <span className="text-gray-300 dark:text-zinc-600">|</span>
                  <span><span className="font-semibold">CNPJ/CPF:</span> <span className="font-medium">{clienteSelecionado.cpfcgc || '-'}</span></span>
                  <span className="text-gray-300 dark:text-zinc-600">|</span>
                  <span><span className="font-semibold">Tipo:</span> <span className="font-medium">{clienteSelecionado.tipo || '-'}</span></span>
                </div>
                {/* Status financeiro — só da API validarCredito */}
                {restricaoFinanceira ? (() => {
                  // Badge baseado no STATUS REAL do cliente (não muda com forma de pagamento)
                  const clienteInativoOuJudicial = restricaoFinanceira.passou === 'NOK' && !restricaoFinanceira.mensagem?.includes('CRÉDITO INSUFICIENTE');
                  const semCreditoPrazo = totalVenda > 0 && saldoCliente < totalVenda && !avistaForcado;
                  const isNOK = clienteInativoOuJudicial;
                  const isAlerta = semCreditoPrazo && !isNOK;
                  const msg = isNOK ? restricaoFinanceira.mensagem
                    : isAlerta ? `Crédito insuficiente para prazo. Disponível: R$ ${saldoCliente.toFixed(2)}`
                    : avistaForcado ? `Somente à vista (${claspgto})`
                    : `Liberado — Disponível: R$ ${saldoCliente.toFixed(2)}`;
                  const cor = isNOK ? 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800'
                    : isAlerta ? 'bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800'
                    : 'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800';
                  const textCor = isNOK ? 'text-red-700 dark:text-red-300'
                    : isAlerta ? 'text-amber-700 dark:text-amber-300'
                    : 'text-blue-700 dark:text-blue-300';
                  return (
                    <div className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs border ${cor}`}>
                      {(isNOK || isAlerta) ? <AlertTriangle size={13} className={isNOK ? 'text-red-500 shrink-0' : 'text-amber-500 shrink-0'} /> : null}
                      <span className={`font-semibold ${textCor}`}>{msg}</span>
                    </div>
                  );
                })() : null}
              </div>
            ) : null}
          </div>

          {/* Grid de itens */}
          <div className="flex-1 flex flex-col px-3 py-2 overflow-hidden">
            {/* Toolbar */}
            <div ref={toolbarRef} className="flex items-center justify-between py-1.5">
              <div className="flex items-center gap-2">
                <button onClick={() => setAddItemOpen(true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md shadow-sm transition-colors">
                  <Plus size={14} /> Adicionar Item
                </button>
                {podeDescVista && <button onClick={() => alternarDescontoVista(itensGrid.map((r) => r.codprod))}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${todosDescontoAvista ? 'bg-purple-600 hover:bg-purple-700 text-white' : temDescontoAvista ? 'bg-amber-500 hover:bg-amber-600 text-white' : 'bg-gray-100 hover:bg-gray-200 text-gray-700 border border-gray-300 dark:bg-zinc-700 dark:hover:bg-zinc-600 dark:text-gray-300 dark:border-zinc-600'}`}
                  title="Ativar/desativar 2% desc. à vista em todos (Ctrl+D)"
                >
                  % Desc. à Vista
                </button>}
                <span className="text-gray-300 dark:text-zinc-600 mx-0.5">|</span>
                <span className="text-[11px] font-semibold text-gray-900 dark:text-white">{totalItens} itens</span>
                <span className="text-[10px] text-gray-500 dark:text-gray-400">Duplo clique edita &middot; Botão direito para mais opções</span>
              </div>
              <div className="flex items-center">
                <span className="text-[10px] text-gray-500 dark:text-gray-400 flex items-center gap-1">
                  <Keyboard size={10} />
                  Ctrl+Z Zoom | Ctrl+D Desc. | F3 Vend. | F4 Oper. | F9 Equiv. | F10 Hist. | Ctrl++ Adicionar
                </span>
              </div>
            </div>

            {/* Placeholder forte */}
            <style>{`
              .nova-venda-v2 input::placeholder, .nova-venda-v2 select::placeholder { color: #4b5563 !important; opacity: 1 !important; }
              .dark .nova-venda-v2 input::placeholder, .dark .nova-venda-v2 select::placeholder { color: #d1d5db !important; opacity: 1 !important; }
            `}</style>

            {/* AG Grid */}
            <style>{`
              .venda-grid .ag-cell { border-right: 1px solid #d1d5db !important; display: flex !important; align-items: center !important; justify-content: center !important; font-size: 13px !important; }
              .venda-grid .ag-cell[col-id="descr"] { align-items: flex-start !important; justify-content: flex-start !important; padding: 0 !important; }
              .venda-grid .ag-row { border-bottom: 1px solid #d1d5db !important; background-color: white !important; }
              .venda-grid .ag-row-hover,
              .venda-grid .ag-row-selected { background-color: white !important; }
              .venda-grid .ag-row .ag-cell { background-color: white !important; }
              .venda-grid .ag-row .ag-cell[col-id="ref"],
              .venda-grid .ag-row .ag-cell[col-id="descr"],
              .venda-grid .ag-row .ag-cell[col-id="qtd"],
              .venda-grid .ag-row .ag-cell[col-id="prunit"] { background-color: #eff6ff !important; }
              .venda-grid .ag-row .ag-cell[col-id="desconto_percentual"] { background-color: #f5f3ff !important; }
              .venda-grid .ag-cell-focus { outline: 2px solid #a8a29e !important; outline-offset: -2px; background-color: rgba(0,0,0,0.05) !important; }
              .venda-grid .ag-root-wrapper { border: 1px solid #d1d5db !important; }
              .venda-grid .ag-header { background-color: #f3f4f6 !important; border-bottom: 2px solid #d1d5db !important; }
              .venda-grid .ag-header-cell { border-right: 1px solid #d1d5db !important; }
              .venda-grid .ag-sort-indicator-icon { display: none !important; }
              .venda-grid .ag-sort-indicator-container { display: none !important; }
              .venda-grid .ag-header-cell:last-child { border-right: none !important; }
              .venda-grid .ag-row .ag-cell:last-child { border-right: none !important; }
              .venda-grid .ag-header-cell-resize { width: 4px !important; cursor: col-resize !important; }
              .venda-grid .ag-header-cell-label { justify-content: center !important; font-size: 11px !important; text-align: center !important; }
              .venda-grid .ag-header-cell-text { text-align: center !important; width: 100% !important; }
              .venda-grid .ag-input-field-input { font-size: 13px !important; text-align: center !important; }

              .dark .venda-grid .ag-root-wrapper { background-color: #18181b !important; }
              .dark .venda-grid .ag-header { background-color: #27272a !important; border-color: #3f3f46 !important; }
              .dark .venda-grid .ag-header-cell { border-color: #3f3f46 !important; color: #a1a1aa !important; }
              .dark .venda-grid .ag-row, .dark .venda-grid .ag-row-hover, .dark .venda-grid .ag-row-selected { background-color: #18181b !important; }
              .dark .venda-grid .ag-row .ag-cell { background-color: #18181b !important; color: #e4e4e7 !important; border-color: #3f3f46 !important; }
              .dark .venda-grid .ag-row .ag-cell[col-id="ref"],
              .dark .venda-grid .ag-row .ag-cell[col-id="descr"],
              .dark .venda-grid .ag-row .ag-cell[col-id="qtd"],
              .dark .venda-grid .ag-row .ag-cell[col-id="prunit"] { background-color: #1e2a3a !important; }
              .dark .venda-grid .ag-row .ag-cell[col-id="desconto_percentual"] { background-color: #1e1e2e !important; }
              .dark .venda-grid .ag-cell-focus { outline-color: #71717a !important; background-color: rgba(255,255,255,0.05) !important; }
              .dark .venda-grid .ag-row { border-color: #3f3f46 !important; }
            `}</style>
            <div className="flex-1 venda-grid" ref={gridWrapperRef}>
              <AgGridReact
                ref={gridRef}
                theme={themeQuartz.withParams({ borderColor: '#d1d5db', wrapperBorder: true })}
                rowData={itensGrid}
                columnDefs={itensColumnDefs}
                defaultColDef={defaultColDefItens}
                maintainColumnOrder
                onGridReady={onGridReady}
                onNewColumnsLoaded={onNewColumnsLoaded}
                onColumnResized={onColumnResized}
                onColumnMoved={onColumnMoved}
                onCellValueChanged={onItemCellChanged}
                onCellClicked={(e: any) => {
                  // Clique único entra em edição na célula de preço e quantidade
                  const col = e.column?.getColId();
                  if ((col === 'prunit' || col === 'qtd') && e.rowIndex != null) {
                    e.api.startEditingCell({ rowIndex: e.rowIndex, colKey: col });
                    return;
                  }
                  if (col === 'promoAtiva' && e.data?.promocao) {
                    togglePromo(e);
                  }
                  if (col === 'desconto_percentual' && e.data) {
                    alternarDescontoVista([e.data.codprod]);
                  }
                }}
                onCellKeyDown={(e: any) => {
                  if (e.column?.getColId() === 'promoAtiva' && e.data?.promocao && (e.event?.key === 'Enter' || e.event?.key === ' ')) {
                    e.event?.preventDefault();
                    e.event?.stopImmediatePropagation?.();
                    togglePromo(e);
                  }
                  if (e.event?.key === 'Enter' && e.column?.getColId() === '_delete' && e.data?.codprod) {
                    e.event.preventDefault();
                    e.event.stopImmediatePropagation();
                    handleRemoverItem(e.data.codprod);
                  }
                }}
                onCellContextMenu={(e: any) => {
                  // Botão direito numa linha: ela vira o item do menu (antes só a célula
                  // focada com o botão esquerdo contava → "Nenhum item selecionado").
                  if (e.data) {
                    ultimaCelulaRef.current = e.data;
                    setItemMenu(e.data);
                    if (e.rowIndex != null && e.column) e.api.setFocusedCell(e.rowIndex, e.column.getColId());
                  }
                }}
                onCellFocused={(e: any) => {
                  if (e.rowIndex != null) {
                    const rowNode = gridRef.current?.api?.getDisplayedRowAtIndex(e.rowIndex);
                    if (rowNode?.data) ultimaCelulaRef.current = rowNode.data;
                  }
                }}
                onCellMouseOver={(e: any) => {
                  const cellEl = e.event?.target?.closest?.('.ag-cell');
                  if (cellEl) { const isDark = document.documentElement.classList.contains('dark'); cellEl.style.backgroundColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)'; }
                }}
                onCellMouseOut={(e: any) => {
                  const cellEl = e.event?.target?.closest?.('.ag-cell');
                  if (cellEl) cellEl.style.backgroundColor = '';
                }}
                stopEditingWhenCellsLoseFocus={true}
                singleClickEdit={false}
                enterNavigatesVertically={false}
                enterNavigatesVerticallyAfterEdit={false}
                alwaysShowVerticalScroll={true}
                suppressHorizontalScroll={true}
                getRowId={(params: any) => params.data.codprod}
                suppressRowHoverHighlight={true}
                suppressHeaderFocus={true}
                overlayNoRowsTemplate={'<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;padding:40px;color:#9ca3af"><svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="margin-bottom:12px;opacity:0.4"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/></svg><span style="font-size:14px;font-weight:600">Carrinho vazio</span><span style="font-size:12px;margin-top:4px">Adicione itens com o botão acima ou Ctrl++</span></div>'}
                tabToNextCell={tabToNextCellHandler as any}
                navigateToNextCell={navigateToNextCellHandler as any}
                rowHeight={48}
              />
            </div>
          </div>

          {/* Painel de finalização */}
          <div ref={painelFinRef} className="shrink-0 border-t border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-800 px-4 py-3">
            {/* Linha 1: (TMO) + Forma Pagamento + (Parcelas cartão) + Prazo */}
            <div className={`grid gap-3`} style={{ gridTemplateColumns: `${temTMO ? '1fr 1fr ' : ''}1fr${isCartaoCredito ? ' 120px' : ''} 1fr auto` }}>

              {temTMO ? (
                <>
                  {/* Tipo Movimentação — mesmo padrão Forma Pagamento */}
                  <div className="relative min-w-[120px]">
                    <input type="text" tabIndex={0}
                      readOnly={!!tipoMovimentacao && !showTipoMov}
                      value={tipoMovimentacao && !showTipoMov ? (OPCOES_TIPO_MOV.find(o => o.value === tipoMovimentacao)?.label || tipoMovimentacao) : buscaTipoMov}
                      onChange={(e) => { setBuscaTipoMov(e.target.value); setShowTipoMov(true); setTipoMovIdx(0); }}
                      onClick={() => { if (!showTipoMov) { setBuscaTipoMov(''); setShowTipoMov(true); setTipoMovIdx(0); } }}
                      onFocus={() => {}}
                      onBlur={() => setTimeout(() => { setShowTipoMov(false); setBuscaTipoMov(''); }, 150)}

                      onDoubleClick={() => { setBuscaTipoMov(''); setShowTipoMov(true); setTipoMovIdx(0); }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && showTipoMov && tipoMovFiltrados[tipoMovIdx]) { e.preventDefault(); setTipoMovimentacao(tipoMovFiltrados[tipoMovIdx].value); setShowTipoMov(false); setBuscaTipoMov(''); setTimeout(() => navegarFocavel('next'), 50); }
                        else if (e.key === 'Enter' && !showTipoMov) { e.preventDefault(); setBuscaTipoMov(''); setShowTipoMov(true); setTipoMovIdx(0); }
                        if (e.key === 'ArrowDown') { e.preventDefault(); if (!showTipoMov) { setBuscaTipoMov(''); setShowTipoMov(true); setTipoMovIdx(0); } else { setTipoMovIdx(p => Math.min(p + 1, tipoMovFiltrados.length - 1)); } }
                        if (e.key === 'ArrowUp' && showTipoMov) { e.preventDefault(); setTipoMovIdx(p => Math.max(p - 1, 0)); }
                        if (e.key === 'Escape') { setShowTipoMov(false); setBuscaTipoMov(''); }
                      }}
                      placeholder=" "
                      className={`${MI_INPUT} ${tipoMovimentacao && !showTipoMov ? 'bg-gray-100 dark:bg-zinc-900 cursor-default' : ''}`}
                    />
                    <label className={MI_LABEL}>Tipo Movimentação</label>
                    {showTipoMov && tipoMovFiltrados.length > 0 ? (
                      <div className="absolute bottom-full left-0 right-0 z-50 mb-1 max-h-40 overflow-auto bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-600 rounded-lg shadow-xl">
                        {tipoMovFiltrados.map((op, idx) => (
                          <div key={op.value} data-kbd-ativo={(idx === tipoMovIdx) || undefined} className={`px-3 py-1.5 cursor-pointer text-sm ${idx === tipoMovIdx ? 'bg-blue-50 dark:bg-blue-950' : 'hover:bg-gray-50 dark:hover:bg-zinc-700'}`}
                            onMouseDown={(ev) => { ev.preventDefault(); setTipoMovimentacao(op.value); setShowTipoMov(false); setBuscaTipoMov(''); setTimeout(() => navegarFocavel('next'), 50); }}
                          >{op.label}</div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  {/* Tipo Operação — mesmo padrão Forma Pagamento */}
                  <div className="relative min-w-[120px]">
                    <input type="text" tabIndex={0}
                      readOnly={!!tipoOperacao && !showTipoOp}
                      value={tipoOperacao && !showTipoOp ? (OPCOES_TIPO_OP.find(o => o.value === tipoOperacao)?.label || tipoOperacao) : buscaTipoOp}
                      onChange={(e) => { setBuscaTipoOp(e.target.value); setShowTipoOp(true); setTipoOpIdx(0); }}
                      onClick={() => { if (!showTipoOp) { setBuscaTipoOp(''); setShowTipoOp(true); setTipoOpIdx(0); } }}
                      onFocus={() => {}}
                      onBlur={() => setTimeout(() => { setShowTipoOp(false); setBuscaTipoOp(''); }, 150)}
                      onDoubleClick={() => { setBuscaTipoOp(''); setShowTipoOp(true); setTipoOpIdx(0); }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && showTipoOp && tipoOpFiltrados[tipoOpIdx]) { e.preventDefault(); setTipoOperacao(tipoOpFiltrados[tipoOpIdx].value); setShowTipoOp(false); setBuscaTipoOp(''); setTimeout(() => navegarFocavel('next'), 50); }
                        else if (e.key === 'Enter' && !showTipoOp) { e.preventDefault(); setBuscaTipoOp(''); setShowTipoOp(true); setTipoOpIdx(0); }
                        if (e.key === 'ArrowDown') { e.preventDefault(); if (!showTipoOp) { setBuscaTipoOp(''); setShowTipoOp(true); setTipoOpIdx(0); } else { setTipoOpIdx(p => Math.min(p + 1, tipoOpFiltrados.length - 1)); } }
                        if (e.key === 'ArrowUp' && showTipoOp) { e.preventDefault(); setTipoOpIdx(p => Math.max(p - 1, 0)); }
                        if (e.key === 'Escape') { setShowTipoOp(false); setBuscaTipoOp(''); }
                      }}
                      placeholder=" "
                      className={`${MI_INPUT} ${tipoOperacao && !showTipoOp ? 'bg-gray-100 dark:bg-zinc-900 cursor-default' : ''}`}
                    />
                    <label className={MI_LABEL}>Tipo Operação</label>
                    {showTipoOp && tipoOpFiltrados.length > 0 ? (
                      <div className="absolute bottom-full left-0 right-0 z-50 mb-1 max-h-40 overflow-auto bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-600 rounded-lg shadow-xl">
                        {tipoOpFiltrados.map((op, idx) => (
                          <div key={op.value} data-kbd-ativo={(idx === tipoOpIdx) || undefined} className={`px-3 py-1.5 cursor-pointer text-sm ${idx === tipoOpIdx ? 'bg-blue-50 dark:bg-blue-950' : 'hover:bg-gray-50 dark:hover:bg-zinc-700'}`}
                            onMouseDown={(ev) => { ev.preventDefault(); setTipoOperacao(op.value); setShowTipoOp(false); setBuscaTipoOp(''); setTimeout(() => navegarFocavel('next'), 50); }}
                          >{op.label}</div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </>
              ) : null}

              {/* Forma de Pagamento (ANTES do prazo — como Delphi) */}
              <div className="flex-1 relative min-w-[200px]">
                  {!fPagamento && !fpTravadoBoleto ? (
                    <Search size={14} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-700 z-10 pointer-events-none" />
                  ) : null}
                  <input type="text" ref={fpInputRef} tabIndex={fpTravadoBoleto ? -1 : 0}
                    readOnly={!!fPagamento || fpTravadoBoleto}
                    value={fpTravadoBoleto ? 'BOLETO' : fPagamento ? (opcoesFP.find(f => f.id === fPagamento)?.descricao || fPagamento) : buscaFP}
                    onChange={(e) => { if (!fpTravadoBoleto) { setBuscaFP(e.target.value); setShowFP(true); setFpIdx(0); } }}
                    onClick={() => {
                      if (fpTravadoBoleto) { setPrazo(''); setPrazosArray([]); setFPagamento(''); setBuscaFP(''); setShowFP(true); setFpIdx(0); return; }
                      if (!fPagamento) { setShowFP(true); setFpIdx(0); }
                    }}
                    onFocus={() => {}}
                    onBlur={() => setTimeout(() => { setShowFP(false); setBuscaFP(''); if (editingField === 'fPagamento') cancelEdit(); }, 150)}
                    onDoubleClick={() => { if (fPagamento && !fpTravadoBoleto) { startEdit('fPagamento', { fPagamento }); setFPagamento(''); setBuscaFP(''); setShowFP(true); } }}
                    onKeyDown={(e) => {
                      if (fpTravadoBoleto) { if (e.key === 'Enter') { e.preventDefault(); setPrazo(''); setPrazosArray([]); setFPagamento(''); setBuscaFP(''); setShowFP(true); setFpIdx(0); } return; }
                      if (e.key === 'Escape' && editingField === 'fPagamento') { e.preventDefault(); cancelEdit(); setShowFP(false); return; }
                      if (fPagamento) {
                        if (e.key === 'Enter') { e.preventDefault(); startEdit('fPagamento', { fPagamento }); setFPagamento(''); setBuscaFP(''); setShowFP(true); setFpIdx(0); }
                        return;
                      }
                      if (e.key === 'Enter' && showFP && fpFiltradosPorBusca[fpIdx]) {
                        e.preventDefault(); setFPagamento(fpFiltradosPorBusca[fpIdx].id); setBuscaFP(''); setShowFP(false);
                        setTimeout(() => navegarFocalvelRef.current?.('next'), 50);
                      } else if (e.key === 'Enter' && !showFP) { e.preventDefault(); setShowFP(true); setFpIdx(0); }
                      else if (e.key === 'Enter') { e.preventDefault(); navegarFocavel('next'); }
                      if (e.key === 'ArrowDown') { e.preventDefault(); if (!showFP) { setShowFP(true); setFpIdx(0); } else { setFpIdx(p => Math.min(p + 1, fpFiltradosPorBusca.length - 1)); } }
                      if (e.key === 'ArrowUp' && showFP) { e.preventDefault(); setFpIdx(p => Math.max(p - 1, 0)); }
                      if (e.key === 'Escape') setShowFP(false);
                    }}
                    placeholder=" "
                    className={`${MI_INPUT} ${fpTravadoBoleto ? 'bg-gray-100 dark:bg-zinc-900 cursor-default opacity-70' : fPagamento ? 'bg-gray-100 dark:bg-zinc-900 cursor-default' : ''}`}
                  />
                  <label className={MI_LABEL}>Forma Pagamento</label>
                  {showFP && !fPagamento && fpFiltradosPorBusca.length > 0 ? (
                    <div className="absolute bottom-full left-0 right-0 z-50 mb-1 max-h-40 overflow-auto bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-600 rounded-lg shadow-xl">
                      {fpFiltradosPorBusca.map((fp, idx) => (
                        <div key={fp.id} data-kbd-ativo={(idx === fpIdx) || undefined} className={`px-3 py-1.5 cursor-pointer text-sm ${idx === fpIdx ? 'bg-blue-50 dark:bg-blue-950' : 'hover:bg-gray-50 dark:hover:bg-zinc-700'}`}
                          onMouseDown={(ev) => { ev.preventDefault(); setFPagamento(fp.id); setBuscaFP(''); setShowFP(false); setTimeout(() => navegarFocalvelRef.current?.('next'), 50); }}
                        >{fp.descricao}</div>
                      ))}
                    </div>
                  ) : null}
              </div>

              {/* Parcelas cartão */}
              {isCartaoCredito ? (
                <div className="relative min-w-[100px]">
                  <input type="text" readOnly tabIndex={0}
                    value={parcelasCartao > 0 ? `${parcelasCartao}x` : ''}
                    onClick={() => { setShowParcelasDropdown(true); setParcelasIdx(parcelasCartao > 0 ? parcelasCartao - 1 : 0); }}
                    onFocus={() => {}}
                    onBlur={() => setTimeout(() => setShowParcelasDropdown(false), 150)}
                    onDoubleClick={() => { setShowParcelasDropdown(true); setParcelasIdx(0); }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && showParcelasDropdown) { e.preventDefault(); setParcelasCartao(parcelasIdx + 1); setShowParcelasDropdown(false); setTimeout(() => navegarFocavel('next'), 50); }
                      else if (e.key === 'Enter') { e.preventDefault(); setShowParcelasDropdown(true); setParcelasIdx(parcelasCartao > 0 ? parcelasCartao - 1 : 0); }
                      if (e.key === 'ArrowDown') { e.preventDefault(); if (!showParcelasDropdown) { setShowParcelasDropdown(true); setParcelasIdx(0); } else { setParcelasIdx(p => Math.min(p + 1, maxParcelasCartao - 1)); } }
                      if (e.key === 'ArrowUp' && showParcelasDropdown) { e.preventDefault(); setParcelasIdx(p => Math.max(p - 1, 0)); }
                      if (e.key === 'Escape') setShowParcelasDropdown(false);
                    }}
                    placeholder=" "
                    className={`${MI_INPUT} cursor-pointer bg-gray-100 dark:bg-zinc-900`}
                  />
                  <label className={MI_LABEL}>Parcelas</label>
                  {showParcelasDropdown ? (
                    <div className="absolute bottom-full left-0 right-0 z-50 mb-1 max-h-48 overflow-auto bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-600 rounded-lg shadow-xl">
                      {Array.from({ length: maxParcelasCartao }, (_, i) => i + 1).map((n) => {
                        return (
                          <div key={n} data-kbd-ativo={(n - 1 === parcelasIdx) || undefined} className={`px-3 py-1.5 cursor-pointer text-sm flex justify-between ${n - 1 === parcelasIdx ? 'bg-blue-50 dark:bg-blue-950' : 'hover:bg-gray-50 dark:hover:bg-zinc-700'}`}
                            onMouseDown={(ev) => { ev.preventDefault(); setParcelasCartao(n); setShowParcelasDropdown(false); setTimeout(() => navegarFocavel('next'), 50); }}
                          >
                            <span className="font-bold">{n}x</span>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Prazo */}
              <div className="flex-1 relative min-w-[200px]">
                  <input type="text" tabIndex={prazoDesabilitado ? -1 : 0}
                    readOnly={prazoDesabilitado || (!!prazo && !showPrazoDropdown)}
                    value={prazoBloqueado ? prazoBloqueadoMsg : (prazoDesabilitado && fPagamento && !isBoleto ? 'À VISTA' : (prazo && !showPrazoDropdown ? prazo : buscaPrazo))}
                    onChange={(e) => { if (!prazoBloqueado) { setBuscaPrazo(e.target.value); setShowPrazoDropdown(true); setPrazoIdx(0); } }}
                    onClick={() => {
                      if (prazoDesabilitado) return;
                      if (!showPrazoDropdown) { setBuscaPrazo(''); setShowPrazoDropdown(true); setPrazoIdx(0); }
                    }}
                    onFocus={() => {}}
                    onDoubleClick={() => { if (!prazoBloqueado && prazo) { startEdit('prazo', { prazo, prazosArray }); setPrazo(''); setPrazosArray([]); setBuscaPrazo(''); setShowPrazoDropdown(true); setPrazoIdx(0); } }}
                    onBlur={() => setTimeout(() => { setShowPrazoDropdown(false); setBuscaPrazo(''); if (editingField === 'prazo') cancelEdit(); }, 150)}
                    onKeyDown={(e) => {
                      if (prazoBloqueado) { if (e.key === 'Enter') { e.preventDefault(); navegarFocavel('next'); } return; }
                      if (prazoDesabilitado) { if (e.key === 'Enter') { e.preventDefault(); navegarFocavel('next'); } return; }
                      if (e.key === 'Escape' && editingField === 'prazo') { e.preventDefault(); cancelEdit(); setShowPrazoDropdown(false); setBuscaPrazo(''); return; }
                      if (prazo && !showPrazoDropdown) { if (e.key === 'Enter') { e.preventDefault(); startEdit('prazo', { prazo, prazosArray }); setPrazo(''); setPrazosArray([]); setBuscaPrazo(''); setShowPrazoDropdown(true); setPrazoIdx(0); } return; }
                      // Índices: 0=Fechamento, 1=Personalizar, 2..N+1=opções tabela filtradas
                      if (e.key === 'Enter' && showPrazoDropdown) {
                        e.preventDefault();
                        if (prazoIdx === 0) {
                          setPrazo('FECHAMENTO NA SEMANA'); setPrazosArray([]); setShowPrazoDropdown(false); setBuscaPrazo(''); setTimeout(() => navegarFocalvelRef.current?.('next'), 50);
                        } else if (prazoIdx === 1) {
                          setShowPrazoDropdown(false); setBuscaPrazo(''); setOpenModalPrazo(true);
                        } else if (prazoOpcoesFiltradas[prazoIdx - 2]) {
                          const op = prazoOpcoesFiltradas[prazoIdx - 2]; setPrazo(op.prazo.replace(/\//g, ' '));
                          const hoje = new Date(); setPrazosArray(op.dias.map((d, i) => { const dt = new Date(hoje); dt.setDate(dt.getDate() + d); return { id: i + 1, dataVencimento: dt, dias: d }; }));
                          setShowPrazoDropdown(false); setBuscaPrazo(''); setTimeout(() => navegarFocalvelRef.current?.('next'), 50);
                        }
                      } else if (e.key === 'Enter' && !showPrazoDropdown) { e.preventDefault(); setBuscaPrazo(''); setShowPrazoDropdown(true); setPrazoIdx(0); }
                      if (e.key === 'ArrowDown' && showPrazoDropdown) { e.preventDefault(); setPrazoIdx(p => Math.min(p + 1, prazoOpcoesFiltradas.length + 1)); }
                      if (e.key === 'ArrowUp' && showPrazoDropdown) { e.preventDefault(); setPrazoIdx(p => Math.max(p - 1, 0)); }
                      if (e.key === 'Escape') { setShowPrazoDropdown(false); setBuscaPrazo(''); }
                    }}
                    placeholder=" "
                    className={`${MI_INPUT} ${prazoBloqueado ? 'bg-gray-100 dark:bg-zinc-900 cursor-not-allowed opacity-50 text-red-500 text-xs italic' : prazoDesabilitado ? 'bg-gray-100 dark:bg-zinc-900 cursor-not-allowed opacity-70' : prazo && !showPrazoDropdown ? 'bg-gray-100 dark:bg-zinc-900 cursor-default' : ''} ${prazo === 'FECHAMENTO NA SEMANA' ? 'text-purple-600 font-semibold' : ''}`}
                  />
                  <label className={MI_LABEL}>Prazo</label>
                  {showPrazoDropdown && !prazoDesabilitado ? (
                    <div className="absolute bottom-full left-0 right-0 z-50 mb-1 max-h-48 overflow-auto bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-600 rounded-lg shadow-xl">
                      {/* Opções fixas no topo */}
                      <div data-kbd-ativo={(prazoIdx === 0) || undefined} className={`px-3 py-2 cursor-pointer text-sm border-b border-gray-200 dark:border-zinc-600 ${prazoIdx === 0 ? 'bg-blue-50 dark:bg-blue-950' : 'hover:bg-gray-50 dark:hover:bg-zinc-700'}`}
                        onMouseDown={(ev) => { ev.preventDefault(); setPrazo('FECHAMENTO NA SEMANA'); setPrazosArray([]); setShowPrazoDropdown(false); setBuscaPrazo(''); setTimeout(() => navegarFocalvelRef.current?.('next'), 50); }}>
                        <span className="font-semibold text-purple-600">Fechamento na Semana</span>
                      </div>
                      <div data-kbd-ativo={(prazoIdx === 1) || undefined} className={`px-3 py-2 cursor-pointer text-sm border-b border-gray-200 dark:border-zinc-600 ${prazoIdx === 1 ? 'bg-blue-50 dark:bg-blue-950' : 'hover:bg-gray-50 dark:hover:bg-zinc-700'}`}
                        onMouseDown={(ev) => { ev.preventDefault(); setShowPrazoDropdown(false); setBuscaPrazo(''); setOpenModalPrazo(true); }}>
                        <span className="font-semibold text-blue-600 dark:text-blue-400">Personalizar...</span>
                      </div>
                      {/* Opções da tabela de prazos (filtradas) */}
                      {prazoOpcoesFiltradas.map((op, idx) => (
                        <div key={op.prazo} data-kbd-ativo={((idx + 2) === prazoIdx) || undefined} className={`px-3 py-2 cursor-pointer text-sm ${(idx + 2) === prazoIdx ? 'bg-blue-50 dark:bg-blue-950' : 'hover:bg-gray-50 dark:hover:bg-zinc-700'}`}
                          onMouseDown={(ev) => { ev.preventDefault(); setPrazo(op.prazo.replace(/\//g, ' ')); const hoje = new Date(); setPrazosArray(op.dias.map((d, i) => { const dt = new Date(hoje); dt.setDate(dt.getDate() + d); return { id: i + 1, dataVencimento: dt, dias: d }; })); setShowPrazoDropdown(false); setBuscaPrazo(''); setTimeout(() => navegarFocalvelRef.current?.('next'), 50); }}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-gray-900 dark:text-white">{op.prazo.replace(/\//g, ' / ')}</span>
                            <span className="text-xs text-gray-700 dark:text-gray-200">{op.qtdParcelas}x</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}
              </div>

              {/* Total da Venda + Qtd Itens */}
              <div className="flex items-center gap-3 whitespace-nowrap px-2">
                <span className="text-sm font-semibold text-gray-800 dark:text-gray-300">{totalItens} itens</span>
                <span className="font-bold text-xl text-blue-600 dark:text-blue-400">{formatCurrency(totalVenda)}</span>
                {isCartaoCredito && parcelasCartao > 0 ? (
                  <span className="text-sm font-bold text-orange-600">Cartão {parcelasCartao}x</span>
                ) : null}
              </div>
            </div>

            {/* Linha 2: Transportadora, Valor Transporte, Obs Fat, Pedido */}
            <div className="grid grid-cols-4 gap-3 mt-2">
              {/* Transportadora */}
              <div className="flex-1 relative min-w-[200px]">
                  {!transporteSel.CODTPTRANSP ? (
                    <Search size={14} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-700 z-10 pointer-events-none" />
                  ) : null}
                  <input type="text" ref={transpInputRef} tabIndex={0}
                    readOnly={!!transporteSel.CODTPTRANSP}
                    onDoubleClick={() => { if (transporteSel.CODTPTRANSP) { startEdit('transportadora', { transporteSel }); setTransporteSel({ CODTPTRANSP: '', DESCR: '' }); setBuscaTransp(''); setShowTransp(true); } }}
                    value={transporteSel.CODTPTRANSP ? `${transporteSel.CODTPTRANSP} - ${transporteSel.DESCR}` : buscaTransp}
                    onChange={(e) => { setBuscaTransp(e.target.value); setShowTransp(true); setTranspIdx(0); }}
                    onClick={() => { if (!transporteSel.CODTPTRANSP) { setShowTransp(true); setTranspIdx(0); } }}
                    onFocus={() => {}}
                    onBlur={() => setTimeout(() => { setShowTransp(false); setBuscaTransp(''); if (editingField === 'transportadora') cancelEdit(); }, 150)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' && editingField === 'transportadora') { e.preventDefault(); cancelEdit(); setShowTransp(false); return; }
                      if (transporteSel.CODTPTRANSP) {
                        if (e.key === 'Enter') { e.preventDefault(); startEdit('transportadora', { transporteSel }); setTransporteSel({ CODTPTRANSP: '', DESCR: '' }); setBuscaTransp(''); setShowTransp(true); setTranspIdx(0); }
                        return;
                      }
                      if (e.key === 'Enter' && showTransp && transpFiltrados.length > 0) { e.preventDefault(); setTransporteSel(transpFiltrados[transpIdx]); setBuscaTransp(''); setShowTransp(false); setTimeout(() => navegarFocavel('next'), 50); }
                      else if (e.key === 'Enter' && !showTransp) { e.preventDefault(); setShowTransp(true); setTranspIdx(0); }
                      else if (e.key === 'Enter') { e.preventDefault(); navegarFocavel('next'); }
                      if (e.key === 'ArrowDown') { e.preventDefault(); if (!showTransp) { setShowTransp(true); setTranspIdx(0); } else { setTranspIdx(p => Math.min(p + 1, transpFiltrados.length - 1)); } }
                      if (e.key === 'ArrowUp' && showTransp) { e.preventDefault(); setTranspIdx(p => Math.max(p - 1, 0)); }
                      if (e.key === 'Escape') setShowTransp(false);
                    }}
                    placeholder=" "
                    className={`${MI_INPUT} ${transporteSel.CODTPTRANSP ? 'bg-gray-100 dark:bg-zinc-900 cursor-default' : ''}`}
                  />
                  <label className={MI_LABEL}>Transportadora</label>
                  {showTransp && !transporteSel.CODTPTRANSP && transpFiltrados.length > 0 ? (
                    <div className="absolute bottom-full left-0 right-0 z-50 mb-1 max-h-40 overflow-auto bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-600 rounded-lg shadow-xl">
                      {transpFiltrados.map((t, idx) => (
                        <div key={t.CODTPTRANSP} data-kbd-ativo={(idx === transpIdx) || undefined} className={`px-3 py-1.5 cursor-pointer text-sm ${idx === transpIdx ? 'bg-blue-50 dark:bg-blue-950' : 'hover:bg-gray-50 dark:hover:bg-zinc-700'}`}
                          onMouseDown={(ev) => { ev.preventDefault(); setTransporteSel(t); setBuscaTransp(''); setShowTransp(false); setTimeout(() => navegarFocavel('next'), 50); }}
                        >{t.CODTPTRANSP} - {t.DESCR}</div>
                      ))}
                    </div>
                  ) : null}
              </div>

              {/* Valor Transporte */}
              <div className="relative h-full min-w-[200px]">
                <input type="text" value={valTransp}
                  onFocus={(e) => { e.target.select(); }}
                  onChange={(e) => {
                    const nums = e.target.value.replace(/\D/g, '');
                    const dec = Number(nums) / 100;
                    setValTranspDec(dec);
                    setValTransp(dec.toLocaleString('pt-br', { style: 'currency', currency: 'BRL' }));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') { e.preventDefault(); navegarFocavel('next'); }
                    const el = e.target as HTMLInputElement;
                    if (e.key === 'ArrowRight' && el.selectionStart === el.value.length) { e.preventDefault(); navegarFocavel('next'); }
                    if (e.key === 'ArrowLeft' && el.selectionStart === 0) { e.preventDefault(); navegarFocavel('prev'); }
                  }}
                  placeholder=" "
                  className="peer h-full w-full rounded-[7px] border border-gray-300 dark:border-gray-400 bg-transparent px-3 py-2.5 font-sans text-sm font-normal outline outline-0 transition-all focus:border-gray-600 dark:focus:border-gray-200 focus:border-t-transparent dark:focus:border-t-transparent dark:border-t-transparent border-t-transparent placeholder-shown:border-t placeholder-shown:border-gray-300 dark:placeholder-shown:border-gray-400" />
                <label className="text-gray-700 before:content[' '] after:content[' '] pointer-events-none absolute left-0 -top-1.5 flex h-full w-full select-none text-[11px] font-normal leading-tight transition-all before:pointer-events-none before:mt-[6.5px] before:mr-1 before:box-border before:block before:h-1.5 before:w-2.5 before:rounded-tl-md before:border-t before:border-l before:border-gray-300 before:transition-all after:pointer-events-none after:mt-[6.5px] after:ml-1 after:box-border after:block after:h-1.5 after:w-2.5 after:flex-grow after:rounded-tr-md after:border-t after:border-r after:border-gray-300 after:transition-all peer-placeholder-shown:text-sm peer-placeholder-shown:leading-[3.75] peer-placeholder-shown:text-gray-700 dark:peer-placeholder-shown:text-gray-800 peer-placeholder-shown:before:border-transparent peer-placeholder-shown:after:border-transparent peer-focus:text-[11px] peer-focus:leading-tight peer-focus:text-gray-600 dark:peer-focus:text-gray-200 peer-focus:before:border-t-1 peer-focus:before:border-l-2 peer-focus:before:border-gray-600 dark:peer-focus:before:border-gray-200 peer-focus:after:border-t-1 peer-focus:after:border-r-2 peer-focus:after:border-gray-600 dark:peer-focus:after:border-gray-200">Valor Transporte</label>
              </div>

              {/* Obs. Faturamento (read-only — montado automaticamente pelas regras) */}
              <div className="relative h-full min-w-[200px]">
                <input type="text" readOnly tabIndex={0}
                  value={obsfatTexto}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') { e.preventDefault(); navegarFocavel('next'); }
                  }}
                  placeholder=" "
                  className={`${MI_INPUT} bg-gray-100 dark:bg-zinc-900 cursor-default ${obsfatTexto ? 'font-semibold' : ''}`}
                />
                <label className={MI_LABEL}>Obs. Faturamento</label>
              </div>

              {/* Pedido */}
              <div className="relative h-full min-w-[200px]">
                <input type="text" value={pedido} onChange={(e) => setPedido(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') { e.preventDefault(); navegarFocavel('next'); }
                    const el = e.target as HTMLInputElement;
                    if (e.key === 'ArrowRight' && el.selectionStart === el.value.length) { e.preventDefault(); navegarFocavel('next'); }
                    if (e.key === 'ArrowLeft' && el.selectionStart === 0) { e.preventDefault(); navegarFocavel('prev'); }
                  }}
                  placeholder=" "
                  className="peer h-full w-full rounded-[7px] border border-gray-300 dark:border-gray-400 bg-transparent px-3 py-2.5 font-sans text-sm font-normal outline outline-0 transition-all focus:border-gray-600 dark:focus:border-gray-200 focus:border-t-transparent dark:focus:border-t-transparent dark:border-t-transparent border-t-transparent placeholder-shown:border-t placeholder-shown:border-gray-300 dark:placeholder-shown:border-gray-400" />
                <label className="text-gray-700 before:content[' '] after:content[' '] pointer-events-none absolute left-0 -top-1.5 flex h-full w-full select-none text-[11px] font-normal leading-tight transition-all before:pointer-events-none before:mt-[6.5px] before:mr-1 before:box-border before:block before:h-1.5 before:w-2.5 before:rounded-tl-md before:border-t before:border-l before:border-gray-300 before:transition-all after:pointer-events-none after:mt-[6.5px] after:ml-1 after:box-border after:block after:h-1.5 after:w-2.5 after:flex-grow after:rounded-tr-md after:border-t after:border-r after:border-gray-300 after:transition-all peer-placeholder-shown:text-sm peer-placeholder-shown:leading-[3.75] peer-placeholder-shown:text-gray-700 dark:peer-placeholder-shown:text-gray-800 peer-placeholder-shown:before:border-transparent peer-placeholder-shown:after:border-transparent peer-focus:text-[11px] peer-focus:leading-tight peer-focus:text-gray-600 dark:peer-focus:text-gray-200 peer-focus:before:border-t-1 peer-focus:before:border-l-2 peer-focus:before:border-gray-600 dark:peer-focus:before:border-gray-200 peer-focus:after:border-t-1 peer-focus:after:border-r-2 peer-focus:after:border-gray-600 dark:peer-focus:after:border-gray-200">Pedido</label>
              </div>
            </div>

            {/* Linha 3: Local de entrega + Obs + Alerta operação */}
            <div className={`grid gap-3 mt-2`} style={{ gridTemplateColumns: impedimentoVenda ? '1fr 1fr 1fr' : '1fr 2fr' }}>
              {/* Local de entrega: liberado só para cliente com "Habilitar Local de Entrega" no cadastro */}
              <div className="relative min-w-[200px]">
                {permiteLocalEntrega && !localEntrega ? (
                  <Search size={14} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-700 z-10 pointer-events-none" />
                ) : null}
                <input type="text" tabIndex={permiteLocalEntrega ? 0 : -1}
                  disabled={!permiteLocalEntrega}
                  readOnly={!!localEntrega}
                  title={permiteLocalEntrega ? 'Código ou nome do cliente onde a mercadoria será entregue' : 'Habilite "Local de Entrega" no cadastro do cliente para usar'}
                  value={localEntregaTexto ?? (permiteLocalEntrega ? buscaLocal : clienteSelecionado ? 'Não habilitado para este cliente' : '')}
                  onChange={(e) => { setBuscaLocal(e.target.value.toUpperCase()); setResultadosLocal([]); }}
                  onDoubleClick={() => { if (localEntrega) limparLocalEntrega(); }}
                  onBlur={() => setTimeout(() => setResultadosLocal([]), 150)}
                  onKeyDown={(e) => {
                    if (localEntrega) {
                      if (e.key === 'Enter') { e.preventDefault(); navegarFocavel('next'); }
                      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); limparLocalEntrega(); }
                      return;
                    }
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (resultadosLocal[localIdx]) escolherLocalEntrega(resultadosLocal[localIdx]);
                      else if (buscaLocal.trim()) buscarLocalEntrega();
                      else navegarFocavel('next');
                    }
                    if (e.key === 'ArrowDown' && resultadosLocal.length) { e.preventDefault(); setLocalIdx((p) => Math.min(p + 1, resultadosLocal.length - 1)); }
                    if (e.key === 'ArrowUp' && resultadosLocal.length) { e.preventDefault(); setLocalIdx((p) => Math.max(p - 1, 0)); }
                    if (e.key === 'Escape') { setResultadosLocal([]); setBuscaLocal(''); }
                  }}
                  placeholder=" "
                  className={`${MI_INPUT} ${localEntrega || !permiteLocalEntrega ? 'bg-gray-100 dark:bg-zinc-900 cursor-default' : ''} ${!permiteLocalEntrega ? 'opacity-60' : ''}`}
                />
                <label className={MI_LABEL}>Local de Entrega</label>
                {localEntrega ? (
                  <button type="button" tabIndex={-1} className={MI_BTN} title="Remover local de entrega" aria-label="Remover local de entrega" onClick={limparLocalEntrega}>
                    <X size={14} />
                  </button>
                ) : null}
                {resultadosLocal.length > 0 && !localEntrega ? (
                  <div className="absolute bottom-full left-0 right-0 z-50 mb-1 max-h-48 overflow-auto bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-600 rounded-lg shadow-xl">
                    {resultadosLocal.map((cli, idx) => (
                      <div key={cli.CODCLI || cli.codcli} data-kbd-ativo={(idx === localIdx) || undefined}
                        className={`px-3 py-1.5 cursor-pointer text-sm ${idx === localIdx ? 'bg-blue-50 dark:bg-blue-950' : 'hover:bg-gray-50 dark:hover:bg-zinc-700'}`}
                        onMouseDown={(ev) => { ev.preventDefault(); escolherLocalEntrega(cli); }}
                      >
                        <div className="font-semibold">{cli.CODCLI || cli.codcli} - {cli.NOME || cli.nome}</div>
                        <div className="text-xs text-gray-700 dark:text-gray-300">{[cli.ENDER || cli.ender, cli.BAIRRO || cli.bairro, cli.CIDADE || cli.cidade, cli.UF || cli.uf].filter(Boolean).join(', ')}</div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
              <div className="relative h-full min-w-[200px]">
                <input type="text" value={obs} onChange={(e) => setObs(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') { e.preventDefault(); navegarFocavel('next'); }
                    const el = e.target as HTMLInputElement;
                    if (e.key === 'ArrowRight' && el.selectionStart === el.value.length) { e.preventDefault(); navegarFocavel('next'); }
                    if (e.key === 'ArrowLeft' && el.selectionStart === 0) { e.preventDefault(); navegarFocavel('prev'); }
                  }}
                  placeholder=" "
                  className="peer h-full w-full rounded-[7px] border border-gray-300 dark:border-gray-400 bg-transparent px-3 py-2.5 font-sans text-sm font-normal outline outline-0 transition-all focus:border-gray-600 dark:focus:border-gray-200 focus:border-t-transparent dark:focus:border-t-transparent dark:border-t-transparent border-t-transparent placeholder-shown:border-t placeholder-shown:border-gray-300 dark:placeholder-shown:border-gray-400" />
                <label className="text-gray-700 before:content[' '] after:content[' '] pointer-events-none absolute left-0 -top-1.5 flex h-full w-full select-none text-[11px] font-normal leading-tight transition-all before:pointer-events-none before:mt-[6.5px] before:mr-1 before:box-border before:block before:h-1.5 before:w-2.5 before:rounded-tl-md before:border-t before:border-l before:border-gray-300 before:transition-all after:pointer-events-none after:mt-[6.5px] after:ml-1 after:box-border after:block after:h-1.5 after:w-2.5 after:flex-grow after:rounded-tr-md after:border-t after:border-r after:border-gray-300 after:transition-all peer-placeholder-shown:text-sm peer-placeholder-shown:leading-[3.75] peer-placeholder-shown:text-gray-700 dark:peer-placeholder-shown:text-gray-800 peer-placeholder-shown:before:border-transparent peer-placeholder-shown:after:border-transparent peer-focus:text-[11px] peer-focus:leading-tight peer-focus:text-gray-600 dark:peer-focus:text-gray-200 peer-focus:before:border-t-1 peer-focus:before:border-l-2 peer-focus:before:border-gray-600 dark:peer-focus:before:border-gray-200 peer-focus:after:border-t-1 peer-focus:after:border-r-2 peer-focus:after:border-gray-600 dark:peer-focus:after:border-gray-200">Observação</label>
              </div>
              {/* Alerta de operação */}
              {impedimentoVenda ? (
                <div className="flex items-center gap-1.5 px-3 py-1 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-md text-xs">
                  <AlertTriangle size={13} className="text-amber-600 shrink-0" />
                  <span className="font-semibold text-amber-700 dark:text-amber-300">{impedimentoVenda}</span>
                </div>
              ) : null}
            </div>

            {/* Modal Prazo */}
            {openModalPrazo ? (
              <ModalPrazoParcelas
                onClose={() => setOpenModalPrazo(false)}
                dadosIniciais={prazosArray.length > 0 ? prazosArray : undefined}
                onConfirm={(novosPrazos: any[]) => {
                  setPrazosArray(novosPrazos);
                  if (novosPrazos.length > 0) {
                    setPrazo(novosPrazos.map((p: any) => p.dias).join(' '));
                  } else {
                    setPrazo('');
                  }
                  setOpenModalPrazo(false);
                }}
              />
            ) : null}

            {/* Linha final: Botões */}
            <div className="flex items-center justify-end mt-3">
              <div className="flex items-center gap-2">
                <button
                  disabled={totalItens === 0 || !clienteSelecionado}
                  onClick={handleSalvarOrcamento}
                  className="px-4 py-1.5 text-xs font-bold rounded-md bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Salvar Orçamento
                </button>
                {podeSolicitarCredito ? (
                  <button
                    onClick={() => setModalCreditoOpen(true)}
                    title="Salva a venda como orçamento e pede a liberação de crédito ao Financeiro"
                    className="px-4 py-1.5 text-xs font-bold rounded-md bg-red-600 hover:bg-red-700 text-white inline-flex items-center gap-1.5"
                  >
                    <Send size={13} />
                    {solicitacaoCredito?.situacao === 'PENDENTE' ? 'Refazer Solicitação de Crédito' : 'Solicitar Crédito'}
                  </button>
                ) : null}
                {statusVenda === 'BLOQUEIO_PRECO' ? (
                  <button
                    disabled={vendaBloqueada}
                    onClick={async () => {
                      setEnvioOpen(true);
                      setEnvioStep('montando');
                      setEnvioMsg('Esta venda possui itens com preço abaixo da tabela.\nEla será salva como BLOQUEADA e enviada para análise do setor responsável.');

                      try {
                        const prazosPayload = prazosArray.map((p: any) => ({ data: p.dataVencimento, dia: Number(p.dias) }));
                        const armId = Number(selectedArmazem?.value) || 1;

                        const payload = {
                          header: {
                            operacao: Number(documento?.COD_OPERACAO) || 1,
                            codcli: String(clienteSelecionado?.codcli || clienteSelecionado?.CODCLI || ''),
                            codusr: Number(user?.codusr) || 0,
                            pedido: pedido || '', tipo: 'P',
                            tele: operadorSel?.nome ? 'S' : 'N',
                            transp: transporteSel?.DESCR || '',
                            codtptransp: transporteSel?.CODTPTRANSP ? Number(transporteSel.CODTPTRANSP) : null,
                            vlrfrete: valTranspDec || 0, prazo: prazo || '',
                            localentregacliente: localEntregaTexto,
                            obs: obs || '', obsfat: obsfatTexto || obsFat || '',
                            bloqueada: 'S',
                            estoque_virtual: 'N', uName: user?.usuario || '',
                            nomecf: clienteSelecionado.nomefant || clienteSelecionado.nome || null,
                            vendedor: vendedorSel?.codigo || null, operador: operadorSel?.codigo || null,
                            formaPagamento: fPagamento ? (opcoesFP.find(f => f.id === fPagamento)?.descricao || fPagamento) : null,
          parcelasCartao: isCartaoCredito ? (parcelasCartao > 0 ? parcelasCartao : 1) : null,
                            avista: isAvista,
          avistaMotivo: isAvista ? avistaMotivo : null,
                            requisicao: requisicao || '',
                            tipo_movimentacao: 'SAIDA', tipo_operacao: 'VENDA',
                            draft_id: draftIdRef.current || undefined,
                          },
                          itens: itensGrid.map((it: any, idx: number) => ({
                            codprod: it.codprod, qtd: it.qtd, prunit: it.prunit, arm_id: armId,
                            ref: it.ref || '', descr: it.descr || '', desconto: it.desconto_percentual || 0,
                            codvend: vendedorSel?.codigo || null, codoperador: operadorSel?.codigo || null,
                            nritem: it.nritem || String(idx + 1), nrequis: it.nrequis || '', demanda: it.demanda || 'S', qtdpnd: it.qtdpnd || 0,
                            ...(it.promoAtiva && it.promocao ? { id_promocao_item: it.promocao.id_promocao_item, promocao_id: it.promocao.id_promocao, promoQty: it.qtd, quantidade_promocional: it.qtd } : {}),
                            ...(it.campos_fiscais || {}),
                          })),
                          prazos: prazosPayload,
                        };

                        setEnvioStep('enviando');
                        setEnvioMsg('Salvando venda bloqueada...');

                        const resp = await api.post('/api/vendas/postgresql/finalizarVenda', payload);
                        const data = resp.data;

                        if (data?.ok) {
                          setEnvioStep('ok');
                          setEnvioResp(data);
                          setEnvioMsg(`Venda Nº ${data.nrovenda} salva como BLOQUEADA.\nO setor de análise irá avaliar os preços e liberar ou ajustar a venda.`);
                          vendaSalvaRef.current = true; try { Object.keys(sessionStorage).forEach(k => { if (k.startsWith('novaVendaV2_draft')) sessionStorage.removeItem(k); }); } catch {}
                          if (draftIdRef.current) draftIdRef.current = null;
                        } else {
                          setEnvioStep('erro');
                          setEnvioMsg(data?.error || 'Falha ao salvar venda bloqueada.');
                        }
                      } catch (err: any) {
                        setEnvioStep('erro');
                        setEnvioMsg(err?.response?.data?.error || err?.message || 'Erro ao salvar');
                      }
                    }}
                    className="px-4 py-1.5 text-xs font-bold rounded-md bg-amber-500 hover:bg-amber-600 text-white disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Solicitar Desbloqueio
                  </button>
                ) : (
                  <button
                    disabled={vendaBloqueada}
                    title={impedimentoVenda || ''}
                    onClick={handleFinalizarVenda}
                    className="px-4 py-1.5 text-xs font-bold rounded-md bg-green-600 hover:bg-green-700 text-white disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Finalizar Venda
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </ContextMenuTrigger>

      {/* Context Menu */}
      <ContextMenuContent className="w-56">
        <ContextMenuLabel className="text-xs text-gray-800">
          {itemMenu ? `${itemMenu.ref || itemMenu.codprod}` : 'Nenhum item selecionado'}
        </ContextMenuLabel>
        <ContextMenuSeparator />
        <ContextMenuItem onClick={() => setAddItemOpen(true)}>
          <Plus size={14} className="mr-2" /> Adicionar Item
          <span className="ml-auto text-[10px] text-gray-700">Ctrl++</span>
        </ContextMenuItem>
        <ContextMenuItem onClick={() => {
          const item = itemMenu;
          if (item) setZoomProduto({ codprod: item.codprod, ref: item.ref, descr: item.descr });
        }}>
          <ShoppingCart size={14} className="mr-2" /> Zoom Produto
          <span className="ml-auto text-[10px] text-gray-700">Ctrl+Z</span>
        </ContextMenuItem>
        <ContextMenuItem onClick={() => {
          const item = itemMenu;
          if (item) {
            fetch(`/api/produtos/get/${item.codprod}`).then(r => r.json()).then(data => {
              const gpe = (data.codgpe || '').trim();
              if (gpe) { setProdutoEquivalente({ ...item, codgpe: gpe }); setModalEquivalentes(true); }
              else toast({ title: 'Produto sem grupo de equivalência' });
            }).catch(() => toast({ title: 'Erro' }));
          }
        }}>
          Equivalentes
          <span className="ml-auto text-[10px] text-gray-700">F9</span>
        </ContextMenuItem>
        <ContextMenuItem onClick={() => {
          const item = itemMenu;
          if (item) { setProdutoHist({ codprod: item.codprod, ref: item.ref, descr: item.descr }); setModalHistProduto(true); }
        }}>
          Histórico Produto
          <span className="ml-auto text-[10px] text-gray-700">F10</span>
        </ContextMenuItem>
      </ContextMenuContent>

      {/* Modal Salvar Orçamento */}
      <ModalSolicitarCredito
        open={modalCreditoOpen}
        onClose={() => setModalCreditoOpen(false)}
        codcli={codcliCredito}
        nomeCliente={String(clienteSelecionado?.nomefant || clienteSelecionado?.nome || '')}
        totalVenda={totalVenda}
        saldoCliente={saldoCliente}
        diasAtraso={Number(clienteSelecionado?.diasAtrasado || 0)}
        limiteAtraso={Number(clienteSelecionado?.limiteAtraso || 0)}
        motivo={motivoCredito}
        formaPagamento={fPagamento ? (opcoesFP.find(f => f.id === fPagamento)?.descricao || String(fPagamento)) : ''}
        prazo={prazo || ''}
        codvend={vendedorSel?.codigo ? String(vendedorSel.codigo) : null}
        pendente={solicitacaoCredito?.situacao === 'PENDENTE' ? solicitacaoCredito : null}
        salvarOrcamento={executarSalvarOrcamento}
        onCriada={() => { if (codcliCredito) carregarSolicitacaoCredito(codcliCredito); }}
        onConcluido={() => {
          // Igual ao OK do "Salvar Orçamento": fecha a venda e volta à Central (orçamento "Aguardando crédito")
          setModalCreditoOpen(false);
          setSalvarOpen(false); setSalvarResp(null); setSalvarStep('validade');
          vendaSalvaRef.current = true; try { Object.keys(sessionStorage).forEach(k => { if (k.startsWith('novaVendaV2_draft')) sessionStorage.removeItem(k); }); } catch {}
          sessionStorage.removeItem('centralV2_modalAberto');
          if (onSaved) onSaved();
        }}
      />
      {salvarOpen ? (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={() => { if (salvarStep === 'validade' || salvarStep === 'ok' || salvarStep === 'erro') { setSalvarOpen(false); setSalvarResp(null); setSalvarMsg(''); setSalvarStep('validade'); } }} />
          <div className="relative z-10 w-[92%] max-w-md rounded-xl bg-white dark:bg-zinc-800 p-5 shadow-xl border border-slate-200 dark:border-zinc-700">

            {salvarStep === 'validade' ? (
              <>
                <div className="font-semibold text-gray-900 dark:text-white text-lg mb-3">Salvar Orçamento</div>
                <div className="text-sm text-gray-700 dark:text-gray-300 mb-4">Defina o prazo de validade do orçamento (máximo {prazoValidadeMax} dias):</div>
                <div className="flex items-center gap-3 mb-4">
                  <input type="number" min="1" max={prazoValidadeMax} value={diasValidade}
                    onChange={(e) => { const v = Math.min(Math.max(parseInt(e.target.value) || 1, 1), prazoValidadeMax); setDiasValidade(String(v)); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); executarSalvarOrcamento(); } }}
                    className="w-20 h-10 text-center text-lg font-bold border border-gray-300 dark:border-zinc-600 rounded-lg bg-white dark:bg-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-400"
                  />
                  <span className="text-sm font-medium text-gray-700 dark:text-gray-300">dias</span>
                </div>
                <div className="flex justify-end gap-2">
                  <button className="px-4 py-2 rounded-md bg-gray-200 dark:bg-zinc-700 text-gray-800 dark:text-gray-200 text-sm font-semibold hover:bg-gray-300"
                    onClick={() => { setSalvarOpen(false); }}>
                    Cancelar
                  </button>
                  <button className="px-4 py-2 rounded-md bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700"
                    onClick={executarSalvarOrcamento}>
                    Salvar
                  </button>
                </div>
              </>
            ) : (
              <>
                {salvarStep === 'enviando' || salvarStep === 'montando' ? (
                  <div className="flex flex-col items-center justify-center py-8 gap-4">
                    <div className="h-10 w-10 rounded-full border-3 border-slate-300 border-t-blue-600 animate-spin" />
                    <div className="font-semibold text-gray-900 dark:text-white">
                      {salvarStep === 'montando' ? 'Montando dados...' : 'Salvando orçamento...'}
                    </div>
                  </div>
                ) : (
                <div className="flex items-center gap-3">
                  {salvarStep === 'ok' ? (
                    <div className="h-6 w-6 rounded-full bg-green-500 flex items-center justify-center text-white text-sm font-bold">✓</div>
                  ) : (
                    <div className="h-6 w-6 rounded-full bg-red-500 flex items-center justify-center text-white text-sm font-bold">!</div>
                  )}
                  <div className="flex-1">
                    <div className="font-semibold text-gray-900 dark:text-white">
                      {salvarStep === 'ok' ? 'Orçamento salvo' : 'Falha ao salvar'}
                    </div>
                    {salvarStep === 'erro' ? <div className="text-sm text-red-600 mt-0.5">{salvarMsg}</div> : null}
                  </div>
                </div>
                )}

                {salvarStep === 'ok' && salvarResp ? (
                  <div className="mt-3 text-sm text-gray-700 dark:text-gray-300 text-center">
                    <div><span className="text-gray-500">ID:</span> {salvarResp?.draft_id || salvarResp?.id || '-'}</div>
                    <div className="text-xs mt-1 text-gray-500">Válido por {diasValidade} dia(s)</div>
                  </div>
                ) : null}

                <div className="mt-6 flex justify-end gap-2">
                  {salvarStep === 'ok' ? (
                    <button className="px-4 py-2 rounded-md bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700"
                      onClick={() => {
                        setSalvarOpen(false); setSalvarResp(null); setSalvarStep('validade');
                        vendaSalvaRef.current = true; try { Object.keys(sessionStorage).forEach(k => { if (k.startsWith('novaVendaV2_draft')) sessionStorage.removeItem(k); }); } catch {}
                        sessionStorage.removeItem('centralV2_modalAberto');
                        if (onSaved) onSaved();
                      }}>
                      OK
                    </button>
                  ) : salvarStep === 'erro' ? (
                    <button className="px-4 py-2 rounded-md bg-gray-200 dark:bg-zinc-700 text-gray-800 dark:text-gray-200 text-sm font-semibold hover:bg-gray-300"
                      onClick={() => { setSalvarOpen(false); setSalvarResp(null); setSalvarMsg(''); setSalvarStep('validade'); }}>
                      Fechar
                    </button>
                  ) : null}
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}

      {/* Modal Finalizar Venda */}
      {envioOpen ? (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={() => { if (envioStep === 'ok' || envioStep === 'erro') { setEnvioOpen(false); setEnvioResp(null); setEnvioMsg(''); } }} />
          <div className="relative z-10 w-[92%] max-w-md rounded-xl bg-white dark:bg-zinc-800 p-5 shadow-xl border border-slate-200 dark:border-zinc-700">
            {envioStep === 'enviando' || envioStep === 'montando' ? (
              <div className="flex flex-col items-center justify-center py-8 gap-4">
                <div className="h-10 w-10 rounded-full border-3 border-slate-300 border-t-blue-600 animate-spin" />
                <div className="font-semibold text-gray-900 dark:text-white">
                  {envioStep === 'montando' ? 'Montando dados...' : 'Finalizando venda...'}
                </div>
                {envioMsg ? <div className="text-sm text-gray-500 dark:text-gray-400 text-center">{envioMsg}</div> : null}
              </div>
            ) : (
            <div className="flex items-center gap-3">
              {envioStep === 'ok' ? (
                <div className="h-6 w-6 rounded-full bg-green-500 flex items-center justify-center text-white text-sm font-bold">✓</div>
              ) : (
                <div className="h-6 w-6 rounded-full bg-red-500 flex items-center justify-center text-white text-sm font-bold">!</div>
              )}
              <div className="flex-1">
                <div className="font-semibold text-gray-900 dark:text-white">
                  {envioStep === 'ok' ? 'Venda finalizada' : 'Falha ao finalizar'}
                </div>
                {envioMsg ? <div className={`text-sm mt-0.5 ${envioStep === 'erro' ? 'text-red-600' : 'text-gray-700 dark:text-gray-300'}`}>{envioMsg}</div> : null}
              </div>
            </div>
            )}

            {envioStep === 'ok' && envioResp ? (
              <div className="mt-3 text-sm text-gray-700 dark:text-gray-300 text-center">
                <div className="text-lg font-bold text-green-600">Nº {envioResp.nrovenda}</div>
                <div className="text-xs mt-1 text-gray-500">Status: {envioResp.status}</div>
              </div>
            ) : null}

            <div className="mt-6 flex justify-end gap-2">
              {envioStep === 'ok' ? (
                <button className="px-4 py-2 rounded-md bg-green-600 text-white text-sm font-semibold hover:bg-green-700"
                  onClick={() => {
                    setEnvioOpen(false); setEnvioResp(null); setEnvioMsg('');
                    sessionStorage.removeItem('centralV2_modalAberto');
                    if (onSaved) onSaved();
                  }}>
                  OK
                </button>
              ) : envioStep === 'erro' ? (
                <button className="px-4 py-2 rounded-md bg-gray-200 dark:bg-zinc-700 text-gray-800 dark:text-gray-200 text-sm font-semibold hover:bg-gray-300"
                  onClick={() => { setEnvioOpen(false); setEnvioResp(null); setEnvioMsg(''); }}>
                  Fechar
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* Confirmação deletar todos */}
      <AlertDialog open={confirmDeleteAll} onOpenChange={setConfirmDeleteAll}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover todos os itens</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja remover todos os {totalItens} itens do carrinho? Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction className="bg-red-600 hover:bg-red-700" onClick={() => { setItensGrid([]); toast({ title: 'Todos os itens foram removidos' }); }}>
              Remover Todos
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Modais */}
      <ModalAdicionarItemRapido
        isOpen={addItemOpen}
        onClose={() => { setAddItemOpen(false); restaurarFocoGrid(); }}
        onAdicionarItens={handleAdicionarItens}
        itensExistentes={itensGrid.map((i) => i.codprod)}
        armId={selectedArmazem?.value}
        tipoPreco={clienteSelecionado?.prvenda || '0'}
        codcli={String(clienteSelecionado?.codcli || '').trim()}
        regraTabela={regraTabela}
      />

      {zoomProduto ? (
        <ProductZoomModal
          open={!!zoomProduto}
          onOpenChange={(open) => { if (!open) { setZoomProduto(null); restaurarFocoGrid(); } }}
          productId={zoomProduto.codprod}
        />
      ) : null}

      {modalEquivalentes && produtoEquivalente ? (
        <ModalEquivalentes
          isOpen={modalEquivalentes}
          onClose={() => { setModalEquivalentes(false); setProdutoEquivalente(null); restaurarFocoGrid(); }}
          onAdicionarItens={handleAdicionarItens}
          itensExistentes={itensGrid.map((i) => i.codprod)}
          produto={produtoEquivalente}
        />
      ) : null}

      {modalHistProduto && produtoHist ? (
        <ModalHistoricoProduto
          isOpen={modalHistProduto}
          onClose={() => { setModalHistProduto(false); setProdutoHist(null); restaurarFocoGrid(); }}
          produto={produtoHist}
        />
      ) : null}
    </ContextMenu>
  );
};

export default NovaVendaV2;
