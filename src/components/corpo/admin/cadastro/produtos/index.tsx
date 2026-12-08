import React, {
  useEffect,
  useRef,
  useState,
  useContext,
  useCallback,
  useMemo,
} from 'react';
import { Produtos, getProdutos } from '@/data/produtos/produtos';
import { obterNomeAmigavel } from '@/utils/mapeamentoColunas';
import { useDebouncedCallback } from 'use-debounce';
import DataTable from '@/components/common/DataTablePadrao';
import { useNavegacaoTecladoTabela, CLASSE_LINHA_ATIVA, type AtalhoTabela } from '@/hooks/useNavegacaoTecladoTabela';
import { useRouter } from 'next/router';
import { DefaultButton } from '@/components/common/Buttons';
import SelectInput from '@/components/common/SelectPadrao';
import { useToast } from '@/hooks/use-toast';
import { useConfirmarSalvar } from '@/hooks/useConfirmarSalvar';
import CadastrarProduto from './modalCadastrar';
import EditarProduto from './modalEditar';
import { ProdutoZoomModal } from './ProdutoZoomModal';
import { EstoqueArmazemModal } from './EstoqueArmazemModal';
import { CopiarProdutoModal } from './CopiarProdutoModal';
import { AlteracaoMassaModal } from './AlteracaoMassaModal';
import { AlterarCamposListaModal } from './AlterarCamposListaModal';
import { SubstituirProdutoModal } from './SubstituirProdutoModal';
import { AtualizarCustoModal } from './AtualizarCustoModal';
import AnaliseMargemModal from './AnaliseMargemModal';
import { DemandaModal } from './DemandaModal';
import { ExtratoItemModal } from './ExtratoItemModal';
import { ProdutosEquivalentesModal } from './ProdutosEquivalentesModal';
import { ProdutosRelacionadosModal } from './ProdutosRelacionadosModal';
import { TransferenciaArmazemModal } from './TransferenciaArmazemModal';
import { TransferenciaArmazemMassaModal } from './TransferenciaArmazemMassaModal';
import { GoPencil } from 'react-icons/go';
import { BsBoxes } from 'react-icons/bs';
import {
  PlusIcon,
  CircleChevronDown,
  Eye,
  Copy,
  Trash2,
  Edit3,
  TrendingUp,
  FileText,
  Link2,
  Package,
  ArrowRightLeft,
  Replace,
  Ban,
  RotateCcw,
  Percent,
  Factory,
  PackageOpen,
  UserRound,
  Lock,
  Clock,
  UserSearch,
  Warehouse,
} from 'lucide-react';
import { ConsultaProdutoModal, type TipoConsultaProduto } from './ConsultaProdutoModal';
import { createPortal } from 'react-dom';
import { ajustarMenuNaTela } from '@/utils/ajustarMenuNaTela';
import { AuthContext } from '@/contexts/authContexts';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
} from '@/components/ui/dropdown-menu';

// ========================================
// TIPOS
// ========================================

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

type Filtro = {
  campo: string;
  tipo: string;
  valor: string;
};

type UserPermissions = {
  cadastrar: boolean;
  editar: boolean;
  remover: boolean;
  consultar: boolean;
};

// ========================================
// COMPONENTE PRINCIPAL
// ========================================

