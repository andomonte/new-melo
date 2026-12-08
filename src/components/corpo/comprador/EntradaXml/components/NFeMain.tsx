import React, { useState, useRef, useEffect, useContext, useMemo } from 'react';
import SelectPadrao from '@/components/common/SelectPadrao';
import { Upload, Package, CircleChevronDown, Eye, Settings, Trash2, DollarSign, Play, Filter, History, Unlock, RotateCcw, Undo2 } from 'lucide-react';
import { createPortal } from 'react-dom';
import { ajustarMenuNaTela } from '@/utils/ajustarMenuNaTela';
import { Button } from '@/components/ui/button';
import { usePermissions } from '@/hooks/usePermissions';
import { AuthContext } from '@/contexts/authContexts';
import { usePode } from '@/hooks/usePode';
import DataTablePadrao from '@/components/common/DataTablePadrao';
import { useNavegacaoTecladoTabela, CLASSE_LINHA_ATIVA } from '@/hooks/useNavegacaoTecladoTabela';
import { UploadXmlModal } from './UploadXmlModal';
import { ViewNFeModal } from './ViewNFeModal';
import { ProcessNFeModal } from './ProcessNFeModal';
import { ConfirmNFeDataModal, NFeConfirmationData } from './ConfirmNFeDataModal';
import { NFeItemsAssociationModal } from './NFeItemsAssociationModal';
import { GerarEntradaModal } from './GerarEntradaModal';
import GerarEntradaNFeModal from './GerarEntradaNFeModal';
import { ConfiguracaoPagamentoNFeModal } from './ConfiguracaoPagamentoNFeModal';
import { SelecionarPagamentosAntecipados } from './SelecionarPagamentosAntecipados';
import { NFeFiltrosAvancados, NFeFilters } from './NFeFiltrosAvancados';
import { HistoricoNFeModal } from './HistoricoNFeModal';
import MessageModal from '@/components/common/MessageModal';
import ConfirmationModal from '@/components/common/ConfirmationModal';
import { useNFes } from '../hooks/useNFes';
import { useNFeTableImproved } from '../hooks/useNFeTableImproved';
import { useNFeActions } from '../hooks/useNFeActions';
import { colunasDbNFe } from '../colunasDbNFe';
import { NFeDTO } from '../types';
import { toast } from 'sonner';

// ---------------------------------------------------------------------------
// POSSE / cor da linha — porte do dxDBGNFesCustomDrawCell do Delphi
// (Formularios/XML ENTRADA/UniExecEntrada.pas), onde o status NÃO é uma coluna:
// ele pinta a linha inteira.
//
// O Delphi tem um 5º caso (CODENT <> '' → clGray "Entrada Gerada"), mas aquele
// rótulo nasce com Visible = False e só aparece com o checkbox "Incluir
// entradas geradas" marcado — por padrão essas notas nem são listadas lá. Aqui
// elas aparecem sempre e o "Entrada Gerada" já é mostrado na COLUNA de status,
// então a cor da linha fica reservada à posse: quem iniciou continua visível
// mesmo depois da entrada gerada.
// ---------------------------------------------------------------------------
type Posse = 'voce' | 'outro' | 'livre' | 'nao_iniciado';

const calcularPosse = (nfe: any, codusr?: string): Posse => {
  if (nfe.processandoPor) {
    return nfe.processandoPor === codusr ? 'voce' : 'outro';
  }
  // Sem dono: o Delphi separa por SITUACAO (0 = nada iniciado). Aqui o
  // equivalente é o exec — status RECEBIDA é 'N'/'R', ou seja, nada iniciado.
  return nfe.status && nfe.status !== 'RECEBIDA' ? 'livre' : 'nao_iniciado';
};

// Cores do Delphi (clBlue / clGreen / clMaroon / clWindowText), mantidas no tom
// original no tema claro e clareadas no escuro para não sumir no fundo. Listra
// lateral por box-shadow inset (funciona com border-collapse) + texto das
// células tonalizado, como no ConsultaFatura.
const MAPA_COR_LINHA: Record<Posse, string> = {
  voce: 'shadow-[inset_4px_0_0_0_#0000ff] [&_td]:text-[#0000ff] dark:[&_td]:text-[#8ab4ff]',
  livre: 'shadow-[inset_4px_0_0_0_#008000] [&_td]:text-[#008000] dark:[&_td]:text-[#5fd35f]',
  outro: 'shadow-[inset_4px_0_0_0_#800000] [&_td]:text-[#800000] dark:[&_td]:text-[#e59a9a]',
  // clWindowText: a cor padrão do tema, sem listra — igual ao Delphi.
  nao_iniciado: '',
};

// Rótulos exatos da legenda do Delphi (labels #... no rodapé do grid).
const LEGENDA_POSSE: { chave: Posse; rotulo: string; ponto: string }[] = [
  { chave: 'voce', rotulo: 'Iniciado por você', ponto: 'bg-[#0000ff]' },
  { chave: 'livre', rotulo: 'Iniciado e livre', ponto: 'bg-[#008000]' },
  { chave: 'outro', rotulo: 'Iniciado por outro usuário', ponto: 'bg-[#800000]' },
  { chave: 'nao_iniciado', rotulo: 'Procedimento não iniciado', ponto: 'bg-gray-400' },
];

