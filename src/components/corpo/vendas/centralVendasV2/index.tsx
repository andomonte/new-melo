import React, { useEffect, useState, useRef, useContext } from 'react';
import { Vendas, getVendas, Venda } from '@/data/vendas/vendas';
import { useDebounce } from 'use-debounce';
import {
  CircleChevronDown,
  PlusIcon,
  Pencil,
  Eye,
  Lock,
  Trash2,
  Copy,
  FileText,
} from 'lucide-react';

import DataTable from '@/components/common/DataTableNavegavel';
import { DefaultButton } from '@/components/common/Buttons';
import SelectInput from '@/components/common/SelectPadrao'; // NOSSO COMPONENTE PADRÃO
import { useToast } from '@/hooks/use-toast';
import { mostrarAlerta } from '@/components/common/AlertaCentralGlobal';
import { createPortal } from 'react-dom';
import { ajustarMenuNaTela } from '@/utils/ajustarMenuNaTela';
import { AuthContext } from '@/contexts/authContexts';
import { usePode } from '@/hooks/usePode';
import ModalVerItensVenda from '../centralVendas/ModalVerItensVenda';
import CompartilharOrcamentoModal from '../centralVendas/CompartilharOrcamentoModal';
import NovaVendaV2 from '../novaVendaV2';
import ModalAnaliseLiberacao from '../bloqueadas/ModalAnaliseLiberacao';
import ModalEditarVendaFinalizada from './ModalEditarVendaFinalizada';
import { useRouter } from 'next/router';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

// Tipos e Interfaces
type SortDir = 'asc' | 'desc';
export type Permissao = {
  cadastrar?: boolean;
  editar?: boolean;
  remover?: boolean;
  consultar?: boolean;
  grupoId: string;
  id: number;
  tb_telas: {
    CODIGO_TELA: number;
    PATH_TELA: string;
    NOME_TELA: string;
  };
};

type User = {
  usuario: string;
  perfil: string;
  obs: string;
  codusr: string;
  filial: string;
  permissoes?: Permissao[];
  funcoes?: string[];
};

interface AuthContextProps {
  user: User | null;
}

type VendaStatus =
  | 'faturada'
  | 'finalizada'
  | 'salva'
  | 'salva2'
  | 'todas'
  | 'combinadas'
  | 'bloqueada'
  | undefined;

// --- Material Input (mesmo padrão da Nova Venda V2) ---
const MI_INPUT = 'peer h-full w-full rounded-[7px] border-2 border-gray-300 dark:border-gray-400 bg-transparent px-3 py-2.5 !pr-9 font-sans text-sm font-normal text-gray-900 dark:text-white outline outline-0 transition-colors focus:border-blue-500 dark:focus:border-blue-400 focus:border-t-transparent dark:focus:border-t-transparent dark:border-t-transparent border-t-transparent placeholder-shown:border-t placeholder-shown:border-gray-300 dark:placeholder-shown:border-gray-400';
const MI_LABEL = 'text-gray-900 dark:text-white before:content-[" "] after:content-[" "] pointer-events-none absolute left-0 -top-1.5 flex h-full w-full select-none text-[11px] font-bold leading-tight transition-all before:pointer-events-none before:mt-[6.5px] before:mr-1 before:box-border before:block before:h-1.5 before:w-2.5 before:rounded-tl-md before:border-t before:border-l before:border-gray-300 before:transition-all after:pointer-events-none after:mt-[6.5px] after:ml-1 after:box-border after:block after:h-1.5 after:w-2.5 after:flex-grow after:rounded-tr-md after:border-t after:border-r after:border-gray-300 after:transition-all peer-placeholder-shown:text-sm peer-placeholder-shown:leading-[3.75] peer-placeholder-shown:text-gray-600 dark:peer-placeholder-shown:text-gray-300 peer-placeholder-shown:before:border-transparent peer-placeholder-shown:after:border-transparent peer-focus:text-[11px] peer-focus:leading-tight peer-focus:text-blue-600 dark:peer-focus:text-blue-400 peer-focus:before:border-t-1 peer-focus:before:border-l-2 peer-focus:before:border-blue-500 dark:peer-focus:before:border-blue-400 peer-focus:after:border-t-1 peer-focus:after:border-r-2 peer-focus:after:border-blue-500 dark:peer-focus:after:border-blue-400';

// --- Constantes ---
const statusOptions = [
  { value: 'combinadas', label: 'Não Faturadas + Orçadas' },
  { value: 'todas', label: 'Todas' },
  { value: 'salva', label: 'Orçadas' },
  { value: 'salva2', label: 'Orçadas Vencidas' },
  { value: 'faturada', label: 'Faturadas' },
  { value: 'finalizada', label: 'Não Faturadas' },
  { value: 'bloqueada', label: 'Bloqueadas' },
  { value: 'cancelada', label: 'Canceladas' }, // <— NOVO
];

/** ?venda=000000 abre a Central já buscando uma venda (usado por Portal Clientes › Pedidos). */
const vendaDaUrl = (): string => {
  if (typeof window === 'undefined') return '';
  const v = new URLSearchParams(window.location.search).get('venda') || '';
  return /^\d{3,12}$/.test(v) ? v : '';
};