const ProdutosPage = () => {
  // Estados principais
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(10);
  const [produtos, setProdutos] = useState<Produtos>({ data: [], meta: { total: 0, lastPage: 1, currentPage: 1, perPage: 10 } } as any);
  const [loading, setLoading] = useState(false);
  const [filtros, setFiltros] = useState<Filtro[]>([]);
  // Status do produto exibido (ver memória produto-status-ativo-inativo).
  // Padrão: só Ativos. Um ref acompanha para as funções de busca lerem o valor
  // atual sem precisar entrar nas dependências de todos os call sites.
  const [statusFiltro, setStatusFiltro] = useState<'ativo' | 'inativo' | 'todos'>(
    'ativo',
  );
  const statusFiltroRef = useRef<'ativo' | 'inativo' | 'todos'>('ativo');
  useEffect(() => {
    statusFiltroRef.current = statusFiltro;
  }, [statusFiltro]);
  const [colunasDbProd, setColunasDbProd] = useState<string[]>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  // Colunas VISÍVEIS na ordem da grade (com rótulo amigável), emitidas pelo
  // DataTable — fonte única para as exportações Excel/PDF.
  const [colunasExportacao, setColunasExportacao] = useState<
    { key: string; label: string }[]
  >([]);
  const [limiteColunas, setLimiteColunas] = useState<number>(() => {
    const salvo = localStorage.getItem('limiteColunasProutos');
    return salvo ? parseInt(salvo, 10) : 10;
  });

  // Colunas prioritárias na ordem do Delphi
  const colunasPrioritarias = ['codprod', 'ref', 'descr', 'codmarca', 'qtest', 'prvenda', 'prcompra', 'unimed', 'codbar', 'obs'];

  // Semeia as colunas do dbprod ao abrir a tela, para o Filtro Avançado E a
  // linha de filtros rápidos por coluna (FILTRAR MARCA...) terem os campos
  // disponíveis MESMO sem produtos carregados — permite busca cirúrgica por
  // coluna já de cara. Ao carregar produtos, a lista é substituída pelas colunas
  // reais dos dados.
  useEffect(() => {
    let ativo = true;
    fetch('/api/produtos/colunas')
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        const cols: string[] = res?.data || [];
        if (ativo && cols.length) {
          setColunasDbProd((prev) => (prev.length ? prev : cols));
          // Semeia os headers (prioritárias primeiro) só se ainda não houver
          // colunas de dados — assim os inputs de filtro por coluna já aparecem.
          const ordenadas = [
            ...colunasPrioritarias.filter((c) => cols.includes(c)),
            ...cols.filter((c) => !colunasPrioritarias.includes(c)),
          ];
          setHeaders((prev) =>
            prev && prev.length > 2 ? prev : ['selecionar', 'ações', ...ordenadas],
          );
        }
      })
      .catch(() => {});
    return () => {
      ativo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Estados de modais
  const [cadastrarOpen, setCadastrarOpen] = useState(false);
  const [editarOpen, setEditarOpen] = useState(false);
  const [selectedRow, setSelectedRow] = useState<any>(null);
  const [idProduto, setIdProduto] = useState<string>('');
  // Códigos na MESMA ordem exibida na grade (após filtro/ordenação de coluna) —
  // habilita o navegador de registros do modal de edição (editar vários
  // produtos na sequência que o usuário vê, como no Delphi).
  const [ordemNavCodprods, setOrdemNavCodprods] = useState<string[]>([]);
  // Espelho em ref para as exportações lerem a ordem atual da grade (ordenação
  // por coluna feita depois do filtro) sem depender de closure defasada.
  const ordemNavCodprodsRef = useRef<string[]>([]);
  useEffect(() => {
    ordemNavCodprodsRef.current = ordemNavCodprods;
  }, [ordemNavCodprods]);

  // Novos modais
  const [isZoomOpen, setIsZoomOpen] = useState(false);
  const [produtoToZoom, setProdutoToZoom] = useState<any>(null);
  const [isCopiarOpen, setIsCopiarOpen] = useState(false);
  const [produtoToCopiar, setProdutoToCopiar] = useState<any>(null);
  const [isAlteracaoMassaOpen, setIsAlteracaoMassaOpen] = useState(false);
  const [isAnaliseMargemOpen, setIsAnaliseMargemOpen] = useState(false);
  const [codprodsMargem, setCodprodsMargem] = useState<string[] | undefined>(undefined);
  const [isCamposListaOpen, setIsCamposListaOpen] = useState(false);
  const [isSubstituirOpen, setIsSubstituirOpen] = useState(false);
  const [produtoToSubstituir, setProdutoToSubstituir] = useState<any>(null);
  const [isAtualizarCustoOpen, setIsAtualizarCustoOpen] = useState(false);
  const [isDemandaOpen, setIsDemandaOpen] = useState(false);
  const [produtoToDemanda, setProdutoToDemanda] = useState<any>(null);
  const [isExtratoOpen, setIsExtratoOpen] = useState(false);
  // Consultas do menu do Delphi (Pedidos na Fábrica, Entradas, Saídas, Reservas, Pendências)
  const [consultaTipo, setConsultaTipo] = useState<TipoConsultaProduto | null>(null);
  const [produtoConsulta, setProdutoConsulta] = useState<any>(null);
  const [produtoEstoque, setProdutoEstoque] = useState<any>(null);
  const [produtoToExtrato, setProdutoToExtrato] = useState<any>(null);
  const [isEquivalentesOpen, setIsEquivalentesOpen] = useState(false);
  const [produtoToEquivalentes, setProdutoToEquivalentes] = useState<any>(null);
  const [isRelacionadosOpen, setIsRelacionadosOpen] = useState(false);
  const [produtoToRelacionados, setProdutoToRelacionados] = useState<any>(null);
  const [isTransferenciaOpen, setIsTransferenciaOpen] = useState(false);
  const [produtoToTransferencia, setProdutoToTransferencia] = useState<any>(null);
  const [isTransferenciaMassaOpen, setIsTransferenciaMassaOpen] = useState(false);

  // Seleção de produtos para ações coletivas
  const [selectedProducts, setSelectedProducts] = useState<Set<string>>(
    new Set(),
  );
  const [selectAll, setSelectAll] = useState(false);

  // Estados de dropdown
  const [dropdownStates, setDropdownStates] = useState<{
    [key: string]: boolean;
  }>({});
  const [dropdownPositions, setDropdownPositions] = useState<{
    [key: string]: { top: number; left: number } | null;
  }>({});
  const [iconRotations, setIconRotations] = useState<{
    [key: string]: boolean;
  }>({});

  // Refs
  const dropdownRefs = useRef<{ [key: string]: HTMLDivElement | null }>({});
  const actionButtonRefs = useRef<{ [key: string]: HTMLButtonElement | null }>(
    {},
  );
  const isLoadingRef = useRef(false);
  const isMountedRef = useRef(true);

  // Contexts
  const { dismiss, toast } = useToast();
  const { pedirConfirmacao, ConfirmacaoSalvarModal } = useConfirmarSalvar({
    title: 'Confirmar',
    message: 'Deseja realmente continuar?',
  });
  const { user } = useContext(AuthContext) as AuthContextProps;
  const router = useRouter();

  // Permissões
  const [userPermissions, setUserPermissions] = useState<UserPermissions>({
    cadastrar: false,
    editar: false,
    remover: false,
    consultar: true,
  });

  // Refs para controle de chamadas
  const ultimaChamada = useRef({
    page: 0,
    perPage: 0,
    search: '',
    limiteColunas: 0,
    filtros: [] as Filtro[],
  });

  const ultimaChamadaUnico = useRef({
    page: 0,
    perPage: 0,
    search: '',
  });

  // ========================================
  // FUNÇÕES DE BUSCA
  // ========================================

  const fetchProdutos = useCallback(
    async ({
      page,
      perPage,
      search,
      filtros: novosFiltros,
      forcar = false,
    }: {
      page: number;
      perPage: number;
      search: string;
      filtros: Filtro[];
      /** Refaz a busca mesmo com os mesmos parâmetros. Necessário para
       *  recarregar após salvar: um refresh é, por definição, a mesma busca —
       *  sem isso o anti-duplicidade abaixo cancela e a lista fica velha. */
      forcar?: boolean;
    }) => {
      // Igual à tela de Clientes: a listagem vem vazia e só busca quando há
      // pesquisa com 3+ caracteres OU filtros avançados ativos. Sem isso, o
      // grid não carrega todos os produtos por padrão.
      const temBusca = !!search && search.trim().length >= 3;
      // Só conta como filtro ativo o que tem VALOR (ou os operadores sem valor
      // nulo/nao_nulo). Assim, ao limpar o filtro de coluna a grade volta ao
      // estado inicial (vazio) em vez de trazer todos os produtos.
      const temFiltros =
        !!novosFiltros &&
        novosFiltros.some(
          (f: any) =>
            f?.tipo === 'nulo' ||
            f?.tipo === 'nao_nulo' ||
            String(f?.valor ?? '').trim() !== '',
        );
      if (!temBusca && !temFiltros) {
        setProdutos({
          data: [],
          meta: { total: 0, lastPage: 1, currentPage: 1, perPage },
        } as any);
        // Mantém as colunas já conhecidas (semeadas no mount) para a linha de
        // filtros por coluna continuar disponível no estado inicial; só cai para
        // o mínimo se ainda não houver colunas de dados.
        setHeaders((prev) =>
          prev && prev.length > 2 ? prev : ['selecionar', 'ações'],
        );
        setLoading(false);
        // zera o cache da última chamada para permitir buscar de novo depois
        ultimaChamada.current = {
          page: 0,
          perPage: 0,
          search: '',
          limiteColunas,
          filtros: [],
        };
        return;
      }

      const ultima = ultimaChamada.current;

      // Evita chamadas duplicadas (exceto refresh explícito)
      if (
        !forcar &&
        ultima.page === page &&
        ultima.perPage === perPage &&
        ultima.search === search &&
        ultima.limiteColunas === limiteColunas &&
        JSON.stringify(ultima.filtros) === JSON.stringify(novosFiltros)
      ) {
        console.log('🔄 Chamada duplicada evitada');
        return;
      }

      // Evita chamadas simultâneas
      if (isLoadingRef.current) {
        console.log('⏳ Busca já em andamento');
        return;
      }

      console.log('🚀 Buscando produtos:', {
        page,
        perPage,
        search,
        filtros: novosFiltros.length,
      });

      ultimaChamada.current = {
        page,
        perPage,
        search,
        limiteColunas,
        filtros: novosFiltros,
      };

      isLoadingRef.current = true;
      setLoading(true);

      try {
        let data;

        // Se há filtros avançados, usa o endpoint com filtros
        if (novosFiltros && novosFiltros.length > 0) {
          const response = await fetch('/api/produtos/buscaComFiltro', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              page,
              perPage,
              productSearch: search,
              filtros: novosFiltros,
              status: statusFiltroRef.current,
            }),
          });

          if (!response.ok) {
            throw new Error('Erro na busca com filtros');
          }

          data = await response.json();
        } else {
          // Usa o endpoint padrão
          data = await getProdutos({
            page,
            perPage,
            search,
            filtros: novosFiltros,
            status: statusFiltroRef.current,
          });
        }

        if (!isMountedRef.current) return;

        console.log(`✅ ${data.data?.length || 0} produtos recebidos`);

        setProdutos(data);

        // Configura colunas dinâmicas
        if (data.data?.length > 0) {
          const colunasDinamicas = Object.keys(data.data[0]).filter(
            (coluna) => !['selecionar', 'ações'].includes(coluna.toLowerCase()),
          );
          // Ordena colunas: prioritárias primeiro, depois as restantes
          const ordenadas = [
            ...colunasPrioritarias.filter(c => colunasDinamicas.includes(c)),
            ...colunasDinamicas.filter(c => !colunasPrioritarias.includes(c)),
          ];

          setColunasDbProd(colunasDinamicas);

          // Passa TODAS as colunas — visibilidade gerenciada pelo DataTable
          const novosHeaders = ['selecionar', 'ações', ...ordenadas];
          setHeaders(novosHeaders);
          console.log(
            `📊 ${colunasDinamicas.length} colunas disponíveis, ${ordenadas.length} visíveis`,
          );
        } else {
          // Busca/filtro sem resultado: MANTÉM as colunas já conhecidas. Zerar
          // os headers derrubava junto a linha de filtros rápidos, e o usuário
          // ficava sem como corrigir o que tinha acabado de digitar.
          setHeaders((prev) =>
            prev && prev.length > 2 ? prev : ['selecionar', 'ações'],
          );
        }
      } catch (error) {
        console.error('❌ Erro ao buscar produtos:', error);
        if (!isMountedRef.current) return;

        toast({
          title: 'Erro ao carregar produtos',
          description:
            'Não foi possível obter os dados. Verifique sua conexão.',
          variant: 'destructive',
        });

        setProdutos({ data: [], meta: {} } as any);
      } finally {
        isLoadingRef.current = false;
        if (isMountedRef.current) {
          setLoading(false);
          console.log('🏁 Busca finalizada');
        }
      }
    },
    [limiteColunas, toast],
  );

  const fetchProdutosUnico = useCallback(
    async ({
      page,
      perPage,
      search,
    }: {
      page: number;
      perPage: number;
      search: string;
    }) => {
      const ultima = ultimaChamadaUnico.current;

      if (
        ultima.page === page &&
        ultima.perPage === perPage &&
        ultima.search === search
      ) {
        console.log('🔄 Busca única duplicada evitada');
        return;
      }

      if (isLoadingRef.current) {
        console.log('⏳ Busca já em andamento');
        return;
      }

      console.log('🔍 Busca rápida:', search);

      ultimaChamadaUnico.current = { page, perPage, search };
      isLoadingRef.current = true;
      setLoading(true);

      try {
        const data = await getProdutos({
          page,
          perPage,
          search,
          status: statusFiltroRef.current,
        });

        if (!isMountedRef.current) return;

        console.log(`✅ ${data.data?.length || 0} produtos encontrados`);
        setProdutos(data);

        // Atualiza colunas se necessário
        if (data.data?.length > 0) {
          const colunasDinamicas = Object.keys(data.data[0]).filter(
            (coluna) => !['selecionar', 'ações'].includes(coluna.toLowerCase()),
          );
          // Ordena colunas: prioritárias primeiro, depois as restantes
          const ordenadas = [
            ...colunasPrioritarias.filter(c => colunasDinamicas.includes(c)),
            ...colunasDinamicas.filter(c => !colunasPrioritarias.includes(c)),
          ];

          setColunasDbProd(colunasDinamicas);

          // Passa TODAS as colunas — visibilidade gerenciada pelo DataTable
          const novosHeaders = ['selecionar', 'ações', ...ordenadas];
          setHeaders(novosHeaders);
        }
      } catch (error) {
        console.error('❌ Erro na busca única:', error);
        if (!isMountedRef.current) return;

        toast({
          title: 'Erro na pesquisa',
          description: 'Falha ao buscar dados.',
          variant: 'destructive',
        });
      } finally {
        isLoadingRef.current = false;
        if (isMountedRef.current) {
          setLoading(false);
          console.log('🏁 Busca rápida finalizada');
        }
      }
    },
    [limiteColunas, toast],
  );

  const debouncedSearchUnico = useDebouncedCallback((value: string) => {
    setPage(1);
    // Busca global e filtro rápido se SOMAM (o buscaComFiltro aplica
    // productSearch AND filtros). Antes esta função zerava os filtros de
    // coluna, então digitar na busca descartava o que havia no filtro rápido.
    if (filtros.length > 0) {
      fetchProdutos({ page: 1, perPage, search: value, filtros });
      return;
    }
    if (value.length < 3) {
      setProdutos({ data: [], meta: { total: 0, lastPage: 1, currentPage: 1, perPage } } as any);
      return;
    }
    fetchProdutosUnico({ page: 1, perPage, search: value });
  }, 500);

  // ========================================
  // FUNÇÕES DE DROPDOWN
  // ========================================

  const toggleDropdown = (id: string, buttonElement: HTMLButtonElement) => {
    const wasOpen = dropdownStates[id];
    closeAllDropdowns();

    if (!wasOpen) {
      const rect = buttonElement.getBoundingClientRect();
      const dropdownWidth = 180;
      const estimatedDropdownHeight = 350; // Altura estimada do dropdown

      // Calcula posição horizontal
      let leftPosition = rect.right + window.scrollX + 5;
      if (window.innerWidth - rect.right < dropdownWidth) {
        leftPosition = rect.left + window.scrollX - dropdownWidth;
      }

      // Calcula posição vertical - abre para cima se não houver espaço abaixo
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      let topPosition;

      if (spaceBelow < estimatedDropdownHeight && spaceAbove > spaceBelow) {
        // Abre para cima - posiciona para que o bottom do dropdown fique próximo ao topo do botão
        topPosition = rect.bottom + window.scrollY - estimatedDropdownHeight + 10;
      } else {
        // Abre para baixo (padrão)
        topPosition = rect.top + window.scrollY;
      }

      setDropdownStates({ [id]: true });
      setIconRotations({ [id]: true });
      setDropdownPositions({ [id]: { top: topPosition, left: leftPosition } });
    }
  };

  const closeAllDropdowns = useCallback(() => {
    setDropdownStates({});
    setIconRotations({});
    setDropdownPositions({});
  }, []);

  // ========================================
  // HANDLERS
  // ========================================

  const handleColunaSubstituida = useCallback(
    (colA: string, colB: string, tipo: 'swap' | 'replace' = 'replace') => {
      setHeaders((prev) => {
        const novaOrdem = [...prev];
        const indexA = novaOrdem.indexOf(colA);
        const indexB = novaOrdem.indexOf(colB);

        if (tipo === 'swap' && indexA !== -1 && indexB !== -1) {
          [novaOrdem[indexA], novaOrdem[indexB]] = [
            novaOrdem[indexB],
            novaOrdem[indexA],
          ];
        } else if (tipo === 'replace' && indexA !== -1) {
          const filteredHeaders = novaOrdem.filter((h) => h !== colB);
          const actualIndexA = filteredHeaders.indexOf(colA);
          if (actualIndexA !== -1) {
            filteredHeaders[actualIndexA] = colB;
          }
          return filteredHeaders;
        }

        return novaOrdem;
      });
    },
    [],
  );

  const recarregarLista = useCallback(() => {
    // forcar: mantém o filtro/página atuais e refaz a busca mesmo sendo os
    // mesmos parâmetros (senão o anti-duplicidade cancela e nada atualiza).
    fetchProdutos({ page, perPage, search, filtros, forcar: true });
  }, [page, perPage, search, filtros, fetchProdutos]);

  // Após salvar (novo/edição), filtra a listagem pela referência salva para o
  // usuário ver o produto recém-cadastrado/alterado (a lista vem vazia).
  const handleSalvoComSucesso = useCallback(
    (busca?: string) => {
      const termo = (busca || '').trim();
      if (termo) {
        setFiltros([]);
        setSearch(termo);
        setPage(1);
        fetchProdutosUnico({ page: 1, perPage, search: termo });
      } else {
        recarregarLista();
      }
    },
    [perPage, fetchProdutosUnico, recarregarLista],
  );

  // Colunas a exportar: as VISÍVEIS da grade (mesma ordem/rótulos). Fallback
  // para os headers se o DataTable ainda não emitiu.
  const colunasParaExport = useCallback((): { key: string; label: string }[] => {
    if (colunasExportacao.length > 0) return colunasExportacao;
    return headers
      .filter((h) => !['selecionar', 'ações', 'acoes'].includes(h.toLowerCase()))
      .map((h) => ({ key: h, label: obterNomeAmigavel(h) }));
  }, [colunasExportacao, headers]);

  // Classifica a coluna para formatar como na tela (preço 2 casas, qtd inteiro).
  const tipoColuna = (key: string): 'moeda' | 'inteiro' | 'texto' => {
    const k = key.toLowerCase();
    if (/^pr[a-z]/.test(k) || k.includes('preco') || k.includes('custo') || k === 'concor' || k.startsWith('impf') || k.startsWith('txdolar')) return 'moeda';
    if (k.startsWith('qt') || k.includes('estoque') || k.startsWith('multiplo')) return 'inteiro';
    return 'texto';
  };

  // Reordena as linhas buscadas para seguir EXATAMENTE a ordem exibida na grade
  // (ordenação por coluna aplicada depois do filtro, reportada pelo DataTable via
  // `onOrderedRowsChange`). Códigos fora dessa ordem (ex.: páginas não exibidas)
  // ficam ao final, preservando a ordem do servidor. `sort` é estável no JS atual.
  const ordenarComoGrade = (linhas: any[]): any[] => {
    const ordem = ordemNavCodprodsRef.current;
    if (!ordem || ordem.length === 0) return linhas;
    const pos = new Map<string, number>();
    ordem.forEach((c, i) => pos.set(String(c), i));
    const FIM = Number.MAX_SAFE_INTEGER;
    return [...linhas].sort((a, b) => {
      const ia = pos.has(String(a?.codprod)) ? (pos.get(String(a?.codprod)) as number) : FIM;
      const ib = pos.has(String(b?.codprod)) ? (pos.get(String(b?.codprod)) as number) : FIM;
      return ia - ib;
    });
  };

  // Busca TODAS as linhas do filtro atual (busca + filtros por coluna + status),
  // não só a página visível — reaproveita os mesmos endpoints/params da grade.
  const buscarLinhasParaExport = useCallback(async (): Promise<any[]> => {
    const total = (produtos.meta as any)?.total || produtos.data?.length || 0;
    if (total === 0) return [];
    const perPageAll = Math.max(total, 1);
    if (filtros && filtros.length > 0) {
      const resp = await fetch('/api/produtos/buscaComFiltro', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ page: 1, perPage: perPageAll, productSearch: search, filtros, status: statusFiltroRef.current }),
      });
      if (!resp.ok) throw new Error('Erro na busca com filtros');
      const d = await resp.json();
      return ordenarComoGrade(d.data || []);
    }
    const d = await getProdutos({ page: 1, perPage: perPageAll, search, filtros, status: statusFiltroRef.current });
    return ordenarComoGrade(d.data || []);
  }, [produtos.meta, produtos.data, filtros, search]);

  // Exportar para Excel (exceljs) — colunas visíveis, rótulos amigáveis, todas
  // as linhas do filtro, preço/estoque como número formatado.
  const handleExportarExcel = useCallback(async () => {
    const cols = colunasParaExport();
    if (cols.length === 0) {
      toast({ description: 'Nenhuma coluna visível para exportar', variant: 'destructive' });
      return;
    }
    try {
      const linhas = await buscarLinhasParaExport();
      if (linhas.length === 0) {
        toast({ description: 'Nenhum produto para exportar', variant: 'destructive' });
        return;
      }
      const ExcelJS = await import('exceljs');
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Produtos');

      ws.columns = [
        // 1ª coluna: sequência (1, 2, 3, ...) para facilitar a contagem
        { header: 'Nº', key: '__seq', width: 6, style: { numFmt: '#,##0' } },
        ...cols.map((c) => {
          const t = tipoColuna(c.key);
          return {
            header: c.label,
            key: c.key,
            width: 20,
            style: t === 'moeda' ? { numFmt: '"R$" #,##0.00' } : t === 'inteiro' ? { numFmt: '#,##0' } : {},
          };
        }),
      ];

      ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4472C4' } };

      linhas.forEach((prod: any, idx: number) => {
        const row: Record<string, any> = { __seq: idx + 1 };
        cols.forEach((c) => {
          const t = tipoColuna(c.key);
          const raw = prod[c.key];
          if ((t === 'moeda' || t === 'inteiro') && raw !== null && raw !== undefined && raw !== '' && !isNaN(Number(raw))) {
            row[c.key] = Number(raw);
          } else {
            row[c.key] = raw ?? '';
          }
        });
        ws.addRow(row);
      });

      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'produtos.xlsx';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);

      toast({ description: `Exportados ${linhas.length} produto(s) para Excel!` });
    } catch (error) {
      console.error('Erro ao exportar Excel:', error);
      toast({ description: 'Erro ao exportar para Excel', variant: 'destructive' });
    }
  }, [colunasParaExport, buscarLinhasParaExport, toast]);

  // Exportar para PDF (jspdf + autotable) — paisagem, auto-ajuste com quebra;
  // fonte diminui conforme o nº de colunas para caber na largura.
  const handleExportarPDF = useCallback(async () => {
    const cols = colunasParaExport();
    if (cols.length === 0) {
      toast({ description: 'Nenhuma coluna visível para exportar', variant: 'destructive' });
      return;
    }
    try {
      const linhas = await buscarLinhasParaExport();
      if (linhas.length === 0) {
        toast({ description: 'Nenhum produto para exportar', variant: 'destructive' });
        return;
      }
      const { jsPDF } = await import('jspdf');
      const autoTable = (await import('jspdf-autotable')).default;
      const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });

      const fmt = (key: string, raw: any) => {
        const t = tipoColuna(key);
        if (raw === null || raw === undefined || raw === '') return '';
        if ((t === 'moeda' || t === 'inteiro') && !isNaN(Number(raw))) {
          return t === 'moeda'
            ? 'R$ ' + Number(raw).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
            : String(Math.trunc(Number(raw)));
        }
        return String(raw);
      };

      // Fonte proporcional ao nº de colunas (auto-ajuste com quebra).
      const fs = cols.length > 22 ? 5 : cols.length > 14 ? 6 : 7;

      autoTable(doc, {
        head: [['Nº', ...cols.map((c) => c.label)]],
        body: linhas.map((prod: any, idx: number) => [String(idx + 1), ...cols.map((c) => fmt(c.key, prod[c.key]))]),
        startY: 40,
        margin: { top: 40, left: 16, right: 16, bottom: 20 },
        styles: { fontSize: fs, cellPadding: 2, overflow: 'linebreak', valign: 'middle' },
        headStyles: { fillColor: [68, 114, 196], textColor: 255, fontStyle: 'bold', fontSize: fs },
        tableWidth: 'auto',
        didParseCell: (data: any) => {
          if (data.section === 'body') {
            // Coluna 0 = sequência (numérica, alinha à direita)
            if (data.column.index === 0) {
              data.cell.styles.halign = 'right';
              return;
            }
            const t = tipoColuna(cols[data.column.index - 1]?.key || '');
            if (t !== 'texto') data.cell.styles.halign = 'right';
          }
        },
        didDrawPage: (data: any) => {
          doc.setFontSize(10);
          doc.text('Produtos', data.settings.margin.left, 26);
        },
      });

      doc.save('produtos.pdf');
      toast({ description: `Exportados ${linhas.length} produto(s) para PDF!` });
    } catch (error) {
      console.error('Erro ao exportar PDF:', error);
      toast({ description: 'Erro ao exportar para PDF', variant: 'destructive' });
    }
  }, [colunasParaExport, buscarLinhasParaExport, toast]);

  /**
   * ZOOM - Inspeção detalhada do produto
   */
  const handleZoom = (produto: any) => {
    console.log('🔍 ZOOM - Produto recebido:', produto);
    console.log('🔍 ZOOM - Campos do produto:', Object.keys(produto));
    console.log('🔍 ZOOM - Marca:', produto.codmarca);
    console.log('🔍 ZOOM - Referência:', produto.ref);
    setProdutoToZoom(produto);
    setIsZoomOpen(true);
    closeAllDropdowns();
  };

  /**
   * Copiar produto
   */
  const handleCopiar = (produto: any) => {
    setProdutoToCopiar(produto);
    setIsCopiarOpen(true);
    closeAllDropdowns();
  };

  /**
   * Consulta de Demanda
   */
  const handleDemanda = (produto: any) => {
    setProdutoToDemanda(produto);
    setIsDemandaOpen(true);
    closeAllDropdowns();
  };

  const abrirConsulta = (tipo: TipoConsultaProduto, produto: any) => {
    setProdutoConsulta(produto ?? null);
    setConsultaTipo(tipo);
    closeAllDropdowns();
  };

  /**
   * Extrato de Item
   */
  const handleExtrato = (produto: any) => {
    setProdutoToExtrato(produto);
    setIsExtratoOpen(true);
    closeAllDropdowns();
  };

  /**
   * Produtos Equivalentes
   */
  const handleEquivalentes = (produto: any) => {
    setProdutoToEquivalentes(produto);
    setIsEquivalentesOpen(true);
    closeAllDropdowns();
  };

  /**
   * Produtos Relacionados
   */
  const handleRelacionados = (produto: any) => {
    setProdutoToRelacionados(produto);
    setIsRelacionadosOpen(true);
    closeAllDropdowns();
  };

  /**
   * Análise de Margem de Preço (Delphi Ctrl+M).
   * - Individual (Ctrl+M / ação da linha): só o produto da linha.
   * - Opções: os produtos selecionados; sem seleção, o filtro atual (como antes).
   */
  const abrirAnaliseMargem = (codprods?: string[]) => {
    setCodprodsMargem(codprods && codprods.length > 0 ? codprods : undefined);
    setIsAnaliseMargemOpen(true);
    closeAllDropdowns();
  };

  /**
   * Transferência de Armazém (individual)
   */
  const handleTransferencia = (produto: any) => {
    setProdutoToTransferencia(produto);
    setIsTransferenciaOpen(true);
    closeAllDropdowns();
  };

  /**
   * Transferência de Armazém em Massa
   */
  const handleTransferenciaMassa = () => {
    if (selectedProducts.size === 0) {
      toast({
        title: 'Nenhum produto selecionado',
        description: 'Selecione pelo menos um produto.',
        variant: 'destructive',
      });
      return;
    }
    setIsTransferenciaMassaOpen(true);
  };

  /**
   * Força um refetch mesmo com os mesmos parâmetros (o fetch tem um cache de
   * duplicidade que, sem isso, ignoraria o recarregamento após alteração em
   * massa / transferência — a listagem ficava com os dados antigos).
   */
  const forcarRefresh = useCallback(() => {
    ultimaChamada.current = {
      page: 0,
      perPage: 0,
      search: '',
      limiteColunas: 0,
      filtros: [],
    };
    ultimaChamadaUnico.current = { page: 0, perPage: 0, search: '' };
    const termo = (search || '').trim();
    if (filtros.length > 0) {
      fetchProdutos({ page, perPage, search, filtros });
    } else if (termo.length >= 3) {
      fetchProdutosUnico({ page, perPage, search: termo });
    } else {
      fetchProdutos({ page, perPage, search, filtros });
    }
  }, [page, perPage, search, filtros, fetchProdutos, fetchProdutosUnico]);

  /**
   * Sucesso em transferência
   */
  const handleTransferenciaSuccess = () => {
    forcarRefresh();
  };

  /**
   * Desativa / Ativa produtos. Produto não é excluído, é desativado (inf='D');
   * ativar volta inf='-' (ver memória produto-status-ativo-inativo).
   */
  const alterarStatusProdutos = async (
    codprods: string[],
    acao: 'desativar' | 'ativar',
  ) => {
    try {
      const response = await fetch('/api/produtos/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codprods, acao }),
      });
      const resultado = await response.json();
      if (!response.ok) throw new Error(resultado.error || 'Falha na operação');

      const verbo = acao === 'desativar' ? 'desativado' : 'ativado';
      toast({
        description:
          codprods.length === 1
            ? `Produto ${verbo} com sucesso.`
            : `${resultado.afetados} produto(s) ${verbo}(s) com sucesso.`,
      });
      setSelectedProducts(new Set());
      setSelectAll(false);
      recarregarLista();
    } catch (error: any) {
      toast({
        title: `Erro ao ${acao} produto`,
        description: error.message || 'Tente novamente mais tarde.',
        variant: 'destructive',
      });
    }
  };

  // Ação de linha — Desativar (produto ativo) com confirmação estilizada
  const handleDesativar = (produto: any) => {
    closeAllDropdowns();
    pedirConfirmacao(() => alterarStatusProdutos([produto.codprod], 'desativar'), {
      title: 'Desativar produto',
      message: `Deseja desativar o produto ${produto.codprod} - ${produto.descr}?\nEle deixa de aparecer nos ativos, mas pode ser ativado depois.`,
      type: 'warning',
      confirmText: 'Sim, desativar',
      cancelText: 'Não',
    });
  };

  // Ação de linha — Ativar (produto inativo)
  const handleAtivar = (produto: any) => {
    closeAllDropdowns();
    pedirConfirmacao(() => alterarStatusProdutos([produto.codprod], 'ativar'), {
      title: 'Ativar produto',
      message: `Deseja ativar o produto ${produto.codprod} - ${produto.descr}?`,
      type: 'info',
      confirmText: 'Sim, ativar',
      cancelText: 'Não',
    });
  };

  // Troca a visão (Ativos/Inativos/Todos) e recarrega mantendo busca/filtro.
  const mudarStatusFiltro = (novo: 'ativo' | 'inativo' | 'todos') => {
    if (novo === statusFiltro) return;
    statusFiltroRef.current = novo; // imediato: forcarRefresh lê o ref
    setStatusFiltro(novo);
    setPage(1);
    forcarRefresh();
  };

  // Desativar / Ativar em massa (produtos selecionados)
  const handleStatusMassa = (acao: 'desativar' | 'ativar') => {
    if (selectedProducts.size === 0) {
      toast({
        title: 'Nenhum produto selecionado',
        description: 'Selecione pelo menos um produto.',
        variant: 'destructive',
      });
      return;
    }
    const codprods = Array.from(selectedProducts);
    const verbo = acao === 'desativar' ? 'desativar' : 'ativar';
    pedirConfirmacao(() => alterarStatusProdutos(codprods, acao), {
      title: `${verbo[0].toUpperCase()}${verbo.slice(1)} em massa`,
      message: `Deseja ${verbo} ${codprods.length} produto(s) selecionado(s)?`,
      type: acao === 'desativar' ? 'warning' : 'info',
      confirmText: `Sim, ${verbo}`,
      cancelText: 'Não',
    });
  };

  /**
   * Sucesso ao copiar produto
   */
  const handleCopiarSuccess = (produtoCopiado: any) => {
    toast({
      title: 'Produto copiado com sucesso!',
      description: `Código: ${produtoCopiado.codprod}`,
    });
    recarregarLista();
  };

  /**
   * Alteração em massa
   */
  const handleAlteracaoMassa = () => {
    if (selectedProducts.size === 0) {
      toast({
        title: 'Nenhum produto selecionado',
        description: 'Selecione pelo menos um produto.',
        variant: 'destructive',
      });
      return;
    }
    setIsAlteracaoMassaOpen(true);
  };

  /**
   * Sucesso em alteração em massa
   */
  const handleAlteracaoMassaSuccess = () => {
    setSelectedProducts(new Set());
    setSelectAll(false);
    forcarRefresh();
  };

  /**
   * Alterar Campos Lista (grade tipo Excel, edição linha a linha)
   */
  const handleCamposLista = () => {
    if (selectedProducts.size === 0) {
      toast({
        title: 'Nenhum produto selecionado',
        description: 'Selecione pelo menos um produto.',
        variant: 'destructive',
      });
      return;
    }
    setIsCamposListaOpen(true);
  };

  const handleCamposListaSuccess = () => {
    setSelectedProducts(new Set());
    setSelectAll(false);
    forcarRefresh();
  };

  /**
   * Substituir produto (por outro de mesma marca)
   */
  const handleSubstituir = (produto: any) => {
    setProdutoToSubstituir(produto);
    setIsSubstituirOpen(true);
  };

  /**
   * Alterna seleção de um produto
   */
  const toggleSelectProduct = (codprod: string) => {
    const newSelected = new Set(selectedProducts);
    if (newSelected.has(codprod)) {
      newSelected.delete(codprod);
    } else {
      newSelected.add(codprod);
    }
    setSelectedProducts(newSelected);
    setSelectAll(false);
  };

  /**
   * Seleciona/Desmarca todos da página atual
   */
  const toggleSelectAll = () => {
    if (selectAll) {
      setSelectedProducts(new Set());
      setSelectAll(false);
    } else {
      const allIds = new Set(produtos.data?.map((p) => p.codprod) || []);
      setSelectedProducts(allIds);
      setSelectAll(true);
    }
  };

  /**
   * Seleciona TODOS os produtos do filtro atual (todas as páginas), buscando
   * os códigos na API — não apenas os da página exibida.
   */
  const handleSelecionarTudoFiltro = async () => {
    try {
      const r = await fetch(
        `/api/produtos/ids?search=${encodeURIComponent(search)}&status=${statusFiltroRef.current}`,
      );
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Falha');
      const ids = new Set<string>(d.ids || []);
      setSelectedProducts(ids);
      setSelectAll(true);
      toast({
        title: 'Seleção',
        description: d.limitado
          ? `Selecionados ${ids.size} de ${d.total}. Atingiu o limite de ${d.limite}; refine o filtro para incluir todos.`
          : `${ids.size} produto(s) selecionado(s) (todo o filtro).`,
      });
    } catch {
      toast({
        title: 'Erro',
        description: 'Falha ao selecionar tudo do filtro.',
        variant: 'destructive',
      });
    }
  };

  /**
   * Abre o modal de edição no produto informado, habilitando o navegador de
   * registros. A lista de navegação (`ordemNavCodprods`) reflete exatamente a
   * ordem exibida na grade (filtro + ordenação de coluna), reportada pelo
   * DataTable via `onOrderedRowsChange`.
   */
  const abrirEdicaoComNav = (codprod: string) => {
    setIdProduto(codprod);
    setEditarOpen(true);
  };

  // ===== Navegação por teclado (estilo Delphi) =====
  const algumModalProdutoAberto =
    cadastrarOpen ||
    editarOpen ||
    isZoomOpen ||
    isCopiarOpen ||
    isAlteracaoMassaOpen ||
    isCamposListaOpen ||
    isSubstituirOpen ||
    isAtualizarCustoOpen ||
    isAnaliseMargemOpen ||
    isDemandaOpen ||
    isExtratoOpen ||
    consultaTipo !== null ||
    produtoEstoque !== null ||
    isEquivalentesOpen ||
    isRelacionadosOpen;

  // ===== Atalhos do Delphi =====
  // Ctrl+N e Ctrl+T são reservados pelo navegador (nova janela/aba): não chegam
  // à página. Para eles há alternativas Alt+N e Alt+T.
  const [limparFiltrosToken, setLimparFiltrosToken] = useState(0);
  const focarCampo = (seletor: string) => {
    const el = document.querySelector<HTMLInputElement>(seletor);
    if (el) {
      el.focus();
      el.select?.();
    }
  };
  // Ações que trabalham sobre a seleção: sem nenhum marcado, usa a linha atual.
  const abrirComSelecao = (row: any, abrir: () => void) => {
    if (selectedProducts.size === 0) {
      if (!row?.codprod) return;
      setSelectedProducts(new Set([String(row.codprod)]));
    }
    abrir();
  };
  const atalhosProdutos: AtalhoTabela<any>[] = [
    // Localiza Referência
    { key: 'l', ctrl: true, precisaLinha: false, handler: () => focarCampo('input[placeholder="Digite pelo menos 3 caracteres para buscar..."]') },
    // Filtro / Desfazer filtro
    { key: 'f', ctrl: true, precisaLinha: false, handler: () => focarCampo('input[placeholder^="Filtrar "]') },
    { key: 'e', ctrl: true, precisaLinha: false, handler: () => setLimparFiltrosToken((t) => t + 1) },
    { key: 'z', ctrl: true, handler: (row) => row && handleZoom(row) },
    { key: 'd', ctrl: true, handler: (row) => row && handleDemanda(row) },
    { key: 'b', ctrl: true, handler: (row) => row && abrirConsulta('pedidos-fabrica', row) },
    { key: 's', ctrl: true, handler: (row) => row && abrirConsulta('saidas-cliente', row) },
    { key: 'r', ctrl: true, handler: (row) => row && abrirConsulta('reservas', row) },
    // Entradas do Produto: Ctrl+N (Delphi) — o navegador não deixa; Alt+N funciona
    { key: 'n', ctrl: true, handler: (row) => row && abrirConsulta('entradas', row) },
    { key: 'n', alt: true, handler: (row) => row && abrirConsulta('entradas', row) },
    // Promoção e Informativos ficam em outras telas do web
    { key: 'p', ctrl: true, precisaLinha: false, handler: () => router.push('/vendas/promocoes') },
    { key: 'i', ctrl: true, precisaLinha: false, handler: () => router.push('/admin/cadastros/informativos') },
    ...(userPermissions.editar
      ? ([
          { key: 'm', ctrl: true, handler: (row) => { if (row?.codprod) abrirAnaliseMargem([String(row.codprod)]); } },
          // Alterar Campo: Ctrl+T (Delphi) — o navegador não deixa; Alt+T funciona
          { key: 't', ctrl: true, handler: (row) => abrirComSelecao(row, () => setIsAlteracaoMassaOpen(true)) },
          { key: 't', alt: true, handler: (row) => abrirComSelecao(row, () => setIsAlteracaoMassaOpen(true)) },
          { key: 't', ctrl: true, alt: true, handler: (row) => abrirComSelecao(row, () => setIsCamposListaOpen(true)) },
          { key: 'c', ctrl: true, alt: true, precisaLinha: false, handler: () => setIsAtualizarCustoOpen(true) },
          { key: 'r', ctrl: true, alt: true, handler: (row) => row && handleSubstituir(row) },
        ] as AtalhoTabela<any>[])
      : []),
  ];

  // As setas seguem a ordem EXIBIDA na grade (que pode estar ordenada por coluna),
  // não a ordem em que a API devolveu — senão a seleção "pula" linhas.
  const produtosNaOrdem = useMemo(() => {
    const lista = produtos.data || [];
    if (ordemNavCodprods.length === 0) return lista;
    const porCod = new Map(lista.map((p: any) => [String(p.codprod), p]));
    const ordenados = ordemNavCodprods.map((c) => porCod.get(String(c))).filter(Boolean);
    // Ordem defasada (lista acabou de mudar): usa a da API até a grade reportar.
    return ordenados.length === ordemNavCodprods.length ? ordenados : lista;
  }, [produtos.data, ordemNavCodprods]);

  const { linhaSelecionada, setLinhaSelecionada } =
    useNavegacaoTecladoTabela<any>({
      data: produtosNaOrdem,
      ativo: !algumModalProdutoAberto,
      onEnter: (row) => {
        if (row?.codprod) abrirEdicaoComNav(row.codprod);
      },
      // Mesmos atalhos do menu do botão direito do Delphi (UNIPRODUTO).
      atalhos: atalhosProdutos,
    });

  const codprodSelecionado =
    linhaSelecionada >= 0 ? produtosNaOrdem[linhaSelecionada]?.codprod : undefined;

  // ========================================
  // EFFECTS
  // ========================================

  // Carregamento inicial - EXECUTA UMA ÚNICA VEZ
  // Montagem do componente — NÃO carrega dados automaticamente (igual clientes)
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Recarrega quando limiteColunas mudar (EXCETO na primeira montagem)
  const isFirstMount = useRef(true);
  useEffect(() => {
    if (isFirstMount.current) {
      isFirstMount.current = false;
      return;
    }

    console.log(`🔄 Limite de colunas alterado: ${limiteColunas}`);
    fetchProdutos({ page, perPage, search, filtros });
  }, [limiteColunas, page, perPage, search, filtros, fetchProdutos]);

  // Salva headers no localStorage
  useEffect(() => {
    if (headers.length > 0) {
      localStorage.setItem(
        'headersSelecionadosProdutos',
        JSON.stringify(headers),
      );
    }
  }, [headers]);

  // Lógica de permissões
  useEffect(() => {
    if (!user?.permissoes || !Array.isArray(user.permissoes)) {
      setUserPermissions({
        cadastrar: false,
        editar: false,
        remover: false,
        consultar: true,
      });
      toast({
        variant: 'destructive',
        title: 'Erro de Permissão',
        description: 'Você não tem permissão para acessar esta página.',
      });
      return;
    }

    const telaHref = sessionStorage.getItem('telaAtualMelo');
    let parsedTelaHref: string | undefined;

    if (telaHref) {
      try {
        parsedTelaHref = JSON.parse(telaHref);
      } catch (e) {
        console.warn('telaHref não é JSON válido', e);
        parsedTelaHref = telaHref;
      }
    }

    const telaPerfil = user.permissoes.find(
      (permissao) => permissao.tb_telas?.PATH_TELA === parsedTelaHref,
    );

    if (telaPerfil) {
      setUserPermissions({
        cadastrar: telaPerfil.cadastrar || false,
        editar: telaPerfil.editar || false,
        remover: telaPerfil.remover || false,
        consultar: telaPerfil.consultar || true,
      });
    } else {
      setUserPermissions({
        cadastrar: false,
        editar: false,
        remover: false,
        consultar: true,
      });
      toast({
        variant: 'destructive',
        title: 'Erro de Permissão',
        description: 'Você não tem permissão para acessar esta página.',
      });
    }
  }, [user, toast]);

  // Fecha dropdowns ao clicar fora
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      let shouldClose = false;

      for (const id in dropdownStates) {
        if (dropdownStates[id]) {
          const dropdownNode = dropdownRefs.current[id];
          const actionButtonNode = actionButtonRefs.current[id];

          if (
            dropdownNode &&
            !dropdownNode.contains(event.target as Node) &&
            actionButtonNode &&
            !actionButtonNode.contains(event.target as Node)
          ) {
            shouldClose = true;
            break;
          }
        }
      }

      if (shouldClose) closeAllDropdowns();
    };

    document.addEventListener('mouseup', handleClickOutside);
    return () => document.removeEventListener('mouseup', handleClickOutside);
  }, [dropdownStates, closeAllDropdowns]);

  // ========================================
  // RENDER
  // ========================================

  const rows = produtos.data?.map((produto) => {
    const linha: Record<string, any> = {};
    const id = produto.codprod;

    headers?.forEach((coluna) => {
      const colunaLower = coluna.toLowerCase();

      // Coluna de seleção (checkbox)
      if (colunaLower === 'selecionar') {
        linha[coluna] = (
          <div className="flex items-center justify-center">
            <Checkbox
              checked={selectedProducts.has(id)}
              onCheckedChange={() => toggleSelectProduct(id)}
              aria-label={`Selecionar produto ${produto.descr || id}`}
            />
          </div>
        );
      }
      // Coluna de ações (dropdown customizado)
      else if (colunaLower === 'ações') {
        linha[coluna] = (
          <div className="relative flex items-center justify-center">
            <button
              ref={(el) => {
                if (el) actionButtonRefs.current[produto.codprod] = el;
              }}
              className={`p-1 rounded hover:bg-gray-100 dark:hover:bg-slate-700 transition-all duration-200 ${
                iconRotations[produto.codprod] ? 'rotate-180' : ''
              }`}
              onClick={(e) => {
                e.stopPropagation();
                toggleDropdown(produto.codprod, e.currentTarget);
              }}
              aria-label="Ações do produto"
            >
              <CircleChevronDown size={18} />
            </button>

            {dropdownStates[produto.codprod] &&
              dropdownPositions[produto.codprod] &&
              createPortal(
                <div
                  ref={(el) => {
                    if (el) dropdownRefs.current[produto.codprod] = el; ajustarMenuNaTela(el);
                  }}
                  className="text-slate-800 bg-white dark:text-gray-100 dark:bg-slate-800 rounded-md shadow-lg py-1 ring-1 ring-black ring-opacity-5 focus:outline-none"
                  style={{
                    position: 'absolute',
                    top: dropdownPositions[produto.codprod]?.top,
                    left: dropdownPositions[produto.codprod]?.left,
                    minWidth: '180px',
                    zIndex: 999,
                  }}
                >
                  <div className="py-1" role="menu">
                    {/* ZOOM (Inspeção) */}
                    <button
                      onClick={() => handleZoom(produto)}
                      className="flex items-center px-4 py-2 text-sm text-gray-700 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-slate-700 w-full text-left"
                      title="Inspeção detalhada do produto"
                    >
                      <Eye
                        className="mr-2 text-gray-400 dark:text-gray-500"
                        size={16}
                      />
                      ZOOM (Ctrl+Z)
                    </button>

                    {/* Editar */}
                    {userPermissions.editar && (
                      <button
                        onClick={() => {
                          if (!produto.codprod) {
                            console.error('Produto sem código válido:', produto);
                            toast({
                              description: 'Erro: Produto sem código válido.',
                              variant: 'destructive',
                            });
                            return;
                          }
                          setSelectedRow(produto);
                          abrirEdicaoComNav(produto.codprod);
                          closeAllDropdowns();
                        }}
                        className="flex items-center px-4 py-2 text-sm text-gray-700 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-slate-700 w-full text-left"
                      >
                        <GoPencil
                          className="mr-2 text-gray-400 dark:text-gray-500"
                          size={16}
                        />
                        Editar
                      </button>
                    )}

                    {/* Análise de Margem / preço (Delphi Ctrl+M) */}
                    {userPermissions.editar && (
                      <button
                        onClick={() => abrirAnaliseMargem([String(produto.codprod)])}
                        className="flex items-center px-4 py-2 text-sm text-gray-700 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-slate-700 w-full text-left"
                        title="Política de preço do produto (Ctrl+M)"
                      >
                        <Percent className="mr-2 text-[#347AB6]" size={16} />
                        Margem de Preço (Ctrl+M)
                      </button>
                    )}

                    {/* Demanda */}
                    <button
                      onClick={() => handleDemanda(produto)}
                      className="flex items-center px-4 py-2 text-sm text-gray-700 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-slate-700 w-full text-left"
                      title="Consultar demanda do produto"
                    >
                      <TrendingUp
                        className="mr-2 text-gray-400 dark:text-gray-500"
                        size={16}
                      />
                      Demanda (Ctrl+D)
                    </button>

                    {/* Extrato de Item */}
                    <button
                      onClick={() => handleExtrato(produto)}
                      className="flex items-center px-4 py-2 text-sm text-gray-700 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-slate-700 w-full text-left"
                      title="Consultar extrato de movimentações"
                    >
                      <FileText
                        className="mr-2 text-gray-400 dark:text-gray-500"
                        size={16}
                      />
                      Extrato de Item
                    </button>

                    {/* Estoque por Armazém (antes ficava no expandir da linha) */}
                    <button
                      onClick={() => {
                        setProdutoEstoque(produto);
                        closeAllDropdowns();
                      }}
                      className="flex items-center px-4 py-2 text-sm text-gray-700 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-slate-700 w-full text-left"
                      title="Estoque do produto em cada armazém"
                    >
                      <Warehouse className="mr-2 text-gray-400 dark:text-gray-500" size={16} />
                      Estoque por Armazém
                    </button>

                    {/* Consultas do menu do Delphi */}
                    <button
                      onClick={() => abrirConsulta('pedidos-fabrica', produto)}
                      className="flex items-center px-4 py-2 text-sm text-gray-700 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-slate-700 w-full text-left"
                      title="Ordens de compra em aberto para o produto"
                    >
                      <Factory className="mr-2 text-gray-400 dark:text-gray-500" size={16} />
                      Pedidos na Fábrica (Ctrl+B)
                    </button>
                    <button
                      onClick={() => abrirConsulta('entradas', produto)}
                      className="flex items-center px-4 py-2 text-sm text-gray-700 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-slate-700 w-full text-left"
                      title="Entradas do produto no período (Ctrl+N no Delphi)"
                    >
                      <PackageOpen className="mr-2 text-gray-400 dark:text-gray-500" size={16} />
                      Entradas do Produto (Alt+N)
                    </button>
                    <button
                      onClick={() => abrirConsulta('saidas-cliente', produto)}
                      className="flex items-center px-4 py-2 text-sm text-gray-700 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-slate-700 w-full text-left"
                      title="Vendas/notas do produto para um cliente"
                    >
                      <UserRound className="mr-2 text-gray-400 dark:text-gray-500" size={16} />
                      Saída para Cliente (Ctrl+S)
                    </button>
                    <button
                      onClick={() => abrirConsulta('reservas', produto)}
                      className="flex items-center px-4 py-2 text-sm text-gray-700 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-slate-700 w-full text-left"
                      title="Quantidade reservada por armazém"
                    >
                      <Lock className="mr-2 text-gray-400 dark:text-gray-500" size={16} />
                      Reservas (Ctrl+R)
                    </button>
                    <button
                      onClick={() => abrirConsulta('pendencias-produto', produto)}
                      className="flex items-center px-4 py-2 text-sm text-gray-700 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-slate-700 w-full text-left"
                      title="Clientes com pendência deste produto"
                    >
                      <Clock className="mr-2 text-gray-400 dark:text-gray-500" size={16} />
                      Pendências do Produto
                    </button>
                    <button
                      onClick={() => abrirConsulta('pendencias-cliente', produto)}
                      className="flex items-center px-4 py-2 text-sm text-gray-700 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-slate-700 w-full text-left"
                      title="Produtos pendentes de um cliente"
                    >
                      <UserSearch className="mr-2 text-gray-400 dark:text-gray-500" size={16} />
                      Pendências de Cliente
                    </button>

                    {/* Produtos Equivalentes */}
                    <button
                      onClick={() => handleEquivalentes(produto)}
                      className="flex items-center px-4 py-2 text-sm text-gray-700 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-slate-700 w-full text-left"
                      title="Ver produtos equivalentes/substitutos"
                    >
                      <Link2
                        className="mr-2 text-gray-400 dark:text-gray-500"
                        size={16}
                      />
                      Produtos Equivalentes
                    </button>

                    {/* Produtos Relacionados */}
                    <button
                      onClick={() => handleRelacionados(produto)}
                      className="flex items-center px-4 py-2 text-sm text-gray-700 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-slate-700 w-full text-left"
                      title="Ver produtos relacionados/complementares"
                    >
                      <Package
                        className="mr-2 text-gray-400 dark:text-gray-500"
                        size={16}
                      />
                      Produtos Relacionados
                    </button>

                    {/* Substituir Produto */}
                    {userPermissions.editar && (
                      <button
                        onClick={() => handleSubstituir(produto)}
                        className="flex items-center px-4 py-2 text-sm text-gray-700 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-slate-700 w-full text-left"
                        title="Substituir por outro produto de mesma marca"
                      >
                        <Replace
                          className="mr-2 text-gray-400 dark:text-gray-500"
                          size={16}
                        />
                        Substituir Produto (Ctrl+Alt+R)
                      </button>
                    )}

                    {/* Transferência de Armazém */}
                    {userPermissions.editar && (
                      <button
                        onClick={() => handleTransferencia(produto)}
                        className="flex items-center px-4 py-2 text-sm text-gray-700 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-slate-700 w-full text-left"
                        title="Transferir entre armazéns"
                      >
                        <ArrowRightLeft
                          className="mr-2 text-gray-400 dark:text-gray-500"
                          size={16}
                        />
                        Transferir Armazém
                      </button>
                    )}

                    {/* Copiar Produto */}
                    {userPermissions.cadastrar && (
                      <button
                        onClick={() => handleCopiar(produto)}
                        className="flex items-center px-4 py-2 text-sm text-gray-700 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-slate-700 w-full text-left"
                        title="Criar cópia deste produto"
                      >
                        <Copy
                          className="mr-2 text-gray-400 dark:text-gray-500"
                          size={16}
                        />
                        Copiar Produto
                      </button>
                    )}

                    {/* Desativar (produto ativo) / Ativar (produto inativo).
                        No Delphi produto não é excluído, é desativado (inf='D'). */}
                    {userPermissions.remover &&
                      (String(produto.inf).trim() === 'D' ? (
                        <button
                          onClick={() => handleAtivar(produto)}
                          className="flex items-center px-4 py-2 text-sm text-green-600 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-950 w-full text-left"
                          title="Ativar item"
                        >
                          <RotateCcw
                            className="mr-2 text-green-500 dark:text-green-400"
                            size={16}
                          />
                          Ativar item
                        </button>
                      ) : (
                        <button
                          onClick={() => handleDesativar(produto)}
                          className="flex items-center px-4 py-2 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 w-full text-left"
                          title="Desativar produto"
                        >
                          <Ban
                            className="mr-2 text-red-500 dark:text-red-400"
                            size={16}
                          />
                          Desativar
                        </button>
                      ))}
                  </div>
                </div>,
                document.body,
              )}
          </div>
        );
      }
      // Demais colunas (dados do produto)
      else {
        linha[coluna] = produto[coluna as keyof typeof produto] ?? '';
      }
    });

    // Código oculto para recuperar a ordem exibida na navegação de registros
    // (não é uma coluna — não aparece na grade).
    (linha as any).__codprod = id;
    // Produto completo anexado à linha para o painel expansível (equivalentes,
    // relacionados, estoque por armazém/locação).
    (linha as any).__produto = produto;
    return linha;
  });

  return (
    <div className="h-full flex flex-col flex-grow border border-gray-300 bg-white dark:bg-slate-900">
      <main className="flex-1 flex flex-col p-4 overflow-hidden">
        {/* Cabeçalho */}
        <div className="flex items-center justify-between mb-4 flex-shrink-0">
          <div>
            <h1 className="text-base font-semibold text-black dark:text-white">
              Produtos
            </h1>
            {selectedProducts.size > 0 && (
              <p className="text-xs text-gray-600 dark:text-gray-400 mt-0.5">
                {selectedProducts.size} selecionado{selectedProducts.size > 1 ? 's' : ''}
              </p>
            )}
          </div>

          <div className="flex gap-3 items-center">
            {/* Filtro de status (mesmo componente da Central de Vendas).
                Padrão: Ativos. */}
            <div className="w-44">
              <SelectInput
                name="statusProduto"
                options={[
                  { value: 'ativo', label: 'Ativos' },
                  { value: 'inativo', label: 'Inativos' },
                  { value: 'todos', label: 'Todos' },
                ]}
                value={statusFiltro}
                onValueChange={(v) =>
                  mudarStatusFiltro(v as 'ativo' | 'inativo' | 'todos')
                }
              />
            </div>

            {userPermissions.cadastrar && (
              <DefaultButton
                variant="primary"
                size="default"
                onClick={() => {
                  setSelectedRow('');
                  setCadastrarOpen(true);
                }}
                text="Novo"
                icon={<PlusIcon size={16} />}
              />
            )}
          </div>
        </div>

        {/* DataTable */}
        <div className="flex-1 min-h-20 flex flex-col">
        <DataTable
          screenKey="cadastro-produtos"
          userName={user?.usuario}
          carregando={loading}
          headers={headers}
          rows={rows || []}
          semColunaDeAcaoPadrao={true}
          nonsortableColumns={['Ações', 'selecionar']}
          rowClassName={(row) =>
            codprodSelecionado && (row as any).__codprod === codprodSelecionado
              ? `bg-blue-100 dark:bg-blue-900/50 ${CLASSE_LINHA_ATIVA}`
              : ''
          }
          onRowClick={(row) =>
            setLinhaSelecionada(
              produtosNaOrdem.findIndex(
                (p: any) => p.codprod === (row as any).__codprod,
              ),
            )
          }
          onOrderedRowsChange={(ordered) => {
            const ids = ordered
              .map((r) => (r as any).__codprod)
              .filter(Boolean) as string[];
            setOrdemNavCodprods((prev) =>
              prev.length === ids.length && prev.every((v, i) => v === ids[i])
                ? prev
                : ids,
            );
          }}
          onColunaSubstituida={handleColunaSubstituida}
          meta={produtos.meta}
          onPageChange={(newPage) => {
            if (newPage !== page) {
              setPage(newPage);
              fetchProdutos({ page: newPage, perPage, search, filtros });
            }
          }}
          onPerPageChange={(newPerPage) => {
            if (newPerPage !== perPage) {
              setPerPage(newPerPage);
              fetchProdutos({ page, perPage: newPerPage, search, filtros });
            }
          }}
          searchValue={search}
          onSearch={(e) => setSearch(e.target.value)}
          onSearchBlur={() => debouncedSearchUnico(search)}
          onSearchKeyDown={(e) => {
            if (e.key === 'Enter') debouncedSearchUnico(search);
          }}
          searchInputPlaceholder="Digite pelo menos 3 caracteres para buscar..."
          noDataMessage={!search || search.length < 3 ? (
            <div className="flex flex-col items-center">
              <BsBoxes className="dark:text-blue-200 text-[#347AB6]" size={60} />
              <div className="text-center font-bold dark:text-blue-200 text-[#347AB6] mt-3">PESQUISAR UM PRODUTO</div>
              <div className="text-[#347AB6] dark:text-blue-200 text-xs mt-1">Digite pelo menos 3 caracteres e pressione enter...</div>
            </div>
          ) : 'Nenhum produto encontrado'}
          colunasFiltro={colunasDbProd}
          limparFiltrosColunaToken={limparFiltrosToken}
          onExportarExcel={handleExportarExcel}
          onExportarPDF={handleExportarPDF}
          onColunasVisiveisChange={setColunasExportacao}
          mostrarFiltrosSempre
          filtrarSomenteAoConfirmar
          dicaFiltro={
            <div className="space-y-2">
              <div className="font-semibold text-gray-900 dark:text-white">
                Dicas de Busca
              </div>
              <div>
                <b>Para buscar palavras juntas:</b> Use espaço.
                <br />
                <span className="text-gray-500 dark:text-gray-400">
                  (Ex: <span className="font-mono">alavanca fiat</span> encontra
                  itens com ambas as palavras).
                </span>
              </div>
              <div>
                <b>Para buscar uma palavra OU outra:</b> Use ponto e vírgula (;).
                <br />
                <span className="text-gray-500 dark:text-gray-400">
                  (Ex: <span className="font-mono">melo;imbo</span> encontra
                  qualquer uma das opções).
                </span>
              </div>
              <div>
                <b>Combinações:</b> Você pode misturar as regras!
                <br />
                <span className="text-gray-500 dark:text-gray-400">
                  (Ex: <span className="font-mono">alavanca fiat;retentor</span>).
                </span>
              </div>
              <div className="border-t border-gray-200 dark:border-zinc-700 pt-1.5 text-gray-500 dark:text-gray-400">
                <b>Nota:</b> Preencher os filtros de duas ou mais colunas ao mesmo
                tempo fará com que o sistema busque resultados que atendam a todas
                as condições.
              </div>
            </div>
          }
          onFiltroChange={(novosFiltros) => {
            setFiltros(novosFiltros);
            fetchProdutos({ page: 1, perPage, search, filtros: novosFiltros });
          }}
          limiteColunas={limiteColunas}
          onLimiteColunasChange={(novoLimite) => {
            setLimiteColunas(novoLimite);
            localStorage.setItem('limiteColunasProutos', novoLimite.toString());
          }}
          // Ações customizadas no header
          customHeaderActions={
            <>
              {/* Filtro Ativos/Inativos/Todos fica só na barra principal
                  (o SelectInput acima) — removido daqui para não duplicar. */}
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                Ações Coletivas
              </DropdownMenuLabel>

              {userPermissions.editar && (
                <DropdownMenuItem onClick={handleAlteracaoMassa}>
                  <Edit3 className="mr-2 size-4 text-blue-500 dark:text-blue-300" />
                  Alteração em Massa
                  <DropdownMenuShortcut>Alt+T</DropdownMenuShortcut>
                </DropdownMenuItem>
              )}

              {userPermissions.editar && (
                <DropdownMenuItem onClick={handleCamposLista}>
                  <Edit3 className="mr-2 size-4 text-indigo-500 dark:text-indigo-300" />
                  Alterar Campos Lista
                  <DropdownMenuShortcut>Ctrl+Alt+T</DropdownMenuShortcut>
                </DropdownMenuItem>
              )}

              {userPermissions.editar && (
                <DropdownMenuItem onClick={() => setIsAtualizarCustoOpen(true)}>
                  <Edit3 className="mr-2 size-4 text-emerald-500 dark:text-emerald-300" />
                  Atualizar Custo da Mercadoria
                  <DropdownMenuShortcut>Ctrl+Alt+C</DropdownMenuShortcut>
                </DropdownMenuItem>
              )}

              {userPermissions.editar && (
                <DropdownMenuItem onClick={() => abrirAnaliseMargem(Array.from(selectedProducts))}>
                  <Percent className="mr-2 size-4 text-[#347AB6]" />
                  Análise de Margem de Preço
                  {selectedProducts.size > 0 ? ` (${selectedProducts.size})` : ''}
                </DropdownMenuItem>
              )}

              {userPermissions.editar && (
                <DropdownMenuItem onClick={handleTransferenciaMassa}>
                  <ArrowRightLeft className="mr-2 size-4 text-green-500 dark:text-green-300" />
                  Transferência de Armazém
                </DropdownMenuItem>
              )}

              {/* Em "Ativos" não há o que ativar; em "Inativos" não há o que
                  desativar. Em "Todos" mostra as duas. */}
              {userPermissions.remover && statusFiltro !== 'inativo' && (
                <DropdownMenuItem onClick={() => handleStatusMassa('desativar')}>
                  <Ban className="mr-2 size-4 text-red-500 dark:text-red-300" />
                  Desativar Selecionados
                </DropdownMenuItem>
              )}

              {userPermissions.remover && statusFiltro !== 'ativo' && (
                <DropdownMenuItem onClick={() => handleStatusMassa('ativar')}>
                  <RotateCcw className="mr-2 size-4 text-green-600 dark:text-green-400" />
                  Ativar Selecionados
                </DropdownMenuItem>
              )}

              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                Seleção
              </DropdownMenuLabel>

              <DropdownMenuItem onClick={toggleSelectAll}>
                <Checkbox
                  checked={selectAll}
                  className="mr-2 size-4 pointer-events-none"
                />
                {selectAll
                  ? 'Desmarcar Todos'
                  : 'Selecionar Todos (página atual)'}
              </DropdownMenuItem>

              <DropdownMenuItem onClick={handleSelecionarTudoFiltro}>
                <Checkbox
                  checked={false}
                  className="mr-2 size-4 pointer-events-none"
                />
                Selecionar Tudo (todo o filtro)
              </DropdownMenuItem>
            </>
          }
        />
        </div>
      </main>

      {/* Confirmação estilizada (Desativar/Ativar) */}
      {ConfirmacaoSalvarModal}

      <CadastrarProduto
        isOpen={cadastrarOpen}
        onClose={() => setCadastrarOpen(false)}
        onSuccess={handleSalvoComSucesso}
        title="Cadastrar Produto"
        onEditarExistente={(codprod) => {
          setCadastrarOpen(false);
          abrirEdicaoComNav(codprod);
        }}
      >
        <div className="space-y-2">
          {selectedRow &&
            Object.entries(selectedRow).map(([key, value]) => (
              <div key={key}>
                <strong>{key}:</strong> {value?.toString()}
              </div>
            ))}
        </div>
      </CadastrarProduto>

      <EditarProduto
        isOpen={editarOpen}
        onClose={() => {
          setEditarOpen(false);
          setIdProduto('');
          setSelectedRow(null);
        }}
        onSuccess={handleSalvoComSucesso}
        title="Editar Produto"
        produtoId={idProduto}
        listaCodprods={ordemNavCodprods}
      >
        <div className="space-y-2">
          {selectedRow &&
            Object.entries(selectedRow).map(([key, value]) => (
              <div key={key}>
                <strong>{key}:</strong> {value?.toString()}
              </div>
            ))}
        </div>
      </EditarProduto>

      {/* Modal ZOOM (Inspeção) */}
      <ProdutoZoomModal
        isOpen={isZoomOpen}
        onClose={() => {
          setIsZoomOpen(false);
          setProdutoToZoom(null);
        }}
        produto={produtoToZoom}
      />

      {/* Modal Copiar Produto */}
      <CopiarProdutoModal
        isOpen={isCopiarOpen}
        onClose={() => {
          setIsCopiarOpen(false);
          setProdutoToCopiar(null);
        }}
        produtoOriginal={produtoToCopiar}
        onSuccess={handleCopiarSuccess}
      />

      {/* Modal Análise de Margem de Preço (Delphi Ctrl+M) — produtos escolhidos; sem escolha, o filtro atual */}
      <AnaliseMargemModal
        isOpen={isAnaliseMargemOpen}
        codprods={codprodsMargem}
        buscaInicial={search}
        onClose={() => setIsAnaliseMargemOpen(false)}
      />

      {/* Modal Alteração em Massa */}
      <AlteracaoMassaModal
        isOpen={isAlteracaoMassaOpen}
        onClose={() => setIsAlteracaoMassaOpen(false)}
        selectedProducts={selectedProducts}
        onSuccess={handleAlteracaoMassaSuccess}
      />

      {/* Modal Alterar Campos Lista */}
      <AlterarCamposListaModal
        isOpen={isCamposListaOpen}
        onClose={() => setIsCamposListaOpen(false)}
        selectedProducts={selectedProducts}
        onSuccess={handleCamposListaSuccess}
      />

      {/* Modal Substituir Produto */}
      <SubstituirProdutoModal
        isOpen={isSubstituirOpen}
        onClose={() => {
          setIsSubstituirOpen(false);
          setProdutoToSubstituir(null);
        }}
        produto={produtoToSubstituir}
        onSuccess={forcarRefresh}
      />

      {/* Modal Atualizar Custo da Mercadoria */}
      <AtualizarCustoModal
        isOpen={isAtualizarCustoOpen}
        onClose={() => setIsAtualizarCustoOpen(false)}
        onSuccess={forcarRefresh}
        codprodsSelecionados={Array.from(selectedProducts)}
      />

      {/* Modal Demanda */}
      <DemandaModal
        isOpen={isDemandaOpen}
        onClose={() => {
          setIsDemandaOpen(false);
          setProdutoToDemanda(null);
        }}
        produto={produtoToDemanda}
      />

      <EstoqueArmazemModal
        isOpen={produtoEstoque !== null}
        produto={produtoEstoque}
        onClose={() => setProdutoEstoque(null)}
      />

      {/* Consultas do menu do Delphi */}
      <ConsultaProdutoModal
        isOpen={consultaTipo !== null}
        tipo={consultaTipo}
        produto={produtoConsulta}
        onClose={() => {
          setConsultaTipo(null);
          setProdutoConsulta(null);
        }}
      />

      {/* Modal Extrato de Item */}
      <ExtratoItemModal
        isOpen={isExtratoOpen}
        onClose={() => {
          setIsExtratoOpen(false);
          setProdutoToExtrato(null);
        }}
        produto={produtoToExtrato}
      />

      {/* Modal Produtos Equivalentes */}
      <ProdutosEquivalentesModal
        isOpen={isEquivalentesOpen}
        onClose={() => {
          setIsEquivalentesOpen(false);
          setProdutoToEquivalentes(null);
        }}
        produto={produtoToEquivalentes}
        onZoom={(produto) => {
          setProdutoToZoom(produto);
          setIsZoomOpen(true);
        }}
      />

      {/* Modal Produtos Relacionados */}
      <ProdutosRelacionadosModal
        isOpen={isRelacionadosOpen}
        onClose={() => {
          setIsRelacionadosOpen(false);
          setProdutoToRelacionados(null);
        }}
        produto={produtoToRelacionados}
        onZoom={(produto) => {
          setProdutoToZoom(produto);
          setIsZoomOpen(true);
        }}
      />

      {/* Modal Transferência de Armazém (Individual) */}
      <TransferenciaArmazemModal
        isOpen={isTransferenciaOpen}
        onClose={() => {
          setIsTransferenciaOpen(false);
          setProdutoToTransferencia(null);
        }}
        produto={produtoToTransferencia}
        onSuccess={handleTransferenciaSuccess}
      />

      {/* Modal Transferência de Armazém em Massa */}
      <TransferenciaArmazemMassaModal
        isOpen={isTransferenciaMassaOpen}
        onClose={() => setIsTransferenciaMassaOpen(false)}
        selectedProducts={selectedProducts}
        onSuccess={handleTransferenciaSuccess}
      />
    </div>
  );
};

export default ProdutosPage;