// Versão atualizada sem coluna selecionar e com dropdown 3 pontos
export const NFeMain: React.FC = () => {
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [isGerarEntradaOpen, setIsGerarEntradaOpen] = useState(false);
  const [isGerarEntradaVerdeOpen, setIsGerarEntradaVerdeOpen] = useState(false);
  const [viewItem, setViewItem] = useState<NFeDTO | null>(null);
  const [processItem, setProcessItem] = useState<NFeDTO | null>(null);
  const [configureItem, setConfigureItem] = useState<NFeDTO | null>(null);
  const [itemsAssociationItem, setItemsAssociationItem] = useState<NFeDTO | null>(null);
  const [selectedNFeId, setSelectedNFeId] = useState<string>('');
  const [associatedItemsData, setAssociatedItemsData] = useState<any[]>([]);

  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<NFeDTO | null>(null);
  const [showResetConfirmation, setShowResetConfirmation] = useState(false);
  const [itemToReset, setItemToReset] = useState<NFeDTO | null>(null);
  // NFe aguardando confirmação de "Liberar NFe" (null = nenhuma).
  const [itemToLiberar, setItemToLiberar] = useState<NFeDTO | null>(null);
  // NFe associada aguardando confirmação de "Reabrir Associação" (null = nenhuma).
  const [itemToReabrir, setItemToReabrir] = useState<NFeDTO | null>(null);
  const [isReabrindo, setIsReabrindo] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [showMessage, setShowMessage] = useState(false);
  const [messageData, setMessageData] = useState({ title: '', message: '', type: 'info' as any });

  // Estados para Gerar Cobrança (configuração de pagamento standalone)
  const [showGerarCobranca, setShowGerarCobranca] = useState(false);
  const [nfeParaCobranca, setNfeParaCobranca] = useState<NFeDTO | null>(null);

  // Estados para seleção de pagamentos antecipados (antes de associar)
  const [showSelecionarAntecipados, setShowSelecionarAntecipados] = useState(false);
  const [nfeParaAntecipados, setNfeParaAntecipados] = useState<NFeDTO | null>(null);
  const [ordensAntecipadasSelecionadas, setOrdensAntecipadasSelecionadas] = useState<number[]>([]);
  const [valorAntecipadoSelecionado, setValorAntecipadoSelecionado] = useState(0);
  const [valorAntecipadoPagoSelecionado, setValorAntecipadoPagoSelecionado] = useState(0);

  // Estados para Gerar Entrada (modal GerarEntradaModal - com associações carregadas)
  const [showGerarEntradaDireta, setShowGerarEntradaDireta] = useState(false);
  const [nfeParaEntradaDireta, setNfeParaEntradaDireta] = useState<NFeDTO | null>(null);
  const [associacoesCarregadas, setAssociacoesCarregadas] = useState<any[]>([]);
  const [carregandoAssociacoes, setCarregandoAssociacoes] = useState(false);

  // Estados para filtros avançados
  const [showFiltrosAvancados, setShowFiltrosAvancados] = useState(false);
  const [advancedFilters, setAdvancedFilters] = useState<NFeFilters>({});

  // Estados para Histórico
  const [showHistorico, setShowHistorico] = useState(false);
  const [nfeParaHistorico, setNfeParaHistorico] = useState<NFeDTO | null>(null);

  // Dropdown states for actions menu (following requisitions pattern)
  const [dropdownStates, setDropdownStates] = useState<{[key: string]: boolean}>({});
  const dropdownRefs = useRef<{[key: string]: HTMLDivElement | null}>({});
  const actionButtonRefs = useRef<{[key: string]: HTMLButtonElement | null}>({});
  const [dropdownPositions, setDropdownPositions] = useState<{[key: string]: {top: number; left: number} | null}>({});
  const [iconRotations, setIconRotations] = useState<{[key: string]: boolean}>({});

  const { canEdit } = usePermissions();
  const { user } = useContext(AuthContext);
  // Modelo novo de acessos: "Resetar NFe (Teste)" só para quem tem a ação (TI).
  // Demais ações da tela: quem está no acesso novo precisa da ação (os demais: como hoje).
  const pode = usePode('/compras/entrada-xml/importar-nfe');

  const {
    search,
    page,
    perPage,
    filtros,
    limiteColunas,
    handleSearchChange,
    handleSearchBlur,
    handleSearchKeyDown,
    handlePageChange,
    handlePerPageChange,
    handleFiltroChange,
    handleColunaSubstituida,
    handleLimiteColunasChange,
    getApiParams,
  } = useNFeTableImproved({
    limiteColunas: 8,
    storageKey: 'nfe-entrada-xml-table-config-v2'
  });

  // Filtro rápido por status (dropdown, estilo Requisições). Injeta um filtro
  // 'status' (igual) no array enviado à busca — n.exec no backend.
  // Todas as colunas vão para o DataTablePadrao — é ele quem gerencia
  // visibilidade, ordem e largura, persistindo por usuário/tela (screenKey) no
  // servidor, como nas telas de cadastro. Antes ia só o subconjunto de 8 do
  // useNFeTableImproved, que brigava com essa preferência (a escolha não
  // sobrevivia a sair e voltar) e deixava CNPJ e Natureza fora até da lista.
  const headersTabela = useMemo(
    () => [
      'acoes',
      ...colunasDbNFe.filter((c) => c.campo !== 'acoes').map((c) => c.campo),
    ],
    [],
  );

  const [statusFiltro, setStatusFiltro] = useState('');
  // Filtro por posse, acionado pelos chips da legenda (campo sintético
  // resolvido no buscaNFes). '' = todas.
  const [posseFiltro, setPosseFiltro] = useState<Posse | ''>('');
  const [legendaAberta, setLegendaAberta] = useState(false);
  // Ordenação server-side por cabeçalho (todas as páginas).
  const [ordenacao, setOrdenacao] = useState<{ campo: string; direcao: 'asc' | 'desc' } | null>(null);
  const filtrosCombinados = useMemo(() => {
    const base = filtros.filter((f) => f.campo !== 'status' && f.campo !== 'posse');
    const comStatus = statusFiltro
      ? [...base, { campo: 'status', tipo: 'igual', valor: statusFiltro }]
      : base;
    return posseFiltro
      ? [...comStatus, { campo: 'posse', tipo: 'igual', valor: posseFiltro }]
      : comStatus;
  }, [filtros, statusFiltro, posseFiltro]);

  const { data, meta, loading, refetch, updateNFeStatus } = useNFes({
    page,
    perPage,
    search,
    filters: filtrosCombinados,
    advancedFilters,
    ordenacao,
    codusr: user?.codusr,
  });

  const {
    loading: actionLoading,
    uploadXml,
    processNFe,
    deleteNFe
  } = useNFeActions();

  // Fechar dropdown ao clicar fora
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Element;
      let shouldClose = true;

      // Verificar se o clique foi em qualquer dropdown ou botão de ação.
      // As chaves são o codnfe_ent (string, zero-padded) — NÃO usar parseInt,
      // senão IDs com zeros à esquerda (ex.: '000049598') não batem e o menu
      // nunca fecha ao clicar fora.
      Object.keys(dropdownStates).forEach(nfeId => {
        const dropdown = dropdownRefs.current[nfeId];
        const actionButton = actionButtonRefs.current[nfeId];

        if (
          (dropdown && dropdown.contains(target)) ||
          (actionButton && actionButton.contains(target))
        ) {
          shouldClose = false;
        }
      });

      if (shouldClose && Object.keys(dropdownStates).some(id => dropdownStates[id])) {
        setDropdownStates({});
        setDropdownPositions({});
        setIconRotations({});
      }
    };

    // Só adiciona o listener se há dropdowns abertos
    const hasOpenDropdowns = Object.keys(dropdownStates).some(id => dropdownStates[id]);
    if (hasOpenDropdowns) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => {
        document.removeEventListener('mousedown', handleClickOutside);
      };
    }
  }, [dropdownStates]);

  const toggleDropdown = (nfeId: string, buttonElement: HTMLButtonElement) => {
    setDropdownStates(prevStates => {
      const newState = { ...prevStates, [nfeId]: !prevStates[nfeId] };
      return newState;
    });

    setIconRotations(prevRotations => ({
      ...prevRotations,
      [nfeId]: !prevRotations[nfeId]
    }));

    if (!dropdownStates[nfeId]) {
      const rect = buttonElement.getBoundingClientRect();
      const dropdownWidth = 160; // largura aproximada do dropdown

      // Calcular posição left: se não couber à esquerda, posiciona à direita do botão
      let leftPosition = rect.left - dropdownWidth + rect.width;

      // Se o dropdown sairia da tela pela esquerda, posicionar à direita do botão
      if (leftPosition < 10) {
        leftPosition = rect.left;
      }

      // Se o dropdown sairia da tela pela direita, ajustar
      if (leftPosition + dropdownWidth > window.innerWidth - 10) {
        leftPosition = window.innerWidth - dropdownWidth - 10;
      }

      setDropdownPositions(prevPositions => ({
        ...prevPositions,
        [nfeId]: {
          top: rect.bottom + 4,
          left: leftPosition
        }
      }));
    } else {
      setDropdownPositions(prevPositions => ({
        ...prevPositions,
        [nfeId]: null
      }));
    }
  };

  const handleView = async (item: NFeDTO) => {
    // Abre já com o cabeçalho; carrega os itens do XML (endpoint SÓ-LEITURA,
    // não assume/trava a NFe) para exibir a lista com valores no "Ver".
    setViewItem(item);
    try {
      const response = await fetch('/api/entrada-xml/extrair-dados-xml', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nfe_id: item.id }),
      });
      const data = await response.json();
      if (data.success && data.data?.itens) {
        const itens = data.data.itens.map((itemData: any) => ({
          codigo: itemData.codigo_produto,
          descricao: itemData.descricao,
          quantidade: itemData.quantidade,
          valorUnitario: itemData.valor_unitario,
          valorTotal: itemData.valor_total,
          ncm: itemData.ncm,
          cfop: itemData.cfop,
          unidade: itemData.unidade,
        }));
        // Atualiza só se o mesmo item ainda estiver aberto.
        setViewItem((prev) => (prev && prev.id === item.id ? { ...prev, itens } : prev));
      }
    } catch (error) {
      console.error('Erro ao carregar itens da NFe para visualização:', error);
    }
  };

  const handleProcess = async (item: NFeDTO) => {
    try {
      // OTIMIZADO: Endpoint combinado que assume + extrai dados em uma unica chamada
      const response = await fetch('/api/entrada-xml/processar-nfe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nfeId: item.id,
          userId: user?.codusr,
          userName: user?.usuario
        })
      });

      const data = await response.json();

      // Se NFe esta bloqueada por outro usuario
      if (response.status === 409) {
        toast.error(`Esta NFe esta sendo processada por ${data.processandoPor}`);
        return;
      }

      if (!response.ok) {
        toast.error(data.message || 'Erro ao processar NFe');
        return;
      }

      if (data.success && data.data?.itens) {
        // Adicionar os itens ao objeto NFe
        const nfeComItens = {
          ...item,
          itens: data.data.itens.map((itemData: any) => ({
            codigo: itemData.codigo_produto,
            descricao: itemData.descricao,
            quantidade: itemData.quantidade,
            valorUnitario: itemData.valor_unitario,
            valorTotal: itemData.valor_total,
            ncm: itemData.ncm,
            cfop: itemData.cfop,
            unidade: itemData.unidade
          }))
        };
        setProcessItem(nfeComItens);
      } else {
        setMessageData({
          title: 'Erro',
          message: 'Nao foi possivel carregar os itens da NFe',
          type: 'error'
        });
        setShowMessage(true);
      }
    } catch (error) {
      console.error('Erro ao processar NFe:', error);
      setMessageData({
        title: 'Erro',
        message: 'Erro ao processar NFe',
        type: 'error'
      });
      setShowMessage(true);
    }
  };

  // Handler para "Continuar" - vai direto para associacoes
  const handleContinuar = async (item: NFeDTO) => {
    try {
      // OTIMIZADO: Endpoint combinado que assume + extrai dados em uma unica chamada
      const response = await fetch('/api/entrada-xml/processar-nfe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nfeId: item.id,
          userId: user?.codusr,
          userName: user?.usuario
        })
      });

      const data = await response.json();

      // Se NFe esta bloqueada por outro usuario
      if (response.status === 409) {
        toast.error(`Esta NFe esta sendo processada por ${data.processandoPor}`);
        return;
      }

      if (!response.ok) {
        toast.error(data.message || 'Erro ao continuar NFe');
        return;
      }

      if (data.success && data.data?.itens) {
        // Adicionar os itens ao objeto NFe
        const nfeComItens = {
          ...item,
          itens: data.data.itens.map((itemData: any) => ({
            codigo: itemData.codigo_produto,
            descricao: itemData.descricao,
            quantidade: itemData.quantidade,
            valorUnitario: itemData.valor_unitario,
            valorTotal: itemData.valor_total,
            ncm: itemData.ncm,
            cfop: itemData.cfop,
            unidade: itemData.unidade
          }))
        };

        // Vai DIRETO para modal de associacoes (pula etapas anteriores)
        setItemsAssociationItem(nfeComItens);
      } else {
        setMessageData({
          title: 'Erro',
          message: 'Nao foi possivel carregar os itens da NFe',
          type: 'error'
        });
        setShowMessage(true);
      }
    } catch (error) {
      console.error('Erro ao continuar NFe:', error);
      setMessageData({
        title: 'Erro',
        message: 'Erro ao continuar NFe',
        type: 'error'
      });
      setShowMessage(true);
    }
  };

  const handleConfigure = (item: NFeDTO) => {
    setConfigureItem(item);
  };

  // Handler para fechar modal de associacao (NAO libera - usuario continua como dono)
  // Volta da associação para a etapa anterior (Confirmação dos Dados da Nota).
  const handleVoltarParaConfirmacao = () => {
    const nfe = itemsAssociationItem;
    setItemsAssociationItem(null);
    if (nfe) setConfigureItem(nfe);
  };

  const handleCloseItemsAssociationModal = () => {
    setItemsAssociationItem(null);
    // Atualiza lista para mostrar status atual
    refetch();
  };

  // Handler para fechar modal de processamento (NAO libera - usuario continua como dono)
  const handleCloseProcessModal = () => {
    setProcessItem(null);
    refetch();
  };

  // Handler para liberar NFe explicitamente (quando usuario quer desistir)
  const handleLiberarNfe = async (nfeId: string) => {
    try {
      const response = await fetch('/api/entrada-xml/liberar-nfe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nfeId,
          userId: user?.codusr,
          userName: user?.usuario
        })
      });

      if (response.ok) {
        toast.success('NFe liberada com sucesso');
        refetch();
      } else {
        const data = await response.json();
        toast.error(data.error || 'Erro ao liberar NFe');
      }
    } catch (error) {
      console.error('Erro ao liberar NFe:', error);
      toast.error('Erro ao liberar NFe');
    }
  };

  // Handler para Gerar Cobranca (configurar pagamento sem gerar entrada)
  const handleGerarCobranca = (nfe: NFeDTO) => {
    if (!pode('gerar-cobranca')) return;
    // Se a NFe já está associada (ASSOCIACAO_CONCLUIDA), vai direto para configuração
    if (nfe.status === 'ASSOCIACAO_CONCLUIDA') {
      setNfeParaCobranca(nfe);
      setShowGerarCobranca(true);
    } else {
      // Se a NFe ainda não está associada, abre modal de seleção de pagamentos antecipados
      setNfeParaAntecipados(nfe);
      setShowSelecionarAntecipados(true);
    }
  };

  // Handler quando usuário seleciona pagamentos antecipados e prossegue
  const handleProsseguirComAntecipados = (ordensIds: number[], valorTotal: number, valorPago: number = 0) => {
    setOrdensAntecipadasSelecionadas(ordensIds);
    setValorAntecipadoSelecionado(valorTotal);
    setValorAntecipadoPagoSelecionado(valorPago);
    setShowSelecionarAntecipados(false);

    // Abrir modal de configuração de pagamento com as ordens selecionadas
    if (nfeParaAntecipados) {
      setNfeParaCobranca(nfeParaAntecipados);
      setShowGerarCobranca(true);
    }
    setNfeParaAntecipados(null);
  };

  // Handler quando não há pagamentos antecipados (ou usuário pula)
  const handleSemPagamentosAntecipados = () => {
    setShowSelecionarAntecipados(false);

    // Abrir modal de configuração de pagamento sem ordens antecipadas
    if (nfeParaAntecipados) {
      setNfeParaCobranca(nfeParaAntecipados);
      setOrdensAntecipadasSelecionadas([]);
      setValorAntecipadoSelecionado(0);
      setShowGerarCobranca(true);
    }
    setNfeParaAntecipados(null);
  };

  // Handler para Gerar Entrada (carrega associações e abre GerarEntradaModal)
  const handleGerarEntrada = async (nfe: NFeDTO) => {
    if (!pode('gerar-entrada-linha')) return;
    setCarregandoAssociacoes(true);

    try {
      // Buscar associações salvas da NFe usando a API carregar-progresso
      const response = await fetch(`/api/entrada-xml/carregar-progresso?nfeId=${nfe.id}`);
      const data = await response.json();

      if (data.success && data.data?.items?.length > 0) {
        // Transformar dados para o formato esperado pelo GerarEntradaModal
        const associacoesFormatadas = data.data.items.map((item: any) => ({
          nfeItemId: item.nfeItemId,
          produtoId: item.produtoId,
          associacoes: item.associacoes || [],
          meianota: false,
          precoReal: item.associacoes?.[0]?.valorUnitario
        }));

        setAssociacoesCarregadas(associacoesFormatadas);
        setNfeParaEntradaDireta(nfe);
        setShowGerarEntradaDireta(true);
      } else {
        toast.error('Não foi possível carregar as associações da NFe. Verifique se todos os itens foram associados.');
      }
    } catch (error) {
      console.error('Erro ao carregar associações:', error);
      toast.error('Erro ao carregar associações da NFe');
    } finally {
      setCarregandoAssociacoes(false);
    }
  };

  // Handler sucesso da configuração de cobrança
  const handleSuccessCobranca = async () => {
    setShowGerarCobranca(false);
    setNfeParaCobranca(null);
    await refetch();
    setMessageData({
      title: 'Sucesso',
      message: 'Cobrança configurada com sucesso!',
      type: 'success'
    });
    setShowMessage(true);
  };

  // Handler sucesso do processamento via GerarEntradaModal (dropdown)
  const handleEntradaGeradaDireta = (entradaId: number, numeroEntrada: string, nfeId: string) => {
    setShowGerarEntradaDireta(false);
    setNfeParaEntradaDireta(null);
    setAssociacoesCarregadas([]);

    // "Salvar e gerar depois" não cria entrada: a NFe continua Associada.
    if (!numeroEntrada) {
      refetch();
      setMessageData({
        title: 'Configuração Salva',
        message: 'Selo e conhecimento salvos. A entrada ainda não foi gerada e a NFe continua Associada.',
        type: 'success'
      });
      setShowMessage(true);
      return;
    }

    updateNFeStatus(nfeId, 'PROCESSADA');
    refetch();
    setMessageData({
      title: 'Entrada Gerada com Sucesso!',
      message: `Entrada ${numeroEntrada} gerada. Confirme o preço e o estoque na tela de Entradas de Mercadorias.`,
      type: 'success'
    });
    setShowMessage(true);
  };

  const handleDelete = (item: NFeDTO) => {
    setItemToDelete(item);
    setShowDeleteConfirmation(true);
  };

  // Handler para aplicar filtros avançados
  const handleApplyAdvancedFilters = (filters: NFeFilters) => {
    setAdvancedFilters(filters);
  };

  // Verificar se há filtros avançados ativos
  const hasAdvancedFilters = () => {
    return Object.values(advancedFilters).some(value =>
      Array.isArray(value) ? value.length > 0 : Boolean(value)
    );
  };

  const handleConfirmDelete = async () => {
    if (!itemToDelete) return;

    setShowDeleteConfirmation(false);
    const success = await deleteNFe(itemToDelete.id);
    if (success) {
      await refetch();
    }
    setItemToDelete(null);
  };

  // Reabrir associação concluída (antes de gerar entrada e cobrança): volta para Em Andamento
  // e abre direto a tela de associação, com o que já estava associado.
  const handleConfirmReabrir = async () => {
    if (!itemToReabrir) return;
    const nfe = itemToReabrir;
    setIsReabrindo(true);
    try {
      const response = await fetch('/api/entrada-xml/reabrir-associacao', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nfeId: nfe.id, userId: user?.codusr, userName: user?.usuario }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        setMessageData({ title: 'Não foi possível reabrir', message: data.message || 'Erro ao reabrir a associação', type: 'error' });
        setShowMessage(true);
        return;
      }
      toast.success(data.message);
      setItemToReabrir(null);
      await refetch();
      await handleContinuar({ ...nfe, status: 'EM_ANDAMENTO' } as NFeDTO);
    } catch (error) {
      console.error('Erro ao reabrir associação:', error);
      toast.error('Erro ao reabrir a associação');
    } finally {
      setIsReabrindo(false);
      setItemToReabrir(null);
    }
  };

  // Handler para resetar NFe (TESTE)
  const handleResetNfe = (item: NFeDTO) => {
    setItemToReset(item);
    setShowResetConfirmation(true);
  };

  // Handler para confirmar reset da NFe (TESTE)
  const handleConfirmReset = async () => {
    if (!itemToReset) return;

    setIsResetting(true);
    try {
      const response = await fetch('/api/entrada-xml/resetar-nfe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nfeId: itemToReset.id })
      });

      const data = await response.json();

      if (response.ok && data.success) {
        toast.success(data.message);
        await refetch();
      } else {
        toast.error(data.error || 'Erro ao resetar NFe');
      }
    } catch (error) {
      console.error('Erro ao resetar NFe:', error);
      toast.error('Erro ao resetar NFe');
    } finally {
      setIsResetting(false);
      setShowResetConfirmation(false);
      setItemToReset(null);
    }
  };

  const handleUploadSuccess = async () => {
    setIsUploadOpen(false);
    await refetch();
  };

  const handleEntradaGerada = async (entradaId: number, numeroEntrada: string, nfeId: string) => {
    // Fechar modal e limpar estados
    setIsGerarEntradaOpen(false);
    setSelectedNFeId('');
    setAssociatedItemsData([]);

    // "Salvar e gerar depois" não cria entrada: a NFe continua Associada.
    if (!numeroEntrada) {
      refetch();
      setMessageData({
        title: 'Configuração Salva',
        message: 'Selo e conhecimento salvos. A entrada ainda não foi gerada e a NFe continua Associada.',
        type: 'success'
      });
      setShowMessage(true);
      return;
    }

    // Atualiza o status da NFe localmente (sem reload brusco)
    updateNFeStatus(nfeId, 'PROCESSADA');

    setMessageData({
      title: 'Entrada Gerada com Sucesso!',
      message: `Entrada ${numeroEntrada} gerada. Confirme o preço e o estoque na tela de Entradas de Mercadorias.`,
      type: 'success'
    });
    setShowMessage(true);
  };

  const handleProcessSuccess = async () => {
    // Após processar, vai direto para configuração
    const currentItem = processItem;
    setProcessItem(null);

    if (currentItem) {
      // Vai direto para a configuração/associação de itens
      setConfigureItem(currentItem);
    }

    await refetch();
  };

  const handleConfirmData = (data: NFeConfirmationData) => {
    // Vai para próxima etapa - associação de itens
    const currentItem = configureItem;
    setConfigureItem(null);
    
    if (currentItem) {
      setItemsAssociationItem(currentItem);
    }
  };

  const handleItemsAssociationComplete = async (associatedItemsData: any[]) => {
    if (!itemsAssociationItem) return;

    // As associações já foram salvas no próprio modal de associação
    // Agora apenas precisamos armazenar os dados e abrir o modal de gerar entrada

    // Armazenar NFe selecionada e dados associados para o modal de gerar entrada
    setSelectedNFeId(itemsAssociationItem.id);
    setAssociatedItemsData(associatedItemsData);

    // Fechar modal de associação
    setItemsAssociationItem(null);

    // Abrir modal de gerar entrada
    setIsGerarEntradaOpen(true);
  };


  // Exportação da lista para Excel (mesmo endpoint que o grid antigo usava).
  const handleExportarExcel = async () => {
    try {
      const res = await fetch('/api/entrada-xml/exportar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ colunas: [], filtros: {}, busca: search }),
      });
      if (!res.ok) throw new Error('Falha na exportação');
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'nfes.xlsx';
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (e) {
      console.error('Erro ao exportar NFes:', e);
      toast.error('Erro ao exportar a lista');
    }
  };

  // Ação primária de cada NFe (usada no Enter da navegação por teclado).
  const executarAcaoPrimaria = (nfe: NFeDTO) => {
    if (!canEdit) {
      handleView(nfe);
      return;
    }
    switch (nfe.status) {
      case 'RECEBIDA':
        handleProcess(nfe);
        break;
      case 'EM_ANDAMENTO':
        handleContinuar(nfe);
        break;
      case 'ASSOCIACAO_CONCLUIDA':
        handleGerarEntrada(nfe);
        break;
      default:
        handleView(nfe);
    }
  };

  // Enquanto qualquer modal/menu estiver aberto, a navegação da lista fica inativa.
  const algumModalAberto =
    isUploadOpen ||
    isGerarEntradaOpen ||
    isGerarEntradaVerdeOpen ||
    !!viewItem ||
    !!processItem ||
    !!configureItem ||
    !!itemsAssociationItem ||
    showDeleteConfirmation ||
    showResetConfirmation ||
    !!itemToLiberar ||
    !!itemToReabrir ||
    showMessage ||
    showGerarCobranca ||
    showSelecionarAntecipados ||
    showGerarEntradaDireta ||
    showFiltrosAvancados ||
    showHistorico ||
    Object.values(dropdownStates).some(Boolean);

  // ⌨️ Navegação estilo Delphi: ↑/↓ move a linha; Enter dispara a ação primária.
  // Atalhos por letra abrem a ação correspondente do menu (V=Ver, H=Histórico, etc.).
  const { linhaSelecionada, setLinhaSelecionada } = useNavegacaoTecladoTabela<NFeDTO>({
    data,
    ativo: !algumModalAberto,
    onEnter: (row) => executarAcaoPrimaria(row),
    atalhos: [
      { key: 'v', handler: (row) => row && handleView(row) },
      {
        key: 'h',
        handler: (row) => {
          if (!row) return;
          setNfeParaHistorico(row);
          setShowHistorico(true);
        },
      },
      {
        key: 'l',
        handler: (row) => {
          // Só quando o botão "Liberar NFe" está visível para esta linha.
          if (
            row &&
            canEdit &&
            row.processandoPor &&
            row.processandoPor === user?.codusr &&
            row.status !== 'PROCESSADA'
          ) {
            setItemToLiberar(row);
          }
        },
      },
      {
        key: 'p',
        handler: (row) => {
          if (!row || !canEdit) return;
          if (row.status === 'RECEBIDA') handleProcess(row);
          else if (row.status === 'EM_ANDAMENTO') handleContinuar(row);
        },
      },
      {
        key: 'r',
        handler: (row) => {
          if (row && canEdit && row.status === 'ASSOCIACAO_CONCLUIDA' && pode('reabrir-associacao')) setItemToReabrir(row);
        },
      },
      {
        key: 'g',
        handler: (row) => {
          if (!row || !canEdit) return;
          if (['RECEBIDA', 'EM_ANDAMENTO', 'ASSOCIACAO_CONCLUIDA'].includes(row.status || '')) {
            handleGerarCobranca(row);
          }
        },
      },
      {
        key: 'e',
        handler: (row) => {
          if (!row || !canEdit) return;
          if (row.status === 'ASSOCIACAO_CONCLUIDA') handleGerarEntrada(row);
        },
      },
      {
        key: 'Delete',
        handler: (row) => {
          if (!row || !canEdit) return;
          if (['RECEBIDA', 'EM_ANDAMENTO'].includes(row.status || '')) handleDelete(row);
        },
      },
    ],
  });

  // Esc fecha o modal aberto no topo (os abertos pelos atalhos V/H/P/G/E/Del e
  // pelos botões). O modal de associação de itens trata o próprio Esc e por isso
  // não é fechado aqui.
  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (itemsAssociationItem) return; // tem Esc próprio (recolher/sub-modal)

      if (showMessage) {
        setShowMessage(false);
      } else if (showResetConfirmation && !isResetting) {
        setShowResetConfirmation(false);
        setItemToReset(null);
      } else if (showDeleteConfirmation) {
        setShowDeleteConfirmation(false);
        setItemToDelete(null);
      } else if (itemToLiberar) {
        setItemToLiberar(null);
      } else if (showHistorico) {
        setShowHistorico(false);
        setNfeParaHistorico(null);
      } else if (showGerarEntradaDireta) {
        setShowGerarEntradaDireta(false);
        setNfeParaEntradaDireta(null);
        setAssociacoesCarregadas([]);
      } else if (showGerarCobranca) {
        setShowGerarCobranca(false);
        setNfeParaCobranca(null);
        setOrdensAntecipadasSelecionadas([]);
        setValorAntecipadoSelecionado(0);
      } else if (showSelecionarAntecipados) {
        setShowSelecionarAntecipados(false);
        setNfeParaAntecipados(null);
      } else if (isGerarEntradaOpen) {
        setIsGerarEntradaOpen(false);
        setSelectedNFeId('');
        setAssociatedItemsData([]);
      } else if (isGerarEntradaVerdeOpen) {
        setIsGerarEntradaVerdeOpen(false);
      } else if (configureItem) {
        setConfigureItem(null);
      } else if (processItem) {
        setProcessItem(null);
        refetch();
      } else if (viewItem) {
        setViewItem(null);
      } else if (isUploadOpen) {
        setIsUploadOpen(false);
      } else {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [
    itemsAssociationItem,
    showMessage,
    showResetConfirmation,
    isResetting,
    showDeleteConfirmation,
    itemToLiberar,
    showHistorico,
    showGerarEntradaDireta,
    showGerarCobranca,
    showSelecionarAntecipados,
    isGerarEntradaOpen,
    isGerarEntradaVerdeOpen,
    configureItem,
    processItem,
    viewItem,
    isUploadOpen,
    refetch,
  ]);

  // Função para renderizar ações seguindo padrão das requisições
  const renderActions = (nfe: NFeDTO) => {
    return (
      <div className="flex justify-center">
        <button
          ref={(el) => {
            if (el) {
              actionButtonRefs.current[nfe.id] = el;
            }
          }}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleDropdown(nfe.id, e.currentTarget);
          }}
          className="p-2 rounded-full text-gray-600 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-gray-100 dark:hover:bg-gray-700 transition-all duration-200"
          title="Ações"
          style={{
            transform: iconRotations[nfe.id] ? 'rotate(180deg)' : 'rotate(0deg)'
          }}
        >
          <CircleChevronDown size={20} />
        </button>
        {dropdownStates[nfe.id] && dropdownPositions[nfe.id] && createPortal(
          <div
            key={`portal-dropdown-${nfe.id}`}
            ref={(el) => {
              if (el) {
                dropdownRefs.current[nfe.id] = el; ajustarMenuNaTela(el);
              }
            }}
            className="text-slate-800 bg-white dark:text-gray-100 dark:bg-slate-800"
            style={{
              position: 'fixed',
              top: dropdownPositions[nfe.id]?.top,
              left: dropdownPositions[nfe.id]?.left,
              minWidth: '144px',
              borderRadius: '0.375rem',
              boxShadow: '0 10px 25px 0 rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05)',
              zIndex: 9999,
              border: '1px solid rgba(0, 0, 0, 0.1)'
            }}
          >
            <div className="py-1" role="menu" aria-orientation="vertical">
              {/* Ver sempre disponível */}
              <button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleView(nfe);
                  setDropdownStates(prev => ({ ...prev, [nfe.id]: false }));
                }}
                className="flex items-center px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-slate-700 focus:outline-none focus:bg-gray-100 dark:focus:bg-slate-700 focus:text-gray-900 dark:focus:text-gray-100 w-full"
                role="menuitem"
              >
                <Eye className="mr-2 text-blue-500 dark:text-blue-400" size={16} />
                Ver
                <kbd className="ml-auto rounded border border-gray-300 dark:border-gray-600 px-1.5 text-[10px] font-semibold text-gray-500 dark:text-gray-400">V</kbd>
              </button>

              {/* Histórico sempre disponível */}
              <button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setNfeParaHistorico(nfe);
                  setShowHistorico(true);
                  setDropdownStates(prev => ({ ...prev, [nfe.id]: false }));
                }}
                className="flex items-center px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-slate-700 focus:outline-none focus:bg-gray-100 dark:focus:bg-slate-700 focus:text-gray-900 dark:focus:text-gray-100 w-full"
                role="menuitem"
              >
                <History className="mr-2 text-purple-500 dark:text-purple-400" size={16} />
                Historico
                <kbd className="ml-auto rounded border border-gray-300 dark:border-gray-600 px-1.5 text-[10px] font-semibold text-gray-500 dark:text-gray-400">H</kbd>
              </button>

              {/* Liberar NFe - apenas para quem esta processando */}
              {canEdit && nfe.processandoPor && nfe.processandoPor === user?.codusr && nfe.status !== 'PROCESSADA' && (
                <button
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setItemToLiberar(nfe);
                    setDropdownStates(prev => ({ ...prev, [nfe.id]: false }));
                  }}
                  className="flex items-center px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-slate-700 focus:outline-none focus:bg-gray-100 dark:focus:bg-slate-700 focus:text-gray-900 dark:focus:text-gray-100 w-full"
                  role="menuitem"
                >
                  <Unlock className="mr-2 text-orange-500 dark:text-orange-400" size={16} />
                  Liberar NFe
                  <kbd className="ml-auto rounded border border-gray-300 dark:border-gray-600 px-1.5 text-[10px] font-semibold text-gray-500 dark:text-gray-400">L</kbd>
                </button>
              )}

              {/* Ações baseadas no status */}
              {/* NFes RECEBIDAS: Podem ser processadas, gerar cobrança ou excluídas */}
              {canEdit && nfe.status === 'RECEBIDA' && (
                <>
                  <button
                    onClick={() => {
                      handleProcess(nfe);
                      setDropdownStates(prev => ({ ...prev, [nfe.id]: false }));
                    }}
                    className="flex items-center px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-slate-700 focus:outline-none focus:bg-gray-100 dark:focus:bg-slate-700 focus:text-gray-900 dark:focus:text-gray-100 w-full"
                    role="menuitem"
                  >
                    <Settings className="mr-2 text-green-500 dark:text-green-400" size={16} />
                    Associar
                    <kbd className="ml-auto rounded border border-gray-300 dark:border-gray-600 px-1.5 text-[10px] font-semibold text-gray-500 dark:text-gray-400">P</kbd>
                  </button>
                  {pode('gerar-cobranca') && (
                  <button
                    onClick={() => {
                      handleGerarCobranca(nfe);
                      setDropdownStates(prev => ({ ...prev, [nfe.id]: false }));
                    }}
                    className="flex items-center px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-slate-700 focus:outline-none focus:bg-gray-100 dark:focus:bg-slate-700 focus:text-gray-900 dark:focus:text-gray-100 w-full"
                    role="menuitem"
                  >
                    <DollarSign className="mr-2 text-yellow-500 dark:text-yellow-400" size={16} />
                    Gerar Cobrança
                    <kbd className="ml-auto rounded border border-gray-300 dark:border-gray-600 px-1.5 text-[10px] font-semibold text-gray-500 dark:text-gray-400">G</kbd>
                  </button>
                  )}
                  <button
                    onClick={() => {
                      handleDelete(nfe);
                      setDropdownStates(prev => ({ ...prev, [nfe.id]: false }));
                    }}
                    className="flex items-center px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-slate-700 focus:outline-none focus:bg-gray-100 dark:focus:bg-slate-700 focus:text-gray-900 dark:focus:text-gray-100 w-full"
                    role="menuitem"
                  >
                    <Trash2 className="mr-2 text-red-500 dark:text-red-400" size={16} />
                    Excluir
                    <kbd className="ml-auto rounded border border-gray-300 dark:border-gray-600 px-1.5 text-[10px] font-semibold text-gray-500 dark:text-gray-400">Del</kbd>
                  </button>
                </>
              )}

              {/* NFes EM_ANDAMENTO: Tem progresso salvo, mostrar "Continuar" e "Gerar Cobrança" */}
              {canEdit && nfe.status === 'EM_ANDAMENTO' && (
                <>
                  <button
                    onClick={() => {
                      handleContinuar(nfe); // FIXED: Era handleProcess, agora é handleContinuar
                      setDropdownStates(prev => ({ ...prev, [nfe.id]: false }));
                    }}
                    className="flex items-center px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-slate-700 focus:outline-none focus:bg-gray-100 dark:focus:bg-slate-700 focus:text-gray-900 dark:focus:text-gray-100 w-full"
                    role="menuitem"
                  >
                    <Settings className="mr-2 text-green-500 dark:text-green-400" size={16} />
                    Continuar
                    <kbd className="ml-auto rounded border border-gray-300 dark:border-gray-600 px-1.5 text-[10px] font-semibold text-gray-500 dark:text-gray-400">P</kbd>
                  </button>
                  {pode('gerar-cobranca') && (
                  <button
                    onClick={() => {
                      handleGerarCobranca(nfe);
                      setDropdownStates(prev => ({ ...prev, [nfe.id]: false }));
                    }}
                    className="flex items-center px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-slate-700 focus:outline-none focus:bg-gray-100 dark:focus:bg-slate-700 focus:text-gray-900 dark:focus:text-gray-100 w-full"
                    role="menuitem"
                  >
                    <DollarSign className="mr-2 text-yellow-500 dark:text-yellow-400" size={16} />
                    Gerar Cobrança
                    <kbd className="ml-auto rounded border border-gray-300 dark:border-gray-600 px-1.5 text-[10px] font-semibold text-gray-500 dark:text-gray-400">G</kbd>
                  </button>
                  )}
                  <button
                    onClick={() => {
                      handleDelete(nfe);
                      setDropdownStates(prev => ({ ...prev, [nfe.id]: false }));
                    }}
                    className="flex items-center px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-slate-700 focus:outline-none focus:bg-gray-100 dark:focus:bg-slate-700 focus:text-gray-900 dark:focus:text-gray-100 w-full"
                    role="menuitem"
                  >
                    <Trash2 className="mr-2 text-red-500 dark:text-red-400" size={16} />
                    Excluir
                    <kbd className="ml-auto rounded border border-gray-300 dark:border-gray-600 px-1.5 text-[10px] font-semibold text-gray-500 dark:text-gray-400">Del</kbd>
                  </button>
                </>
              )}

              {/* NFes ASSOCIACAO_CONCLUIDA: Pode gerar cobrança e/ou entrada */}
              {canEdit && nfe.status === 'ASSOCIACAO_CONCLUIDA' && (
                <>
                  {pode('gerar-cobranca') && (
                  <button
                    onClick={() => {
                      handleGerarCobranca(nfe);
                      setDropdownStates(prev => ({ ...prev, [nfe.id]: false }));
                    }}
                    className="flex items-center px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-slate-700 focus:outline-none focus:bg-gray-100 dark:focus:bg-slate-700 focus:text-gray-900 dark:focus:text-gray-100 w-full"
                    role="menuitem"
                  >
                    <DollarSign className="mr-2 text-green-500 dark:text-green-400" size={16} />
                    Gerar Cobrança
                    <kbd className="ml-auto rounded border border-gray-300 dark:border-gray-600 px-1.5 text-[10px] font-semibold text-gray-500 dark:text-gray-400">G</kbd>
                  </button>
                  )}
                  {pode('reabrir-associacao') && (
                  <button
                    onClick={() => {
                      setItemToReabrir(nfe);
                      setDropdownStates(prev => ({ ...prev, [nfe.id]: false }));
                    }}
                    className="flex items-center px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-slate-700 focus:outline-none focus:bg-gray-100 dark:focus:bg-slate-700 focus:text-gray-900 dark:focus:text-gray-100 w-full"
                    role="menuitem"
                    title="Volta a NFe para Em Andamento para corrigir produto ou ordem (antes de gerar a entrada)"
                  >
                    <Undo2 className="mr-2 text-orange-500 dark:text-orange-400" size={16} />
                    Reabrir Associação
                    <kbd className="ml-auto rounded border border-gray-300 dark:border-gray-600 px-1.5 text-[10px] font-semibold text-gray-500 dark:text-gray-400">R</kbd>
                  </button>
                  )}
                  {pode('gerar-entrada-linha') && (
                  <button
                    onClick={() => {
                      handleGerarEntrada(nfe);
                      setDropdownStates(prev => ({ ...prev, [nfe.id]: false }));
                    }}
                    className="flex items-center px-4 py-2 text-sm hover:bg-gray-100 dark:hover:bg-slate-700 focus:outline-none focus:bg-gray-100 dark:focus:bg-slate-700 focus:text-gray-900 dark:focus:text-gray-100 w-full"
                    role="menuitem"
                  >
                    <Play className="mr-2 text-blue-500 dark:text-blue-400" size={16} />
                    Gerar Entrada
                    <kbd className="ml-auto rounded border border-gray-300 dark:border-gray-600 px-1.5 text-[10px] font-semibold text-gray-500 dark:text-gray-400">E</kbd>
                  </button>
                  )}
                </>
              )}

              {/* NFes com entrada gerada: apenas visualização (a confirmação de
                  preço/estoque é feita na tela de Entradas de Mercadorias). */}
              {nfe.status === 'PROCESSADA' && (
                <div className="px-4 py-2 text-xs text-gray-500 dark:text-gray-400 italic">
                  Entrada já gerada — confirme preço/estoque em Entradas de Mercadorias
                </div>
              )}

              {/* Separador - Opcoes de Teste */}
              {canEdit && pode('resetar-nfe-teste') && (
                <>
                  <div className="border-t border-gray-200 dark:border-gray-600 my-1" />
                  <button
                    onClick={() => {
                      handleResetNfe(nfe);
                      setDropdownStates(prev => ({ ...prev, [nfe.id]: false }));
                    }}
                    className="flex items-center px-4 py-2 text-sm hover:bg-red-50 dark:hover:bg-red-900/30 focus:outline-none focus:bg-red-50 dark:focus:bg-red-900/30 focus:text-red-600 dark:focus:text-red-400 w-full text-red-600 dark:text-red-400"
                    role="menuitem"
                  >
                    <RotateCcw className="mr-2" size={16} />
                    Resetar NFe (Teste)
                  </button>
                </>
              )}
            </div>
          </div>,
          document.body
        )}
      </div>
    );
  };

  // Legenda das cores de linha (rodapé, ao lado de "Colunas"). Cada chip
  // alterna o filtro de posse — as categorias são mutuamente exclusivas, então
  // clicar em uma troca a anterior e clicar na ativa limpa o filtro.
  const legendaPosse = (
    <div className="relative">
      <button
        type="button"
        onClick={() => setLegendaAberta((v) => !v)}
        className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-700 text-xs text-gray-700 dark:text-gray-200 hover:border-gray-400 transition-colors"
        title="Legenda das cores das linhas"
      >
        <span className="flex items-center gap-0.5">
          {LEGENDA_POSSE.map((item) => (
            <span key={item.chave} className={`w-2 h-2 rounded-full ${item.ponto}`} />
          ))}
        </span>
        <span className="hidden lg:inline">Legenda</span>
        {posseFiltro && (
          <span className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-blue-600 text-white text-[10px] leading-none">
            1
          </span>
        )}
      </button>

      {legendaAberta && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setLegendaAberta(false)} />
          <div className="absolute bottom-full left-0 mb-2 z-50 w-64 rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 p-2 shadow-xl">
            {LEGENDA_POSSE.map((item) => {
              const ativo = posseFiltro === item.chave;
              return (
                <button
                  key={item.chave}
                  type="button"
                  onClick={() => {
                    setPosseFiltro(ativo ? '' : item.chave);
                    handlePageChange(1);
                  }}
                  className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors ${
                    ativo
                      ? 'bg-blue-50 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 font-semibold'
                      : 'text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-zinc-700'
                  }`}
                >
                  <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${item.ponto}`} />
                  <span className="text-left">{item.rotulo}</span>
                </button>
              );
            })}
            {posseFiltro && (
              <button
                type="button"
                onClick={() => {
                  setPosseFiltro('');
                  handlePageChange(1);
                }}
                className="mt-1 w-full rounded-md border border-gray-200 dark:border-zinc-600 px-2 py-1 text-xs text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-zinc-700"
              >
                Limpar filtro
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );

  // Função para formatar os dados para o DataTableFiltroV3
  const formatTableData = () => {
    return data.map((nfe, index) => ({
      ...nfe,
      __index: index,
      // Categoria de posse que colore a linha (ver MAPA_COR_LINHA).
      __posse: calcularPosse(nfe, user?.codusr),
      numeroNF: nfe.numeroNF || '',
      serie: nfe.serie || '',
      chaveNFe: nfe.chaveNFe ? nfe.chaveNFe.substring(0, 20) + '...' : '',
      emitente: nfe.emitente || 'N/A',
      dataEmissao: nfe.dataEmissao ? new Date(nfe.dataEmissao).toLocaleDateString('pt-BR') : '',
      valorTotal: nfe.valorTotal ? new Intl.NumberFormat('pt-BR', {
        style: 'currency',
        currency: 'BRL'
      }).format(nfe.valorTotal) : 'R$ 0,00',
      codent: nfe.codent ? (
        <span className="font-medium text-emerald-700 dark:text-emerald-300">{nfe.codent}</span>
      ) : (
        <span className="text-gray-400">–</span>
      ),
      status: (
        <div className="flex flex-col gap-1">
          {/* Badge de status principal */}
          <span className={`px-2 py-1 text-xs rounded-full ${
            nfe.status === 'PROCESSADA'
              ? 'text-green-700 bg-green-100 font-semibold'
              : nfe.status === 'EM_ANDAMENTO'
              ? 'text-yellow-700 bg-yellow-100 font-semibold'
              : nfe.status === 'ASSOCIACAO_CONCLUIDA'
              ? 'text-purple-600 bg-purple-50'
              : nfe.status === 'RECEBIDA'
              ? 'text-blue-600 bg-blue-50'
              : nfe.status === 'ERRO'
              ? 'text-red-600 bg-red-50'
              : 'text-gray-600 bg-gray-50'
          }`}>
            {nfe.status === 'PROCESSADA' ? 'Entrada Gerada' :
             nfe.status === 'EM_ANDAMENTO' ? 'Em Andamento' :
             nfe.status === 'ASSOCIACAO_CONCLUIDA' ? 'Associada' :
             nfe.status === 'RECEBIDA' ? 'Recebida' :
             nfe.status === 'ERRO' ? 'Erro' :
             nfe.status || 'N/A'}
          </span>
          {/* A posse (iniciado por você / por outro / livre / não iniciado) não
              é mais badge: virou a COR DA LINHA, como no Delphi. A legenda no
              rodapé explica as cores. */}
          {/* Badge de Pagamento Configurado */}
          {nfe.pagamentoConfigurado && (
            <span
              className="px-2 py-0.5 text-[10px] rounded-full whitespace-nowrap text-teal-700 bg-teal-100 dark:text-teal-300 dark:bg-teal-900/50"
              title="Pagamento já foi configurado para esta NFe"
            >
              Pgto Configurado
            </span>
          )}
        </div>
      ),
      dataUpload: nfe.dataUpload ? new Date(nfe.dataUpload).toLocaleString('pt-BR') : '',
      // Mapeamento para campos que podem estar faltando
      fornecedorCnpj: nfe.cnpjEmitente || '',
      natOperacao: nfe.naturezaOperacao || '',
      modelo: '55', // NFe sempre é modelo 55
      versao: nfe.versao || '',
      protocolo: nfe.protocolo || '',
      totalProdutos: nfe.valorProdutos ? new Intl.NumberFormat('pt-BR', {
        style: 'currency',
        currency: 'BRL'
      }).format(nfe.valorProdutos) : 'R$ 0,00',
      totalIcms: nfe.valorICMS ? new Intl.NumberFormat('pt-BR', {
        style: 'currency',
        currency: 'BRL'
      }).format(nfe.valorICMS) : 'R$ 0,00',
      totalIpi: nfe.valorIPI ? new Intl.NumberFormat('pt-BR', {
        style: 'currency',
        currency: 'BRL'
      }).format(nfe.valorIPI) : 'R$ 0,00',
      pesoLiquido: nfe.pesoLiquido ? `${nfe.pesoLiquido.toFixed(2)} kg` : '',
      pesoBruto: nfe.pesoBruto ? `${nfe.pesoBruto.toFixed(2)} kg` : '',
      tipoFrete: nfe.modalidadeFrete === 0 ? 'Emitente' :
                 nfe.modalidadeFrete === 1 ? 'Destinatário' :
                 nfe.modalidadeFrete === 2 ? 'Terceiros' : '',
      acoes: renderActions(nfe)
    }));
  };

  return (
    <div className="h-full flex flex-col flex-grow bg-white dark:bg-slate-900 overflow-hidden">
      {/* Header compacto - seguindo padrão do sistema */}
      <div className="px-10 pt-4 pb-1 flex-shrink-0">
        <div className="flex justify-between items-center mb-2">
          <div className="text-lg font-bold text-[#347AB6] dark:text-gray-200">
            Entrada por XML/NFe
          </div>

          {/* Botões */}
          <div className="flex gap-2">
            {canEdit && (
              <>
                {pode('upload-xml') && (
                <Button
                  onClick={() => setIsUploadOpen(true)}
                  className="flex items-center gap-1 px-3 py-2 text-sm h-8 bg-[#347AB6] hover:bg-[#2a5f8f] text-white"
                >
                  <Upload size={18} />
                  Upload XML
                </Button>
                )}

                {pode('gerar-entrada') && (
                <Button
                  onClick={() => {
                    setDropdownStates({}); // fecha qualquer menu Ações aberto
                    setIsGerarEntradaVerdeOpen(true);
                  }}
                  className="flex items-center gap-1 px-3 py-2 text-sm h-8 bg-green-600 hover:bg-green-700 text-white"
                >
                  <Package size={18} />
                  Gerar Entrada
                </Button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Tabela de NFes */}
      <div className="flex-1 min-h-0 min-w-0 px-4 flex flex-col overflow-hidden">
        <DataTablePadrao
          screenKey="entrada-xml-nfe"
          userName={user?.usuario}
          headers={headersTabela}
          rows={formatTableData()}
          meta={meta}
          carregando={loading}
          semColunaDeAcaoPadrao
          persistPerPage={false}
          searchValue={search}
          onSearch={handleSearchChange}
          onSearchBlur={handleSearchBlur}
          onSearchKeyDown={handleSearchKeyDown}
          onPageChange={handlePageChange}
          onPerPageChange={handlePerPageChange}
          onFiltroChange={handleFiltroChange}
          colunasFiltro={colunasDbNFe.map((col) => col.campo)}
          // Status sem filtro de coluna: o filtro é o dropdown "Todos os status".
          colunasSemFiltro={['status']}
          ordenacaoServidor
          onSort={(campo, direcao) => {
            setOrdenacao({ campo, direcao });
            handlePageChange(1);
          }}
          nonsortableColumns={['acoes', 'AÇÕES']}
          mostrarFiltrosSempre
          onExportarExcel={handleExportarExcel}
          searchInputPlaceholder="Buscar por NFe, chave, emitente..."
          columnLabels={colunasDbNFe.reduce(
            (acc, col) => {
              acc[col.campo] = col.label;
              return acc;
            },
            { acoes: 'Ações', AÇÕES: 'Ações' } as Record<string, string>,
          )}
          footerLeftSlot={legendaPosse}
          rowClassName={(row) => {
            const cor = MAPA_COR_LINHA[(row as any).__posse as Posse] ?? '';
            const sel =
              (row as any).__index === linhaSelecionada
                ? `bg-blue-100 dark:bg-blue-900/50 ${CLASSE_LINHA_ATIVA}`
                : '';
            return `${cor} ${sel}`.trim();
          }}
          onRowClick={(row) => setLinhaSelecionada((row as any).__index ?? -1)}
          searchRightSlot={
            <div className="w-44 shrink-0">
              <SelectPadrao
                placeholder="Todos os status"
                value={statusFiltro || 'todos'}
                onValueChange={(v) => {
                  setStatusFiltro(v === 'todos' ? '' : v);
                  handlePageChange(1);
                }}
                options={[
                  { value: 'todos', label: 'Todos os status' },
                  { value: 'recebida', label: 'Recebida' },
                  { value: 'em_andamento', label: 'Em Andamento' },
                  { value: 'associada', label: 'Associada' },
                  { value: 'entrada_gerada', label: 'Entrada Gerada' },
                  { value: 'erro', label: 'Erro' },
                ]}
              />
            </div>
          }
        />
      </div>

      {/* Modais */}
      {isUploadOpen && (
        <UploadXmlModal
          isOpen={isUploadOpen}
          onClose={() => setIsUploadOpen(false)}
          onSuccess={handleUploadSuccess}
          loading={actionLoading}
        />
      )}

      {isGerarEntradaOpen && selectedNFeId && (
        <GerarEntradaModal
          isOpen={isGerarEntradaOpen}
          onClose={() => {
            setIsGerarEntradaOpen(false);
            setSelectedNFeId('');
            setAssociatedItemsData([]);
          }}
          nfeId={selectedNFeId}
          associatedItems={associatedItemsData}
          onConfirm={handleEntradaGerada}
          loading={actionLoading}
        />
      )}

      {viewItem && (
        <ViewNFeModal
          isOpen={!!viewItem}
          nfe={viewItem}
          onClose={() => setViewItem(null)}
        />
      )}

      {processItem && (
        <ProcessNFeModal
          isOpen={!!processItem}
          nfe={processItem}
          onClose={handleCloseProcessModal}
          onSuccess={handleProcessSuccess}
          loading={actionLoading}
        />
      )}

      {configureItem && (
        <ConfirmNFeDataModal
          isOpen={!!configureItem}
          nfe={configureItem}
          onClose={() => setConfigureItem(null)}
          onConfirm={handleConfirmData}
          loading={actionLoading}
        />
      )}

      {itemsAssociationItem && (
        <NFeItemsAssociationModal
          isOpen={!!itemsAssociationItem}
          nfe={itemsAssociationItem}
          onClose={handleCloseItemsAssociationModal}
          onVoltar={handleVoltarParaConfirmacao}
          onComplete={handleItemsAssociationComplete}
          onRefetch={refetch}
          loading={actionLoading}
          userId={user?.codusr || ''}
          userName={user?.usuario || ''}
        />
      )}

      {/* Modal Botão Verde - Processar NFes já Associadas */}
      <GerarEntradaNFeModal
        isOpen={isGerarEntradaVerdeOpen}
        onClose={() => setIsGerarEntradaVerdeOpen(false)}
        onEntradaGerada={(entradaId, numeroEntrada, nfeId) => {
          setIsGerarEntradaVerdeOpen(false);
          updateNFeStatus(nfeId, 'PROCESSADA');
          refetch();
        }}
      />

      {/* Modal Seleção de Pagamentos Antecipados (para NFes não associadas) */}
      {nfeParaAntecipados && (
        <SelecionarPagamentosAntecipados
          isOpen={showSelecionarAntecipados}
          onClose={() => {
            setShowSelecionarAntecipados(false);
            setNfeParaAntecipados(null);
          }}
          nfe={nfeParaAntecipados}
          onProsseguir={handleProsseguirComAntecipados}
          onSemPagamentos={handleSemPagamentosAntecipados}
        />
      )}

      {/* Modal Gerar Cobrança (configuração de pagamento standalone) */}
      {nfeParaCobranca && (
        <ConfiguracaoPagamentoNFeModal
          isOpen={showGerarCobranca}
          onClose={() => {
            setShowGerarCobranca(false);
            setNfeParaCobranca(null);
            setOrdensAntecipadasSelecionadas([]);
            setValorAntecipadoSelecionado(0);
            setValorAntecipadoPagoSelecionado(0);
          }}
          nfeId={nfeParaCobranca.id}
          onSuccess={handleSuccessCobranca}
          userId={user?.codusr || ''}
          userName={user?.usuario || ''}
          ordensAntecipadas={ordensAntecipadasSelecionadas}
          valorAntecipado={valorAntecipadoSelecionado}
          valorAntecipadoPago={valorAntecipadoPagoSelecionado}
        />
      )}

      {/* Modal Gerar Entrada Direta (via dropdown da NFe com associação concluída) */}
      {showGerarEntradaDireta && nfeParaEntradaDireta && (
        <GerarEntradaModal
          isOpen={showGerarEntradaDireta}
          onClose={() => {
            setShowGerarEntradaDireta(false);
            setNfeParaEntradaDireta(null);
            setAssociacoesCarregadas([]);
          }}
          nfeId={nfeParaEntradaDireta.id}
          associatedItems={associacoesCarregadas}
          onConfirm={handleEntradaGeradaDireta}
          loading={carregandoAssociacoes}
        />
      )}

      {/* Modais de confirmação e mensagens */}
      <ConfirmationModal
        isOpen={showDeleteConfirmation}
        onClose={() => setShowDeleteConfirmation(false)}
        onConfirm={handleConfirmDelete}
        title="Confirmar Exclusão"
        message={itemToDelete ? `Deseja realmente excluir a NFe ${itemToDelete.numeroNF}/${itemToDelete.serie}?` : ''}
        type="danger"
        confirmText="Sim, Excluir"
        cancelText="Cancelar"
      />

      <ConfirmationModal
        isOpen={!!itemToLiberar}
        onClose={() => setItemToLiberar(null)}
        onConfirm={() => {
          if (itemToLiberar) handleLiberarNfe(itemToLiberar.id);
          setItemToLiberar(null);
        }}
        title="Liberar NFe"
        message={
          itemToLiberar
            ? `Deseja liberar a NFe ${itemToLiberar.numeroNF}/${itemToLiberar.serie}?\n\nEla ficará disponível para outro usuário processar.`
            : ''
        }
        type="warning"
        confirmText="Sim, Liberar"
        cancelText="Cancelar"
      />

      <ConfirmationModal
        isOpen={!!itemToReabrir}
        onClose={() => !isReabrindo && setItemToReabrir(null)}
        onConfirm={handleConfirmReabrir}
        title="Reabrir Associação"
        message={itemToReabrir ? `A NFe ${itemToReabrir.numeroNF} volta para "Em Andamento" e a tela de associação abre com os itens como estão.

Corrija o produto ou a ordem (lixeira no item e Associar de novo) e conclua outra vez.

Só é possível antes de gerar a entrada e a cobrança.` : ''}
        type="warning"
        confirmText="Sim, Reabrir"
        cancelText="Cancelar"
        loading={isReabrindo}
      />

      <ConfirmationModal
        isOpen={showResetConfirmation}
        onClose={() => !isResetting && setShowResetConfirmation(false)}
        onConfirm={handleConfirmReset}
        title="Resetar NFe (TESTE)"
        message={itemToReset ? `ATENÇÃO: Esta ação irá REMOVER todos os dados da NFe ${itemToReset.numeroNF}/${itemToReset.serie}:\n\n• Associações de itens\n• Entrada de estoque\n• Romaneio e Alocação\n• Pagamentos\n• Histórico\n• Quantidade atendida nas OCs\n• Estoque geral e por armazém\n\nEsta ação NÃO pode ser desfeita. Deseja continuar?` : ''}
        type="danger"
        confirmText="Sim, Resetar"
        cancelText="Cancelar"
        loading={isResetting}
      />

      <MessageModal
        isOpen={showMessage}
        onClose={() => setShowMessage(false)}
        title={messageData.title}
        message={messageData.message}
        type={messageData.type}
      />

      {/* Modal de Filtros Avançados */}
      <NFeFiltrosAvancados
        isOpen={showFiltrosAvancados}
        onClose={() => setShowFiltrosAvancados(false)}
        onApplyFilters={handleApplyAdvancedFilters}
        initialFilters={advancedFilters}
      />

      {/* Modal de Histórico */}
      {nfeParaHistorico && (
        <HistoricoNFeModal
          isOpen={showHistorico}
          onClose={() => {
            setShowHistorico(false);
            setNfeParaHistorico(null);
          }}
          nfeId={nfeParaHistorico.id}
          nfeNumero={nfeParaHistorico.numeroNF}
        />
      )}
    </div>
  );
};