// --- Componente Principal ---
const VendasPage = () => {
  // coluna atualmente escolhida para a busca
  const [searchField, setSearchField] = useState<string>('todos');

  const [codVenda, setCodVenda] = useState<string>(vendaDaUrl);
  const [debouncedCodvendFilter] = useDebounce(codVenda, 500);
  const prevSearchRef = useRef<string | null>(null);
  const [page, setPage] = useState<number>(1);
  const [perPage, setPerPage] = useState<number>(10);
  const router = useRouter();
  const [statusFilter, setStatusFilter] = useState<VendaStatus>(() => {
    if (vendaDaUrl()) return 'todas';
    if (typeof window !== 'undefined') {
      const filtroInicial = sessionStorage.getItem('centralV2_filtroInicial');
      if (filtroInicial) {
        sessionStorage.removeItem('centralV2_filtroInicial');
        if (['combinadas', 'todas', 'salva', 'salva2', 'faturada', 'finalizada', 'bloqueada', 'cancelada'].includes(filtroInicial)) {
          return filtroInicial as VendaStatus;
        }
      }
    }
    return 'combinadas';
  });
  const { dismiss, toast } = useToast();
  const [loading, setLoading] = React.useState(false);
  const [delOpen, setDelOpen] = React.useState(false);
  const [delStep, setDelStep] = React.useState<
    'idle' | 'enviando' | 'ok' | 'erro'
  >('idle');
  const [delMsg, setDelMsg] = React.useState('');
  const [draftIdAlvo, setDraftIdAlvo] = React.useState<string | null>(null);

  // NOVO: Estado para armazenar o código do vendedor associado ao usuário
  const [vendedorUsuario, setVendedorUsuario] = useState<string | null>(null);
  const [isLoadingVendedor, setIsLoadingVendedor] = useState<boolean>(true);
  const [sortBy, setSortBy] = useState<string | null>('data');
  const [sortDir, setSortDir] = useState<SortDir>('desc'); // Padrão: 'desc' (mais recente/maior)
  const [modalDesbloqueio, setModalDesbloqueio] = useState(false);
  const [codvendaDesbloqueio, setCodvendaDesbloqueio] = useState('');
  const [modalEditarFinalizada, setModalEditarFinalizada] = useState(false);
  const [codvendaEditarFinalizada, setCodvendaEditarFinalizada] = useState('');
  const [filtroVendedor, setFiltroVendedor] = useState<string>('todos');
  const [listaVendedores, setListaVendedores] = useState<{codvend: string; nome: string}[]>([]);
  // Inputs de filtro (em vez de selects)
  const [showStatusDropdown, setShowStatusDropdown] = useState(false);
  const [statusIdx, setStatusIdx] = useState(-1);
  const [showVendedorDropdown, setShowVendedorDropdown] = useState(false);
  const [vendedorIdx, setVendedorIdx] = useState(-1);
  const [buscaVendedorFiltro, setBuscaVendedorFiltro] = useState('');
  const statusInputRef = useRef<HTMLInputElement>(null);
  const vendedorInputRef = useRef<HTMLInputElement>(null);
  const novaVendaBtnRef = useRef<HTMLButtonElement>(null);

  const [confirmCancelar, setConfirmCancelar] = useState(false);
  const [codvendaCancelar, setCodvendaCancelar] = useState('');
  const [cancelando, setCancelando] = useState(false);
  const [modalNovaVenda, setModalNovaVenda] = useState(() => {
    try { return sessionStorage.getItem('centralV2_modalAberto') === 'novaVenda'; } catch { return false; }
  });
  const [confirmarLimparVenda, setConfirmarLimparVenda] = useState(false);
  const [novaVendaKey, setNovaVendaKey] = useState(0);
  const [vendas, setVendas] = useState<Vendas>({
    data: [],
    meta: { total: 0, lastPage: 1, currentPage: 1, perPage: 10 },
  });

  const { user } = useContext(AuthContext) as AuthContextProps;
  // Modelo novo de acessos (os demais: como hoje).
  const pode = usePode('/vendas/centralVendasV2');

  const [userPermissions, setUserPermissions] = useState({
    cadastrar: false,
    editar: false,
    remover: false,
    consultar: true,
  });

  const [dropdownStates, setDropdownStates] = useState<{
    [key: string]: boolean;
  }>({});
  const dropdownRefs = useRef<{ [key: string]: HTMLDivElement | null }>({});
  const actionButtonRefs = useRef<{ [key: string]: HTMLButtonElement | null }>(
    {},
  );
  const [dropdownPositions, setDropdownPositions] = useState<{
    [key: string]: { top: number; left: number } | null;
  }>({});
  const [iconRotations, setIconRotations] = useState<{
    [key: string]: boolean;
  }>({});
  // texto que o usuário está digitando no input

  // termo “confirmado” que vai para o backend (só muda no Enter)
  const [searchTerm, setSearchTerm] = useState<string | null>(() => vendaDaUrl() || null);

  // Seleção por teclado
  const [linhaSelecionada, setLinhaSelecionada] = useState(-1);
  const linhaSelecionadaRef = useRef(-1);
  linhaSelecionadaRef.current = linhaSelecionada;

  const [verItensOpen, setVerItensOpen] = useState(false);
  const [vendaComItensParaVer, setVendaComItensParaVer] =
    useState<Venda | null>(null);

  // Estados para o modal de compartilhamento de PDF
  const [compartilharPdfOpen, setCompartilharPdfOpen] = useState(false);
  const [pdfCompartilharData, setPdfCompartilharData] = useState<{
    pdfId: string;
    pdfUrl: string;
    dados: {
      codvenda: string;
      cliente_nome: string;
      total: number;
      total_com_impostos: number;
      data: string;
    };
  } | null>(null);

  const handlePageChange = (page: number) => setPage(page);
  const handlePerPageChange = (perPage: number) => setPerPage(perPage);
  // 💡 NOVA FUNÇÃO: Handler de ordenação
  const handleSortChange = (newSortBy: string, newSortDir: SortDir) => {
    setSortBy(newSortBy);
    setSortDir(newSortDir);

    // Se a página atual for diferente de 1, resete para 1 ao ordenar
    if (page !== 1) {
      setPage(1);
    }
    // O useEffect fará a chamada da API
  };
  // NOVA FUNÇÃO: Busca o vendedor associado ao usuário logado
  const buscarVendedorUsuario = async () => {
    if (!user?.usuario) return;

    try {
      setIsLoadingVendedor(true);
      const response = await fetch(`/api/usuarios/vendedor/${user.usuario}`);
      const data = await response.json();

      if (response.ok && data.codvend) {
        setVendedorUsuario(data.codvend);
      } else {
        console.warn('Usuário não possui vendedor associado:', data.error);
        setVendedorUsuario(null);
      }
    } catch (error) {
      console.error('Erro ao buscar vendedor do usuário:', error);
      setVendedorUsuario(null);
      toast({
        title: 'Erro',
        description: 'Não foi possível determinar o vendedor associado.',
        variant: 'destructive',
      });
    } finally {
      setIsLoadingVendedor(false);
    }
  };

  const isAdmin = user?.perfil === 'ADMINISTRAÇÃO';
  const temDBV = user?.funcoes?.some((f: any) => (typeof f === 'string' ? f : f?.sigla) === 'DBV');
  const temEV = user?.funcoes?.some((f: any) => (typeof f === 'string' ? f : f?.sigla) === 'EV');
  const podeVerTodos = isAdmin || temDBV;

  // Carregar lista de vendedores para o filtro
  useEffect(() => {
    if (!podeVerTodos) return;
    fetch('/api/vendedores/get?perPage=9999')
      .then(r => r.json())
      .then(data => {
        if (data?.data) {
          setListaVendedores(data.data.map((v: any) => ({ codvend: String(v.codvend).trim(), nome: v.nome || v.NOMERAZAO || '' })));
        }
      })
      .catch(() => {});
  }, [podeVerTodos]);

  // Determina o codusr a filtrar (todos ou vendedor específico)
  const codusrFiltro = podeVerTodos
    ? (filtroVendedor === 'todos' ? undefined : filtroVendedor)
    : user?.codusr;

  async function refreshVendas() {
    setLoading(true);
    try {
      const data = await getVendas({
        page,
        perPage,
        codvend: codusrFiltro,
        status: statusFilter,
        codvendUsuario: codusrFiltro,
        sortBy: sortBy || undefined,
        sortDir: sortDir || undefined,
        search: searchTerm || undefined,
        searchField: searchField || 'todos',
      });

      setVendas(data);
      setLoading(false);
    } catch (e) {
      setLoading(false);
      console.error('refreshVendas', e);
    }
  }

  function abrirExcluir(draftId: string) {
    setDraftIdAlvo(draftId);
    setDelStep('idle');
    setDelMsg('Deseja excluir esta venda salva?');
    setDelOpen(true);
  }
  async function confirmarExclusao() {
    if (!draftIdAlvo) return;

    try {
      setDelStep('enviando');
      setDelMsg('Excluindo...');

      const resp = await fetch('/api/vendas/salvar-draft', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          draft_id: draftIdAlvo,
          tipo: 'E',
          header: { tipo: 'E' },
        }),
      });

      const data = await resp.json().catch(() => ({} as any));
      if (!resp.ok) {
        throw new Error(data?.error || 'Falha ao excluir.');
      }

      setDelStep('ok');
      setDelMsg('Excluída com sucesso.');
      await refreshVendas();
    } catch (e: any) {
      setDelStep('erro');
      setDelMsg(e?.message || 'Erro ao excluir.');
    }
  }

  const handleVendas = async () => {
    setLoading(true);
    try {
      const statusToSend = statusFilter;

      const data = await getVendas({
        page,
        perPage,
        codvend: codusrFiltro,
        status: statusToSend,
        codvendUsuario: codusrFiltro,
        sortBy: sortBy || undefined,
        sortDir: sortDir || undefined,
        search: searchTerm || undefined,
        searchField: searchField || 'todos',
      });
      setLoading(false);

      setVendas(data);
    } catch {
      setLoading(false);
      // ... (seu toast)
    }
  };

  // 2) no SEU useEffect existente (não crie outro):
  useEffect(() => {
    // se o termo de busca efetivo mudou desde a última vez...
    if (prevSearchRef.current !== debouncedCodvendFilter) {
      prevSearchRef.current = debouncedCodvendFilter;

      // ... e não estamos na página 1, volte para 1 e NÃO busque agora
      if (page !== 1) {
        setPage(1);
        return; // evita 2º fetch desnecessário
      }
      // se já estamos na página 1, segue e busca normalmente
    }

    handleVendas();
    dismiss();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    page,
    perPage,
    searchTerm,
    statusFilter,
    vendedorUsuario,
    filtroVendedor,
    sortBy,
    sortDir,
  ]);

  // NOVO: useEffect para buscar o vendedor do usuário quando o user for carregado
  useEffect(() => {
    if (user?.usuario) {
      buscarVendedorUsuario();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.usuario]);

  // Escutar evento do ícone de desbloqueio no cabeçalho
  useEffect(() => {
    const handler = (e: Event) => {
      const filtro = (e as CustomEvent).detail;
      if (filtro) {
        setStatusFilter(filtro as VendaStatus);
        limparBusca();
        setPage(1);
      }
    };
    window.addEventListener('centralV2:filtro', handler);
    return () => window.removeEventListener('centralV2:filtro', handler);
  }, []);

  // Atalhos de teclado
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (verItensOpen || compartilharPdfOpen || delOpen || modalNovaVenda || modalDesbloqueio || modalEditarFinalizada) return;
      const tag = (e.target as HTMLElement)?.tagName;
      const emInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (emInput) return;
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [vendas.data, verItensOpen, compartilharPdfOpen, delOpen, modalNovaVenda, userPermissions]);

  const limparBusca = () => {
    setCodVenda('');
    setSearchTerm(null);
  };

  const handleStatusChange = (newStatus: string) => {
    setStatusFilter(newStatus as VendaStatus);
    limparBusca();
    if (page !== 1) {
      setPage(1);
    }
  };

  useEffect(() => {
    const checkPermissions = () => {
      if (user?.permissoes && Array.isArray(user.permissoes)) {
        let telaHref = sessionStorage.getItem('telaAtualMelo');
        let telaPerfil: Permissao | undefined;

        if (telaHref) {
          try {
            telaHref = JSON.parse(telaHref);
          } catch (e) {
            console.warn('telaHref não era um JSON válido', e);
          }
          telaPerfil = user.permissoes.find(
            (permissao) => permissao.tb_telas?.PATH_TELA === telaHref,
          );
        }

        if (telaPerfil) {
          setUserPermissions({
            cadastrar: telaPerfil.cadastrar || false,
            editar: telaPerfil.editar || false,
            remover: telaPerfil.remover || false,
            consultar: telaPerfil.consultar || true,
          });
        }
      }
    };
    checkPermissions();
  }, [user, toast]);

  useEffect(() => {
    if (searchTerm && searchTerm?.length > 2) {
      handleVendas();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchField]);

  // depois
  const headers = ['id', 'codcliente', 'data_venda', 'valor_total', 'status', 'action'];

  // dê um pouco mais de folga para Ações (evita cortar)
  const sizes: (number | 'X')[] = [10, 30, 12, 19, 19, 10];

  // FAÇA columnKeys baterem com o que você monta em `rows`
  const columnKeys = [
    'id',
    'codcliente',
    'data_venda',
    'valor_total',
    'status',
    'action',
  ];

  // os sortKeys podem continuar apontando para as CHAVES que seu endpoint entende
  // (muitas vezes diferentes das do row); se o backend espera 'cliente' e 'data', mantenha assim:
  const sortKeys = ['codvenda', 'codcli', 'data', 'total', 'status', null];
  const searchFieldOptions = [
    { value: 'todos', label: 'Todos' },

    ...(sortKeys
      .map((k, i) =>
        k ? { value: String(k), label: headers[i] ?? String(k) } : null,
      )
      .filter(Boolean) as { value: string; label: string }[]),
  ];

  function mapDraftToCarrinho(draft: any) {
    const itens: any[] = draft?.payload?.itens ?? [];
    return itens.map((i) => ({
      // campos que o NovaVenda espera no carrinho
      codigo: String(i.codigo ?? ''),
      descrição: String(i['descrição'] ?? i.descrição ?? ''),
      marca: String(i.marca ?? ''),
      estoque: String(i.estoque ?? '0'),
      preço: String(i['preço'] ?? i.preço ?? i.preco ?? '0'), // <- preço unit.
      ref: String(i.ref ?? ''),
      quantidade: String(i.quantidade ?? '0'),
      descriçãoEditada: String(
        i['descriçãoEditada'] ?? i.descriçãoEditada ?? '',
      ),
      totalItem: String(
        i.totalItem ??
          (
            Number(i.quantidade ?? 0) *
            Number(i.precoItemEditado ?? i['preço'] ?? i.preço ?? 0)
          ).toFixed(2),
      ),
      precoItemEditado: String(
        i.precoItemEditado ?? i['preço'] ?? i.preço ?? '0',
      ),
      tipoPreço: String(i['tipoPreço'] ?? i.tipoPreço ?? ''),
      desconto: Number(i.desconto ?? 0),
      origem: String(i.origem ?? ''),
    }));
  }
  // 👇 Coloque FORA de setStoragesFromDraft (no topo do arquivo, perto de outras helpers)
  function splitLocalEntrega(s?: string | null) {
    if (!s || typeof s !== 'string') return null;
    const [codigo, ...rest] = s.split('-');
    const cod = (codigo ?? '').trim();
    const nome = rest.join('-').trim();
    if (!cod && !nome) return null;
    return { codigo: cod, nome };
  }

  // ✅ Substitua sua função por esta (NÃO mexe em outros trechos)
  function setStoragesFromDraft(draft: any) {
    // --- FUNÇÕES DE APOIO (Inclusas para garantir a funcionalidade de Prazos) ---
    const parsePrazoString = (prazoStr: any) => {
      const s = String(prazoStr ?? '').trim();
      if (!s) return [];

      return s
        .split(' ')
        .map((d) => {
          const num = Number(d.trim());
          // Garante que o número é um finito > 0
          return Number.isFinite(num) && num > 0 ? { dias: num } : null;
        })
        .filter((p) => p !== null);
    };
    // ----------------------------------------------------------------

    // ---------- 1) Carrinho ----------

    const carrinho = mapDraftToCarrinho(draft);

    sessionStorage.setItem('carrinhoMelo', JSON.stringify(carrinho));

    // ---------- 2) Header ----------
    const h = draft?.payload?.header ?? {};

    // === arm_id: do header (preferência) ou consolidado dos itens ===
    let armId = h?.arm_id ?? null;
    if (armId == null) {
      try {
        const itens = Array.isArray(draft?.payload?.itens)
          ? draft.payload.itens
          : [];
        const ids = new Set(
          itens.map((i: any) => i?.arm_id).filter((x: any) => x != null),
        );
        armId = ids.size === 1 ? Array.from(ids)[0] : null;
      } catch {}
    }

    // Snapshot de header completo para Nova Venda ler primeiro
    try {
      const headerSnap = {
        ...h,
        arm_id: armId,
        draft_id: draft?.draft_id ?? draft?.codvenda ?? null,
      };
      sessionStorage.setItem('vendaHeaderMelo', JSON.stringify(headerSnap));
    } catch {}

    // --- Draft id: garante que a Nova Venda saiba que é UPDATE
    try {
      const id = String(draft?.draft_id || draft?.codvenda || '');

      if (id) {
        sessionStorage.setItem('vendaDraftIdMelo', id);
        // também põe no META para a Nova Venda hidratar junto
        const rawMeta = sessionStorage.getItem('metaVendaMelo');
        const meta = rawMeta ? JSON.parse(rawMeta) : {};
        meta.draftId = id;
        sessionStorage.setItem('metaVendaMelo', JSON.stringify(meta));
      }
    } catch {}

    // Cliente (como você já fazia)
    const clienteSelect = {
      codigo: String(h.codcli ?? ''),
      nome: String(h.nomecf ?? ''),
      documento: '',
      nomeFantasia: String(h.nomecf ?? ''),
      saldo: 0,
      status: '',
      desconto: 0,
      IPI: '',
      ICMS: '',
      zona: '',
      CLASPGTO: '',
      UF: '',
      TIPO: '',
      limiteAtraso: 0,
      diasAtrasado: 0,
      tipoPreco: '',
      CODVEND: String(h.vendedor ?? ''),
      FONE: '',
      ENDER: '',
      BAIRRO: '',
      CIDADE: '',
      CEP: '',
      KICKBACK: false,
    };
    sessionStorage.setItem('clienteSelectMelo', JSON.stringify(clienteSelect));

    const dadosClienteSel = {
      codigo: String(h.codcli ?? ''),
      nome: String(h.nomecf ?? ''),
      documento: '',
      nomeFantasia: String(h.nomecf ?? ''),
    };
    sessionStorage.setItem(
      'dadosClienteSelMelo',
      JSON.stringify(dadosClienteSel),
    );

    // ----------------------------------------------------------------
    // 3) Prazos (CORRIGIDO)
    // ----------------------------------------------------------------

    // 1. Tenta obter do array de payload, mapeando para o formato { dias: N } e validando
    let prazos =
      (Array.isArray(draft?.payload?.prazos) && draft.payload.prazos) || [];
    prazos = prazos
      .filter((p: any) => Number(p?.dias ?? p?.dia) > 0)
      .map((p: any) => ({ dias: Number(p.dias ?? p.dia) }));

    // 2. Se o array validado estiver vazio (o que causava o problema de "vista: true"), tenta gerar a partir da string 'h.prazo'
    if (prazos.length === 0 && h.prazo) {
      prazos = parsePrazoString(h.prazo);
    }

    sessionStorage.setItem('prazoVendaMelo', JSON.stringify(prazos));

    // ----------------------------------------------------------------
    // 4) Campos financeiros / pagamento (AGORA SÃO SALVOS DE FORMA MAIS COMPLETA)
    // ----------------------------------------------------------------
    if (h.formaPagamento !== undefined) {
      sessionStorage.setItem(
        'formaPagamentoMelo',
        JSON.stringify(String(h.formaPagamento)), // Garantindo que é String
      );
    }
    if (h.condicaoPagamento !== undefined) {
      sessionStorage.setItem(
        'condicaoPagamentoMelo',
        JSON.stringify(String(h.condicaoPagamento)), // Garantindo que é String
      );
    }
    if (h.prazo !== undefined) {
      sessionStorage.setItem(
        'prazoMelo',
        JSON.stringify(String(h.prazo ?? '')),
      );
    }
    if (h.avista !== undefined) {
      // Adicionado avista, se for relevante
      sessionStorage.setItem('avistaMelo', JSON.stringify(h.avista));
    }

    // --- NOVO: Entrada/Sinal (Busca em múltiplos campos) ---
    const entradaValor = Number(
      h?.sinal ??
        h?.entrada ??
        h?.valorEntrada ??
        h?.vlr_sinal ??
        h?.VLR_ENTRADA ??
        draft?.sinal ??
        draft?.entrada ??
        draft?.valorEntrada ??
        0,
    );
    // Se o valor for maior que zero OU o campo original existe
    if (
      entradaValor > 0 ||
      String(h?.sinal ?? h?.entrada ?? h?.valorEntrada ?? '') !== ''
    ) {
      sessionStorage.setItem('entradaVendaMelo', JSON.stringify(entradaValor));
    }

    // ----------------------------------------------------------------
    // 5) Transporte / frete
    // ----------------------------------------------------------------
    if (h.transp !== undefined) {
      sessionStorage.setItem('transpVendaMelo', JSON.stringify(h.transp));
    }
    if (h.codtptransp !== undefined) {
      sessionStorage.setItem('codtptranspMelo', JSON.stringify(h.codtptransp));
    }
    if (h.vlrfrete !== undefined) {
      sessionStorage.setItem(
        'vlrFreteMelo',
        JSON.stringify(Number(h.vlrfrete) || 0),
      );
    }

    // ----------------------------------------------------------------
    // 6) Desconto / flags / Outros Headers
    // ----------------------------------------------------------------
    if (h.tipo_desc !== undefined) {
      sessionStorage.setItem(
        'tipoDescontoMelo',
        JSON.stringify(String(h.tipo_desc)),
      );
    }
    if (h.obs !== undefined) {
      sessionStorage.setItem('obsVendaMelo', JSON.stringify(String(h.obs)));
    }
    if (h.obsfat !== undefined) {
      sessionStorage.setItem(
        'obsFaturamentoMelo',
        JSON.stringify(String(h.obsfat)),
      );
    }
    if (h.pedido !== undefined) {
      sessionStorage.setItem('nPedidoMelo', JSON.stringify(String(h.pedido)));
    }

    // --- NOVO: Requisição (para campo individual) ---
    if (h.requisicao !== undefined) {
      // draft.payload.header.requisicao (sem acento)
      sessionStorage.setItem(
        'requisicaoMelo',
        JSON.stringify(String(h.requisicao)),
      );
    }
    // ------------------------------------------------

    // ----------------------------------------------------------------
    // 7) Snapshot completo do header (para o Nova Venda usar como fallback)
    // ----------------------------------------------------------------
    const headerSnapshot = {
      codcli: h.codcli ?? null,
      nomecf: h.nomecf ?? null,
      codusr: h.codusr ?? null,
      tipo: h.tipo ?? null,
      transp: h.transp ?? null,
      codtptransp: h.codtptransp ?? null,
      vlrfrete: h.vlrfrete ?? null,
      prazo: h.prazo ?? null,
      prazos, // O array de prazos LIMPO (agora corrigido)
      tipo_desc: h.tipo_desc ?? null,
      obs: h.obs ?? null,
      obsfat: h.obsfat ?? null,
      localentregacliente: h.localentregacliente ?? null,
      vendedor: h.vendedor ?? null,
      operador: h.operador ?? null,
      operacao: h.operacao ?? null,
      pedido: h.pedido ?? null,
      formaPagamento: h.formaPagamento ?? null,
      condicaoPagamento: h.condicaoPagamento ?? null,
      total: draft?.total ?? null,
      // ✅ NOVO: Incluindo avista e requisicao no snapshot
      avista: h.avista ?? null,
      requisicao: h.requisicao ?? null,
      // Campos de bloqueio - preservar status da venda ao reabrir
      statusVenda: h.statusVenda ?? null,
      blocFin: h.blocFin ?? false,
      blocDesc: h.blocDesc ?? false,
      // Flags de liberação pelo gerente
      descLiberado: h.descLiberado ?? false,
      finLiberado: h.finLiberado ?? false,
      // inclua quaisquer outros campos que a tela Nova Venda possa precisar
      // ...
    };
    sessionStorage.setItem('vendaHeaderMelo', JSON.stringify(headerSnapshot));

    // ----------------------------------------------------------------
    // 8) META ÚNICO (chave principal de hidratação de objetos complexos)
    // ----------------------------------------------------------------
    (() => {
      // preserva qualquer meta já salvo (p/ manter draftId, etc.)
      let prev: any = {};
      try {
        const rawPrev = sessionStorage.getItem('metaVendaMelo');
        prev = rawPrev ? JSON.parse(rawPrev) : {};
      } catch {}

      const prazosArray = prazos; // O array de prazos já limpo e corrigido

      const prazoStr = prazosArray.map((p: any) => p.dias).join(' ');

      // Assumindo que você tem uma função 'splitLocalEntrega' disponível
      const localFromHeader =
        typeof h?.localentregacliente === 'string'
          ? splitLocalEntrega(h.localentregacliente) // { codigo, nome } | null
          : null;

      // prioridade: header → meta anterior → cliente
      const localSelFinal = localFromHeader ??
        prev.localSel ?? {
          codigo: String(h?.codcli ?? ''),
          nome: String(h?.nomecf ?? ''),
        };

      // Novo: Valor de entrada do draft, se houver
      const entradaVlr = entradaValor;

      const meta = {
        ...prev, // preserva campos anteriores (ex.: draftId)
        obs: String(h?.obs ?? ''),
        obsFat: String(h?.obsfat ?? ''),
        pedido: String(h?.pedido ?? ''),
        fPagamento: String(h?.formaPagamento ?? ''),

        // ✅ CORREÇÃO 1: Lógica 'vista' - Prioriza o valor explícito, senão se baseia no array de prazos (que agora está correto)
        vista:
          h.avista !== undefined
            ? !!h.avista // Usa o valor explícito do header (true/false)
            : prazosArray.length === 0, // Caso contrário, assume true se não há parcelas.

        prazosArray,
        prazoStr,

        // ✅ CORREÇÃO 2: Requisição (lê 'requisicao' do draft, salva em 'requisição' para o NovaVenda)
        requisição: String(h?.requisicao ?? ''),

        // ✅ NOVO: Entrada
        entrada: entradaVlr,

        // vendedorSel (agora também pega o nome do header)
        vendedorSel:
          h?.vendedor || h?.vendedorNome || draft?.vendedorSel
            ? {
                codigo: String(
                  h?.vendedor ??
                    draft?.vendedorSel?.codigo ??
                    prev?.vendedorSel?.codigo ??
                    '',
                ),
                nome: String(
                  h?.vendedorNome ??
                    draft?.vendedorSel?.nome ??
                    prev?.vendedorSel?.nome ??
                    '',
                ),
              }
            : prev.vendedorSel ?? { codigo: '', nome: '' },

        // operadorSel (mantém sua lógica e aceita draft/prev como fallback)
        operadorSel:
          h?.operador || h?.operadorNome || draft?.operadorSel
            ? {
                codigo: String(
                  h?.operador ??
                    draft?.operadorSel?.codigo ??
                    prev?.operadorSel?.codigo ??
                    '',
                ),
                nome: String(
                  h?.operadorNome ??
                    h?.uName ??
                    draft?.operadorSel?.nome ??
                    prev?.operadorSel?.nome ??
                    '',
                ),
              }
            : prev.operadorSel ?? { codigo: '', nome: '' },

        // checks coerentes com as seleções (adicione logo abaixo dos dois acima)
        checkVendedor:
          typeof (
            h?.checkVendedor ??
            draft?.checkVendedor ??
            prev?.checkVendedor
          ) === 'boolean'
            ? !!(
                h?.checkVendedor ??
                draft?.checkVendedor ??
                prev?.checkVendedor
              )
            : !!(
                (h?.vendedor ??
                  draft?.vendedorSel?.codigo ??
                  prev?.vendedorSel?.codigo) ||
                (h?.vendedorNome ??
                  draft?.vendedorSel?.nome ??
                  prev?.vendedorSel?.nome)
              ),

        checkOperador:
          typeof (
            h?.checkOperador ??
            draft?.checkOperador ??
            prev?.checkOperador
          ) === 'boolean'
            ? !!(
                h?.checkOperador ??
                draft?.checkOperador ??
                prev?.checkOperador
              )
            : !!(
                (h?.operador ??
                  draft?.operadorSel?.codigo ??
                  prev?.operadorSel?.codigo) ||
                (h?.operadorNome ??
                  h?.uName ??
                  draft?.operadorSel?.nome ??
                  prev?.operadorSel?.nome)
              ),

        // ... (o restante dos campos do meta)
        transporteSel: {
          CODTPTRANSP:
            h?.codtptransp != null
              ? String(h.codtptransp)
              : prev?.transporteSel?.CODTPTRANSP ?? '',
          DESCR: String(h?.transp ?? prev?.transporteSel?.DESCR ?? ''),
        },
        localSel: localSelFinal,

        // Campos de bloqueio - preservar status da venda ao reabrir
        statusVenda: h?.statusVenda ?? prev?.statusVenda ?? 'VENDA LIBERADA',
        blocFin: !!(h?.blocFin ?? prev?.blocFin ?? false),
        blocDesc: !!(h?.blocDesc ?? prev?.blocDesc ?? false),
        // Flags de liberação pelo gerente
        descLiberado: !!(h?.descLiberado ?? prev?.descLiberado ?? false),
        finLiberado: !!(h?.finLiberado ?? prev?.finLiberado ?? false),
      };

      try {
        sessionStorage.setItem('metaVendaMelo', JSON.stringify(meta));
      } catch {}
    })();
  }

  const toggleDropdown = (
    vendaId: string,
    buttonElement: HTMLButtonElement,
  ) => {
    setDropdownStates((prevStates) => ({
      ...Object.keys(prevStates).reduce(
        (acc, key) => ({ ...acc, [key]: false }),
        {},
      ),
      [vendaId]: !prevStates[vendaId],
    }));
    setIconRotations((prevRotations) => ({
      ...prevRotations,
      [vendaId]: !prevRotations[vendaId],
    }));
    if (!dropdownStates[vendaId]) {
      // Posição temporária fora da tela — será ajustada pelo useEffect
      const rect = buttonElement.getBoundingClientRect();
      setDropdownPositions({
        [vendaId]: { top: -9999, left: -9999, _btnTop: rect.top, _btnBottom: rect.bottom, _btnRight: rect.right },
      });
    }
  };

  const [menuIdx, setMenuIdx] = useState(-1);

  const closeAllDropdowns = () => {
    setDropdownStates({});
    setIconRotations({});
    setDropdownPositions({});
    setMenuIdx(-1);
    // Devolver foco ao grid
    setTimeout(() => {
      const tbody = document.querySelector('tbody[tabindex]') as HTMLElement;
      if (tbody) tbody.focus({ preventScroll: true });
    }, 50);
  };

  // Recalcular posição do dropdown após renderização
  useEffect(() => {
    const openId = Object.keys(dropdownStates).find(k => dropdownStates[k]);
    if (!openId) return;
    const pos = dropdownPositions[openId];
    if (!pos || pos.top !== -9999) return; // já posicionado

    const menuEl = document.querySelector(`[data-dropdown-menu="${openId}"]`) as HTMLElement;
    if (!menuEl) return;

    const menuHeight = menuEl.offsetHeight;
    const menuWidth = menuEl.offsetWidth;
    const btnTop = (pos as any)._btnTop || 0;
    const btnBottom = (pos as any)._btnBottom || 0;
    const btnRight = (pos as any)._btnRight || 0;

    const spaceBelow = window.innerHeight - btnBottom;
    const top = spaceBelow >= menuHeight + 4
      ? btnBottom + 4
      : btnTop - menuHeight - 4;
    const left = btnRight - menuWidth;

    setDropdownPositions(prev => ({ ...prev, [openId]: { top, left } }));
  });
  // 1) Coloque isso perto dos seus hooks/estados, acima do return:
  const getSearchPlaceholder = (field?: string) => {
    const f = String(field ?? 'todas').toLowerCase();
    switch (f) {
      case 'codvenda':
      case 'id':
        return 'Pesquisar por ID da Venda...';
      case 'codcli':
      case 'cliente':
        return 'Pesquisar por Cliente (código, nome ou fantasia)...';
      case 'data':
        return 'Pesquisar por Data (DD/MM/AAAA ou DD/MM)...';
      case 'total':
        return 'Pesquisar por Valor (ex.: 1.234,56)...';
      case 'status':
        return 'Pesquisar por Status (F, N, B, C)...';
      case 'todas':
      case 'todos':
      default:
        return 'Pesquisar em todas as colunas...';
    }
  };

  // se quiser evitar recalcular a cada render:
  const searchPlaceholder = React.useMemo(
    () => getSearchPlaceholder(searchField),
    [searchField],
  );

  // pages/corpo/vendas/CentralVendas/index.tsx  (onde está VendasPage)
  const NOVA_VENDA_PATH = '/vendas/novaVenda';
  // LIMPA o que a tela /vendas/novaVenda pode ler para um carrinho antigo
  function limparStoragesNovaVenda() {
    try {
      const KEYS = [
        // carrinho / cliente / prazos
        'carrinhoMelo',
        'clienteSelectMelo',
        'dadosClienteSelMelo',
        'prazoVendaMelo',
        'prazoMelo',

        // identificadores / rascunho
        'nPedidoMelo',
        'vendaDraftIdMelo',

        // header/snapshot e totais
        'vendaHeaderMelo',
        'totalVendaMelo',

        // pagamento / condições
        'formaPagamentoMelo',
        'condicaoPagamentoMelo',

        // transporte / frete
        'transpVendaMelo',
        'codtptranspMelo',
        'vlrFreteMelo',
        'localEntregaClienteMelo',

        // observações
        'obsVendaMelo',
        'obsFaturamentoMelo',

        // vendedor / operador / operação / tipo
        'vendedorMelo',
        'operadorMelo',
        'operacaoMelo',
        'tipoVendaMelo',

        // flags e descontos
        'tipoDescontoMelo',
        'vendaTeleMelo',
        'bloqueadaMelo',
        'estoqueVirtualMelo',

        // preço do cliente
        'precoClienteMelo',

        // META(s)
        'metaVendaMelo',
        'novaVendaMetaMelo', // legado, se existir
      ];

      KEYS.forEach((k) => {
        try {
          sessionStorage.removeItem(k);
        } catch {}
      });
    } catch {}
  }

  function handleNovaVendaClick() {
    // "Nova Venda" começa sempre limpa: descarta o rascunho da sessão (cliente, itens,
    // forma de pagamento da venda anterior — era assim que um BOLETO "aparecia sozinho")
    // e remonta o formulário. O F5 com a venda aberta continua restaurando o rascunho
    // (centralV2_modalAberto), e Editar/Copiar montam o rascunho antes de abrir.
    try {
      Object.keys(sessionStorage).forEach((k) => {
        if (k.startsWith('novaVendaV2_draft')) sessionStorage.removeItem(k);
      });
      sessionStorage.removeItem('novaVendaV2_copiaAtualizarPrecos');
    } catch {}
    setNovaVendaKey((k) => k + 1);
    setModalNovaVenda(true);
    sessionStorage.setItem('centralV2_modalAberto', 'novaVenda');
  }

  function fecharModalNovaVenda() {
    setModalNovaVenda(false);
    sessionStorage.removeItem('centralV2_modalAberto');
  }

  // Constrói um "draft-like" a partir de uma VENDA finalizada (dbvenda)
  function buildDraftFromVendaForCopy(vendaItem: any) {
    const itens = Array.isArray(vendaItem?.dbitvenda)
      ? vendaItem.dbitvenda
      : [];

    const itensDraft = itens.map((i: any) => {
      const codprod = i?.codprod ?? i?.dbprod?.codprod ?? '';
      const descr = i?.dbprod?.descr ?? i?.descr ?? '';
      const qtd = Number(i?.qtd ?? 0) || 0;

      // preço unitário: prunit (ou prvenda)
      const unit = Number(i?.prunit ?? i?.prvenda ?? 0) || 0;

      const desconto = Number(i?.desconto ?? 0) || 0;
      const marca = i?.dbprod?.dbmarcas?.descr ?? '';
      const estoque = Number(i?.dbprod?.qtest ?? 0) || 0;
      const origem = i?.dbprod?.origem ?? '';
      const ref = i?.ref ?? '';

      return {
        // campos que seu setStoragesFromDraft -> mapDraftToCarrinho consome
        codigo: String(codprod),
        descrição: String(descr),
        marca: String(marca),
        estoque: String(estoque),
        preço: String(unit),
        ref: String(ref),
        quantidade: String(qtd),
        descriçãoEditada: String(descr),

        // estes aqui garantem o mesmo cálculo do seu editor de drafts
        precoItemEditado: String(unit),
        desconto,
        origem,
        // os "totais" por item o editor recalcula; manter não atrapalha
        totalItem: String(unit * (1 - desconto / 100) * qtd),
      };
    });

    const header = {
      codcli: vendaItem?.codcli ?? null,
      nomecf:
        (vendaItem?.dbclien?.nomefant || vendaItem?.dbclien?.nome) ?? null,
      // demais campos podem ficar null/undefined; a tela novaVenda recalcula/solicita
      // arm_id consolidado a partir dos itens finalizados
      arm_id: (() => {
        const itens = Array.isArray(vendaItem?.dbitvenda)
          ? vendaItem.dbitvenda
          : [];
        const ids = new Set(
          itens.map((it: any) => it?.arm_id).filter((x: any) => x != null),
        );
        return ids.size === 1 ? Array.from(ids)[0] : null;
      })(),
    };

    return {
      draft_id: 'atualizar', // força a nova venda a recalcular preços
      payload: {
        header,
        itens: itensDraft,
      },
      total: vendaItem?.total ?? null,
      codvenda: vendaItem?.codvenda ?? null,
    };
  }

  const handleCopiarClick = (vendaItem: any) => {
    try {
      const userKey = `novaVendaV2_draft_${user?.usuario || 'anon'}`;

      // Montar dados para o modal NovaVendaV2 (mesmo padrão do Editar)
      let itens: any[] = [];
      let header: any = {};

      if (vendaItem?.tipoOrigem === 'SALVA2') {
        // Orçada Excluída: usar dados do draft se disponível
        const draftOriginal = (vendaItem as any)?.draft;
        if (draftOriginal) {
          const payload = typeof draftOriginal.payload === 'string' ? JSON.parse(draftOriginal.payload) : draftOriginal.payload;
          header = payload?.header || {};
          itens = payload?.itens || [];
        } else {
          header = { codcli: vendaItem?.codcli, nomecf: vendaItem?.dbclien?.nomefant || vendaItem?.dbclien?.nome || '' };
          itens = Array.isArray(vendaItem?.dbitvenda) ? vendaItem.dbitvenda : [];
        }
      } else if (vendaItem?.tipoOrigem === 'VENDA') {
        // Vendas F/N/B/C: usar itens da venda
        header = { codcli: vendaItem?.codcli, nomecf: vendaItem?.dbclien?.nomefant || vendaItem?.dbclien?.nome || '' };
        itens = Array.isArray(vendaItem?.dbitvenda) ? vendaItem.dbitvenda : [];
      } else {
        toast({
          title: 'Ação não disponível',
          description: 'Copiar só aparece para vendas finalizadas ou orçadas vencidas.',
          variant: 'destructive',
        });
        return;
      }

      // Montar draft no formato V2 (SEM draft_id — é cópia, não edição)
      const draftData = {
        draftId: null, // cópia = nova venda, sem vínculo ao original
        clienteSelecionado: {
          codcli: header.codcli || vendaItem?.codcli || null,
          nome: header.nomecf || '',
          nomefant: header.nomecf || '',
          cpfcgc: '', tipo: '', tipoPreco: '',
          limite: 0, debito: 0, saldo: 0,
          codvend: header.vendedor || vendaItem?.codvend || '',
          diasAtrasado: 0, limiteAtraso: 0, kickback: false,
        },
        buscaCliente: `${header.codcli || vendaItem?.codcli || ''} - ${header.nomecf || ''}`,
        vendedorSel: { codigo: header.vendedor || vendaItem?.codvend || '', nome: header.vendedorNome || '' },
        buscaVendedor: header.vendedor ? `${header.vendedor} - ${header.vendedorNome || ''}` : '',
        operadorSel: { codigo: header.operador || '', nome: header.operadorNome || '' },
        buscaOperador: header.operador ? `${header.operador} - ${header.operadorNome || ''}` : '',
        itensGrid: itens.map((it: any) => ({
          codprod: it.codprod || it.codigo, ref: it.ref || '', descr: it.descr || it.descricao || it['descrição'] || '',
          qtd: Number(it.qtd || it.quantidade || 0), prunit: Number(it.prunit || it.precoItemEditado || it['preço'] || 0),
          prvenda_original: Number(it.prvenda_original || it.prunit || 0),
          // na venda, desconto = 1 é só a marca do desconto à vista (não é percentual)
          desconto_percentual: vendaItem?.tipoOrigem === 'VENDA' ? 0 : Number(it.desconto || it.desconto_percentual || 0), total_item: Number(it.total_item || 0),
          prcompra: Number(it.prcompra || 0), codmarca: it.codmarca || '', marca_nome: it.marca_nome || it.marca || '',
          origem: it.origem || 'N', estoque: Number(it.estoque || 0),
        })),
        documento: { COD_OPERACAO: '1', DESCR: '' },
        prazo: '', prazosArray: [],
        fPagamento: '',
        transporteSel: { CODTPTRANSP: '002', DESCR: 'CARRO (MELO)' },
        valTransp: 'R$ 0,00', valTranspDec: 0,
        obsFat: '', pedido: '', obs: '', requisicao: '',
      };

      sessionStorage.setItem(userKey, JSON.stringify(draftData));
      // A nova venda atualiza os preços copiados pela tabela atual do cliente.
      sessionStorage.setItem('novaVendaV2_copiaAtualizarPrecos', '1');
      sessionStorage.setItem('centralV2_modalAberto', 'novaVenda');
      setModalNovaVenda(true);
    } catch (err) {
      console.error('Erro ao copiar venda:', err);
      toast({
        title: 'Falha ao copiar',
        description: 'Não foi possível copiar esta venda.',
        variant: 'destructive',
      });
    } finally {
      closeAllDropdowns();
    }
  };

  const handleEditarClick = (venda: Venda) => {
    try {
      if ((venda as any)?.tipoOrigem === 'SALVA' && (venda as any)?.draft) {
        const draft = (venda as any).draft;
        const payload = typeof draft.payload === 'string' ? JSON.parse(draft.payload) : draft.payload;
        const header = payload?.header || {};
        const itens = payload?.itens || [];
        const prazos = payload?.prazos || [];

        // Salvar dados do draft no sessionStorage para a Nova Venda V2 carregar
        const userKey = `novaVendaV2_draft_${user?.usuario || 'anon'}`;
        const draftData = {
          draftId: draft.draft_id || null,
          clienteSelecionado: {
            codcli: header.codcli || draft.codcli,
            nome: header.nomecf || draft.cliente_nome || '',
            nomefant: header.nomecf || draft.cliente_nome || '',
            cpfcgc: '', tipo: '', tipoPreco: '',
            limite: 0, debito: 0, saldo: 0,
            codvend: header.vendedor || '',
            diasAtrasado: 0, limiteAtraso: 0, kickback: false,
          },
          buscaCliente: `${header.codcli || draft.codcli} - ${header.nomecf || draft.cliente_nome || ''}`,
          vendedorSel: { codigo: header.vendedor || '', nome: header.vendedorNome || '' },
          buscaVendedor: header.vendedor ? `${header.vendedor} - ${header.vendedorNome || ''}` : '',
          operadorSel: { codigo: header.operador || '', nome: header.operadorNome || '' },
          buscaOperador: header.operador ? `${header.operador} - ${header.operadorNome || ''}` : '',
          itensGrid: itens.map((it: any) => ({
            codprod: it.codprod || it.codigo, ref: it.ref || '', descr: it.descr || it.descricao || '',
            qtd: Number(it.qtd || it.quantidade || 0), prunit: Number(it.prunit || it.precoItemEditado || 0),
            prvenda_original: Number(it.prvenda_original || it.prunit || 0),
            desconto_percentual: Number(it.desconto || 0), total_item: Number(it.total_item || 0),
            prcompra: Number(it.prcompra || 0), codmarca: it.codmarca || '', marca_nome: it.marca_nome || '',
            origem: it.origem || 'N', estoque: Number(it.estoque || 0),
          })),
          documento: { COD_OPERACAO: String(header.operacao || '1'), DESCR: '' },
          prazo: header.prazo || '',
          prazosArray: prazos.map((p: any, i: number) => ({ id: i + 1, dataVencimento: p.data, dias: Number(p.dia || p.dias || 0) })),
          fPagamento: header.formaPagamento || '',
          transporteSel: { CODTPTRANSP: header.codtptransp ? String(header.codtptransp) : '002', DESCR: header.transp || 'CARRO (MELO)' },
          valTransp: Number(header.vlrfrete || 0).toLocaleString('pt-br', { style: 'currency', currency: 'BRL' }),
          valTranspDec: Number(header.vlrfrete || 0),
          localEntregaSel: (() => {
            const local = splitLocalEntrega(header.localentregacliente);
            return local ? { ...local, codcli: String(header.codcli || draft.codcli || '') } : null;
          })(),
          obsFat: header.obsfat || '', pedido: header.pedido || '',
          obs: header.obs || '', requisicao: header.requisicao || '',
        };

        sessionStorage.setItem(userKey, JSON.stringify(draftData));
        sessionStorage.removeItem('novaVendaV2_copiaAtualizarPrecos'); // edição mantém o preço negociado
        sessionStorage.setItem('centralV2_modalAberto', 'novaVenda');
        setModalNovaVenda(true);
        return;
      }

      toast({
        title: 'Não é possível editar',
        description: 'Esta venda não possui rascunho para reabrir.',
        variant: 'destructive',
      });
    } finally {
      closeAllDropdowns();
    }
  };

  const handleVerItensClick = (venda: Venda) => {
    setVendaComItensParaVer(venda);
    setVerItensOpen(true);
    closeAllDropdowns();
  };

  const voltarFocoGrid = () => {
    setTimeout(() => {
      const tbody = document.querySelector('tbody[tabindex]') as HTMLElement;
      if (tbody) tbody.focus({ preventScroll: true });
    }, 50);
  };

  const handleCloseVerItensModal = () => {
    setVerItensOpen(false);
    setVendaComItensParaVer(null);
    voltarFocoGrid();
  };

  // Gerar PDF de orçamento e abrir modal de compartilhamento
  const handleGerarPdf = async (venda: Venda) => {
    try {
      closeAllDropdowns();

      toast({
        title: 'Gerando PDF...',
        description: 'Aguarde enquanto o orçamento é gerado.',
      });

      // Buscar os dados do draft para gerar o PDF
      const draftData = (venda as any)?.draft;
      if (!draftData) {
        toast({
          title: 'Erro',
          description: 'Dados do orçamento não encontrados.',
          variant: 'destructive',
        });
        return;
      }

      // Chamar a nova API para gerar o PDF e obter o ID
      const response = await fetch('/api/vendas/orcamento-pdf/gerar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          draft_id: draftData.draft_id,
          codvenda: venda.codvenda,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Erro ao gerar PDF');
      }

      const result = await response.json();

      // Abrir modal de compartilhamento com os dados do PDF
      setPdfCompartilharData({
        pdfId: result.pdf_id,
        pdfUrl: result.pdf_url,
        nomeArquivo: result.nome_arquivo,
        draftId: draftData.draft_id,
        codvenda: venda.codvenda,
        dados: result.dados,
      });
      setCompartilharPdfOpen(true);

      toast({
        title: 'PDF gerado com sucesso!',
        description: 'Escolha como deseja compartilhar o orçamento.',
      });
    } catch (error: any) {
      console.error('Erro ao gerar PDF:', error);
      toast({
        title: 'Erro ao gerar PDF',
        description: error.message || 'Ocorreu um erro inesperado.',
        variant: 'destructive',
      });
    }
  };

  // Fechar modal de compartilhamento
  const handleCloseCompartilharModal = () => {
    setCompartilharPdfOpen(false);
    setPdfCompartilharData(null);
    voltarFocoGrid();
  };

  useEffect(() => {
    const handleClickOutside = (_event: MouseEvent) => {
      let shouldClose = false;
      for (const vendaId in dropdownStates) {
        if (dropdownStates[vendaId]) {
          const dropdownNode = dropdownRefs.current[vendaId];
          const actionButtonNode = actionButtonRefs.current[vendaId];
          if (
            dropdownNode &&
            !dropdownNode.contains(_event.target as Node) &&
            actionButtonNode &&
            !actionButtonNode.contains(_event.target as Node)
          ) {
            shouldClose = true;
            break;
          }
        }
      }
      if (shouldClose) {
        closeAllDropdowns();
      }
    };
    document.addEventListener('mouseup', handleClickOutside);
    return () => {
      document.removeEventListener('mouseup', handleClickOutside);
    };
  }, [dropdownStates]);

  const rows = vendas.data?.map((vendaItem) => {
    const valorNumerico = vendaItem.total
      ? parseFloat(vendaItem.total as any)
      : 0;
    const isEditable = vendaItem.tipoOrigem === 'SALVA';
    const isBloqueada = (vendaItem as any).status === 'B';

    // ID exibido:
    // - drafts (SALVA/SALVA2): usa draft.draft_id (fallback para codvenda já que no SELECT codvenda recebe o draft_id)
    // - vendas (VENDA): usa codvenda
    const id =
      vendaItem.tipoOrigem === 'VENDA'
        ? String(vendaItem.codvenda ?? '')
        : String(
            (vendaItem as any)?.draft?.draft_id ?? vendaItem.codvenda ?? '',
          );

    return {
      // 👇 garantir que a coluna ID apareça primeiro
      id,

      codcliente: (() => {
        const fantasia = (vendaItem.dbclien?.nomefant || '').trim();
        const razao = (vendaItem.dbclien?.nome || '').trim();
        if (fantasia && razao && fantasia.toUpperCase() !== razao.toUpperCase()) {
          return <div><span className="font-semibold">{fantasia}</span><br/><span className="text-xs text-gray-500 dark:text-gray-400">{razao}</span></div>;
        }
        return fantasia || razao || '';
      })(),
      data_venda: vendaItem.data
        ? (() => {
            // Extrair yyyy-mm-dd da string ISO para evitar bug de timezone
            const d = String(vendaItem.data).substring(0, 10).split('-');
            return d.length === 3 ? `${d[2]}/${d[1]}/${d[0]}` : new Date(vendaItem.data).toLocaleDateString('pt-BR');
          })()
        : 'N/A',
      valor_total: valorNumerico.toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL',
      }),
      status: (() => {
        // Orçamento com solicitação de crédito ao Financeiro (Nova Venda V2 → "Solicitar Crédito")
        const credito = (vendaItem as any).credito_situacao as string | null | undefined;
        if ((vendaItem.tipoOrigem === 'SALVA' || vendaItem.tipoOrigem === 'SALVA2') && credito && credito !== 'UTILIZADA') {
          const cfg: Record<string, [string, string]> = {
            PENDENTE: ['Aguardando crédito', 'text-sky-800 bg-sky-100 dark:text-sky-100 dark:bg-sky-900/50'],
            APROVADA: ['Crédito aprovado', 'text-green-800 bg-green-100 dark:text-green-100 dark:bg-green-900/50'],
            RECUSADA: ['Crédito recusado', 'text-red-800 bg-red-100 dark:text-red-100 dark:bg-red-900/50'],
          };
          const [txt, cor] = cfg[credito] || [credito, 'text-gray-800 bg-gray-100'];
          return (
            <span className={`px-2.5 py-1 text-sm font-semibold rounded-full ${cor}`} title="Orçamento com solicitação de crédito ao Financeiro">
              {txt}
            </span>
          );
        }
        if (vendaItem.tipoOrigem === 'SALVA') {
          return (
            <span className="px-2.5 py-1 text-sm font-semibold text-amber-800 bg-amber-100 dark:text-amber-100 dark:bg-amber-900/50 rounded-full">
              Orçada
            </span>
          );
        }
        if (vendaItem.tipoOrigem === 'SALVA2') {
          return (
            <span className="px-2.5 py-1 text-sm font-semibold text-amber-800 bg-amber-100 dark:text-amber-100 dark:bg-amber-900/50 rounded-full">
              Orçada Vencida
            </span>
          );
        }
        switch (vendaItem.status) {
          case 'F':
            return (
              <span className="px-2.5 py-1 text-sm font-semibold text-blue-800 bg-blue-100 dark:text-blue-100 dark:bg-blue-900/50 rounded-full">
                Faturada
              </span>
            );
          case 'B':
            return (
              <span className="px-2.5 py-1 text-sm font-semibold text-blue-800 bg-blue-100 dark:text-blue-100 dark:bg-blue-900/50 rounded-full">
                Bloqueada
              </span>
            );
          case 'C':
            return (
              <span className="px-2.5 py-1 text-sm font-semibold text-red-800 bg-red-100 dark:text-red-100 dark:bg-red-900/50 rounded-full">
                Cancelada
              </span>
            );
          case 'N':
          default:
            return (
              <span className="px-2.5 py-1 text-sm font-semibold text-green-800 bg-green-100 dark:text-green-100 dark:bg-green-900/50 rounded-full">
                Não Faturada
              </span>
            );
        }
      })(),
      action: (
        <div className="relative">
          <button
            ref={(el) => {
              if (el) actionButtonRefs.current[vendaItem.codvenda] = el;
            }}
            data-action-toggle="true"
            onClick={(e) => toggleDropdown(vendaItem.codvenda, e.currentTarget)}
            className="p-1 rounded-full text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-400 transition-transform duration-200"
            title="Mais Ações"
            style={{
              transform: iconRotations[vendaItem.codvenda]
                ? 'rotate(180deg)'
                : 'rotate(0deg)',
            }}
          >
            <CircleChevronDown size={18} />
          </button>
          {dropdownStates[vendaItem.codvenda] &&
            dropdownPositions[vendaItem.codvenda] &&
            createPortal(
              <div
                key={`portal-dropdown-${vendaItem.codvenda}`}
                data-dropdown-menu={vendaItem.codvenda}
                ref={(el) => {
                  if (el) dropdownRefs.current[vendaItem.codvenda] = el; ajustarMenuNaTela(el);
                }}
                className="text-slate-800 bg-white dark:text-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-zinc-600"
                style={{
                  position: 'fixed',
                  top: dropdownPositions[vendaItem.codvenda]?.top,
                  left: dropdownPositions[vendaItem.codvenda]?.left,
                  minWidth: '180px',
                  borderRadius: '0.375rem',
                  boxShadow:
                    '0 4px 12px rgba(0, 0, 0, 0.15), 0 1px 3px rgba(0, 0, 0, 0.1)',
                  zIndex: 1000,
                }}
              >
                <div
                  className="py-1"
                  role="menu"
                  aria-orientation="vertical"
                  ref={(el) => {
                    if (el) {
                      // Focar no primeiro botão do menu ao abrir
                      setTimeout(() => {
                        const first = el.querySelector('[role="menuitem"]') as HTMLElement;
                        if (first) first.focus({ preventScroll: true });
                      }, 50);
                    }
                  }}
                  onKeyDown={(e) => {
                    const items = Array.from((e.currentTarget as HTMLElement).querySelectorAll('[role="menuitem"]')) as HTMLElement[];
                    const current = document.activeElement as HTMLElement;
                    const idx = items.indexOf(current);
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      e.stopPropagation();
                      const next = idx < items.length - 1 ? idx + 1 : 0;
                      items[next]?.focus({ preventScroll: true });
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      e.stopPropagation();
                      const prev = idx > 0 ? idx - 1 : items.length - 1;
                      items[prev]?.focus({ preventScroll: true });
                    } else if (e.key === 'Enter') {
                      e.preventDefault();
                      e.stopPropagation();
                      if (current && items.includes(current)) {
                        (current as HTMLButtonElement).click();
                      }
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      closeAllDropdowns();
                    }
                  }}
                >
                  <button
                    key={`view-items-${vendaItem.codvenda}`}
                    onClick={() => handleVerItensClick(vendaItem)}
                    className="flex items-center px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-slate-700 w-full"
                    role="menuitem"
                  >
                    <Eye
                      className="mr-2 text-blue-500 dark:text-blue-400"
                      size={16}
                    />
                    Detalhes da Venda
                  </button>

                  {/* Botão de gerar PDF - apenas para orçamentos (SALVA ou SALVA2) */}
                  {(vendaItem.tipoOrigem === 'SALVA' ||
                    vendaItem.tipoOrigem === 'SALVA2') && (
                    <button
                      key={`pdf-${vendaItem.codvenda}`}
                      onClick={() => handleGerarPdf(vendaItem)}
                      className="flex items-center px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-slate-700 w-full"
                      role="menuitem"
                      title="Gerar PDF do Orçamento"
                    >
                      <svg className="mr-2" width="16" height="16" viewBox="0 0 24 24" fill="none">
                        <path d="M6 2a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6H6z" fill="#DC2626" />
                        <path d="M14 2v4a2 2 0 0 0 2 2h4" fill="#EF4444" />
                        <text x="12" y="17" textAnchor="middle" fill="white" fontSize="7" fontWeight="bold" fontFamily="Arial">PDF</text>
                      </svg>
                      Gerar PDF
                    </button>
                  )}
                  {(vendaItem.tipoOrigem === 'SALVA' ||
                    vendaItem.tipoOrigem === 'SALVA2') && (
                    <button
                      key={`excel-${vendaItem.codvenda}`}
                      onClick={async () => {
                        closeAllDropdowns();
                        const draftData = (vendaItem as any)?.draft;
                        if (!draftData?.draft_id) { toast({ title: 'Erro', description: 'Draft não disponível.', variant: 'destructive' }); return; }
                        try {
                          toast({ title: 'Gerando Excel...' });
                          const resp = await fetch('/api/vendas/orcamento-pdf/gerar-excel', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ draft_id: draftData.draft_id, codvenda: vendaItem.codvenda }),
                          });
                          if (!resp.ok) throw new Error('Erro ao gerar Excel');
                          const blob = await resp.blob();
                          const codcli = String(vendaItem.codcli || 'sem_cliente').replace(/[^a-zA-Z0-9_-]/g, '');
                          const ts = new Date().toISOString().replace(/[-:T]/g, '').substring(0, 15);
                          const xlsName = 'venda_' + codcli + '_' + ts + '.xlsx';
                          if ('showSaveFilePicker' in window) {
                            try {
                              const handle = await (window as any).showSaveFilePicker({ suggestedName: xlsName, types: [{ description: 'Excel', accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] } }] });
                              const writable = await handle.createWritable();
                              await writable.write(blob);
                              await writable.close();
                              toast({ title: 'Excel salvo!' });
                              return;
                            } catch (err: any) { if (err?.name === 'AbortError') return; }
                          }
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url; a.download = xlsName; a.click();
                          URL.revokeObjectURL(url);
                        } catch (err: any) {
                          toast({ title: 'Erro ao gerar Excel', description: err.message, variant: 'destructive' });
                        }
                      }}
                      className="flex items-center px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-slate-700 w-full"
                      role="menuitem"
                      title="Gerar Excel do Orçamento"
                    >
                      <svg className="mr-2" width="16" height="16" viewBox="0 0 24 24" fill="none">
                        <path d="M6 2a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6H6z" fill="#16A34A" />
                        <path d="M14 2v4a2 2 0 0 0 2 2h4" fill="#22C55E" />
                        <text x="12" y="17" textAnchor="middle" fill="white" fontSize="6" fontWeight="bold" fontFamily="Arial">XLS</text>
                      </svg>
                      Gerar Excel
                    </button>
                  )}

                  {userPermissions.editar &&
                    (vendaItem.tipoOrigem === 'SALVA' ? (
                      <button
                        key={`edit-${vendaItem.codvenda}`}
                        onClick={() => handleEditarClick(vendaItem)}
                        disabled={!isEditable}
                        className={`flex items-center px-4 py-2 text-sm w-full ${
                          isEditable
                            ? 'hover:bg-gray-100 dark:hover:bg-slate-700'
                            : 'text-gray-400 dark:text-gray-500 cursor-not-allowed'
                        }`}
                        role="menuitem"
                        title={
                          !isEditable
                            ? 'Vendas finalizadas não podem ser editadas'
                            : 'Editar Venda'
                        }
                      >
                        {isEditable ? (
                          <Pencil
                            className="mr-2 text-gray-400 dark:text-gray-500"
                            size={16}
                          />
                        ) : (
                          <Lock className="mr-2" size={16} />
                        )}
                        Editar
                      </button>
                    ) : (
                      // === SALVA2 / VENDA -> mostra COPIAR no lugar de Editar ===
                      <button
                        key={`copy-${vendaItem.codvenda}`}
                        onClick={() => handleCopiarClick(vendaItem)}
                        className="flex items-center px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-slate-700 w-full"
                        role="menuitem"
                        title="Copiar venda para nova"
                      >
                        <Copy
                          className="mr-2 text-gray-400 dark:text-gray-500"
                          size={16}
                        />
                        Copiar
                      </button>
                    ))}

                  {userPermissions.remover && isEditable && (
                    <button
                      key={`del-${vendaItem.codvenda}`}
                      onClick={() => abrirExcluir(vendaItem.codvenda)}
                      className="flex items-center px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-slate-700 w-full"
                      role="menuitem"
                      title="Excluir venda salva"
                    >
                      <Trash2
                        className="mr-2 text-red-600 dark:text-red-400"
                        size={16}
                      />
                      Excluir
                    </button>
                  )}

                  {isBloqueada && user?.funcoes?.some(function(f: any) { return (typeof f === 'string' ? f : f?.sigla) === 'DBV'; }) && (
                    <button
                      key={`desbloq-${vendaItem.codvenda}`}
                      onClick={() => {
                        setCodvendaDesbloqueio(vendaItem.codvenda);
                        setModalDesbloqueio(true);
                        closeAllDropdowns();
                      }}
                      className="flex items-center px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-slate-700 w-full"
                      role="menuitem"
                      title="Analisar e desbloquear venda"
                    >
                      <Lock className="mr-2 text-amber-500" size={16} />
                      Analisar e Desbloquear Venda
                    </button>
                  )}

                  {/* Editar Venda Finalizada — só aparece para vendas não faturadas (VENDA + status N) e se o user tem função EVF */}
                  {vendaItem.tipoOrigem === 'VENDA' && vendaItem.status === 'N' && user?.funcoes?.some(function(f: any) { return (typeof f === 'string' ? f : f?.sigla) === 'EVF'; }) && (
                    <button
                      key={`editar-finalizada-${vendaItem.codvenda}`}
                      onClick={() => {
                        setCodvendaEditarFinalizada(vendaItem.codvenda);
                        setModalEditarFinalizada(true);
                        closeAllDropdowns();
                      }}
                      className="flex items-center px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-slate-700 w-full"
                      role="menuitem"
                      title="Editar venda finalizada (não faturada)"
                    >
                      <Pencil className="mr-2 text-blue-500" size={16} />
                      Editar Venda
                    </button>
                  )}

                  {/* Cancelar Venda — só vendas não faturadas (VENDA + status N) */}
                  {vendaItem.tipoOrigem === 'VENDA' && vendaItem.status === 'N' && pode('cancelar-venda') && (
                    <button
                      key={`cancelar-${vendaItem.codvenda}`}
                      onClick={() => {
                        setCodvendaCancelar(vendaItem.codvenda);
                        setConfirmCancelar(true);
                        closeAllDropdowns();
                      }}
                      className="flex items-center px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-slate-700 w-full text-red-600"
                      role="menuitem"
                      title="Cancelar venda e liberar estoque"
                    >
                      <Trash2 className="mr-2" size={16} />
                      Cancelar Venda
                    </button>
                  )}

                </div>
              </div>,
              document.body,
            )}
        </div>
      ),
    };
  });

  return (
    <div className="h-full flex flex-col flex-grow border border-gray-300 bg-white dark:bg-slate-900">
      <main className="flex-1 flex flex-col p-4 overflow-hidden">
        <header className="mb-4 mx-6">
          <div className="flex justify-between items-center border-b border-gray-200 dark:border-gray-700 pb-2">
            <div className="flex flex-col gap-1">
              <h1 className="text-lg font-bold text-[#347AB6] dark:text-gray-200">
                Central de Vendas
              </h1>
              {isLoadingVendedor && (
                <div className="text-sm text-gray-500 dark:text-gray-400">
                  Carregando informações do vendedor...
                </div>
              )}

              {!isLoadingVendedor && !vendedorUsuario && (
                <div className="text-sm text-orange-600 dark:text-orange-400">
                  Nenhum vendedor associado - exibindo todas as vendas
                </div>
              )}
            </div>

            <div className="flex items-center gap-4">
              {/* Filtro Vendedor (admin) — padrão Material Input igual Nova Venda V2 */}
              {podeVerTodos && (
                <div className="relative min-w-[200px]">
                  <input
                    ref={vendedorInputRef}
                    type="text"
                    tabIndex={0}
                    readOnly={!!filtroVendedor && !showVendedorDropdown}
                    value={showVendedorDropdown ? buscaVendedorFiltro : (filtroVendedor === 'todos' ? 'Todos os Vendedores' : listaVendedores.find(v => v.codvend === filtroVendedor)?.nome || filtroVendedor)}
                    onClick={() => { if (!showVendedorDropdown) { setShowVendedorDropdown(true); setBuscaVendedorFiltro(''); setVendedorIdx(0); } }}
                    onDoubleClick={() => { setFiltroVendedor('todos'); setBuscaVendedorFiltro(''); setShowVendedorDropdown(true); setVendedorIdx(0); setPage(1); }}
                    onChange={(e) => { setBuscaVendedorFiltro(e.target.value); setVendedorIdx(0); }}
                    onBlur={() => setTimeout(() => { setShowVendedorDropdown(false); setBuscaVendedorFiltro(''); }, 150)}
                    onKeyDown={(e) => {
                      const opts = [{ codvend: 'todos', nome: 'Todos os Vendedores' }, ...listaVendedores].filter(v => !buscaVendedorFiltro || v.nome.toUpperCase().includes(buscaVendedorFiltro.toUpperCase()) || v.codvend.includes(buscaVendedorFiltro));
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        if (showVendedorDropdown && vendedorIdx >= 0 && opts[vendedorIdx]) {
                          setFiltroVendedor(opts[vendedorIdx].codvend); setShowVendedorDropdown(false); setPage(1);
                          setTimeout(() => statusInputRef.current?.focus({ preventScroll: true }), 50);
                        } else if (!showVendedorDropdown) {
                          setShowVendedorDropdown(true); setBuscaVendedorFiltro(''); setVendedorIdx(0);
                        }
                      }
                      else if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        if (showVendedorDropdown) { setVendedorIdx(p => { const n = Math.min(p + 1, opts.length - 1); setTimeout(() => document.querySelector('[data-vendedor-idx="' + n + '"]')?.scrollIntoView({ block: 'nearest' }), 0); return n; }); }
                        else { const searchInput = document.querySelector('[data-datatable-search] input') as HTMLElement; if (searchInput) searchInput.focus({ preventScroll: true }); else { const tbody = document.querySelector('tbody[tabindex]') as HTMLElement; if (tbody) tbody.focus({ preventScroll: true }); } }
                      }
                      else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        if (showVendedorDropdown) { setVendedorIdx(p => { const n = Math.max(p - 1, 0); setTimeout(() => document.querySelector('[data-vendedor-idx="' + n + '"]')?.scrollIntoView({ block: 'nearest' }), 0); return n; }); }
                      }
                      else if (e.key === 'Escape') { setShowVendedorDropdown(false); }
                      else if (e.key === 'ArrowRight' && !showVendedorDropdown) { e.preventDefault(); statusInputRef.current?.focus({ preventScroll: true }); }
                      else if (e.key === 'ArrowLeft' && !showVendedorDropdown) { e.preventDefault(); }
                    }}
                    placeholder=" "
                    className={`${MI_INPUT} ${filtroVendedor && !showVendedorDropdown ? 'bg-gray-100 dark:bg-zinc-900 cursor-default' : ''}`}
                  />
                  <label className={MI_LABEL}>Vendedor</label>
                  {showVendedorDropdown && (() => {
                    const opts = [{ codvend: 'todos', nome: 'Todos os Vendedores' }, ...listaVendedores].filter(v => !buscaVendedorFiltro || v.nome.toUpperCase().includes(buscaVendedorFiltro.toUpperCase()) || v.codvend.includes(buscaVendedorFiltro));
                    return opts.length > 0 ? (
                      <div className="absolute top-full left-0 right-0 z-50 mt-1 max-h-48 overflow-auto bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-600 rounded-lg shadow-xl">
                        {opts.map((v, i) => (
                          <div key={v.codvend} data-vendedor-idx={i} className={`px-3 py-1.5 cursor-pointer text-sm ${i === vendedorIdx ? 'bg-blue-50 dark:bg-blue-950' : 'hover:bg-gray-50 dark:hover:bg-zinc-700'}`}
                            onMouseDown={(ev) => { ev.preventDefault(); setFiltroVendedor(v.codvend); setShowVendedorDropdown(false); setPage(1); }}>
                            {v.codvend === 'todos' ? v.nome : `${v.codvend} — ${v.nome}`}
                          </div>
                        ))}
                      </div>
                    ) : null;
                  })()}
                </div>
              )}
              {/* Filtro Status — padrão Material Input igual Nova Venda V2 */}
              <div className="relative min-w-[180px]">
                <input
                  ref={statusInputRef}
                  type="text"
                  tabIndex={0}
                  readOnly
                  value={statusOptions.find(o => o.value === statusFilter)?.label || statusFilter}
                  onClick={() => { if (!showStatusDropdown) { setShowStatusDropdown(true); setStatusIdx(statusOptions.findIndex(o => o.value === statusFilter)); } }}
                  onBlur={() => setTimeout(() => setShowStatusDropdown(false), 150)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (showStatusDropdown && statusIdx >= 0 && statusOptions[statusIdx]) {
                        handleStatusChange(statusOptions[statusIdx].value); setShowStatusDropdown(false);
                      } else if (!showStatusDropdown) {
                        setShowStatusDropdown(true); setStatusIdx(statusOptions.findIndex(o => o.value === statusFilter));
                      }
                    }
                    else if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      if (showStatusDropdown) { setStatusIdx(p => { const n = Math.min(p + 1, statusOptions.length - 1); setTimeout(() => document.querySelector('[data-status-idx="' + n + '"]')?.scrollIntoView({ block: 'nearest' }), 0); return n; }); }
                      else { const searchInput = document.querySelector('[data-datatable-search] input') as HTMLElement; if (searchInput) searchInput.focus({ preventScroll: true }); else { const tbody = document.querySelector('tbody[tabindex]') as HTMLElement; if (tbody) tbody.focus({ preventScroll: true }); } }
                    }
                    else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      if (showStatusDropdown) { setStatusIdx(p => { const n = Math.max(p - 1, 0); setTimeout(() => document.querySelector('[data-status-idx="' + n + '"]')?.scrollIntoView({ block: 'nearest' }), 0); return n; }); }
                    }
                    else if (e.key === 'Escape') { setShowStatusDropdown(false); }
                    else if (e.key === 'ArrowLeft' && !showStatusDropdown) { e.preventDefault(); if (podeVerTodos) vendedorInputRef.current?.focus({ preventScroll: true }); }
                    else if (e.key === 'ArrowRight' && !showStatusDropdown) { e.preventDefault(); novaVendaBtnRef.current?.focus({ preventScroll: true }); }
                  }}
                  placeholder=" "
                  className={`${MI_INPUT} bg-gray-100 dark:bg-zinc-900 cursor-pointer`}
                />
                <label className={MI_LABEL}>Status</label>
                {showStatusDropdown && (
                  <div className="absolute top-full left-0 right-0 z-50 mt-1 max-h-48 overflow-auto bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-600 rounded-lg shadow-xl">
                    {statusOptions.map((opt, i) => (
                      <div key={opt.value} data-status-idx={i} className={`px-3 py-1.5 cursor-pointer text-sm ${i === statusIdx ? 'bg-blue-50 dark:bg-blue-950' : 'hover:bg-gray-50 dark:hover:bg-zinc-700'} ${opt.value === statusFilter ? 'text-blue-600 dark:text-blue-400 font-semibold' : ''}`}
                        onMouseDown={(ev) => { ev.preventDefault(); handleStatusChange(opt.value); setShowStatusDropdown(false); }}>
                        {opt.label}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {userPermissions.cadastrar && (
                <button
                  ref={novaVendaBtnRef}
                  onClick={handleNovaVendaClick}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowLeft') { e.preventDefault(); statusInputRef.current?.focus({ preventScroll: true }); }
                    else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); const searchInput = document.querySelector('[data-datatable-search] input') as HTMLElement; if (searchInput) searchInput.focus({ preventScroll: true }); }
                  }}
                  className="px-3 py-1 text-sm h-8 flex items-center gap-1 bg-[#347AB6] hover:bg-blue-600 dark:hover:bg-blue-800 text-white font-bold rounded-md whitespace-nowrap min-w-fit focus:ring-2 focus:ring-blue-400"
                >
                  <PlusIcon size={18} />
                  Nova Venda
                </button>
              )}
            </div>
          </div>
        </header>

        <style>{`
          .central-v2-grid table tbody tr td { padding-top: 8px !important; padding-bottom: 8px !important; }
        `}</style>
        <div className="flex-1 min-h-20 flex flex-col central-v2-grid">
        <DataTable
          screenKey="central-vendas-v2"
          userName={user?.usuario}
          headers={headers}
          rows={rows || []}
          meta={vendas.meta}
          columnLabels={{
            id: 'ID',
            codcliente: 'Cliente',
            data_venda: 'Data',
            valor_total: 'Valor Total',
            status: 'Status',
            action: 'Ações',
          }}
          carregando={loading}
          semColunaDeAcaoPadrao={true}
          nonsortableColumns={['action']}
          filtrarSomenteAoConfirmar={true}
          onPageChange={handlePageChange}
          onPerPageChange={handlePerPageChange}
          searchValue={codVenda}
          onSearch={(e) => {
            const v = e.target.value;
            setCodVenda(v);
            if (v.trim().length === 0) {
              setSearchTerm(null);
              if (page !== 1) setPage(1);
            }
          }}
          onSearchKeyDown={(e) => {
            if (e.key === 'Enter') {
              const v = codVenda.trim();
              if (v.length === 0) {
                setSearchTerm(null);
                if (page !== 1) setPage(1);
                return;
              }
              if (v.length >= 3) {
                setSearchTerm(v);
                if (page !== 1) setPage(1);
              }
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              const tbody = document.querySelector('tbody[tabindex]') as HTMLElement;
              if (tbody) tbody.focus({ preventScroll: true });
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              if (novaVendaBtnRef.current) novaVendaBtnRef.current.focus({ preventScroll: true });
              else statusInputRef.current?.focus({ preventScroll: true });
            } else if (e.key === 'ArrowRight' && (e.target as HTMLInputElement).value === '') {
              e.preventDefault();
              // Ir para o botão Opções
              const opcoes = document.querySelector('[data-datatable-opcoes] button') as HTMLElement;
              if (opcoes) opcoes.focus({ preventScroll: true });
            } else if (e.key === 'ArrowLeft' && (e.target as HTMLInputElement).selectionStart === 0) {
              e.preventDefault();
              if (novaVendaBtnRef.current) novaVendaBtnRef.current.focus({ preventScroll: true });
              else statusInputRef.current?.focus({ preventScroll: true });
            }
          }}
          searchInputPlaceholder={searchPlaceholder}
          noDataMessage="Nenhuma venda encontrada."
          onSort={(column, direction) => {
            const keyMap: Record<string, string> = { id: 'codvenda', codcliente: 'codcli', data_venda: 'data', valor_total: 'total', status: 'status' };
            handleSortChange(keyMap[column] || column, direction);
          }}
          onRowClick={() => {}}
        />
        </div>
      </main>

      <ModalVerItensVenda
        isOpen={verItensOpen}
        onClose={handleCloseVerItensModal}
        venda={vendaComItensParaVer}
      />

      {/* Modal de compartilhamento de PDF */}
      {pdfCompartilharData && (
        <CompartilharOrcamentoModal
          open={compartilharPdfOpen}
          onClose={handleCloseCompartilharModal}
          pdfId={pdfCompartilharData.pdfId}
          pdfUrl={pdfCompartilharData.pdfUrl}
          nomeArquivo={pdfCompartilharData.nomeArquivo}
          draftId={pdfCompartilharData.draftId}
          codvenda={pdfCompartilharData.codvenda}
          dados={pdfCompartilharData.dados}
        />
      )}
      {delOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="w-[90%] max-w-md rounded-lg bg-white p-4 shadow-lg">
            <h2 className="mb-2 text-lg font-bold">
              {delStep === 'idle' && 'Excluir venda salva'}
              {delStep === 'enviando' && 'Processando...'}
              {delStep === 'ok' && 'Concluído'}
              {delStep === 'erro' && 'Erro'}
            </h2>

            <p className="text-sm text-gray-700">{delMsg}</p>

            <div className="mt-4 flex justify-end gap-2">
              {delStep === 'idle' && (
                <>
                  <button
                    className="rounded bg-gray-200 px-3 py-1 text-sm"
                    onClick={() => setDelOpen(false)}
                  >
                    Cancelar
                  </button>
                  <button
                    className="rounded bg-red-600 px-3 py-1 text-sm text-white"
                    onClick={confirmarExclusao}
                  >
                    Excluir
                  </button>
                </>
              )}

              {delStep === 'enviando' && (
                <button
                  className="rounded bg-gray-300 px-3 py-1 text-sm"
                  disabled
                >
                  Aguarde...
                </button>
              )}

              {(delStep === 'ok' || delStep === 'erro') && (
                <button
                  className="rounded bg-blue-600 px-3 py-1 text-sm text-white"
                  onClick={() => setDelOpen(false)}
                >
                  Fechar
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Desbloqueio de Venda */}
      {modalDesbloqueio && codvendaDesbloqueio ? (
        <ModalAnaliseLiberacao
          isOpen={modalDesbloqueio}
          onClose={() => { setModalDesbloqueio(false); setCodvendaDesbloqueio(''); }}
          codvenda={codvendaDesbloqueio}
          onLiberar={() => { setModalDesbloqueio(false); setCodvendaDesbloqueio(''); limparBusca(); refreshVendas(); }}
        />
      ) : null}

      {/* Modal Editar Venda Finalizada */}
      {modalEditarFinalizada && codvendaEditarFinalizada ? (
        <ModalEditarVendaFinalizada
          isOpen={modalEditarFinalizada}
          onClose={() => { setModalEditarFinalizada(false); setCodvendaEditarFinalizada(''); }}
          codvenda={codvendaEditarFinalizada}
          onSalvar={() => { setModalEditarFinalizada(false); setCodvendaEditarFinalizada(''); limparBusca(); refreshVendas(); }}
        />
      ) : null}

      {/* Confirmação Cancelar Venda */}
      {confirmCancelar ? (
        <AlertDialog open={true} onOpenChange={() => { if (!cancelando) setConfirmCancelar(false); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Cancelar venda {codvendaCancelar}?</AlertDialogTitle>
              <AlertDialogDescription>
                <div className="space-y-2">
                  <p>A venda será <strong>cancelada permanentemente</strong> e o estoque será <strong>devolvido</strong>.</p>
                  <p className="text-red-600 font-semibold">Esta ação não pode ser desfeita.</p>
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={cancelando}>Voltar</AlertDialogCancel>
              <AlertDialogAction
                disabled={cancelando}
                className="bg-red-600 hover:bg-red-700"
                onClick={async (e) => {
                  e.preventDefault();
                  setCancelando(true);
                  try {
                    const resp = await fetch('/api/vendas/cancelar-venda', {
                      method: 'PATCH',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ codvenda: codvendaCancelar, usuario: user?.usuario || 'SISTEMA' }),
                    });
                    const data = await resp.json();
                    if (!resp.ok) throw new Error(data.error || 'Erro ao cancelar');
                    toast({ title: 'Venda cancelada', description: data.message });
                    if (data.aviso) mostrarAlerta({ titulo: 'Avise o armazém', mensagem: data.aviso, tipo: 'warning' });
                    setConfirmCancelar(false);
                    setCodvendaCancelar('');
                    refreshVendas();
                  } catch (err: any) {
                    toast({ title: 'Erro ao cancelar', description: err.message, variant: 'destructive' });
                  } finally {
                    setCancelando(false);
                  }
                }}
              >
                {cancelando ? 'Cancelando...' : 'Confirmar — Cancelar Venda'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}

      {/* Modal Nova Venda V2 */}
      {modalNovaVenda ? (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-slate-900"
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !confirmarLimparVenda) {
              // Só fecha se nenhum dropdown/modal interno está aberto
              const dropdownAberto = document.querySelector('.absolute.z-50, [role="menu"]');
              if (!dropdownAberto) { e.preventDefault(); fecharModalNovaVenda(); }
            }
          }}
        >
          <div className="flex items-center justify-between px-5 py-2.5 border-b-2 border-[#347AB6]/20 dark:border-zinc-700 bg-gradient-to-r from-[#347AB6]/5 to-transparent dark:from-zinc-800 dark:to-zinc-900">
            <h2 className="text-xl font-bold text-[#347AB6] dark:text-gray-100 tracking-tight">Nova Venda</h2>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setConfirmarLimparVenda(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-600 hover:text-white hover:bg-red-600 border border-red-300 dark:border-red-700 rounded-lg transition-colors"
                title="Limpar venda e começar nova"
              >
                <Trash2 size={14} />
                Limpar Venda
              </button>
              <button
                onClick={fecharModalNovaVenda}
                className="p-1.5 rounded-lg hover:bg-gray-200 dark:hover:bg-zinc-600 text-gray-500 hover:text-gray-700 transition-colors"
                title="Fechar (Esc)"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-hidden">
            <NovaVendaV2 key={novaVendaKey} onSaved={() => { fecharModalNovaVenda(); refreshVendas(); }} />
          </div>

          {/* Confirmação Limpar Venda */}
          {confirmarLimparVenda ? (
            <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center" onClick={() => setConfirmarLimparVenda(false)}>
              <div className="bg-white dark:bg-zinc-800 rounded-lg shadow-xl max-w-md w-full mx-4 p-6" onClick={(e) => e.stopPropagation()}>
                <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-2">Limpar venda?</h3>
                <p className="text-sm text-gray-600 dark:text-gray-300 mb-6">
                  Todos os dados da venda atual serão apagados (itens, cliente, prazo, etc). Deseja realmente começar uma nova venda do zero?
                </p>
                <div className="flex justify-end gap-3">
                  <button
                    onClick={() => setConfirmarLimparVenda(false)}
                    className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-zinc-700 hover:bg-gray-200 dark:hover:bg-zinc-600 rounded-lg transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={() => {
                      // Limpar draft do sessionStorage
                      const userKey = `novaVendaV2_draft_${user?.usuario || 'anon'}`;
                      try { sessionStorage.removeItem(userKey); } catch {}
                      // Forçar remontagem da NovaVendaV2 com nova key
                      setNovaVendaKey((k) => k + 1);
                      setConfirmarLimparVenda(false);
                      toast({ title: 'Venda limpa', description: 'Todos os dados foram removidos. Comece uma nova venda.' });
                    }}
                    className="px-4 py-2 text-sm font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors"
                  >
                    Sim, limpar tudo
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

export default VendasPage;
