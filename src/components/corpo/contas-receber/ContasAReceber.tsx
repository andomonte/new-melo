'use client';

import { useState, useEffect, useContext, useRef, ChangeEvent } from 'react';
import { useContasReceber, ContaReceber, FiltrosContasReceber } from '@/hooks/useContasReceber';
import { useConfirmarSalvar } from '@/hooks/useConfirmarSalvar';
import DataTableContasPagar from '@/components/common/DataTableContasPagar';
import { AuthContext } from '@/contexts/authContexts';
import { usePode } from '@/hooks/usePode';
import DropdownContasReceber from '@/components/common/DropdownContasReceber';
import { Autocomplete } from '@/components/common/Autocomplete';
import { Meta } from '@/data/common/meta';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import Modal from '@/components/common/Modal';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Plus, CheckCircle, DollarSign, FileText, AlertTriangle, CreditCard, Upload, FileBarChart, Download, Loader2, Search, FileSearch, ChevronDown, MoreHorizontal, X, Columns3, Printer } from 'lucide-react';

// Rótulos dos chips de "filtros ativos" (espelham os campos/operadores do filtro avançado).
const ROTULO_CAMPO_FILTRO: Record<string, string> = {
  cod_receb: 'Número Título', codcli: 'Cód. Cliente', nome_cliente: 'Cliente', cliente: 'Cliente',
  dt_emissao: 'Emissão', dt_venc: 'Vencimento', dt_pgto: 'Pagamento',
  valor_original: 'Valor Original', valor_recebido: 'Valor Recebido',
  nro_doc: 'Nº Documento', cod_fat: 'Fatura', banco: 'Banco', descricao_conta: 'Conta Financeira',
};
const ROTULO_OP_FILTRO: Record<string, string> = {
  'contém': 'contém', igual: '=', diferente: '≠', 'começa': 'começa com', termina: 'termina com',
  maior: '>', maior_igual: '≥', menor: '<', menor_igual: '≤', nulo: 'é nulo', nao_nulo: 'não nulo',
};
import { DefaultButton, AuxButton } from '@/components/common/Buttons';
import Carregamento from '@/utils/carregamento';
import { mascaraInputBRL, desmascarar } from '@/utils/monetario';
import SelectPadrao from '@/components/common/SelectPadrao';
import { OPCOES_FORMA_FATURA, labelFormaFatura } from '@/lib/faturamento/formaFatura';
import { carregarFeriados, getProximoDiaUtil } from '@/components/corpo/vendas/novaVenda/prazo';
import { bancoInternoDbreceb, dropdownDeBancoInterno, nomeBancoPorInterno } from '@/lib/faturamento/bancoCobranca';
import ModalRecebimentoTitulos from '@/components/corpo/contas-receber/ModalRecebimentoTitulos';
import ModalBaixarJuros from '@/components/corpo/contas-receber/ModalBaixarJuros';
import ModalBaixarJurosLote from '@/components/corpo/contas-receber/ModalBaixarJurosLote';
import ModalCancelarAvulsoLote from '@/components/corpo/contas-receber/ModalCancelarAvulsoLote';
import ModalComprovantes from '@/components/corpo/contas-receber/ModalComprovantes';
import ModalConciliacao from '@/components/corpo/contas-receber/ModalConciliacao';
import ModalConsultaAvancadaReceb from '@/components/corpo/contas-receber/ModalConsultaAvancadaReceb';
import { CreditoTemporarioModal } from '@/components/corpo/admin/cadastro/clientes/creditoTemporario/CreditoTemporarioModal';
import ModalAIdentificar from '@/components/corpo/contas-receber/ModalAIdentificar';
import { formatarBRL } from '@/utils/monetario';

// Data local yyyy-MM-dd (sem shift de timezone).
const fmtLocalData = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Banco / Forma de Faturar do Novo Título — fiel ao Delphi (UniContasR) e à cobrança GP.
// value = código do dropdown dbbanco_cobranca (1..9).
const BANCOS_NOVO_TITULO = [
  { value: '1', label: 'BRADESCO' },
  { value: '2', label: 'BANCO DO BRASIL' },
  { value: '3', label: 'ITAÚ' },
  { value: '4', label: 'RURAL' },
  { value: '5', label: 'MELO' },
  { value: '6', label: 'SANTANDER' },
  { value: '7', label: 'SAFRA' },
  { value: '8', label: 'CITIBANK' },
  { value: '9', label: 'CAIXA ECONÔMICA' },
];
/**
 * Banco a gravar na EDIÇÃO do título: o select está no código da dbbanco_cobranca e
 * dbreceb.banco guarda o código interno (ex.: MELO 5 → 9). Sem troca, não envia (mantém
 * o gravado, inclusive código legado que não está na lista).
 */
const bancoParaGravar = (gravado: any, selecionado: string) => {
  const original = gravado == null ? '' : String(gravado).trim();
  if (!selecionado || selecionado === (dropdownDeBancoInterno(original) ?? original)) return undefined;
  return bancoInternoDbreceb(selecionado) ?? selecionado;
};
// RURAL(4)/SAFRA(7)/CITIBANK(8): emissão de boleto suspensa (bloqueia salvar).
const BANCOS_BOLETO_SUSPENSO = new Set(['4', '7', '8']);
// MELO(5): forma só pode ser CARTEIRA(4)/PROMISSÓRIA(3)/RECIBO(1).
const FORMAS_MELO = OPCOES_FORMA_FATURA.filter((o) => ['4', '3', '1'].includes(o.value));

export default function ContasAReceber() {
  const { user } = useContext(AuthContext);
  // Modelo novo de acessos: some a ação que o usuário não tem (os demais: como hoje).
  const pode = usePode('/admin/financeiro/contasAReceber');
  const {
    contasReceber,
    paginacao,
    totaisFiltro,
    carregando,
    erro,
    consultarContasReceber,
    darBaixa,
    retirarBaixa,
    editarConta,
    cancelarConta,
  } = useContasReceber();

  // Confirmação estilizada padrão (modal central) — substitui window.confirm.
  const { pedirConfirmacao, ConfirmacaoSalvarModal } = useConfirmarSalvar();

  // Controle de primeiro carregamento
  const [primeiroCarregamento, setPrimeiroCarregamento] = useState(true);

  // Função para calcular início e fim da semana atual
  const calcularSemanaAtual = () => {
    const hoje = new Date();
    const diaSemana = hoje.getDay();
    const inicioSemana = new Date(hoje);
    inicioSemana.setDate(hoje.getDate() - diaSemana);
    const fimSemana = new Date(inicioSemana);
    fimSemana.setDate(inicioSemana.getDate() + 6);
    return {
      dataInicio: inicioSemana.toISOString().split('T')[0],
      dataFim: fimSemana.toISOString().split('T')[0]
    };
  };

  // Estados para paginação e filtros
  const [paginaAtual, setPaginaAtual] = useState(1);
  const [itensPorPagina, setItensPorPagina] = useState(20);
  const semanaAtual = calcularSemanaAtual();
  const [filtros, setFiltros] = useState<FiltrosContasReceber>({
    data_inicio: semanaAtual.dataInicio,
    data_fim: semanaAtual.dataFim,
  });
  const [termoBusca, setTermoBusca] = useState('');
  const [rangeDataAtivo, setRangeDataAtivoLocal] = useState<'semana' | 'mes' | 'personalizado' | 'todos'>('semana');
  const rangeInteracaoRef = useRef(false);
  const [prefsProntas, setPrefsProntas] = useState(false);

  // Carregar preferência de período ao montar — aplica filtros e libera consulta
  useEffect(() => {
    if (!user?.usuario) {
      setPrefsProntas(true);
      return;
    }
    fetch(`/api/userPreferences?user=${encodeURIComponent(user.usuario)}&screen=contas-a-receber_rangeData`)
      .then(r => r.json())
      .then(data => {
        const hoje = new Date();
        const valor = (data.preferences?.value || 'semana') as 'semana' | 'mes' | 'personalizado' | 'todos';
        setRangeDataAtivoLocal(valor);

        if (valor === 'semana') {
          const s = calcularSemanaAtual();
          setFiltros(prev => ({ ...prev, data_inicio: s.dataInicio, data_fim: s.dataFim }));
        } else if (valor === 'mes') {
          const inicioMes = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
          const fimMes = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0);
          setFiltros(prev => ({ ...prev, data_inicio: inicioMes.toISOString().split('T')[0], data_fim: fimMes.toISOString().split('T')[0] }));
        } else if (valor === 'todos') {
          setFiltros(prev => {
            const { data_inicio, data_fim, ...rest } = prev as any;
            return rest;
          });
        }
      })
      .catch(() => {})
      .finally(() => setPrefsProntas(true));
  }, [user?.usuario]);

  // Wrapper que salva no banco ao mudar (só por interação do usuário)
  const setRangeDataAtivo = (value: 'semana' | 'mes' | 'personalizado' | 'todos') => {
    rangeInteracaoRef.current = true;
    setRangeDataAtivoLocal(value);
    if (user?.usuario) {
      fetch('/api/userPreferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: user.usuario, screen: 'contas-a-receber_rangeData', preferences: { value } }),
      }).catch(() => {});
    }
  };
  const [dataInicioPersonalizada, setDataInicioPersonalizada] = useState('');
  const [dataFimPersonalizada, setDataFimPersonalizada] = useState('');

  // Estados para modais
  const [modalRecebidoAberto, setModalRecebidoAberto] = useState(false);
  const [modalEditarAberto, setModalEditarAberto] = useState(false);
  const [modalCancelarAberto, setModalCancelarAberto] = useState(false);
  const [modalDetalhesAberto, setModalDetalhesAberto] = useState(false);
  const [modalNovaContaAberto, setModalNovaContaAberto] = useState(false);
  const [modalRelatorioAberto, setModalRelatorioAberto] = useState(false);
  const [gerandoRelatorio, setGerandoRelatorio] = useState(false);
  type TipoRelatorio =
    | 'geral'
    | 'por_cliente'
    | 'receber_periodo'
    | 'em_atraso'
    | 'diario_avista'
    | 'recebimento_clientes';
  const [tipoRelatorio, setTipoRelatorio] = useState<TipoRelatorio>('receber_periodo');
  const OPCOES_RELATORIO: { value: TipoRelatorio; label: string; desc: string }[] = [
    { value: 'receber_periodo', label: 'Receber no Período', desc: 'Títulos em aberto por vencimento no período' },
    { value: 'por_cliente', label: 'Receber por Cliente', desc: 'Agrupado por cliente, com subtotais' },
    { value: 'em_atraso', label: 'Em Atraso no Período', desc: 'Títulos vencidos (em aberto) no período' },
    { value: 'diario_avista', label: 'Títulos Diário à Vista', desc: 'Por emissão, com pago/não pago e UF (igual ao Delphi)' },
    { value: 'recebimento_clientes', label: 'Recebimento de Clientes', desc: 'O que foi recebido no período (cliente obrigatório)' },
    { value: 'geral', label: 'Geral (lista)', desc: 'Todos os títulos do período' },
  ];
  // Quais parâmetros cada relatório mostra (fiel aos forms do Delphi).
  // dia_juros = "Com juros até" (dtpJuros) e tarifa = "Tarifa Bancária" existem
  // só na aba "Receber do Cliente"; a aba do período manda vDia = hoje.
  type CamposRel = {
    datas: boolean;
    periodoOpcional?: boolean; // Receber por Cliente: período é opcional
    cliente: boolean;
    clienteObrig?: boolean; // Recebimento de Clientes: cliente obrigatório
    conta: boolean;
    classe: boolean;
    juros: boolean;
    escopo?: boolean; // Em atraso: Todos/Cliente/Vendedor/Órgãos
    pagoNaoPago?: boolean; // Diário à vista
    uf?: boolean; // Diário à vista
    dia_juros?: boolean; // Receber do Cliente: "Com juros até"
    tarifa?: boolean; // Receber do Cliente: tarifa bancária
  };
  const CAMPOS_RELATORIO: Record<TipoRelatorio, CamposRel> = {
    receber_periodo:      { datas: true, cliente: false, conta: true,  classe: true,  juros: true },
    por_cliente:          { datas: true, periodoOpcional: true, cliente: true, conta: false, classe: false, juros: true, dia_juros: true, tarifa: true },
    em_atraso:            { datas: true, cliente: false, conta: false, classe: false, juros: true, escopo: true },
    diario_avista:        { datas: true, cliente: false, conta: false, classe: false, juros: false, pagoNaoPago: true, uf: true },
    recebimento_clientes: { datas: true, cliente: true, clienteObrig: true, conta: false, classe: false, juros: false },
    geral:                { datas: true, cliente: false, conta: false, classe: false, juros: false },
  };
  const hojeStr = () => new Date().toISOString().split('T')[0];
  const [relatParams, setRelatParams] = useState({
    data_inicio: '',
    data_fim: '',
    codcli: '' as string | null,
    cod_conta: '',
    classe_pgto: 'T',
    tx_juros: '8,00',
    codvend: '' as string | null,
    uf: '',
    rec_filtro: '' as '' | 'S' | 'N', // diário à vista: ''=todos, S=pago, N=não pago
    escopo: 'T' as 'T' | 'C' | 'V' | 'O', // em atraso: Todos/Cliente/Vendedor/Órgãos
    periodoAtivo: true, // Receber por Cliente: período é opcional
    ufAtiva: false, // Diário à vista: o combo de UF só vale quando marcado
    autoPecas: true, // Diário à vista: os dois marcados = todos (padrão do Delphi)
    ferramentas: true,
    dia_juros: '',
    tarifa: '',
  });
  // UFs do cadastro (dbuf_n). No Delphi a lista é fixa no formulário.
  const [ufsRelat, setUfsRelat] = useState<{ value: string; label: string }[]>([]);
  useEffect(() => {
    if (!modalRelatorioAberto || ufsRelat.length > 0) return;
    fetch('/api/contas-receber/ufs')
      .then((r) => r.json())
      .then((d) => setUfsRelat(d.ufs || []))
      .catch(() => setUfsRelat([]));
  }, [modalRelatorioAberto, ufsRelat.length]);

  // Checkbox da tarifa — no Delphi, ao marcar já sugere 1,57 (ckCli_TarifaBancClick).
  const [relatTarifaAtiva, setRelatTarifaAtiva] = useState(false);
  // Colunas do relatório (selecionáveis + reordenáveis, persistidas em localStorage).
  const COLS_RELATORIO_DEF: { key: string; label: string }[] = [
    { key: 'nro_doc', label: 'NRO_DOC' }, { key: 'dias', label: 'DIAS' }, { key: 'cliente', label: 'CLIENTE' },
    { key: 'cod_conta', label: 'COD_CONTA' }, { key: 'valor_pgto', label: 'VALOR_PGTO' }, { key: 'valor_juros', label: 'VALOR_JUROS' },
    { key: 'valor_rec', label: 'VALOR_REC' }, { key: 'valor_aberto', label: 'VALOR_ABERTO' }, { key: 'dt_emissao', label: 'DT_EMISSAO' },
    { key: 'dt_venc', label: 'DT_VENC' }, { key: 'parcela', label: 'PARCELA' }, { key: 'tarifa', label: 'TARIFA' }, { key: 'dt_pgto', label: 'DT_PGTO' },
    { key: 'forma_pgto', label: 'FORMA PGTO' }, { key: 'tipo_pgto', label: 'TIPO' },
  ];
  const [relatColunas, setRelatColunas] = useState<{ key: string; label: string; visivel: boolean }[]>(
    COLS_RELATORIO_DEF.map((c) => ({ ...c, visivel: true })),
  );
  const [dragColIdx, setDragColIdx] = useState<number | null>(null);
  const relatColStorageKey = () => `relatColunas_${user?.usuario || 'anon'}`;
  useEffect(() => {
    try {
      const raw = localStorage.getItem(relatColStorageKey());
      if (!raw) return;
      const salvo: { key: string; visivel: boolean }[] = JSON.parse(raw);
      // Reconstrói na ordem salva, garantindo que toda coluna conhecida exista.
      const mapaLabel = new Map(COLS_RELATORIO_DEF.map((c) => [c.key, c.label]));
      const ordenadas = salvo.filter((s) => mapaLabel.has(s.key)).map((s) => ({ key: s.key, label: mapaLabel.get(s.key)!, visivel: s.visivel }));
      for (const c of COLS_RELATORIO_DEF) if (!ordenadas.find((o) => o.key === c.key)) ordenadas.push({ ...c, visivel: true });
      if (ordenadas.length) setRelatColunas(ordenadas);
    } catch {
      /* ignora config inválida */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.usuario]);
  const persistirColunas = (cols: { key: string; label: string; visivel: boolean }[]) => {
    try {
      localStorage.setItem(relatColStorageKey(), JSON.stringify(cols.map((c) => ({ key: c.key, visivel: c.visivel }))));
    } catch {
      /* ignora */
    }
  };
  const moverColuna = (from: number, to: number) => {
    setRelatColunas((prev) => {
      const arr = [...prev];
      const [it] = arr.splice(from, 1);
      arr.splice(to, 0, it);
      persistirColunas(arr);
      return arr;
    });
  };
  const toggleColunaVisivel = (idx: number) => {
    setRelatColunas((prev) => {
      const arr = prev.map((c, i) => (i === idx ? { ...c, visivel: !c.visivel } : c));
      persistirColunas(arr);
      return arr;
    });
  };
  // Preview do relatório na tela + toggle do gerenciador de colunas (fluxo do Contas a Pagar).
  const [relatResultado, setRelatResultado] = useState<{ titulo: string; layout: string; rows: any[] } | null>(null);
  const [mostrarColunasRelat, setMostrarColunasRelat] = useState(false);
  const [modalHistoricoAberto, setModalHistoricoAberto] = useState(false);
  const [modalImportacaoCartao, setModalImportacaoCartao] = useState(false);
  const [contaSelecionada, setContaSelecionada] = useState<ContaReceber | null>(null);
  const [historicoRecebimentos, setHistoricoRecebimentos] = useState<any[]>([]);

  // Estados para nova conta
  const [novaContaDados, setNovaContaDados] = useState({
    codcli: null as string | null,
    rec_cof_id: null as string | null,
    dt_emissao: new Date().toISOString().split('T')[0],
    dt_venc: new Date().toISOString().split('T')[0],
    valor_pgto: 0,
    nro_doc: '',
    tipo: 'R' as string,
    forma_fat: '2' as string,
    banco: '',
    parcelado: false,
    num_parcelas: 1,
    intervalo_dias: 30,
  });

  // Estados para formulário de recebimento
  const [dataRecebimento, setDataRecebimento] = useState('');
  const [valorRecebido, setValorRecebido] = useState('');
  const [valorJuros, setValorJuros] = useState('0');
  const [observacoes, setObservacoes] = useState('');
  const [bancoSelecionado, setBancoSelecionado] = useState('');
  const [formaPgtoReceb, setFormaPgtoReceb] = useState('');
  const [contaSelecionadaReceb, setContaSelecionadaReceb] = useState('');
  const [nroCheque, setNroCheque] = useState('');
  const [codOperadora, setCodOperadora] = useState('');
  const [txCartao, setTxCartao] = useState('');
  const [dtCartao, setDtCartao] = useState('');
  const [parcelaReceb, setParcelaReceb] = useState('');
  const [codDocumentoReceb, setCodDocumentoReceb] = useState('');
  const [codAutorizacaoReceb, setCodAutorizacaoReceb] = useState('');
  const [cmc7Receb, setCmc7Receb] = useState('');
  const [idAutenticacaoReceb, setIdAutenticacaoReceb] = useState('');
  const [exportando, setExportando] = useState(false);
  const [parcelas, setParcelas] = useState<{ dias: number; vencimento: string }[]>([]);
  const [numParcelasInput, setNumParcelasInput] = useState('');

  // Seleção múltipla para Dar Baixa em lote (mesmo cliente).
  const [selecionadosBaixa, setSelecionadosBaixa] = useState<ContaReceber[]>([]);
  const [modalRecebLoteAberto, setModalRecebLoteAberto] = useState(false);
  // Ações em lote sobre os títulos selecionados (barra de seleção múltipla).
  const [modalJurosLoteAberto, setModalJurosLoteAberto] = useState(false);
  const [modalCancelAvulsoLoteAberto, setModalCancelAvulsoLoteAberto] = useState(false);
  // Quantos dos selecionados são avulsos (sem fatura e sem grupo) — habilita o cancelar.
  const avulsosSelecionados = selecionadosBaixa.filter(
    (c) => !c.cod_fat && !c.grupo_pagamento_id,
  ).length;

  // Baixar Juros (liberar taxa) por linha — 1 título.
  const [modalBaixarJurosAberto, setModalBaixarJurosAberto] = useState(false);
  const [contaBaixarJuros, setContaBaixarJuros] = useState<ContaReceber | null>(null);
  const abrirBaixarJuros = (conta: ContaReceber) => {
    setContaBaixarJuros(conta);
    setModalBaixarJurosAberto(true);
  };
  const [modalComprovantesAberto, setModalComprovantesAberto] = useState(false);
  const [comprovanteBuscaInicial, setComprovanteBuscaInicial] = useState('');

  // Abre a tela de Comprovantes já filtrada pelo cliente do título selecionado (se houver).
  const abrirComprovantes = (codcli?: string) => {
    const cod = codcli || (selecionadosBaixa[0]?.codcli ? String(selecionadosBaixa[0].codcli) : '');
    setComprovanteBuscaInicial(cod);
    setModalComprovantesAberto(true);
  };
  const [modalConciliacaoAberto, setModalConciliacaoAberto] = useState(false);
  const [modalAIdentificarAberto, setModalAIdentificarAberto] = useState(false);
  const [modalConsultaAvancadaAberto, setModalConsultaAvancadaAberto] = useState(false);
  const [menuAcoesAberto, setMenuAcoesAberto] = useState(false); // dropdown "Ações" da barra
  const [modalCreditoTempAberto, setModalCreditoTempAberto] = useState(false);

  // Bancos do Novo Título: vêm da dbbanco_cobranca filtrada por ATIVO (mesma fonte do
  // cadastro do cliente). Fallback = lista fixa se a busca falhar.
  const [bancosNovoTitulo, setBancosNovoTitulo] = useState(BANCOS_NOVO_TITULO);
  useEffect(() => {
    fetch('/api/bancos/get?perPage=9999&status=ativo')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const lista = (d?.data || [])
          .map((b: any) => ({ value: String(b.banco), label: b.nome }))
          .filter((b: any) => b.value);
        if (lista.length > 0) setBancosNovoTitulo(lista);
      })
      .catch(() => {});
  }, []);
  const [contasDbconta, setContasDbconta] = useState<{value: string; label: string}[]>([]);

  // Estados para operadoras de cartão
  const [operadoras, setOperadoras] = useState<any[]>([]);
  const [operadoraSelecionada, setOperadoraSelecionada] = useState('');
  const [calculoTarifa, setCalculoTarifa] = useState<any>(null);
  const [numParcela, setNumParcela] = useState('1');
  const [totalParcelas, setTotalParcelas] = useState('1');
  const [modoParcelamento, setModoParcelamento] = useState<'unica' | 'automatico'>('unica');
  const [gerandoParcelas, setGerandoParcelas] = useState(false);

  // Estados para bancos
  const [bancosDisponiveis, setBancosDisponiveis] = useState<{ value: string; label: string; nome: string }[]>([]);

  // Estados para edição de título
  const [dadosEdicao, setDadosEdicao] = useState({
    dt_venc: '',
    dt_emissao: '',
    valor_pgto: '',
    nro_doc: '',
    codcli: '',
    rec_cof_id: '',
    banco: '',
    forma_fat: '',
    tipo: ''
  });

  // Estados para modal de importação de cartão
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [conteudoArquivo, setConteudoArquivo] = useState<string>('');
  const [filialSelecionada, setFilialSelecionada] = useState<string>('TODAS');
  const [importando, setImportando] = useState(false);
  const [conciliando, setConciliando] = useState(false);
  const [resultadoImportacao, setResultadoImportacao] = useState<any>(null);
  const [resultadoConciliacao, setResultadoConciliacao] = useState<any>(null);
  const [previewArquivo, setPreviewArquivo] = useState<string[]>([]);

  // Cabeçalhos da tabela (ordenados seguindo o padrão: Ações, Status, ...)
  const headers = [
    '☑️',                    // seleção múltipla (Dar Baixa em lote)
    'Ações',                 // ações (dropdown / botões)
    'Status',                // status (badge)
    'Número Título',         // cod_receb (interno) — coluna disponível/ocultável
    'Cliente',               // nome_cliente
    'Emissão',               // dt_emissao
    'Vencimento',            // dt_venc
    'Pagamento',             // dt_pgto
    'Valor Original',        // valor_original
    'Valor Recebido',        // valor_recebido
    'Juros',                 // valor_juros (quando aplicável)
    'Nº Documento',          // nro_doc / nro_nf
    'Fatura',                // cod_fat
    'Parcela',               // parcela_atual (X/N)
    'Conta Financeira',      // descricao_conta
    'Banco',                 // banco
    'Observações',           // obs
  ];

  // Recalcular datas quando range muda (só por interação do usuário)
  useEffect(() => {
    if (!rangeInteracaoRef.current) return;
    const hoje = new Date();
    if (rangeDataAtivo === 'semana') {
      const s = calcularSemanaAtual();
      setFiltros(prev => ({ ...prev, data_inicio: s.dataInicio, data_fim: s.dataFim }));
    } else if (rangeDataAtivo === 'mes') {
      const inicioMes = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
      const fimMes = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0);
      setFiltros(prev => ({ ...prev, data_inicio: inicioMes.toISOString().split('T')[0], data_fim: fimMes.toISOString().split('T')[0] }));
    } else if (rangeDataAtivo === 'todos') {
      setFiltros(prev => {
        const { data_inicio, data_fim, ...rest } = prev as any;
        return rest;
      });
    } else if (rangeDataAtivo === 'personalizado' && dataInicioPersonalizada && dataFimPersonalizada) {
      setFiltros(prev => ({ ...prev, data_inicio: dataInicioPersonalizada, data_fim: dataFimPersonalizada }));
    }
    setPaginaAtual(1);
  }, [rangeDataAtivo, dataInicioPersonalizada, dataFimPersonalizada]);

  // Carregar contas (só após preferências carregadas)
  useEffect(() => {
    if (!prefsProntas) return;
    consultarContasReceber(paginaAtual, itensPorPagina, filtros);
  }, [paginaAtual, itensPorPagina, filtros, prefsProntas]);

  // Marca quando o primeiro carregamento terminou (dados da tabela prontos)
  useEffect(() => {
    if (primeiroCarregamento && !carregando && Array.isArray(contasReceber)) {
      // Pequeno delay para garantir que o estado estabilizou
      const t = setTimeout(() => setPrimeiroCarregamento(false), 100);
      return () => clearTimeout(t);
    }
  }, [carregando, contasReceber, primeiroCarregamento]);

  // Carregar contas dbconta
  useEffect(() => {
    fetch('/api/contas-pagar/contas-dbconta')
      .then(res => res.json())
      .then(data => {
        const contas = data.contas || data;
        if (Array.isArray(contas)) {
          setContasDbconta(contas.map((c: any) => ({
            value: c.cod_conta || c.value || '',
            label: c.label || `${c.cod_conta} - ${c.nro_conta || c.nome_conta || ''}`
          })));
        }
      })
      .catch(err => console.error('Erro ao carregar contas:', err));
  }, []);

  // Carregar operadoras de cartão
  useEffect(() => {
    fetch('/api/operadoras')
      .then(res => res.json())
      .then(data => {
        if (Array.isArray(data)) {
          setOperadoras(data);
        }
      })
      .catch(err => console.error('Erro ao carregar operadoras:', err));
  }, []);

  // Carregar bancos disponíveis
  useEffect(() => {
    async function carregarBancos() {
      try {
        const response = await fetch('/api/contas-receber/bancos');
        if (response.ok) {
          const data = await response.json();
          setBancosDisponiveis(data.bancos || []);
        } else {
          console.error('Erro ao buscar bancos:', await response.text());
          toast.error('Erro ao carregar lista de bancos');
        }
      } catch (error) {
        console.error('Erro ao buscar bancos:', error);
        toast.error('Erro ao carregar lista de bancos');
      }
    }
    carregarBancos();
  }, []);

  // Calcular tarifa quando operadora ou valor mudar
  useEffect(() => {
    if (operadoraSelecionada && valorRecebido && totalParcelas && (formaPgtoReceb === '005' || formaPgtoReceb === '006')) {
      const valorNum = desmascarar(valorRecebido);
      if (valorNum > 0) {
        fetch('/api/operadoras/calcular-tarifa', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            codopera: operadoraSelecionada,
            valorTotal: valorNum,
            numParcelas: parseInt(totalParcelas)
          })
        })
          .then(res => res.json())
          .then(data => {
            if (!data.error) {
              setCalculoTarifa(data);
              setTxCartao(data.taxaPercentual.toString());
            }
          })
          .catch(err => console.error('Erro ao calcular tarifa:', err));
      }
    } else {
      setCalculoTarifa(null);
    }
  }, [operadoraSelecionada, valorRecebido, totalParcelas, formaPgtoReceb]);

  // Função auxiliar para formatar valor para input
  const formatarValorParaInput = (valor: number): string => {
    return valor.toFixed(2).replace('.', ',');
  };

  // Função auxiliar para converter valor formatado para número
  const valorFormatadoParaNumero = (valorStr: string): number => {
    const valorLimpo = valorStr.replace(/[^\d,]/g, '').replace(',', '.');
    return parseFloat(valorLimpo) || 0;
  };

  // Funções de formatação
  const formatarMoeda = (valor: number) => {
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    }).format(valor);
  };

  // Formata data-only (DATE) sem shift de fuso: 'YYYY-MM-DD'|ISO -> 'DD/MM/YYYY'.
  // NÃO usar new Date(iso), que interpreta como UTC e recua 1 dia em America/Manaus (UTC-4).
  const formatarData = (data: string | null) => {
    if (!data) return '-';
    const s = String(data).slice(0, 10);
    const [y, m, d] = s.split('-');
    return y && m && d ? `${d}/${m}/${y}` : new Date(data).toLocaleDateString('pt-BR');
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'recebido':
        return <Badge className="bg-green-500 hover:bg-green-600 text-[10px]">Recebido</Badge>;
      case 'recebido_parcial':
        return <Badge className="bg-blue-500 hover:bg-blue-600 text-[10px]">Recebido Parcial</Badge>;
      case 'cancelado':
        return <Badge className="bg-red-500 hover:bg-red-600 text-[10px]">Cancelado</Badge>;
      case 'vencido':
        return <Badge className="bg-orange-500 hover:bg-orange-600 text-[10px]">Vencido</Badge>;
      default:
        return <Badge className="bg-yellow-500 hover:bg-yellow-600 text-[10px]">Pendente</Badge>;
    }
  };

  // ---- Seleção múltipla para Dar Baixa (recebimento em lote) ----
  const podeReceberTitulo = (c: ContaReceber) =>
    c.cancel !== 'S' && c.status !== 'recebido' && c.status !== 'cancelado';

  const estaSelecionadoBaixa = (c: ContaReceber) =>
    selecionadosBaixa.some((x) => x.cod_receb === c.cod_receb);

  // Seleção LIVRE: qualquer título aberto pode ser marcado, inclusive de clientes
  // diferentes (ex.: mesma empresa com 2 cadastros/códigos). Cada ação valida seu
  // próprio escopo: "Dar Baixa" exige 1 cliente (regra do Caixa/Delphi); "Baixar
  // juros" e "Cancelar avulso" em lote funcionam entre clientes.
  const bloqueadoParaBaixa = (_c: ContaReceber) => false;

  const toggleSelecionadoBaixa = (conta: ContaReceber) => {
    if (!podeReceberTitulo(conta)) {
      toast.error('Este título não pode ser selecionado (já recebido ou cancelado).');
      return;
    }
    const ja = estaSelecionadoBaixa(conta);
    setSelecionadosBaixa((prev) =>
      ja ? prev.filter((x) => x.cod_receb !== conta.cod_receb) : [...prev, conta],
    );
  };

  const totalSelecionadoBaixa = selecionadosBaixa.reduce(
    (s, c) => s + Math.max(0, Number(c.valor_original || 0) - Number(c.valor_recebido || 0)),
    0,
  );

  // "Dar Baixa" (recebimento) exige 1 cliente e cartão (forma_fat=6) isolado — regra
  // do Caixa/Delphi. Com seleção mista, o botão de Dar Baixa fica desabilitado.
  const clientesSelecionados = new Set(selecionadosBaixa.map((c) => String(c.codcli)));
  const temCartaoSelecionado = selecionadosBaixa.some((c) => String(c.forma_fat) === '6');
  const podeDarBaixaLote =
    selecionadosBaixa.length > 0 &&
    clientesSelecionados.size === 1 &&
    !(temCartaoSelecionado && selecionadosBaixa.length > 1);

  // Selecionar tudo / Desmarcar tudo (itens do menu "Opções"). Marca todos os
  // títulos carregados na página que são selecionáveis (não recebidos/cancelados).
  const selecionarTodosRecebiveis = () => {
    const selecionaveis = (contasReceber || []).filter(podeReceberTitulo);
    if (selecionaveis.length === 0) {
      toast.info('Nenhum título selecionável nesta página.');
      return;
    }
    setSelecionadosBaixa(selecionaveis);
  };

  // Preparar dados da tabela (seguindo estrutura do legado)
  const prepararDadosTabela = () => {
    // Criar mapa de bancos para lookup rápido

    return contasReceber.map((conta) => {
      // Adicionar nome_banco à conta se disponível
      const contaComNomeBanco = {
        ...conta,
        // Nome pelo código INTERNO do dbreceb.banco (ex.: 9→MELO); dbbanco não casa aqui.
        nome_banco: nomeBancoPorInterno(conta.banco)
      };

      // Vencido = venc ESTRITAMENTE antes de hoje (comparação de datas-only, sem shift de fuso).
      // Título que vence HOJE não é vencido (paridade com o status da API: dt_venc < CURRENT_DATE).
      const vencStr = contaComNomeBanco.dt_venc ? String(contaComNomeBanco.dt_venc).slice(0, 10) : '';
      const vencido = !!vencStr && vencStr < fmtLocalData(new Date()) && contaComNomeBanco.status !== 'recebido' && contaComNomeBanco.status !== 'cancelado';

      // Retornar array na ordem dos headers (☑️, Ações, Status, ...)
      const _linha: any[] = [
        // Seleção (checkbox) — só para títulos recebíveis
        <input
          key={`sel-${conta.cod_receb}`}
          type="checkbox"
          checked={estaSelecionadoBaixa(conta)}
          disabled={!podeReceberTitulo(conta) || bloqueadoParaBaixa(conta)}
          onChange={() => toggleSelecionadoBaixa(conta)}
          className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
          title={
            !podeReceberTitulo(conta)
              ? 'Título não recebível'
              : bloqueadoParaBaixa(conta)
              ? 'Título de outro cliente — só é possível receber do mesmo cliente'
              : 'Selecionar para dar baixa'
          }
        />,

        // Ações
        <DropdownContasReceber
          key={`acoes-${conta.cod_receb}`}
          conta={conta}
          onVisualizarClick={() => abrirModalDetalhes(conta)}
          onRetirarBaixaClick={() => handleRetirarBaixa(conta)}
          onEditarClick={() => abrirModalEditar(conta)}
          onCancelarClick={() => abrirModalCancelar(conta)}
          onHistoricoClick={() => abrirModalHistorico(conta)}
          onVerCartaoClick={conta.tem_cartao ? () => visualizarDetalhesCartao(conta) : undefined}
          onComprovantesClick={() => abrirComprovantes(conta.nro_doc || (conta.codcli ? String(conta.codcli) : ''))}
          onBaixarJurosClick={() => abrirBaixarJuros(conta)}
        />,

        // Status
        <div key={`status-${conta.cod_receb}`} className="flex items-center">{getStatusBadge(conta.status)}</div>,

        // Número Título (cód. interno) — coluna disponível; o usuário pode ocultar em "Colunas"
        <span key={`titulo-${conta.cod_receb}`} className="font-mono text-xs text-gray-500">
          {conta.cod_receb}
        </span>,

        // Cliente
        <div key={`cliente-${conta.cod_receb}`} className="min-w-[180px]">
          <span className="text-xs text-gray-900 dark:text-white">
            {conta.codcli ? `${conta.codcli} - ` : ''}{conta.nome_cliente}
          </span>
        </div>,

        // Emissão
        <span key={`emissao-${conta.cod_receb}`} className="text-xs text-gray-900 dark:text-white">{formatarData(conta.dt_emissao)}</span>,

        // Vencimento
        <span key={`venc-${conta.cod_receb}`} className={vencido ? 'text-xs text-red-600 font-semibold' : 'text-xs text-gray-900 dark:text-white'}>
          {formatarData(conta.dt_venc)}
          {vencido && <div className="text-[10px] text-red-500">Vencido</div>}
        </span>,

        // Pagamento
        <span key={`pgto-${conta.cod_receb}`} className="text-xs text-gray-900 dark:text-white">{conta.dt_pgto ? formatarData(conta.dt_pgto) : '-'}</span>,

        // Valor Original
        <span key={`valor-original-${conta.cod_receb}`} className="font-mono text-xs">{formatarMoeda(conta.valor_original)}</span>,

        // Valor Recebido
        <span key={`valor-recebido-${conta.cod_receb}`} className={`font-mono text-xs ${conta.valor_recebido > 0 ? 'text-green-600' : 'text-gray-400'}`}>{conta.valor_recebido > 0 ? formatarMoeda(conta.valor_recebido) : '-'}</span>,

        // Juros (se houver)
        <span key={`juros-${conta.cod_receb}`} className="text-xs text-gray-900 dark:text-white">{(conta as any).valor_juros ? formatarMoeda((conta as any).valor_juros) : '-'}</span>,

        // Nº Documento — troca o sufixo de parcela em letra (A/B/C…) pela fração ("1/3")
        <span key={`doc-${conta.cod_receb}`} className="text-xs font-mono text-gray-900 dark:text-white">
          {conta.nro_doc
            ? (conta.eh_parcelada && conta.parcela_atual
                ? conta.nro_doc.replace(/[A-Za-z]$/, '') + '/' + conta.parcela_atual
                : conta.nro_doc)
            : '-'}
        </span>,

        // Fatura
        <span key={`fat-${conta.cod_receb}`} className="text-xs font-mono text-gray-900 dark:text-white">{conta.cod_fat || '-'}</span>,

        // Parcela (X/N — títulos da mesma fatura são as parcelas)
        <span
          key={`parcela-${conta.cod_receb}`}
          className={`text-xs font-mono tabular-nums ${conta.eh_parcelada ? 'text-gray-900 dark:text-white font-semibold' : 'text-gray-400'}`}
        >
          {conta.parcela_atual || '-'}
        </span>,

        // Conta Financeira
        <span key={`conta-fin-${conta.cod_receb}`} className="text-xs text-gray-900 dark:text-white">{conta.descricao_conta || '-'}</span>,

        // Banco
        (
          <span className="text-xs">
            {contaComNomeBanco.banco ? (
              <>
                <span className="font-mono text-xs text-gray-500 dark:text-gray-400">{contaComNomeBanco.banco}</span>
                {contaComNomeBanco.nome_banco && (
                  <>
                    {" - "}
                    <span className="text-gray-900 dark:text-white">{contaComNomeBanco.nome_banco}</span>
                  </>
                )}
              </>
            ) : '-'}
          </span>
        ),

        // Observações
        <div key={`obs-${conta.cod_receb}`} className="text-xs text-gray-700 dark:text-gray-300 truncate max-w-[180px]">{conta.obs || '-'}</div>,
      ];
      // Valores crus das colunas somáveis (linha de subtotal do DataTable)
      (_linha as any)._valores = {
        'Valor Original': Number(conta.valor_original) || 0,
        'Valor Recebido': Number(conta.valor_recebido) || 0,
      };
      return _linha;
    });
  };

  // Funções para abrir modais
  const abrirModalRecebido = (conta: ContaReceber) => {
    setContaSelecionada(conta);
    setDataRecebimento(new Date().toISOString().split('T')[0]);
    // Calcular saldo restante (valor original - valor já recebido)
    const saldoRestante = conta.valor_original - (conta.valor_recebido || 0);
    setValorRecebido(formatarValorParaInput(saldoRestante));
    setValorJuros('0');
    setObservacoes('');
    setBancoSelecionado('');
    setFormaPgtoReceb('');
    setContaSelecionadaReceb('');
    setNroCheque('');
    setCodOperadora('');
    setTxCartao('');
    setDtCartao('');
    setParcelaReceb('');
    setCodDocumentoReceb('');
    setCodAutorizacaoReceb('');
    setCmc7Receb('');
    setIdAutenticacaoReceb('');
    // Limpar estados de cartão
    setOperadoraSelecionada('');
    setCalculoTarifa(null);
    setNumParcela('1');
    setTotalParcelas('1');
    setModoParcelamento('unica');
    setGerandoParcelas(false);
    setModalRecebidoAberto(true);
  };

  const abrirModalEditar = (conta: ContaReceber) => {
    setContaSelecionada(conta);
    
    // Popular dados de edição com valores atuais
    setDadosEdicao({
      dt_venc: conta.dt_venc ? new Date(conta.dt_venc).toISOString().split('T')[0] : '',
      dt_emissao: conta.dt_emissao ? new Date(conta.dt_emissao).toISOString().split('T')[0] : '',
      valor_pgto: mascaraInputBRL(String(Math.round(Number(conta.valor_original || 0) * 100))),
      nro_doc: conta.nro_doc || '',
      codcli: conta.codcli?.toString() || '',
      rec_cof_id: conta.rec_cof_id?.toString() || '',
      // dbreceb.banco guarda o código INTERNO (9 = MELO); o select usa o código da
      // dbbanco_cobranca (5 = MELO). Converte aqui e de volta ao salvar (handleEditar).
      banco: dropdownDeBancoInterno(conta.banco) ?? (conta.banco?.toString() || ''),
      forma_fat: conta.forma_fat?.toString() || '',
      tipo: conta.tipo?.toString() || ''
    });

    setModalEditarAberto(true);
  };

  const handleEditar = async () => {
    if (!contaSelecionada) return;

    try {
      await editarConta(contaSelecionada.cod_receb, {
        dt_venc: dadosEdicao.dt_venc || undefined,
        dt_emissao: dadosEdicao.dt_emissao || undefined,
        valor_pgto: desmascarar(dadosEdicao.valor_pgto) || undefined,
        nro_doc: dadosEdicao.nro_doc || undefined,
        codcli: dadosEdicao.codcli ? parseInt(dadosEdicao.codcli) : undefined,
        rec_cof_id: dadosEdicao.rec_cof_id ? parseInt(dadosEdicao.rec_cof_id) : undefined,
        banco: bancoParaGravar(contaSelecionada.banco, dadosEdicao.banco),
        forma_fat: dadosEdicao.forma_fat || undefined,
        tipo: dadosEdicao.tipo || undefined
      });

      toast.success('Título atualizado com sucesso!', {
        position: 'top-right',
      });

      setModalEditarAberto(false);
      consultarContasReceber(paginaAtual, itensPorPagina, filtros);
    } catch (error: any) {
      toast.error(error.message || 'Erro ao editar título', {
        position: 'top-right',
      });
    }
  };

  const abrirModalCancelar = (conta: ContaReceber) => {
    setContaSelecionada(conta);
    setModalCancelarAberto(true);
  };

  const abrirModalDetalhes = (conta: ContaReceber) => {
    // Nome do banco pelo código interno (dbreceb.banco), ex.: 9→MELO.
    const contaComNomeBanco = {
      ...conta,
      nome_banco: nomeBancoPorInterno(conta.banco)
    };
    setContaSelecionada(contaComNomeBanco);
    setModalDetalhesAberto(true);
  };

  const abrirModalHistorico = async (conta: ContaReceber) => {
    setContaSelecionada(conta);
    setModalHistoricoAberto(true);
    setHistoricoRecebimentos([]);
    
    try {
      // Buscar histórico de recebimentos do título
      const response = await fetch(`/api/contas-receber/${conta.cod_receb}/historico`);
      if (!response.ok) throw new Error('Erro ao carregar histórico');
      
      const data = await response.json();
      setHistoricoRecebimentos(data.historico || []);
    } catch (error: any) {
      console.error('Erro ao buscar histórico:', error);
      toast.error('Erro ao carregar histórico de recebimentos deste título');
    }
  };

  const visualizarDetalhesCartao = (conta: ContaReceber) => {
    toast.info(`Transação de cartão: ${conta.car_nrodocumento || 'N/A'}`);
  };

  const handleRetirarBaixa = (conta: ContaReceber) => {
    pedirConfirmacao(
      async () => {
        try {
          const r = await retirarBaixa(conta.cod_receb, 'Reversão solicitada pelo usuário');
          toast.success('Baixa retirada com sucesso!');
          if (r?.aviso) toast.warning(r.aviso, { duration: 12000 });
          // Recarregar dados
          await consultarContasReceber(paginaAtual, itensPorPagina, filtros);
        } catch (error: any) {
          toast.error(`Erro ao retirar baixa: ${error.message}`);
        }
      },
      {
        title: 'Retirar baixa',
        message: `Retirar a baixa do título ${conta.cod_receb}? Ele volta a ficar em aberto e o valor retorna ao débito do cliente.`,
        type: 'warning',
        confirmText: 'Sim, retirar',
        cancelText: 'Cancelar',
      },
    );
  };

  const handleDarBaixa = async () => {
    if (!contaSelecionada) return;

    // Validações
    if (!dataRecebimento) {
      toast.error('Informe a data de recebimento');
      return;
    }
    if (!valorRecebido || desmascarar(valorRecebido) <= 0) {
      toast.error('Informe um valor válido');
      return;
    }
    if (!formaPgtoReceb) {
      toast.error('Selecione a forma de pagamento');
      return;
    }
    if (!contaSelecionadaReceb) {
      toast.error('Selecione a conta');
      return;
    }
    
    // Validações específicas para cartão
    if (formaPgtoReceb === '005' || formaPgtoReceb === '006') {
      if (!operadoraSelecionada) {
        toast.error('Selecione a operadora do cartão');
        return;
      }
      if (!totalParcelas || parseInt(totalParcelas) < 1) {
        toast.error('Informe o total de parcelas');
        return;
      }
      if (!numParcela || parseInt(numParcela) < 1) {
        toast.error('Informe o número desta parcela');
        return;
      }
      if (parseInt(numParcela) > parseInt(totalParcelas)) {
        toast.error('Número da parcela não pode ser maior que o total');
        return;
      }
    }

    try {
      const valorRecebidoNum = desmascarar(valorRecebido);
      const valorJurosNum = desmascarar(valorJuros) || 0;

      await darBaixa(contaSelecionada.cod_receb, {
        dt_receb: dataRecebimento,
        dt_venc: contaSelecionada.dt_venc || undefined,
        dt_emissao: contaSelecionada.dt_emissao || undefined,
        valor_recebido: valorRecebidoNum,
        valor_juros: valorJurosNum,
        obs: observacoes,
        banco: bancoSelecionado || null,
        cod_conta: contaSelecionadaReceb || null,
        cof_id: contaSelecionada.rec_cof_id ? String(contaSelecionada.rec_cof_id) : null,
        forma_pgto: formaPgtoReceb || null,
        nro_cheque: nroCheque || undefined,
        nome: observacoes || contaSelecionada.nome_cliente || null,
        cod_operadora: operadoraSelecionada || codOperadora || null,
        tx_cartao: txCartao || null,
        dt_cartao: dtCartao || null,
        parcela: parcelaReceb || null,
        num_parcela: numParcela ? parseInt(numParcela) : undefined,
        total_parcelas: totalParcelas ? parseInt(totalParcelas) : undefined,
        cod_documento: codDocumentoReceb || null,
        cod_autorizacao: codAutorizacaoReceb || null,
        cmc7: cmc7Receb || null,
        id_autenticacao: idAutenticacaoReceb || null,
        caixa: contaSelecionada.grupo_pagamento_id ? String(contaSelecionada.grupo_pagamento_id) : null,
      });

      toast.success('Baixa realizada com sucesso!');
      setModalRecebidoAberto(false);
      
      // Recarregar dados
      await consultarContasReceber(paginaAtual, itensPorPagina, filtros);
    } catch (error: any) {
      toast.error(`Erro ao dar baixa: ${error.message}`);
    }
  };

  const handleGerarParcelasCartao = async () => {
    if (!contaSelecionada) return;

    // Validações
    if (!operadoraSelecionada) {
      toast.error('Selecione a operadora do cartão');
      return;
    }
    if (!totalParcelas || parseInt(totalParcelas) < 2) {
      toast.error('Para parcelamento automático, informe pelo menos 2 parcelas');
      return;
    }
    if (!valorRecebido || desmascarar(valorRecebido) <= 0) {
      toast.error('Informe o valor total');
      return;
    }

    try {
      setGerandoParcelas(true);
      const valorNum = desmascarar(valorRecebido);

      const response = await fetch('/api/contas-receber/gerar-parcelas-cartao', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cod_receb: contaSelecionada.cod_receb,
          codopera: operadoraSelecionada,
          valorTotal: valorNum,
          numParcelas: parseInt(totalParcelas),
          dt_base: dataRecebimento || new Date().toISOString().split('T')[0],
          cod_autorizacao: codAutorizacaoReceb || null,
          username: 'SYSTEM'
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Erro ao gerar parcelas');
      }

      toast.success(`✅ ${data.mensagem}`, {
        description: `Valor líquido: R$ ${data.resumo.valorLiquido.toFixed(2)} | Taxa: ${data.resumo.taxaPercentual}%`
      });

      setModalRecebidoAberto(false);

      // Recarregar dados
      await consultarContasReceber(paginaAtual, itensPorPagina, filtros);
    } catch (error: any) {
      toast.error(`Erro ao gerar parcelas: ${error.message}`);
    } finally {
      setGerandoParcelas(false);
    }
  };

  const handleCancelar = async (motivo: string) => {
    if (!contaSelecionada) return;

    try {
      await cancelarConta(
        contaSelecionada.cod_receb,
        motivo,
        user?.usuario || user?.codusr || '',
      );
      toast.success('Título cancelado com sucesso!');
      setModalCancelarAberto(false);
      
      // Recarregar dados
      await consultarContasReceber(paginaAtual, itensPorPagina, filtros);
    } catch (error: any) {
      toast.error(`Erro ao cancelar título: ${error.message}`);
    }
  };

  // Função para gerar relatório (PDF ou Excel)
  // Monta os parâmetros próprios do relatório (fiel aos forms do Delphi).
  // Usado tanto no download (PDF/Excel) quanto no preview — fonte única.
  const anexarParamsRelatorio = (params: URLSearchParams) => {
    const campos = CAMPOS_RELATORIO[tipoRelatorio];
    // Datas — em "Receber por Cliente" o período é opcional (checkbox).
    const enviaDatas = campos.datas && (!campos.periodoOpcional || relatParams.periodoAtivo);
    if (enviaDatas) {
      if (relatParams.data_inicio) params.append('data_inicio', relatParams.data_inicio);
      if (relatParams.data_fim) params.append('data_fim', relatParams.data_fim);
    }
    if (campos.cliente && relatParams.codcli) params.append('codcli', String(relatParams.codcli));
    if (campos.conta && relatParams.cod_conta.trim()) params.append('cod_conta', relatParams.cod_conta.trim());
    if (campos.classe && relatParams.classe_pgto && relatParams.classe_pgto !== 'T') {
      params.append('classe_pgto', relatParams.classe_pgto);
    }
    if (campos.juros && relatParams.tx_juros.trim()) params.append('tx_juros', relatParams.tx_juros.trim());
    // Em atraso: escopo Todos/Cliente/Vendedor/Órgãos.
    if (campos.escopo) {
      if (relatParams.escopo === 'C' && relatParams.codcli) params.append('codcli', String(relatParams.codcli));
      else if (relatParams.escopo === 'V' && relatParams.codvend) params.append('codvend', String(relatParams.codvend));
      else if (relatParams.escopo === 'O') params.append('orgaos', 'S');
    }
    // Diário à vista: pago/não pago + UF.
    if (campos.pagoNaoPago && relatParams.rec_filtro) params.append('rec_filtro', relatParams.rec_filtro);
    if (campos.uf && relatParams.ufAtiva && relatParams.uf.trim()) {
      params.append('uf', relatParams.uf.trim().toUpperCase());
    }
    // Auto Peças / Ferramentas: os dois marcados (ou nenhum) = todos.
    if (campos.pagoNaoPago) {
      const { autoPecas, ferramentas } = relatParams;
      if (autoPecas && !ferramentas) params.append('ramo', 'A');
      else if (!autoPecas && ferramentas) params.append('ramo', 'F');
    }
    // Receber do Cliente: "Com juros até" (vDia) e tarifa bancária.
    if (campos.dia_juros && relatParams.dia_juros) params.append('dia_juros', relatParams.dia_juros);
    if (campos.tarifa && relatTarifaAtiva && relatParams.tarifa.trim()) {
      params.append('tarifa', relatParams.tarifa.trim());
    }
  };

  // Validação dos parâmetros obrigatórios (ex.: Recebimento de Clientes exige cliente).
  const validarParamsRelatorio = (): boolean => {
    const campos = CAMPOS_RELATORIO[tipoRelatorio];
    if (campos.clienteObrig && !relatParams.codcli) {
      toast.error('Selecione o cliente para este relatório.');
      return false;
    }
    return true;
  };

  const handleGerarRelatorio = async (formato: 'pdf' | 'excel') => {
    try {
      if (!validarParamsRelatorio()) return;
      setGerandoRelatorio(true);
      const params = new URLSearchParams();
      params.append('formato', formato);
      params.append('tipo', tipoRelatorio);
      anexarParamsRelatorio(params);

      // Colunas selecionadas (na ordem escolhida).
      const colunasSel = relatColunas.filter((c) => c.visivel).map((c) => c.key);
      if (colunasSel.length === 0) {
        toast.error('Selecione ao menos uma coluna.');
        setGerandoRelatorio(false);
        return;
      }
      params.append('colunas', colunasSel.join(','));

      const response = await fetch(`/api/contas-receber/relatorio?${params.toString()}`);
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || 'Erro ao gerar relatório');
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const nomeArquivo = `contas_receber_${tipoRelatorio}`;
      a.download = formato === 'pdf' ? `${nomeArquivo}.pdf` : `${nomeArquivo}.xlsx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);

      toast.success(`Relatório ${formato.toUpperCase()} gerado com sucesso!`);
    } catch (error: any) {
      console.error('Erro ao gerar relatório:', error);
      toast.error(error.message || 'Erro ao gerar relatório');
    } finally {
      setGerandoRelatorio(false);
    }
  };

  // ── Preview na tela + Imprimir (fluxo igual ao Contas a Pagar) ──
  const TIPO_COL_REL: Record<string, 'text' | 'num' | 'money' | 'date'> = {
    nro_doc: 'text', dias: 'num', cliente: 'text', cod_conta: 'text', valor_pgto: 'money',
    valor_juros: 'money', valor_rec: 'money', valor_aberto: 'money', dt_emissao: 'date',
    dt_venc: 'date', parcela: 'text', tarifa: 'money', dt_pgto: 'date',
  };
  const MONEY_KEYS_REL = ['valor_pgto', 'valor_juros', 'valor_rec', 'valor_aberto', 'tarifa'];
  const brlRel = (v: any) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtDataRel = (d: any) => { if (!d) return '—'; const dt = new Date(d); return isNaN(dt.getTime()) ? '—' : dt.toLocaleDateString('pt-BR'); };
  const valorColRel = (key: string, row: any) => {
    const t = TIPO_COL_REL[key]; const v = row[key];
    if (t === 'money') return brlRel(v);
    if (t === 'date') return fmtDataRel(v);
    return v == null ? '' : String(v);
  };
  const colunasVisiveisRel = () => relatColunas.filter((c) => c.visivel);
  // Agrupa por cliente quando layout='por_cliente'; senão um grupo único (lista).
  // layout 'por_cliente' agrupa por cliente (aba "Receber do Cliente" do Delphi)
  // e 'por_dia' por vencimento, com "TOTAL DIA" — é o GeraRxReceberPeriodo.
  const agruparRelat = (rows: any[], layout: string) => {
    const somaGrupo = () => Object.fromEntries(MONEY_KEYS_REL.map((k) => [k, 0])) as Record<string, number>;
    if (layout !== 'por_cliente' && layout !== 'por_dia') {
      const sub = somaGrupo();
      rows.forEach((r) => MONEY_KEYS_REL.forEach((k) => (sub[k] += Number(r[k] || 0))));
      return { grupos: [{ rotulo: null as string | null, linhas: rows, sub }], total: sub, qtd: rows.length };
    }
    const porDia = layout === 'por_dia';
    const mapa = new Map<string, { rotulo: string; linhas: any[]; sub: Record<string, number> }>();
    const total = somaGrupo();
    for (const r of rows) {
      const chave = porDia
        ? (r.dt_venc ? String(r.dt_venc).slice(0, 10) : '—')
        : String(r.cliente || '—');
      if (!mapa.has(chave)) {
        const rotulo = porDia ? `DIA: ${chave.split('-').reverse().join('/')}` : chave;
        mapa.set(chave, { rotulo, linhas: [], sub: somaGrupo() });
      }
      const g = mapa.get(chave)!;
      g.linhas.push(r);
      MONEY_KEYS_REL.forEach((k) => { g.sub[k] += Number(r[k] || 0); total[k] += Number(r[k] || 0); });
    }
    // por_dia: ordena os grupos por data. por_cliente: o servidor já envia as
    // linhas por NOME do cliente (cliente_nome ASC), então preservamos a ordem
    // de inserção dos grupos (antes reordenava pela chave "cod nome" = código).
    const grupos = porDia
      ? Array.from(mapa.entries()).sort((a, b) => a[0].localeCompare(b[0])).map(([, g]) => g)
      : Array.from(mapa.values());
    return { grupos, total, qtd: rows.length };
  };

  const gerarPreviewRelatorio = async () => {
    try {
      if (!validarParamsRelatorio()) return;
      setGerandoRelatorio(true);
      setRelatResultado(null);
      const params = new URLSearchParams();
      params.append('formato', 'json');
      params.append('tipo', tipoRelatorio);
      anexarParamsRelatorio(params);
      const colunasSel = relatColunas.filter((c) => c.visivel).map((c) => c.key);
      if (colunasSel.length === 0) { toast.error('Selecione ao menos uma coluna.'); setGerandoRelatorio(false); return; }
      params.append('colunas', colunasSel.join(','));
      const r = await fetch(`/api/contas-receber/relatorio?${params.toString()}`);
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || data.erro || 'Erro ao gerar relatório');
      setRelatResultado(data);
      if (!data.rows?.length) toast.info('Nenhum registro para os filtros informados.');
    } catch (e: any) {
      toast.error(e.message || 'Erro ao gerar relatório');
    } finally {
      setGerandoRelatorio(false);
    }
  };

  const imprimirRelatorio = () => {
    if (!relatResultado) return;
    const cols = colunasVisiveisRel();
    const { grupos, total, qtd } = agruparRelat(relatResultado.rows, relatResultado.layout);
    const w = window.open('', '_blank', 'width=1200,height=800');
    if (!w) { toast.error('Permita pop-ups para imprimir.'); return; }
    const th = cols.map((c) => `<th class="${TIPO_COL_REL[c.key] === 'money' || TIPO_COL_REL[c.key] === 'num' ? 'n' : ''}">${c.label}</th>`).join('');
    const tdLinha = (row: any) => `<tr>${cols.map((c) => `<td class="${TIPO_COL_REL[c.key] === 'money' || TIPO_COL_REL[c.key] === 'num' ? 'n' : ''}">${valorColRel(c.key, row)}</td>`).join('')}</tr>`;
    const linhaResumo = (sub: Record<string, number>, label: string, cls: string) => {
      let feito = false;
      return `<tr class="${cls}">${cols.map((c, i) => {
        if (MONEY_KEYS_REL.includes(c.key)) return `<td class="n">${brlRel(sub[c.key])}</td>`;
        if (i === 0 && !feito) { feito = true; return `<td>${label}</td>`; }
        return '<td></td>';
      }).join('')}</tr>`;
    };
    const corpo = grupos.map((g) => `
      ${g.rotulo ? `<tr class="grp"><td colspan="${cols.length}">${g.rotulo} — ${g.linhas.length} título(s)</td></tr>` : ''}
      ${g.linhas.map(tdLinha).join('')}
      ${g.rotulo ? linhaResumo(g.sub, g.rotulo.startsWith('DIA: ') ? 'TOTAL DIA' : 'SUBTOTAL', 'sub') : ''}`).join('');
    w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${relatResultado.titulo}</title>
      <style>body{font-family:Arial,Helvetica,sans-serif;font-size:11px;margin:20px;color:#111}
      h1{font-size:14px;margin:0}.sub-h{font-size:11px;color:#444;margin:2px 0 12px}
      table{width:100%;border-collapse:collapse}th,td{border:1px solid #ccc;padding:3px 5px;text-align:left;white-space:nowrap}
      th{background:#eee}td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}
      tr.grp td{background:#dbe5f1;font-weight:bold}tr.sub td{background:#f2f2f2;font-weight:bold}tr.tot td{background:#c9d8ea;font-weight:bold}</style></head><body>
      <h1>MELO DISTRIBUIDORA DE PECAS LTDA.</h1>
      <div class="sub-h">${relatResultado.titulo} — emitido em ${new Date().toLocaleString('pt-BR')}</div>
      <table><thead><tr>${th}</tr></thead><tbody>${corpo}${linhaResumo(total, `TOTAL GERAL (${qtd})`, 'tot')}</tbody></table></body></html>`);
    w.document.close();
    setTimeout(() => { w.focus(); w.print(); }, 300);
  };

  // Função de exportação para Excel
  const handleExportarDireto = async () => {
    try {
      setExportando(true);

      // Importar biblioteca ExcelJS dinamicamente
      const ExcelJS = await import('exceljs');

      // Usar as contas que já estão filtradas e visíveis na tabela
      let contasFiltradas = [...contasReceber];

      if (contasFiltradas.length === 0) {
        toast.warning('Nenhum título encontrado para exportar');
        setExportando(false);
        return;
      }

      // Criar workbook e worksheet
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Contas a Receber');

      // Definir colunas com cabeçalhos
      worksheet.columns = [
        { header: 'Número Título', key: 'cod_receb', width: 15 },
        { header: 'Nº Documento', key: 'nro_doc', width: 20 },
        { header: 'Cliente', key: 'nome_cliente', width: 30 },
        { header: 'Conta Financeira', key: 'descricao_conta', width: 25 },
        { header: 'Data Vencimento', key: 'dt_venc', width: 15 },
        { header: 'Data Pagamento', key: 'dt_pgto', width: 15 },
        { header: 'Data Emissão', key: 'dt_emissao', width: 15 },
        { header: 'Valor Original', key: 'valor_original', width: 15 },
        { header: 'Valor Recebido', key: 'valor_recebido', width: 15 },
        { header: 'Fatura', key: 'cod_fat', width: 15 },
        { header: 'Status', key: 'status', width: 12 },
        { header: 'Dias Atraso', key: 'dias_atraso', width: 12 },
        { header: 'Banco', key: 'banco', width: 15 },
      ];

      // Estilizar linha de cabeçalho
      worksheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      worksheet.getRow(1).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF4472C4' }, // Azul
      };
      worksheet.getRow(1).alignment = { vertical: 'middle', horizontal: 'center' };
      worksheet.getRow(1).height = 20;

      // Adicionar bordas ao cabeçalho
      worksheet.getRow(1).eachCell((cell) => {
        cell.border = {
          top: { style: 'thin' },
          left: { style: 'thin' },
          bottom: { style: 'thin' },
          right: { style: 'thin' },
        };
      });

      // Adicionar dados
      contasFiltradas.forEach((conta) => {
        const statusTexto = conta.status === 'recebido' ? 'Recebido' : 
                           conta.status === 'recebido_parcial' ? 'Parcial' : 
                           conta.status === 'cancelado' ? 'Cancelado' : 'Pendente';

        worksheet.addRow({
          cod_receb: conta.cod_receb,
          nome_cliente: conta.nome_cliente || '',
          descricao_conta: conta.descricao_conta || '',
          dt_venc: conta.dt_venc ? formatarData(conta.dt_venc) : '',
          dt_pgto: conta.dt_pgto ? formatarData(conta.dt_pgto) : '',
          dt_emissao: conta.dt_emissao ? formatarData(conta.dt_emissao) : '',
          valor_original: Number(conta.valor_original || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }),
          valor_recebido: Number(conta.valor_recebido || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }),
          nro_doc: conta.nro_doc || '',
          cod_fat: conta.cod_fat || '',
          status: statusTexto,
          dias_atraso: conta.dias_atraso || 0,
          banco: conta.banco || '',
        });
      });

      // Aplicar bordas e formatação alternada nas linhas de dados
      worksheet.eachRow((row, rowNumber) => {
        if (rowNumber > 1) {
          // Aplicar cor de fundo alternada
          if (rowNumber % 2 === 0) {
            row.fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: 'FFF0F0F0' }, // Cinza claro
            };
          }

          // Aplicar bordas
          row.eachCell((cell) => {
            cell.border = {
              top: { style: 'thin' },
              left: { style: 'thin' },
              bottom: { style: 'thin' },
              right: { style: 'thin' },
            };
          });
        }
      });

      // Gerar arquivo e download
      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const dataAtual = new Date().toISOString().split('T')[0];
      const nomeArquivo = `contas-receber-${dataAtual}.xlsx`;

      // Criar link de download
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = nomeArquivo;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);

      toast.success(`Arquivo ${nomeArquivo} exportado com sucesso!`);

    } catch (error: any) {
      console.error('Erro ao exportar:', error);
      toast.error(`Erro ao exportar para Excel: ${error.message}`);
    } finally {
      setExportando(false);
    }
  };

  // Handler de busca
  const handleSearch = (e: ChangeEvent<HTMLInputElement>) => {
    setTermoBusca(e.target.value);
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      const novosFiltros = { ...filtros };
      if (termoBusca) {
        novosFiltros.search = termoBusca;
      } else {
        delete novosFiltros.search;
      }
      setFiltros(novosFiltros);
      setPaginaAtual(1);
    }
  };

  // Handlers de paginação
  const handlePageChange = (page: number) => {
    setPaginaAtual(page);
  };

  const handlePerPageChange = (perPage: number) => {
    setItensPorPagina(perPage);
    setPaginaAtual(1);
  };

  // Limpa todos os filtros (colunas, busca e status), mantendo o período selecionado
  const handleLimparFiltros = () => {
    setTermoBusca('');
    setFiltros(prev => {
      const novos = { ...prev } as any;
      ['cod_receb', 'cliente', 'nro_doc', 'cod_fat', 'banco', 'search', 'status',
       'vendedor', 'operadora', 'conta', 'tipo', 'com_atraso', 'filtros_avancados'
      ].forEach(k => delete novos[k]);
      return novos; // mantém data_inicio/data_fim (período)
    });
    setPaginaAtual(1);
  };

  // Chips dos filtros ativos (avançados + status) — visíveis na tela, com ✕ para remover.
  const chipsFiltros: { chave: string; label: string }[] = (() => {
    const out: { chave: string; label: string }[] = [];
    if (filtros.status) out.push({ chave: '__status', label: `Status: ${filtros.status}` });
    try {
      const av = (filtros as any).filtros_avancados ? JSON.parse((filtros as any).filtros_avancados) : [];
      for (const f of Array.isArray(av) ? av : []) {
        const camp = ROTULO_CAMPO_FILTRO[String(f.campo).toLowerCase()] || String(f.campo);
        const opl = ROTULO_OP_FILTRO[f.tipo] || f.tipo;
        const val = f.tipo === 'nulo' || f.tipo === 'nao_nulo' ? '' : ` ${f.valor}`;
        out.push({ chave: String(f.campo), label: `${camp} ${opl}${val}` });
      }
    } catch { /* json inválido — ignora */ }
    return out;
  })();

  const removerChip = (chave: string) => {
    setFiltros((prev) => {
      const novos = { ...prev } as any;
      if (chave === '__status') { delete novos.status; return novos; }
      try {
        const av = novos.filtros_avancados ? JSON.parse(novos.filtros_avancados) : [];
        const rest = (Array.isArray(av) ? av : []).filter((f: any) => String(f.campo) !== chave);
        if (rest.length) novos.filtros_avancados = JSON.stringify(rest);
        else delete novos.filtros_avancados;
      } catch { delete novos.filtros_avancados; }
      return novos;
    });
    setPaginaAtual(1);
  };

  // Handler de filtros avançados / filtro rápido por coluna.
  // O DataTable envia o nome da coluna em minúsculas (ex.: "número título", "nº documento").
  // Aqui traduzimos esses nomes para os campos aceitos pela API (FiltrosContasReceber).
  const handleFiltroAvancado = (filtrosDinamicos: { campo: string; tipo: string; valor: string }[]) => {
    // Parte dos filtros atuais (mantém período/data) e zera os campos gerenciados pelo filtro
    // avançado, para que valores apagados sejam removidos corretamente.
    const filtrosMesclados = { ...filtros };
    (['status', 'cod_receb', 'cliente', 'nro_doc', 'cod_fat', 'banco', 'filtros_avancados'] as (keyof FiltrosContasReceber)[])
      .forEach((c) => { delete filtrosMesclados[c]; });

    // status é um CASE calculado → vai pelo statusFilter (param 'status'). As demais colunas vão
    // para o filtro genérico server-side (campo + operador + valor), montado pela API.
    const avancados: { campo: string; tipo: string; valor: string }[] = [];
    filtrosDinamicos.forEach(({ campo, tipo, valor }) => {
      const campoLc = String(campo).toLowerCase().trim();
      const v = (valor ?? '').trim();
      if (campoLc === 'status') { if (v) filtrosMesclados.status = v as any; return; }
      if (campoLc === 'rec') { if (v === 'S') filtrosMesclados.status = 'recebido'; else if (v === 'N') filtrosMesclados.status = 'pendente'; return; }
      if (campoLc === 'cancel') { if (v === 'S') filtrosMesclados.status = 'cancelado'; return; }
      // 'nulo'/'nao_nulo' não exigem valor; os demais operadores exigem.
      if (v || tipo === 'nulo' || tipo === 'nao_nulo') {
        avancados.push({ campo: campoLc, tipo: tipo || 'contém', valor: v });
      }
    });
    if (avancados.length) filtrosMesclados.filtros_avancados = JSON.stringify(avancados);

    setFiltros(filtrosMesclados);
    setPaginaAtual(1);
  };

  // Carrega feriados (para o ajuste de dia útil das parcelas do Novo Título).
  useEffect(() => {
    const ano = new Date().getFullYear();
    carregarFeriados(ano);
    carregarFeriados(ano + 1);
  }, []);

  // Busca o banco de cobrança padrão do cliente (dbclien.banco + 1) e pré-preenche,
  // já coagindo a forma pela regra banco↔forma (MELO libera carteira; demais → boleto).
  const preencherBancoDoCliente = async (codcli: string | null) => {
    if (!codcli) return;
    try {
      const r = await fetch(`/api/contas-receber/cliente-banco?codcli=${encodeURIComponent(codcli)}`);
      const d = await r.json();
      const banco = d?.banco as string | null;
      if (!banco) return;
      setNovaContaDados((prev) => {
        const novaForma =
          banco === '5'
            ? (FORMAS_MELO.some((f) => f.value === prev.forma_fat) ? prev.forma_fat : '4')
            : '2';
        return { ...prev, banco, forma_fat: novaForma };
      });
    } catch {
      /* silencioso — banco fica em branco para o usuário escolher */
    }
  };

  // --- Parcelas do Novo Título: mesma mecânica do faturamento (dia útil/feriado),
  //     porém a base do prazo é a DATA DE EMISSÃO (fiel ao Delphi UniContasR). ---
  const baseEmissaoNT = () => {
    const iso = novaContaDados.dt_emissao || new Date().toISOString().split('T')[0];
    const d = new Date(iso + 'T00:00:00');
    d.setHours(0, 0, 0, 0);
    return d;
  };

  // Valor de cada parcela: divide o total, resto de centavos na 1ª (igual criar.ts).
  const valorParcelaNT = (i: number, n: number) => {
    const total = Number(novaContaDados.valor_pgto) || 0;
    if (n <= 0) return 0;
    const base = Math.floor((total / n) * 100) / 100;
    const resto = total - base * n;
    return i === 0 ? base + resto : base;
  };

  const gerarParcelasNT = () => {
    const num = parseInt(numParcelasInput);
    const intervalo = Number(novaContaDados.intervalo_dias) || 30;
    if (!num || num < 1 || num > 60) {
      toast.error('Informe a quantidade de parcelas (1 a 60).');
      return;
    }
    if (!novaContaDados.dt_emissao) {
      toast.error('Informe a data de emissão primeiro.');
      return;
    }
    const base = baseEmissaoNT();
    const novas: { dias: number; vencimento: string }[] = [];
    let acum = 0;
    for (let i = 0; i < num; i++) {
      acum += intervalo;
      const venc = new Date(base.getTime());
      venc.setDate(venc.getDate() + acum);
      const util = getProximoDiaUtil(venc);
      novas.push({ dias: acum, vencimento: fmtLocalData(util) });
    }
    setParcelas(novas);
  };

  // Edita pela quantidade de DIAS → vencimento = emissão + dias (dia útil).
  const atualizarDiasNT = (idx: number, diasStr: string) => {
    const dias = parseInt(diasStr, 10);
    if (isNaN(dias) || dias <= 0) {
      setParcelas((prev) => prev.map((p, i) => (i === idx ? { ...p, dias: 0 } : p)));
      return;
    }
    const base = baseEmissaoNT();
    base.setDate(base.getDate() + dias);
    const util = getProximoDiaUtil(base);
    setParcelas((prev) => prev.map((p, i) => (i === idx ? { ...p, dias, vencimento: fmtLocalData(util) } : p)));
  };

  // Edita a DATA → dias = venc − emissão (dia útil).
  const atualizarVencimentoNT = (idx: number, isoDate: string) => {
    if (!isoDate) return;
    const d = new Date(isoDate + 'T00:00:00');
    if (isNaN(d.getTime())) return;
    const emis = baseEmissaoNT();
    if (d <= emis) {
      toast.error('O vencimento deve ser maior que a data de emissão.');
      return;
    }
    const util = getProximoDiaUtil(d);
    const novosDias = Math.ceil((util.getTime() - emis.getTime()) / (1000 * 60 * 60 * 24));
    setParcelas((prev) =>
      prev.map((p, i) => (i === idx ? { ...p, vencimento: fmtLocalData(util), dias: novosDias } : p)),
    );
  };

  const removerParcelaNT = (idx: number) => setParcelas((prev) => prev.filter((_, i) => i !== idx));

  // Função para salvar nova conta
  const handleSalvarNovaConta = async () => {
    try {
      // Validações
      if (!novaContaDados.codcli) {
        toast.error('Selecione um cliente');
        return;
      }
      if (!novaContaDados.rec_cof_id) {
        toast.error('Selecione uma conta financeira');
        return;
      }
      if (!novaContaDados.dt_emissao) {
        toast.error('Informe a data de emissão');
        return;
      }
      if (!novaContaDados.valor_pgto || novaContaDados.valor_pgto <= 0) {
        toast.error('Informe um valor válido');
        return;
      }
      if (!novaContaDados.nro_doc || !String(novaContaDados.nro_doc).trim()) {
        toast.error('Informe o número do documento');
        return;
      }
      // Regra banco↔forma (fiel Delphi/GP): RURAL/SAFRA/CITIBANK têm boleto suspenso.
      if (BANCOS_BOLETO_SUSPENSO.has(novaContaDados.banco)) {
        toast.error('Emissão de boleto suspensa para este banco. Escolha outro banco.');
        return;
      }
      // Parcelamento sempre ativo: exige ao menos uma parcela (a data de vencimento
      // do título vem das parcelas — não há mais campo de vencimento avulso).
      if (parcelas.length === 0) {
        toast.error('Gere ao menos uma parcela para salvar o título.');
        return;
      }

      // dt_venc do título = vencimento da 1ª parcela (o backend usa o vencimento de
      // cada parcela; dt_venc serve de validação/fallback).
      const dtVencTitulo = parcelas[0]?.vencimento || novaContaDados.dt_emissao;

      const response = await fetch('/api/contas-receber/criar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...novaContaDados,
          dt_venc: dtVencTitulo,
          parcelado: true,
          parcelas,
        }),
      });

      const data = await response.json();

      if (data.sucesso) {
        const dtVencCriado = new Date(dtVencTitulo + 'T00:00:00');
        const dtInicio = filtros.data_inicio ? new Date(filtros.data_inicio + 'T00:00:00') : null;
        const dtFim = filtros.data_fim ? new Date(filtros.data_fim + 'T23:59:59') : null;
        const foraDoPeriodo = dtInicio && dtFim && (dtVencCriado < dtInicio || dtVencCriado > dtFim);

        setModalNovaContaAberto(false);
        setNovaContaDados({
          codcli: null,
          rec_cof_id: null,
          dt_emissao: new Date().toISOString().split('T')[0],
          dt_venc: new Date().toISOString().split('T')[0],
          valor_pgto: 0,
          nro_doc: '',
          tipo: 'R',
          forma_fat: '2',
          banco: '',
          parcelado: false,
          num_parcelas: 1,
          intervalo_dias: 30,
        });
        setParcelas([]);
        setNumParcelasInput('');

        if (foraDoPeriodo && rangeDataAtivo !== 'todos') {
          toast.success('Título criado com sucesso! A data de vencimento está fora do período selecionado. Deseja ver todos?', {
            duration: 8000,
            action: {
              label: 'Ver Todos',
              onClick: () => setRangeDataAtivo('todos'),
            },
          });
        } else {
          toast.success('Título criado com sucesso!');
        }

        consultarContasReceber(paginaAtual, itensPorPagina, filtros);
      } else {
        toast.error(data.erro || data.mensagem || 'Erro ao criar título');
      }
    } catch (error) {
      console.error('Erro ao criar título:', error);
      toast.error('Erro ao criar título');
    }
  };

  // Pesquisar: aplica o período/datas selecionados e dispara a consulta.
  // Útil principalmente em "Todos" e "Personalizado" (busca só ao clicar).
  const handlePesquisar = () => {
    rangeInteracaoRef.current = true;
    const novosFiltros: FiltrosContasReceber = { ...filtros };
    if (rangeDataAtivo === 'personalizado') {
      if (dataInicioPersonalizada) novosFiltros.data_inicio = dataInicioPersonalizada;
      else delete (novosFiltros as any).data_inicio;
      if (dataFimPersonalizada) novosFiltros.data_fim = dataFimPersonalizada;
      else delete (novosFiltros as any).data_fim;
    } else if (rangeDataAtivo === 'todos') {
      delete (novosFiltros as any).data_inicio;
      delete (novosFiltros as any).data_fim;
    }
    setFiltros(novosFiltros); // objeto novo → dispara a consulta via useEffect
    setPaginaAtual(1);
  };

  // Meta para o DataTable
  const meta: Meta = {
    currentPage: paginacao?.pagina || 1,
    lastPage: paginacao?.totalPaginas || 1,
    perPage: paginacao?.limite || itensPorPagina,
    total: paginacao?.total || 0,
  };

  return (
    <div className="h-full flex flex-col flex-grow border border-gray-300 bg-white dark:bg-slate-900">
      <main className="flex-1 flex flex-col p-4 overflow-hidden">
        {/* Header com título e ações */}
        <div className="flex items-center justify-between mb-4 flex-shrink-0">
          <div>
            <h1 className="text-base font-semibold text-black dark:text-white">
               Contas a Receber
            </h1>
            <p className="text-xs text-gray-600 dark:text-gray-400 mt-0.5">
              {carregando && contasReceber.length === 0 ? (
                <span className="inline-flex gap-2 items-center">
                  <span className="inline-block h-3 w-8 bg-gray-200 dark:bg-zinc-700 rounded animate-pulse" />
                  registros -
                  <span className="inline-block h-3 w-24 bg-gray-200 dark:bg-zinc-700 rounded animate-pulse" />
                </span>
              ) : (
                <><strong>{contasReceber.length}</strong> registros - <strong>{formatarMoeda(contasReceber.reduce((acc, c) => acc + Number(c.valor_original || 0), 0))}</strong></>
              )}
            </p>
          </div>

          <div className="flex flex-wrap gap-2 items-center justify-end">
            {/* Botões de filtro por período */}
            <div className="flex gap-1 border border-gray-300 dark:border-gray-600 rounded-md p-1">
              <button
                onClick={() => setRangeDataAtivo('semana')}
                className={`px-3 py-1 text-xs rounded transition ${
                  rangeDataAtivo === 'semana'
                    ? 'bg-blue-600 text-white'
                    : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
                }`}
              >
                Semana
              </button>
              <button
                onClick={() => setRangeDataAtivo('mes')}
                className={`px-3 py-1 text-xs rounded transition ${
                  rangeDataAtivo === 'mes'
                    ? 'bg-blue-600 text-white'
                    : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
                }`}
              >
                Mês
              </button>
              <button
                onClick={() => setRangeDataAtivo('personalizado')}
                className={`px-3 py-1 text-xs rounded transition ${
                  rangeDataAtivo === 'personalizado'
                    ? 'bg-blue-600 text-white'
                    : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
                }`}
              >
                Personalizado
              </button>
              <button
                onClick={() => setRangeDataAtivo('todos')}
                className={`px-3 py-1 text-xs rounded transition ${
                  rangeDataAtivo === 'todos'
                    ? 'bg-blue-600 text-white'
                    : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
                }`}
              >
                Todos
              </button>
            </div>

            {rangeDataAtivo === 'personalizado' && (
              <div className="flex gap-2 items-center">
                <Input
                  type="date"
                  value={dataInicioPersonalizada}
                  onChange={(e) => setDataInicioPersonalizada(e.target.value)}
                  className="w-36 h-8 text-xs"
                />
                <span className="text-xs text-gray-500 dark:text-gray-400">até</span>
                <Input
                  type="date"
                  value={dataFimPersonalizada}
                  onChange={(e) => setDataFimPersonalizada(e.target.value)}
                  className="w-36 h-8 text-xs"
                />
              </div>
            )}

            {/* Toolbar de ações — botões compactos com ícone; quebram linha p/ nunca cortar */}
            <button
              type="button"
              onClick={handlePesquisar}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium bg-[#347AB6] dark:bg-[#1f517c] hover:bg-blue-600 text-white transition"
            >
              <Search className="w-4 h-4" /> Pesquisar
            </button>
            {/* Ações secundárias agrupadas num menu (mantém a barra em 1 linha) */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuAcoesAberto((v) => !v)}
                aria-expanded={menuAcoesAberto}
                aria-haspopup="true"
                className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium transition ${
                  menuAcoesAberto
                    ? 'bg-blue-50 text-blue-700 border border-blue-300 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800'
                    : 'bg-gray-200 hover:bg-gray-300 text-gray-700 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600'
                }`}
              >
                <MoreHorizontal className="w-4 h-4" /> Ações <ChevronDown className="w-3.5 h-3.5 opacity-70" />
              </button>
              {menuAcoesAberto && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setMenuAcoesAberto(false)} />
                  <div className="absolute right-0 top-full mt-1 z-50 min-w-[240px] rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-lg p-1.5">
                    <div className="px-2 pt-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">
                      Ações do Contas a Receber
                    </div>
                    {[
                      {
                        icon: <FileBarChart className="w-4 h-4" />, label: 'Relatório',
                        onClick: () => {
                          const hoje = new Date();
                          const ini = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
                          const fim = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0);
                          setRelatParams((p) => ({
                            ...p,
                            data_inicio: p.data_inicio || ini.toISOString().split('T')[0],
                            data_fim: p.data_fim || fim.toISOString().split('T')[0],
                          }));
                          setModalRelatorioAberto(true);
                        },
                      },
                      ...(pode('importar-cartao') ? [{ icon: <CreditCard className="w-4 h-4" />, label: 'Importar Cartão', onClick: () => setModalImportacaoCartao(true) }] : []),
                      { icon: <FileText className="w-4 h-4" />, label: 'Comprovantes', onClick: () => abrirComprovantes() },
                      ...(pode('conciliacao') ? [{ icon: <Upload className="w-4 h-4" />, label: 'Conciliação', onClick: () => setModalConciliacaoAberto(true) }] : []),
                      ...(pode('a-identificar') ? [{ icon: <FileSearch className="w-4 h-4" />, label: 'A Identificar', onClick: () => setModalAIdentificarAberto(true) }] : []),
                      { icon: <FileBarChart className="w-4 h-4" />, label: 'Consulta Avançada', onClick: () => setModalConsultaAvancadaAberto(true) },
                      ...(pode('credito-temporario') ? [{ icon: <DollarSign className="w-4 h-4" />, label: 'Crédito Temporário', onClick: () => setModalCreditoTempAberto(true) }] : []),
                    ].map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => { setMenuAcoesAberto(false); item.onClick(); }}
                        className="flex w-full items-center gap-2.5 px-2 py-2 rounded-md text-[13px] text-gray-700 dark:text-gray-200 hover:bg-blue-50 hover:text-blue-700 dark:hover:bg-blue-950/40 dark:hover:text-blue-300 transition"
                      >
                        <span className="text-gray-400 dark:text-gray-500">{item.icon}</span> {item.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
            {pode('incluir') && (
            <button
              type="button"
              onClick={() => setModalNovaContaAberto(true)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md text-xs font-medium bg-[#347AB6] dark:bg-[#1f517c] hover:bg-blue-600 text-white transition"
            >
              <Plus className="w-4 h-4" /> Novo
            </button>
            )}
          </div>
        </div>

        {erro && (
          <div className="mb-4 p-3 bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 rounded-md text-sm flex-shrink-0">
            ⚠️ {erro}
          </div>
        )}

        {/* Barra de seleção múltipla — aparece ao marcar títulos (Dar Baixa em lote) */}
        {selecionadosBaixa.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/30 px-4 py-2.5 flex-shrink-0">
            <div className="text-sm text-blue-900 dark:text-blue-100">
              <b>{selecionadosBaixa.length}</b> título(s) selecionado(s) ·{' '}
              {clientesSelecionados.size === 1 ? (
                <>cliente <b>{selecionadosBaixa[0].codcli}{selecionadosBaixa[0].nome_cliente ? ` - ${selecionadosBaixa[0].nome_cliente}` : ''}</b></>
              ) : (
                <><b>{clientesSelecionados.size}</b> clientes</>
              )}{' '}·{' '}
              a receber <b className="font-mono">{formatarBRL(totalSelecionadoBaixa)}</b>
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setSelecionadosBaixa([])}>
                Limpar
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!podeDarBaixaLote || !pode('dar-baixa')}
                title={!podeDarBaixaLote ? 'Dar Baixa exige títulos de um único cliente (cartão é recebido isoladamente)' : undefined}
                onClick={() => setModalRecebLoteAberto(true)}
              >
                Dar Baixa
              </Button>
            </div>
          </div>
        )}

        {/* Filtros ativos — visíveis e removíveis (inclui os do "Filtro avançado") */}
        {chipsFiltros.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className="text-[11px] font-medium text-gray-500 dark:text-gray-400">Filtros ativos:</span>
            {chipsFiltros.map((ch) => (
              <span
                key={ch.chave}
                className="inline-flex items-center gap-1.5 text-[11px] rounded-full px-2.5 py-1 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800"
              >
                {ch.label}
                <button type="button" onClick={() => removerChip(ch.chave)} title="Remover este filtro" className="hover:text-blue-900 dark:hover:text-blue-100">
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
            <button type="button" onClick={handleLimparFiltros} className="text-[11px] text-red-600 hover:underline ml-1">
              Limpar tudo
            </button>
          </div>
        )}

        {/* Container da tabela com altura calculada */}
        <div className="flex-1 min-h-20 flex flex-col">
          <DataTableContasPagar
            screenKey="contas-a-receber"
            userName={user?.usuario}
            onLimparFiltros={handleLimparFiltros}
            initialFilters={{}}
            statusFilterOptions={[
              { value: 'pendente', label: 'Pendente' },
              { value: 'vencido', label: 'Vencido' },
              { value: 'recebido_parcial', label: 'Recebido Parcial' },
              { value: 'recebido', label: 'Recebido' },
              { value: 'cancelado', label: 'Cancelado' },
            ]}
            headers={headers}
            rows={prepararDadosTabela()}
            meta={meta}
            onPageChange={handlePageChange}
            onPerPageChange={handlePerPageChange}
            onSearch={handleSearch}
            onSearchKeyDown={handleSearchKeyDown}
            searchInputPlaceholder="Buscar por cliente, nota fiscal, duplicata..."
            loading={carregando}
            noDataMessage="Nenhum título a receber encontrado."
            onFiltroChange={handleFiltroAvancado}
            totaisFiltro={totaisFiltro}
            onExportarExcel={pode('exportar') ? handleExportarDireto : undefined}
            acoesOpcoes={[
              { label: 'Selecionar tudo', onClick: selecionarTodosRecebiveis },
              { label: 'Desmarcar tudo', onClick: () => setSelecionadosBaixa([]), disabled: selecionadosBaixa.length === 0 },
              ...(pode('baixar-juros-em-lote') ? [{ label: 'Baixar juros em lote', onClick: () => setModalJurosLoteAberto(true), disabled: selecionadosBaixa.length === 0 }] : []),
              ...(pode('cancelar-avulso-em-lote') ? [{
                label: `Cancelar avulso em lote${avulsosSelecionados > 0 ? ` (${avulsosSelecionados})` : ''}`,
                onClick: () => setModalCancelAvulsoLoteAberto(true),
                disabled: avulsosSelecionados === 0,
                danger: true,
              }] : []),
            ]}
            nonsortableColumns={['☑️', 'Ações']}
            // Todas as colunas filtráveis server-side (obs não existe em dbreceb; parcela/juros são
            // calculadas → ficam fora). Os rótulos espelham os headers do datatable.
            colunasFiltro={[
              'cod_receb',
              'codcli',
              'nome_cliente',
              'dt_emissao',
              'dt_venc',
              'dt_pgto',
              'valor_original',
              'valor_recebido',
              'nro_doc',
              'cod_fat',
              'banco',
              'descricao_conta',
              'status',
            ]}
            rotulosFiltro={{
              cod_receb: 'Número Título',
              codcli: 'Cód. Cliente',
              nome_cliente: 'Cliente',
              dt_emissao: 'Emissão',
              dt_venc: 'Vencimento',
              dt_pgto: 'Pagamento',
              valor_original: 'Valor Original',
              valor_recebido: 'Valor Recebido',
              nro_doc: 'Nº Documento',
              cod_fat: 'Fatura',
              banco: 'Banco',
              descricao_conta: 'Conta Financeira',
              status: 'Status',
            }}
          />
        </div>
      </main>

      {/* Modal Dar Baixa */}
      {modalRecebidoAberto && contaSelecionada && (
        <Modal
          isOpen={modalRecebidoAberto}
          onClose={() => { setModalRecebidoAberto(false); setContaSelecionada(null); }}
          title="Dar Baixa - Recebimento"
        >
          <div className="form-compact space-y-3">
            {/* Resumo do Título */}
            <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-2">
              <p className="text-xs text-blue-800 dark:text-blue-200 font-medium">
                Recebimento de: <strong>{contaSelecionada.nome_cliente}</strong>
                <span className="ml-2 text-blue-600 dark:text-blue-300">| Título: {contaSelecionada.cod_receb} - Doc: {contaSelecionada.nro_doc || 'N/A'}</span>
              </p>
              <div className="flex gap-4 mt-1 text-[11px]">
                <span className="text-blue-600 dark:text-blue-300">
                  <strong>Original:</strong> {formatarMoeda(contaSelecionada.valor_original || 0)}
                </span>
                {(contaSelecionada.valor_recebido || 0) > 0 && (
                  <span className="text-green-600 dark:text-green-300">
                    <strong>Já Recebido:</strong> {formatarMoeda(contaSelecionada.valor_recebido || 0)}
                  </span>
                )}
                <span className="text-purple-600 dark:text-purple-300 font-bold">
                  <strong>Restante:</strong> {formatarMoeda((contaSelecionada.valor_original || 0) - (contaSelecionada.valor_recebido || 0))}
                </span>
              </div>
            </div>

            {/* Linha 1: Data + Valor + Juros + Forma */}
            <div className="grid grid-cols-4 gap-3">
              <div>
                <Label htmlFor="dt_receb">Data do Recebimento *</Label>
                <Input
                  id="dt_receb"
                  type="date"
                  value={dataRecebimento}
                  onChange={(e) => setDataRecebimento(e.target.value)}
                  required
                />
              </div>

              <div>
                <Label htmlFor="valor_recebido">Valor a Receber *</Label>
                <div className="relative">
                  <span className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground text-xs font-semibold">
                    R$
                  </span>
                  <Input
                    id="valor_recebido"
                    type="text"
                    value={valorRecebido}
                    onChange={(e) => {
                      const mascarado = mascaraInputBRL(e.target.value);
                      setValorRecebido(mascarado);
                    }}
                    className="pl-8"
                    placeholder="0,00"
                    required
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="valor_juros">Juros/Multa</Label>
                <div className="relative">
                  <span className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground text-xs font-semibold">
                    R$
                  </span>
                  <Input
                    id="valor_juros"
                    type="text"
                    value={valorJuros}
                    onChange={(e) => {
                      const mascarado = mascaraInputBRL(e.target.value);
                      setValorJuros(mascarado);
                    }}
                    className="pl-8"
                    placeholder="0,00"
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="forma_pgto_receb">Forma de Pagamento *</Label>
                <Select value={formaPgtoReceb} onValueChange={setFormaPgtoReceb}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione..." />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="001">001 - Dinheiro</SelectItem>
                    <SelectItem value="002">002 - Cheque</SelectItem>
                    <SelectItem value="003">003 - PIX</SelectItem>
                    <SelectItem value="004">004 - Transferência</SelectItem>
                    <SelectItem value="005">005 - Cartão Crédito</SelectItem>
                    <SelectItem value="006">006 - Cartão Débito</SelectItem>
                    <SelectItem value="007">007 - Boleto</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {formaPgtoReceb === '002' && (
              <div className="grid grid-cols-4 gap-3">
                <div>
                  <Label htmlFor="nro_cheque">Número do Cheque</Label>
                  <Input
                    id="nro_cheque"
                    type="text"
                    value={nroCheque}
                    onChange={(e) => setNroCheque(e.target.value)}
                    placeholder="Ex: 000123"
                    maxLength={15}
                  />
                </div>
              </div>
            )}

            {/* Seção de Cartão (quando forma = 005 ou 006) */}
            {(formaPgtoReceb === '005' || formaPgtoReceb === '006') && (
              <div className="space-y-4 p-4 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg">
                <div className="flex items-center justify-between">
                  <h4 className="font-semibold text-blue-900 dark:text-blue-100 flex items-center gap-2">
                    💳 Informações do Cartão
                  </h4>
                  
                  {/* Seletor de Modo */}
                  <div className="flex gap-2 bg-white dark:bg-gray-800 p-1 rounded-lg border border-blue-300 dark:border-blue-700">
                    <button
                      type="button"
                      onClick={() => setModoParcelamento('unica')}
                      className={`px-3 py-1 text-sm rounded transition-colors ${
                        modoParcelamento === 'unica'
                          ? 'bg-blue-600 text-white font-semibold'
                          : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700'
                      }`}
                    >
                      Parcela Única
                    </button>
                    <button
                      type="button"
                      onClick={() => setModoParcelamento('automatico')}
                      className={`px-3 py-1 text-sm rounded transition-colors ${
                        modoParcelamento === 'automatico'
                          ? 'bg-blue-600 text-white font-semibold'
                          : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700'
                      }`}
                    >
                      Gerar Parcelas Auto
                    </button>
                  </div>
                </div>
                
                <div className="grid grid-cols-4 gap-3">
                  <div>
                    <Label htmlFor="operadora">Operadora *</Label>
                    <SelectPadrao searchable
                      value={operadoraSelecionada}
                      onValueChange={setOperadoraSelecionada}
                      placeholder="Selecione a operadora..."
                      options={operadoras.map((op) => ({
                        value: op.codopera,
                        label: `${op.descr} - ${op.txopera}% (${op.pzopera} dias)`
                      }))}
                    />
                  </div>

                  <div>
                    <Label htmlFor="total_parcelas">Total de Parcelas</Label>
                    <Input
                      id="total_parcelas"
                      type="number"
                      min="1"
                      value={totalParcelas}
                      onChange={(e) => setTotalParcelas(e.target.value)}
                      className="mt-1"
                      placeholder="Ex: 3"
                    />
                    {modoParcelamento === 'automatico' && (
                      <p className="text-xs text-blue-600 mt-1">
                        🤖 Será gerado {totalParcelas}x automaticamente (30, 60, 90 dias...)
                      </p>
                    )}
                  </div>

                  {modoParcelamento === 'unica' && (
                    <>
                      <div>
                        <Label htmlFor="num_parcela">Número desta Parcela</Label>
                        <Input
                          id="num_parcela"
                          type="number"
                          min="1"
                          max={totalParcelas}
                          value={numParcela}
                          onChange={(e) => setNumParcela(e.target.value)}
                          className="mt-1"
                          placeholder="Ex: 1"
                        />
                        <p className="text-xs text-gray-500 mt-1">
                          Formato gerado: {numParcela.padStart(2, '0')}-{totalParcelas.padStart(2, '0')}
                        </p>
                      </div>

                      <div>
                        <Label htmlFor="cod_autorizacao">Nº Autorização</Label>
                        <Input
                          id="cod_autorizacao"
                          value={codAutorizacaoReceb}
                          onChange={(e) => setCodAutorizacaoReceb(e.target.value)}
                          className="mt-1"
                          placeholder="Ex: ABC123"
                        />
                      </div>
                    </>
                  )}

                  {modoParcelamento === 'automatico' && (
                    <div className="col-span-2">
                      <Label htmlFor="cod_autorizacao_auto">Nº Autorização (Opcional)</Label>
                      <Input
                        id="cod_autorizacao_auto"
                        value={codAutorizacaoReceb}
                        onChange={(e) => setCodAutorizacaoReceb(e.target.value)}
                        className="mt-1"
                        placeholder="Ex: ABC123"
                      />
                      <p className="text-xs text-blue-600 mt-1">
                        ℹ️ Será aplicado a todas as parcelas geradas
                      </p>
                    </div>
                  )}
                </div>

                {/* Cálculo de Tarifa */}
                {calculoTarifa && modoParcelamento === 'unica' && (
                  <div className="bg-white dark:bg-gray-800 p-3 rounded border border-blue-300 dark:border-blue-700">
                    <p className="text-sm font-semibold text-blue-900 dark:text-blue-100 mb-2">
                      💰 Cálculo da Tarifa
                    </p>
                    <div className="grid grid-cols-2 gap-2 text-sm">
                      <div>
                        <span className="text-gray-600 dark:text-gray-400">Valor Bruto:</span>
                        <span className="float-right font-semibold">R$ {calculoTarifa.valorBruto.toFixed(2)}</span>
                      </div>
                      <div>
                        <span className="text-gray-600 dark:text-gray-400">Taxa ({calculoTarifa.taxaPercentual}%):</span>
                        <span className="float-right font-semibold text-red-600">- R$ {calculoTarifa.valorTaxa.toFixed(2)}</span>
                      </div>
                      <div className="col-span-2 pt-2 border-t border-blue-200 dark:border-blue-700">
                        <span className="text-gray-600 dark:text-gray-400">Valor Líquido:</span>
                        <span className="float-right font-bold text-green-600 text-lg">R$ {calculoTarifa.valorLiquido.toFixed(2)}</span>
                      </div>
                      <div className="col-span-2">
                        <span className="text-gray-600 dark:text-gray-400">Valor por Parcela:</span>
                        <span className="float-right font-semibold text-blue-600">R$ {calculoTarifa.valorParcela.toFixed(2)}</span>
                      </div>
                      <div className="col-span-2 text-xs text-gray-500">
                        Prazo: {calculoTarifa.prazoRecebimento} dias | Operadora: {calculoTarifa.descr_operadora}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div>
              <Label htmlFor="conta_receb">Conta *</Label>
              <Select value={contaSelecionadaReceb} onValueChange={setContaSelecionadaReceb}>
                <SelectTrigger className="mt-1">
                  <SelectValue placeholder="Selecione a conta..." />
                </SelectTrigger>
                <SelectContent className="max-h-[300px]">
                  {contasDbconta.length > 0 ? (
                    contasDbconta.map((conta) => (
                      <SelectItem key={conta.value} value={conta.value}>
                        {conta.label}
                      </SelectItem>
                    ))
                  ) : (
                    <SelectItem value="carregando" disabled>
                      Carregando contas...
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>
              <p className="text-xs text-gray-500 mt-1">
                Conta usada no recebimento (dbconta)
              </p>
            </div>

            <div>
              <Label htmlFor="obs_receb">Observações</Label>
              <Textarea
                id="obs_receb"
                name="obs_receb"
                value={observacoes}
                onChange={(e) => setObservacoes(e.target.value)}
                className="mt-1"
                rows={3}
                placeholder="Observações sobre o recebimento"
              />
            </div>

            {/* Seção de Informações Opcionais (Cheque/Outros) */}
            {formaPgtoReceb !== '005' && formaPgtoReceb !== '006' && (
              <details className="border rounded-lg">
                <summary className="cursor-pointer p-3 font-medium text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 rounded-lg">
                  📋 Informações Adicionais (Opcional)
                </summary>
                <div className="p-4 pt-2 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>Data do Documento</Label>
                      <Input type="date" value={dtCartao} onChange={(e) => setDtCartao(e.target.value)} className="mt-1" />
                    </div>
                    <div>
                      <Label>Nº Documento</Label>
                      <Input value={codDocumentoReceb} onChange={(e) => setCodDocumentoReceb(e.target.value)} className="mt-1" />
                    </div>
                    <div>
                      <Label>CMC7 (Cheque)</Label>
                      <Input value={cmc7Receb} onChange={(e) => setCmc7Receb(e.target.value)} className="mt-1" />
                    </div>
                    <div>
                      <Label>ID Autenticação</Label>
                      <Input value={idAutenticacaoReceb} onChange={(e) => setIdAutenticacaoReceb(e.target.value)} className="mt-1" />
                    </div>
                  </div>
                </div>
              </details>
            )}

            {/* Botões de Ação */}
            <div className="flex gap-2 justify-end pt-4 border-t">
              <AuxButton
                variant="cancel"
                onClick={() => { setModalRecebidoAberto(false); setContaSelecionada(null); }}
                text="Cancelar"
              />
              
              {modoParcelamento === 'automatico' && (formaPgtoReceb === '005' || formaPgtoReceb === '006') ? (
                <DefaultButton
                  variant="confirm"
                  onClick={handleGerarParcelasCartao}
                  text={gerandoParcelas ? "Gerando..." : "🤖 Gerar Parcelas Automático"}
                  disabled={gerandoParcelas}
                />
              ) : (
                <DefaultButton
                  variant="confirm"
                  onClick={handleDarBaixa}
                  text="Confirmar Recebimento"
                />
              )}
            </div>
          </div>
        </Modal>
      )}

      {/* Modal Editar */}
      <Modal
        isOpen={modalEditarAberto}
        onClose={() => setModalEditarAberto(false)}
        title="Editar Título a Receber"
      >
        <div className="form-compact space-y-3">
          <p className="text-xs text-gray-600 dark:text-gray-400">
            Editando título de <strong>{contaSelecionada?.nome_cliente}</strong>
          </p>

          {/* Linha 1: Datas + Cliente + Valor */}
          <div className="grid grid-cols-4 gap-3">
            <div>
              <Label htmlFor="dt_emissao_edit">Data de Emissão</Label>
              <Input
                id="dt_emissao_edit"
                type="date"
                value={dadosEdicao.dt_emissao}
                disabled
                className="opacity-60 cursor-not-allowed"
              />
            </div>

            <div>
              <Label htmlFor="dt_venc_edit">Data de Vencimento *</Label>
              <Input
                id="dt_venc_edit"
                type="date"
                value={dadosEdicao.dt_venc}
                onChange={(e) => setDadosEdicao(prev => ({ ...prev, dt_venc: e.target.value }))}
                required
              />
            </div>

            <div>
              <Label>Cliente</Label>
              <Autocomplete
                placeholder="Buscar cliente..."
                apiUrl="/api/contas-receber/clientes"
                value={dadosEdicao.codcli}
                initialLabel={contaSelecionada?.nome_cliente || (contaSelecionada?.codcli ? `Cód: ${contaSelecionada.codcli}` : undefined)}
                onChange={(value) => setDadosEdicao(prev => ({ ...prev, codcli: value }))}
                mapResponse={(data) => data.clientes || []}
              />
            </div>

            <div>
              <Label htmlFor="valor_pgto_edit">Valor *</Label>
              <div className="relative">
                <span className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground text-xs font-semibold">
                  R$
                </span>
                <Input
                  id="valor_pgto_edit"
                  type="text"
                  value={dadosEdicao.valor_pgto}
                  onChange={(e) => {
                    const mascarado = mascaraInputBRL(e.target.value);
                    setDadosEdicao(prev => ({ ...prev, valor_pgto: mascarado }));
                  }}
                  className="pl-8"
                  placeholder="0,00"
                  required
                />
              </div>
            </div>
          </div>

          {/* Linha 2: Conta + Documento */}
          <div className="grid grid-cols-4 gap-3">
            <div>
              <Label>Conta Financeira</Label>
              <Autocomplete
                placeholder="Buscar conta..."
                apiUrl="/api/contas-receber/contas"
                value={dadosEdicao.rec_cof_id}
                initialLabel={contaSelecionada?.descricao_conta || (contaSelecionada?.rec_cof_id ? `Cód: ${contaSelecionada.rec_cof_id}` : undefined)}
                onChange={(value) => setDadosEdicao(prev => ({ ...prev, rec_cof_id: value }))}
                mapResponse={(data) => data.contas || []}
              />
            </div>

            <div>
              <Label htmlFor="nro_doc_edit">Nº Documento</Label>
              <Input
                id="nro_doc_edit"
                value={dadosEdicao.nro_doc}
                onChange={(e) => setDadosEdicao(prev => ({ ...prev, nro_doc: e.target.value }))}
                placeholder="Ex: 12345"
              />
            </div>

            {/* Banco / Forma / Tipo — na EDIÇÃO mostramos TODAS as opções e sempre
                incluímos o valor JÁ SALVO (dado legado pode estar fora do conjunto do
                Novo Título — ex.: forma '6'=cartão, tipo 'F'=fatura/'G'=agrupado). Sem a
                trava banco↔forma, para não esconder o valor gravado. */}
            <div>
              <Label>Banco</Label>
              <Select
                value={dadosEdicao.banco}
                onValueChange={(value) => setDadosEdicao((prev) => ({ ...prev, banco: value }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecione o banco" />
                </SelectTrigger>
                <SelectContent>
                  {(() => {
                    const opts = [...bancosNovoTitulo];
                    if (dadosEdicao.banco && !opts.some((b) => b.value === dadosEdicao.banco))
                      opts.push({ value: dadosEdicao.banco, label: dadosEdicao.banco } as any);
                    return opts.map((b) => (
                      <SelectItem key={b.value} value={b.value}>{b.label}</SelectItem>
                    ));
                  })()}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label>Forma de Faturamento</Label>
              <Select
                value={dadosEdicao.forma_fat}
                onValueChange={(value) => setDadosEdicao((prev) => ({ ...prev, forma_fat: value }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecione a forma" />
                </SelectTrigger>
                <SelectContent>
                  {(() => {
                    const opts = [...OPCOES_FORMA_FATURA];
                    if (dadosEdicao.forma_fat && !opts.some((o) => o.value === dadosEdicao.forma_fat))
                      opts.push({ value: dadosEdicao.forma_fat, label: dadosEdicao.forma_fat } as any);
                    return opts.map((o) => (
                      <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                    ));
                  })()}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label>Tipo</Label>
              <Select
                value={dadosEdicao.tipo}
                onValueChange={(value) => setDadosEdicao((prev) => ({ ...prev, tipo: value }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecione o tipo" />
                </SelectTrigger>
                <SelectContent>
                  {(() => {
                    const base = [
                      { value: 'F', label: 'Fatura' },
                      { value: 'R', label: 'Recebimento' },
                      { value: 'D', label: 'Devolução' },
                      { value: 'G', label: 'Agrupado' },
                    ];
                    if (dadosEdicao.tipo && !base.some((o) => o.value === dadosEdicao.tipo))
                      base.push({ value: dadosEdicao.tipo, label: dadosEdicao.tipo });
                    return base.map((o) => (
                      <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                    ));
                  })()}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex gap-2 justify-end pt-3 border-t">
            <AuxButton
              variant="secondary"
              onClick={() => setModalEditarAberto(false)}
              text="Cancelar"
            />
            <DefaultButton
              variant="primary"
              onClick={handleEditar}
              text="Salvar Alterações"
            />
          </div>
        </div>
      </Modal>

      {/* Modal Cancelar */}
      {modalCancelarAberto && contaSelecionada && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white dark:bg-zinc-800 rounded-lg p-6 max-w-md w-full mx-4">
            <h2 className="text-xl font-bold mb-4 text-red-600 dark:text-red-400">
              ⚠️ Cancelar Título {contaSelecionada.cod_receb}
            </h2>
            
            <p className="text-gray-700 dark:text-gray-300 mb-4">
              Tem certeza que deseja cancelar este título? Esta ação não pode ser desfeita.
            </p>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Motivo do Cancelamento *
                </label>
                <textarea
                  id="motivo-cancelamento"
                  rows={3}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-zinc-600 rounded-md bg-white dark:bg-zinc-700 text-gray-900 dark:text-white"
                  placeholder="Descreva o motivo do cancelamento..."
                  required
                />
              </div>

              <div className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-md p-3">
                <p className="text-sm text-yellow-800 dark:text-yellow-200">
                  <strong>Informações do título:</strong>
                </p>
                <ul className="text-sm text-yellow-700 dark:text-yellow-300 mt-2 space-y-1">
                  <li>Cliente: {contaSelecionada.nome_cliente}</li>
                  <li>Valor: {formatarMoeda(contaSelecionada.valor_original)}</li>
                  <li>Vencimento: {formatarData(contaSelecionada.dt_venc)}</li>
                </ul>
              </div>
            </div>

            <div className="flex gap-2 mt-6">
              <button
                onClick={() => setModalCancelarAberto(false)}
                className="flex-1 px-4 py-2 border border-gray-300 dark:border-zinc-600 rounded-md text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-zinc-700 transition"
              >
                Voltar
              </button>
              <button
                onClick={() => {
                  const motivo = (document.getElementById('motivo-cancelamento') as HTMLTextAreaElement)?.value;
                  if (!motivo || motivo.trim() === '') {
                    toast.error('Por favor, informe o motivo do cancelamento');
                    return;
                  }
                  handleCancelar(motivo);
                }}
                className="flex-1 px-4 py-2 bg-red-600 text-white rounded-md hover:bg-red-700 transition"
              >
                Confirmar Cancelamento
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Detalhes */}
      {modalDetalhesAberto && contaSelecionada && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white dark:bg-zinc-800 rounded-lg p-6 max-w-2xl w-full mx-4 max-h-[90vh] overflow-y-auto">
            <h2 className="text-xl font-bold mb-4 text-gray-900 dark:text-white">
              Detalhes do Título {contaSelecionada.cod_receb}
            </h2>
            
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Cliente</p>
                <p className="text-gray-900 dark:text-white">{contaSelecionada.nome_cliente}</p>
              </div>

              <div>
                <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Status</p>
                <div className="mt-1">{getStatusBadge(contaSelecionada.status)}</div>
              </div>

              <div>
                <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Valor Original</p>
                <p className="text-gray-900 dark:text-white font-mono">{formatarMoeda(contaSelecionada.valor_original)}</p>
              </div>

              <div>
                <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Valor Recebido</p>
                <p className="text-gray-900 dark:text-white font-mono">{formatarMoeda(contaSelecionada.valor_recebido)}</p>
              </div>

              <div>
                <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Data Vencimento</p>
                <p className="text-gray-900 dark:text-white">{formatarData(contaSelecionada.dt_venc)}</p>
              </div>

              <div>
                <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Data Pagamento</p>
                <p className="text-gray-900 dark:text-white">{contaSelecionada.dt_pgto ? formatarData(contaSelecionada.dt_pgto) : '-'}</p>
              </div>

              <div>
                <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Data Emissão</p>
                <p className="text-gray-900 dark:text-white">{formatarData(contaSelecionada.dt_emissao)}</p>
              </div>

              <div>
                <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Número Documento</p>
                <p className="text-gray-900 dark:text-white font-mono">{contaSelecionada.nro_doc || '-'}</p>
              </div>

              <div>
                <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Código Faturamento</p>
                <p className="text-gray-900 dark:text-white font-mono">{contaSelecionada.cod_fat || '-'}</p>
              </div>

              <div>
                <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Conta Financeira</p>
                <p className="text-gray-900 dark:text-white">{contaSelecionada.descricao_conta || '-'}</p>
              </div>

              <div>
                <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Banco</p>
                <p className="text-gray-900 dark:text-white">
                  {contaSelecionada.banco ? (
                    <>
                      <span className="font-mono text-xs text-gray-500 dark:text-gray-400">{contaSelecionada.banco}</span>
                      {contaSelecionada.nome_banco && (
                        <>
                          {" - "}
                          <span>{contaSelecionada.nome_banco}</span>
                        </>
                      )}
                    </>
                  ) : '-'}
                </p>
              </div>

              <div>
                <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Forma Faturamento</p>
                <p className="text-gray-900 dark:text-white">{labelFormaFatura(contaSelecionada.forma_fat)}</p>
              </div>

              {contaSelecionada.obs && (
                <div className="col-span-2">
                  <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Observações</p>
                  <p className="text-gray-900 dark:text-white">{contaSelecionada.obs}</p>
                </div>
              )}
            </div>

            <div className="flex justify-end mt-6">
              <button
                onClick={() => setModalDetalhesAberto(false)}
                className="px-4 py-2 bg-gray-600 text-white rounded-md hover:bg-gray-700 transition"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Histórico de Recebimentos */}
      {modalHistoricoAberto && contaSelecionada && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white dark:bg-zinc-800 rounded-lg p-6 max-w-4xl w-full mx-4 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                Histórico de Recebimentos - Título {contaSelecionada.cod_receb}
              </h2>
              <button
                onClick={() => setModalHistoricoAberto(false)}
                className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
              >
                ✕
              </button>
            </div>

            {/* Informações do Título */}
            <div className="bg-indigo-50 dark:bg-indigo-900/20 rounded-lg p-4 mb-6">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div>
                  <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400">Cliente</p>
                  <p className="text-sm font-semibold text-gray-900 dark:text-white">{contaSelecionada.nome_cliente}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400">Valor Original</p>
                  <p className="text-sm font-semibold text-gray-900 dark:text-white font-mono">{formatarMoeda(contaSelecionada.valor_original)}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400">Total Recebido</p>
                  <p className="text-sm font-semibold text-green-600 dark:text-green-400 font-mono">{formatarMoeda(contaSelecionada.valor_recebido)}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400">Vencimento</p>
                  <p className="text-sm font-semibold text-gray-900 dark:text-white">{formatarData(contaSelecionada.dt_venc)}</p>
                </div>
              </div>
            </div>

            {/* Tabela de Histórico */}
            {historicoRecebimentos.length === 0 ? (
              <div className="text-center py-8 text-gray-500 dark:text-gray-400">
                Nenhum recebimento registrado ainda.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                  <thead className="bg-gray-50 dark:bg-zinc-900">
                    <tr>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Data Pgto
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Valor
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Tipo
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        SF
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Observação
                      </th>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                        Usuário
                      </th>
                    </tr>
                  </thead>
                  <tbody className="bg-white dark:bg-zinc-800 divide-y divide-gray-200 dark:divide-gray-700">
                    {historicoRecebimentos.map((item, index) => (
                      <tr key={index} className="hover:bg-gray-50 dark:hover:bg-zinc-700">
                        <td className="px-4 py-3 whitespace-nowrap text-sm text-gray-900 dark:text-white">
                          {formatarData(item.dt_pgto)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-sm font-mono text-gray-900 dark:text-white">
                          {formatarMoeda(item.valor)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-sm">
                          {item.tipo === 'D' ? (
                            <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200">
                              Débito
                            </span>
                          ) : item.tipo === 'J' ? (
                            <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200">
                              Juros
                            </span>
                          ) : item.tipo === 'E' ? (
                            <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200">
                              Estorno
                            </span>
                          ) : (
                            <span className="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-200">
                              {item.tipo}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-sm text-gray-900 dark:text-white">
                          {item.sf === 'S' ? (
                            <span className="text-green-600 dark:text-green-400 font-semibold">✓ Sim</span>
                          ) : (
                            <span className="text-gray-500 dark:text-gray-400">✗ Não</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-sm text-gray-900 dark:text-white">
                          {item.observacao || '-'}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-sm text-gray-500 dark:text-gray-400">
                          {item.codusr || '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Rodapé */}
            <div className="flex justify-between items-center mt-6 pt-4 border-t border-gray-200 dark:border-gray-700">
              <div className="text-sm text-gray-600 dark:text-gray-400">
                Total de registros: <span className="font-semibold">{historicoRecebimentos.length}</span>
              </div>
              <button
                onClick={() => setModalHistoricoAberto(false)}
                className="px-4 py-2 bg-gray-600 text-white rounded-md hover:bg-gray-700 transition"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Nova Conta a Receber */}
      <Modal
        isOpen={modalNovaContaAberto}
        onClose={() => {
          setModalNovaContaAberto(false);
          // Limpar formulário ao fechar
          setNovaContaDados({
            codcli: null,
            rec_cof_id: null,
            dt_emissao: new Date().toISOString().split('T')[0],
            dt_venc: new Date().toISOString().split('T')[0],
            valor_pgto: 0,
            nro_doc: '',
            tipo: 'R',
            forma_fat: '2',
            banco: '',
            parcelado: false,
            num_parcelas: 1,
            intervalo_dias: 30,
          });
          setParcelas([]);
          setNumParcelasInput('');
        }}
        title="Novo Título a Receber"
        width="w-[96%] max-w-[1400px]"
      >
        <div className="form-compact space-y-3">
          {/* Seção: Dados do Título (2 linhas de 4 campos) */}
          <div className="border-b pb-3">
            <h3 className="text-xs font-semibold mb-2 text-gray-600 dark:text-gray-300 uppercase tracking-wide">Dados do Título</h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {/* Linha 1 */}
              <div>
                <Label>Cliente *</Label>
                <Autocomplete
                  placeholder="Buscar cliente..."
                  apiUrl="/api/contas-receber/clientes"
                  value={novaContaDados.codcli}
                  onChange={(value) => {
                    setNovaContaDados({ ...novaContaDados, codcli: value });
                    // Pré-preenche o banco de cobrança padrão do cliente (cadastro).
                    preencherBancoDoCliente(value);
                  }}
                  mapResponse={(data) => data.clientes || []}
                />
              </div>

              <div>
                <Label>Conta Financeira *</Label>
                <Autocomplete
                  placeholder="Buscar conta..."
                  apiUrl="/api/contas-receber/contas"
                  value={novaContaDados.rec_cof_id}
                  onChange={(value) => {
                    setNovaContaDados({ ...novaContaDados, rec_cof_id: value });
                  }}
                  mapResponse={(data) =>
                    (data.contas || []).map((conta: any) => ({
                      value: conta.id,
                      label: conta.label
                    }))
                  }
                />
              </div>

              <div>
                <Label>Banco</Label>
                <Select
                  value={novaContaDados.banco}
                  onValueChange={(value) => {
                    // Regra banco↔forma (fiel Delphi/GP): MELO libera carteira/promissória/
                    // recibo; qualquer outro banco força BOLETO.
                    const novaForma =
                      value === '5'
                        ? (FORMAS_MELO.some((f) => f.value === novaContaDados.forma_fat)
                            ? novaContaDados.forma_fat
                            : '4')
                        : '2';
                    setNovaContaDados({ ...novaContaDados, banco: value, forma_fat: novaForma });
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione o banco" />
                  </SelectTrigger>
                  <SelectContent>
                    {bancosNovoTitulo.map((b) => (
                      <SelectItem key={b.value} value={b.value}>{b.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {BANCOS_BOLETO_SUSPENSO.has(novaContaDados.banco) && (
                  <p className="text-[11px] text-red-600 mt-1 flex items-center gap-1">
                    <AlertTriangle className="h-3 w-3" /> Emissão de boleto suspensa para este banco.
                  </p>
                )}
              </div>

              <div>
                <Label>Forma de Faturamento</Label>
                <Select
                  value={novaContaDados.forma_fat}
                  onValueChange={(value) => setNovaContaDados({ ...novaContaDados, forma_fat: value })}
                  disabled={novaContaDados.banco !== '5'}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione a forma" />
                  </SelectTrigger>
                  <SelectContent>
                    {(novaContaDados.banco === '5' ? FORMAS_MELO : OPCOES_FORMA_FATURA.filter((o) => o.value === '2')).map((o) => (
                      <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {novaContaDados.banco !== '' && novaContaDados.banco !== '5' && (
                  <p className="text-[11px] text-gray-500 mt-1">Boleto obrigatório fora da MELO.</p>
                )}
              </div>

              {/* Linha 2 */}
              <div>
                <Label>Data de Emissão *</Label>
                <Input
                  type="date"
                  value={novaContaDados.dt_emissao}
                  onChange={(e) => setNovaContaDados({ ...novaContaDados, dt_emissao: e.target.value })}
                />
                <p className="text-[11px] text-gray-500 mt-1">Base para o prazo das parcelas.</p>
              </div>

              <div>
                <Label>Valor do Título *</Label>
                <div className="relative">
                  <span className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground text-xs font-semibold">
                    R$
                  </span>
                  <Input
                    type="text"
                    placeholder="0,00"
                    value={typeof novaContaDados.valor_pgto === 'number' && novaContaDados.valor_pgto > 0
                      ? mascaraInputBRL(String(Math.round(novaContaDados.valor_pgto * 100)))
                      : novaContaDados.valor_pgto_input || ''}
                    onChange={(e) => {
                      const mascarado = mascaraInputBRL(e.target.value);
                      setNovaContaDados({ ...novaContaDados, valor_pgto: desmascarar(mascarado), valor_pgto_input: mascarado } as any);
                    }}
                    className="pl-8"
                  />
                </div>
              </div>

              <div>
                <Label>Número do Documento</Label>
                <Input
                  type="text"
                  placeholder="EX: DESCRIÇÃO"
                  value={novaContaDados.nro_doc}
                  onChange={(e) => setNovaContaDados({ ...novaContaDados, nro_doc: e.target.value })}
                />
              </div>

              <div>
                <Label>Tipo</Label>
                <Select
                  value={novaContaDados.tipo}
                  onValueChange={(value) => setNovaContaDados({ ...novaContaDados, tipo: value })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione o tipo" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="R">Recebimento</SelectItem>
                    <SelectItem value="D">Devolução</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          {/* Seção: Parcelas (sempre ativa — o vencimento do título vem das parcelas).
              Mesma mecânica do Novo Faturamento: intervalo + quantidade → gerar, com dias e
              vencimento editáveis e ajuste automático de dia útil (fim de semana/feriado). */}
          <div className="border-b pb-3">
            <h3 className="text-xs font-semibold mb-2 text-gray-600 dark:text-gray-300 uppercase tracking-wide">Parcelas</h3>
            <div className="flex flex-wrap items-end gap-2 mb-2">
              <div className="w-36">
                <Label>Intervalo de dias</Label>
                <Input
                  type="number"
                  min="1"
                  value={novaContaDados.intervalo_dias}
                  onChange={(e) =>
                    setNovaContaDados({ ...novaContaDados, intervalo_dias: parseInt(e.target.value) || 0 })
                  }
                  placeholder="30"
                />
              </div>
              <div className="w-36">
                <Label>Quantidade (vezes)</Label>
                <Input
                  type="number"
                  min="1"
                  max="60"
                  value={numParcelasInput}
                  onChange={(e) => setNumParcelasInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      gerarParcelasNT();
                    }
                  }}
                  placeholder="Ex: 3"
                />
              </div>
              <Button type="button" onClick={gerarParcelasNT} className="h-9">
                + Gerar parcelas
              </Button>
            </div>

            <p className="text-[11px] text-gray-500 mb-2">
              Vencimentos contados a partir da <strong>data de emissão</strong>, com ajuste
              automático para dia útil. Você pode editar os dias e o vencimento de cada parcela.
            </p>

            <div className="max-h-64 overflow-y-auto rounded border border-gray-200 dark:border-zinc-700">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-gray-100 dark:bg-zinc-800">
                  <tr>
                    <th className="px-2 py-1 text-left">Parcela</th>
                    <th className="px-2 py-1 text-center">Dias</th>
                    <th className="px-2 py-1 text-left">Vencimento</th>
                    <th className="px-2 py-1 text-right">Valor</th>
                    <th className="px-2 py-1 w-8"></th>
                  </tr>
                </thead>
                <tbody>
                  {parcelas.map((p, i) => (
                    <tr key={i} className="border-b border-gray-100 dark:border-zinc-800">
                      <td className="px-2 py-1">{i + 1}</td>
                      <td className="px-2 py-1 text-center">
                        <input
                          type="number"
                          min={1}
                          value={p.dias}
                          onChange={(e) => atualizarDiasNT(i, e.target.value)}
                          className="w-16 text-xs text-center px-1 py-0.5 border rounded bg-white dark:bg-zinc-900 border-gray-300 dark:border-zinc-700 text-black dark:text-white"
                        />
                      </td>
                      <td className="px-2 py-1">
                        <input
                          type="date"
                          value={p.vencimento}
                          onChange={(e) => atualizarVencimentoNT(i, e.target.value)}
                          className="text-xs px-1 py-0.5 border rounded bg-white dark:bg-zinc-900 border-gray-300 dark:border-zinc-700 text-black dark:text-white"
                        />
                      </td>
                      <td className="px-2 py-1 text-right tabular-nums">
                        {formatarMoeda(valorParcelaNT(i, parcelas.length))}
                      </td>
                      <td className="px-2 py-1 text-center">
                        <button
                          type="button"
                          onClick={() => removerParcelaNT(i)}
                          className="text-red-500 hover:text-red-700"
                          title="Remover parcela"
                        >
                          ✕
                        </button>
                      </td>
                    </tr>
                  ))}
                  {parcelas.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-2 py-4 text-center text-gray-500">
                        Sem parcelas. Informe intervalo + quantidade e clique em "Gerar parcelas".
                      </td>
                    </tr>
                  )}
                </tbody>
                {parcelas.length > 0 && (
                  <tfoot>
                    <tr className="font-semibold bg-gray-100 dark:bg-zinc-800">
                      <td className="px-2 py-1 text-left" colSpan={3}>Total</td>
                      <td className="px-2 py-1 text-right tabular-nums">
                        {formatarMoeda(Number(novaContaDados.valor_pgto) || 0)}
                      </td>
                      <td></td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>

          {/* Botões de Ação */}
          <div className="flex justify-end gap-3 pt-4 border-t">
            <Button
              type="button"
              variant="outline"
              onClick={() => setModalNovaContaAberto(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleSalvarNovaConta}
            >
              Salvar Título
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal de Recebimento em lote (Dar Baixa) — reusa o motor do Caixa */}
      <ModalRecebimentoTitulos
        isOpen={modalRecebLoteAberto}
        titulos={selecionadosBaixa.map((c) => ({
          cod_receb: c.cod_receb,
          codcli: c.codcli,
          nome_cliente: c.nome_cliente,
          nro_doc: c.nro_doc,
          dt_venc: c.dt_venc,
          valor_original: Number(c.valor_original || 0),
          valor_recebido: Number(c.valor_recebido || 0),
          forma_fat: c.forma_fat,
        }))}
        username={user?.usuario || ''}
        user={user as any}
        onClose={() => setModalRecebLoteAberto(false)}
        onSuccess={() => {
          setModalRecebLoteAberto(false);
          setSelecionadosBaixa([]);
          consultarContasReceber(paginaAtual, itensPorPagina, filtros);
        }}
      />

      {/* Baixar Juros (liberar taxa) por linha */}
      <ModalBaixarJuros
        isOpen={modalBaixarJurosAberto}
        conta={contaBaixarJuros}
        username={user?.usuario || ''}
        user={user as any}
        onClose={() => setModalBaixarJurosAberto(false)}
        onSuccess={() => {
          setModalBaixarJurosAberto(false);
          setContaBaixarJuros(null);
          consultarContasReceber(paginaAtual, itensPorPagina, filtros);
        }}
      />

      {/* Baixar Juros em LOTE (selecionados) */}
      <ModalBaixarJurosLote
        isOpen={modalJurosLoteAberto}
        titulos={selecionadosBaixa.map((c) => ({
          cod_receb: c.cod_receb,
          nro_doc: c.nro_doc,
          nome_cliente: c.nome_cliente,
        }))}
        username={user?.usuario || ''}
        user={user as any}
        onClose={() => setModalJurosLoteAberto(false)}
        onSuccess={() => {
          setModalJurosLoteAberto(false);
          setSelecionadosBaixa([]);
          consultarContasReceber(paginaAtual, itensPorPagina, filtros);
        }}
      />

      {/* Cancelar Título Avulso em LOTE (selecionados) */}
      <ModalCancelarAvulsoLote
        isOpen={modalCancelAvulsoLoteAberto}
        titulos={selecionadosBaixa.map((c) => ({
          cod_receb: c.cod_receb,
          nro_doc: c.nro_doc,
          cod_fat: c.cod_fat,
          grupo_pagamento_id: c.grupo_pagamento_id,
        }))}
        username={user?.usuario || user?.codusr || ''}
        onClose={() => setModalCancelAvulsoLoteAberto(false)}
        onSuccess={() => {
          setModalCancelAvulsoLoteAberto(false);
          setSelecionadosBaixa([]);
          consultarContasReceber(paginaAtual, itensPorPagina, filtros);
        }}
      />

      {/* Modal de Comprovantes de Pagamento (aba do Delphi) */}
      <ModalComprovantes
        isOpen={modalComprovantesAberto}
        onClose={() => setModalComprovantesAberto(false)}
        username={user?.usuario || ''}
        buscaInicial={comprovanteBuscaInicial}
      />

      {/* Modal de Conciliação Bancária */}
      <ModalConciliacao
        isOpen={modalConciliacaoAberto}
        onClose={() => setModalConciliacaoAberto(false)}
        usuario={user?.usuario || ''}
        filial={(user as any)?.filial ? String((user as any).filial) : ''}
        codContaPadrao={(user as any)?.cod_conta ? String((user as any).cod_conta) : ''}
      />

      {/* Consulta Avançada do Financeiro — Recebimentos (dados de db_manaus = unidade MAO) */}
      <ModalConsultaAvancadaReceb
        isOpen={modalConsultaAvancadaAberto}
        onClose={() => setModalConsultaAvancadaAberto(false)}
        usuario={user?.usuario || ''}
        filial="MAO"
      />

      {/* Crédito Temporário (Financeiro › Contas a Receber › Crédito Temporário no Delphi) */}
      <CreditoTemporarioModal
        isOpen={modalCreditoTempAberto}
        onClose={() => setModalCreditoTempAberto(false)}
      />

      <ModalAIdentificar
        isOpen={modalAIdentificarAberto}
        onClose={() => setModalAIdentificarAberto(false)}
        usuario={user?.usuario || ''}
        filial={(user as any)?.filial ? String((user as any).filial) : ''}
        codContaPadrao={(user as any)?.cod_conta ? String((user as any).cod_conta) : ''}
      />

      {/* Modal de Importação de Cartão */}
      <Modal
        isOpen={modalImportacaoCartao}
        onClose={() => {
          setModalImportacaoCartao(false);
          setArquivo(null);
          setConteudoArquivo('');
          setPreviewArquivo([]);
          setResultadoImportacao(null);
          setResultadoConciliacao(null);
          setFilialSelecionada('TODAS');
        }}
        title="Importação e Conciliação de Cartão"
      >
        <div className="space-y-6 max-h-[75vh] overflow-y-auto">
          {/* Upload de Arquivo */}
          <div className="space-y-4">
            <div>
              <Label htmlFor="filial">Filial (Opcional)</Label>
              <Select value={filialSelecionada} onValueChange={setFilialSelecionada}>
                <SelectTrigger className="mt-1">
                  <SelectValue placeholder="Todas as filiais" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="TODAS">Todas</SelectItem>
                  <SelectItem value="Manaus">Manaus</SelectItem>
                  <SelectItem value="Porto Velho">Porto Velho</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-gray-500 mt-1">
                Filtrar registros por filial (identificação automática por código da loja)
              </p>
            </div>

            <div>
              <Label htmlFor="arquivo_cartao">Arquivo CSV/TXT</Label>
              <div className="mt-2 flex items-center gap-4">
                <input
                  id="arquivo_cartao"
                  type="file"
                  accept=".csv,.txt"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;

                    if (!file.name.endsWith('.csv') && !file.name.endsWith('.txt')) {
                      toast.error('Por favor, selecione um arquivo CSV ou TXT');
                      return;
                    }

                    setArquivo(file);
                    setResultadoImportacao(null);
                    setResultadoConciliacao(null);

                    const reader = new FileReader();
                    reader.onload = (evt) => {
                      const texto = evt.target?.result as string;
                      setConteudoArquivo(texto);
                      const linhas = texto.split('\n').slice(0, 5);
                      setPreviewArquivo(linhas);
                    };
                    reader.readAsText(file);
                  }}
                  className="hidden"
                />
                <label
                  htmlFor="arquivo_cartao"
                  className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg cursor-pointer hover:bg-blue-700 transition-colors"
                >
                  <Upload className="w-4 h-4" />
                  Selecionar Arquivo
                </label>
                {arquivo && (
                  <span className="text-sm text-gray-600 dark:text-gray-400">
                    {arquivo.name} ({(arquivo.size / 1024).toFixed(2)} KB)
                  </span>
                )}
              </div>
            </div>

            {previewArquivo.length > 0 && (
              <div>
                <Label>Preview (primeiras 5 linhas)</Label>
                <div className="mt-2 bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg p-3 font-mono text-xs overflow-x-auto">
                  {previewArquivo.map((linha, index) => (
                    <div key={index} className="whitespace-nowrap">
                      {linha}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex gap-2 justify-end">
              <Button
                variant="outline"
                onClick={() => {
                  setArquivo(null);
                  setConteudoArquivo('');
                  setPreviewArquivo([]);
                  setResultadoImportacao(null);
                  setResultadoConciliacao(null);
                }}
                disabled={!arquivo || importando}
              >
                Limpar
              </Button>
              <Button
                onClick={async () => {
                  if (!arquivo || !conteudoArquivo) {
                    toast.error('Selecione um arquivo primeiro');
                    return;
                  }

                  try {
                    setImportando(true);

                    const response = await fetch('/api/conciliacao-cartao/importar', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        arquivo: conteudoArquivo,
                        nomeArquivo: arquivo.name,
                        filtroFilial: filialSelecionada === 'TODAS' ? null : filialSelecionada
                      })
                    });

                    const data = await response.json();

                    if (!response.ok) {
                      throw new Error(data.error || 'Erro ao importar arquivo');
                    }

                    setResultadoImportacao(data);
                    toast.success('✅ Importação concluída!', {
                      description: `${data.resumo.inseridos} registros inseridos`
                    });

                  } catch (error: any) {
                    toast.error(`Erro ao importar: ${error.message}`);
                  } finally {
                    setImportando(false);
                  }
                }}
                disabled={!arquivo || importando}
                className="bg-green-600 hover:bg-green-700"
              >
                {importando ? 'Importando...' : 'Importar Arquivo'}
              </Button>
            </div>
          </div>

          {/* Resultado da Importação */}
          {resultadoImportacao && (
            <div className="space-y-4 p-4 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg">
              <h3 className="font-semibold text-lg flex items-center gap-2">
                <CheckCircle className="w-5 h-5 text-green-600" />
                Resultado da Importação
              </h3>
              
              <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
                <div className="bg-blue-50 dark:bg-blue-900/20 p-4 rounded-lg border border-blue-200 dark:border-blue-800">
                  <p className="text-sm text-gray-600 dark:text-gray-400">Total de Linhas</p>
                  <p className="text-2xl font-bold text-blue-600">{resultadoImportacao.resumo.totalLinhas}</p>
                </div>
                <div className="bg-purple-50 dark:bg-purple-900/20 p-4 rounded-lg border border-purple-200 dark:border-purple-800">
                  <p className="text-sm text-gray-600 dark:text-gray-400">Processados</p>
                  <p className="text-2xl font-bold text-purple-600">{resultadoImportacao.resumo.registrosProcessados}</p>
                </div>
                <div className="bg-green-50 dark:bg-green-900/20 p-4 rounded-lg border border-green-200 dark:border-green-800">
                  <p className="text-sm text-gray-600 dark:text-gray-400">Inseridos</p>
                  <p className="text-2xl font-bold text-green-600">{resultadoImportacao.resumo.inseridos}</p>
                </div>
                <div className="bg-yellow-50 dark:bg-yellow-900/20 p-4 rounded-lg border border-yellow-200 dark:border-yellow-800">
                  <p className="text-sm text-gray-600 dark:text-gray-400">Duplicados</p>
                  <p className="text-2xl font-bold text-yellow-600">{resultadoImportacao.resumo.duplicados}</p>
                </div>
                <div className="bg-red-50 dark:bg-red-900/20 p-4 rounded-lg border border-red-200 dark:border-red-800">
                  <p className="text-sm text-gray-600 dark:text-gray-400">Erros</p>
                  <p className="text-2xl font-bold text-red-600">{resultadoImportacao.resumo.erros}</p>
                </div>
              </div>

              {resultadoImportacao.detalhesErros && resultadoImportacao.detalhesErros.length > 0 && (
                <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
                  <h4 className="font-semibold text-red-900 dark:text-red-100 mb-2 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4" />
                    Erros Encontrados
                  </h4>
                  <ul className="space-y-1 text-sm text-red-800 dark:text-red-200">
                    {resultadoImportacao.detalhesErros.map((erro: string, index: number) => (
                      <li key={index}>• {erro}</li>
                    ))}
                  </ul>
                </div>
              )}

              <p className="text-sm text-gray-600 dark:text-gray-400">
                Filial: <strong>{resultadoImportacao.resumo.filial}</strong>
              </p>

              {resultadoImportacao.resumo.inseridos > 0 && (
                <div className="flex justify-end">
                  <Button
                    onClick={async () => {
                      try {
                        setConciliando(true);

                        const response = await fetch('/api/conciliacao-cartao/conciliar', {
                          method: 'POST'
                        });

                        const data = await response.json();

                        if (!response.ok) {
                          throw new Error(data.error || 'Erro ao processar conciliação');
                        }

                        setResultadoConciliacao(data.resultado);
                        toast.success('✅ Conciliação concluída!', {
                          description: `${data.resultado.conciliados} registros conciliados`
                        });

                      } catch (error: any) {
                        toast.error(`Erro na conciliação: ${error.message}`);
                      } finally {
                        setConciliando(false);
                      }
                    }}
                    disabled={conciliando}
                    className="bg-blue-600 hover:bg-blue-700"
                  >
                    {conciliando ? 'Conciliando...' : '🔄 Processar Conciliação'}
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* Resultado da Conciliação */}
          {resultadoConciliacao && (
            <div className="space-y-4 p-4 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg">
              <h3 className="font-semibold text-lg flex items-center gap-2">
                <CheckCircle className="w-5 h-5 text-green-600" />
                Resultado da Conciliação
              </h3>
              
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="bg-blue-50 dark:bg-blue-900/20 p-4 rounded-lg border border-blue-200 dark:border-blue-800">
                  <p className="text-sm text-gray-600 dark:text-gray-400">Total Processados</p>
                  <p className="text-2xl font-bold text-blue-600">{resultadoConciliacao.totalProcessados}</p>
                </div>
                <div className="bg-green-50 dark:bg-green-900/20 p-4 rounded-lg border border-green-200 dark:border-green-800">
                  <p className="text-sm text-gray-600 dark:text-gray-400">✅ Conciliados</p>
                  <p className="text-2xl font-bold text-green-600">{resultadoConciliacao.conciliados}</p>
                </div>
                <div className="bg-yellow-50 dark:bg-yellow-900/20 p-4 rounded-lg border border-yellow-200 dark:border-yellow-800">
                  <p className="text-sm text-gray-600 dark:text-gray-400">⚠️ Não Localizados</p>
                  <p className="text-2xl font-bold text-yellow-600">{resultadoConciliacao.naoLocalizados}</p>
                </div>
                <div className="bg-red-50 dark:bg-red-900/20 p-4 rounded-lg border border-red-200 dark:border-red-800">
                  <p className="text-sm text-gray-600 dark:text-gray-400">❌ Erros</p>
                  <p className="text-2xl font-bold text-red-600">{resultadoConciliacao.erros}</p>
                </div>
              </div>

              {resultadoConciliacao.detalhes && resultadoConciliacao.detalhes.length > 0 && (
                <div className="space-y-2">
                  <h4 className="font-semibold text-gray-900 dark:text-gray-100">Detalhes:</h4>
                  <div className="max-h-96 overflow-y-auto space-y-2">
                    {resultadoConciliacao.detalhes.slice(0, 20).map((detalhe: any, index: number) => (
                      <div
                        key={index}
                        className={`p-3 rounded-lg border text-sm ${
                          detalhe.status === 'CONCILIADO'
                            ? 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800'
                            : detalhe.status === 'NAO_LOCALIZADO'
                            ? 'bg-yellow-50 dark:bg-yellow-900/20 border-yellow-200 dark:border-yellow-800'
                            : 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div className="flex-1">
                            <p className="font-medium">
                              NSU: {detalhe.nsu} | Auth: {detalhe.autorizacao}
                              {detalhe.parcela && ` | Parcela: ${detalhe.parcela}`}
                            </p>
                            <p className="text-xs mt-1 opacity-80">
                              {detalhe.mensagem}
                              {detalhe.cod_receb && ` • Cod. Receb: ${detalhe.cod_receb}`}
                            </p>
                          </div>
                          <span className={`px-2 py-1 rounded text-xs font-medium ${
                            detalhe.status === 'CONCILIADO'
                              ? 'bg-green-100 text-green-800 dark:bg-green-800 dark:text-green-100'
                              : detalhe.status === 'NAO_LOCALIZADO'
                              ? 'bg-yellow-100 text-yellow-800 dark:bg-yellow-800 dark:text-yellow-100'
                              : 'bg-red-100 text-red-800 dark:bg-red-800 dark:text-red-100'
                          }`}>
                            {detalhe.status === 'CONCILIADO' ? '✅' : detalhe.status === 'NAO_LOCALIZADO' ? '⚠️' : '❌'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                  {resultadoConciliacao.detalhes.length > 20 && (
                    <p className="text-sm text-gray-500 text-center mt-2">
                      Mostrando primeiros 20 de {resultadoConciliacao.detalhes.length} registros
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* Modal Relatório */}
      <Modal
        isOpen={modalRelatorioAberto}
        onClose={() => { setModalRelatorioAberto(false); setRelatResultado(null); }}
        title="Gerar Relatório - Contas a Receber"
        width="w-[97%] max-w-7xl"
      >
        {/* Sem overflow-visible: o corpo do modal rola normalmente. O dropdown
            da conta (Autocomplete) sai em portal, então não é mais recortado —
            era só por causa dele que este modal abria mão do scroll. */}
        <div className="form-compact space-y-4 p-4">
          <p className="text-xs text-gray-600 dark:text-gray-400">
            Escolha o relatório e informe os <b>parâmetros próprios</b> dele (período, cliente, conta, classe e taxa de juros), como na tela de relatórios do Delphi.
          </p>

          <div>
            <label className="text-xs font-semibold uppercase tracking-wide text-gray-600 dark:text-gray-300 block mb-1">
              Tipo de Relatório
            </label>
            <select
              value={tipoRelatorio}
              onChange={(e) => { setTipoRelatorio(e.target.value as TipoRelatorio); setRelatResultado(null); }}
              className="w-full h-10 px-3 text-sm border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-zinc-800 text-gray-800 dark:text-gray-200 focus:ring-1 focus:ring-blue-500"
            >
              {OPCOES_RELATORIO.map((op) => (
                <option key={op.value} value={op.value}>{op.label}</option>
              ))}
            </select>
            <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1">
              {OPCOES_RELATORIO.find((o) => o.value === tipoRelatorio)?.desc}
            </p>
          </div>

          <div className="text-xs font-semibold uppercase tracking-wide text-gray-600 dark:text-gray-300 border-b pb-1">
            Parâmetros
          </div>
          <div className="grid grid-cols-2 gap-3">
            {CAMPOS_RELATORIO[tipoRelatorio].datas && (
              <>
                {CAMPOS_RELATORIO[tipoRelatorio].periodoOpcional && (
                  <label className="col-span-2 flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={relatParams.periodoAtivo}
                      onChange={(e) => setRelatParams((p) => ({ ...p, periodoAtivo: e.target.checked }))}
                    />
                    Filtrar por período (desmarcado = todos)
                  </label>
                )}
                {(!CAMPOS_RELATORIO[tipoRelatorio].periodoOpcional || relatParams.periodoAtivo) && (
                  <>
                    <div>
                      <Label>Data início</Label>
                      <Input
                        type="date"
                        value={relatParams.data_inicio}
                        onChange={(e) => setRelatParams((p) => ({ ...p, data_inicio: e.target.value }))}
                      />
                    </div>
                    <div>
                      <Label>Data fim</Label>
                      <Input
                        type="date"
                        value={relatParams.data_fim}
                        onChange={(e) => setRelatParams((p) => ({ ...p, data_fim: e.target.value }))}
                      />
                    </div>
                  </>
                )}
              </>
            )}
            {CAMPOS_RELATORIO[tipoRelatorio].cliente && (
              <div className="col-span-2">
                <Label>
                  Cliente{' '}
                  {CAMPOS_RELATORIO[tipoRelatorio].clienteObrig
                    ? '(obrigatório)'
                    : tipoRelatorio === 'por_cliente'
                    ? '(vazio = todos)'
                    : '(opcional)'}
                </Label>
                <Autocomplete
                  placeholder="Buscar cliente..."
                  apiUrl="/api/contas-receber/clientes"
                  value={relatParams.codcli}
                  onChange={(value) => setRelatParams((p) => ({ ...p, codcli: value }))}
                  mapResponse={(data) => data.clientes || []}
                />
              </div>
            )}
            {CAMPOS_RELATORIO[tipoRelatorio].escopo && (
              <div className="col-span-2">
                <Label>Escopo</Label>
                <div className="flex flex-wrap gap-4 text-sm mt-1">
                  {([['T', 'Todos'], ['C', 'Cliente'], ['V', 'Vendedor'], ['O', 'Órgãos Públicos']] as const).map(([v, l]) => (
                    <label key={v} className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        name="escopo_rel"
                        checked={relatParams.escopo === v}
                        onChange={() => setRelatParams((p) => ({ ...p, escopo: v }))}
                      />
                      {l}
                    </label>
                  ))}
                </div>
                {relatParams.escopo === 'C' && (
                  <div className="mt-2">
                    <Label>Cliente</Label>
                    <Autocomplete
                      placeholder="Buscar cliente..."
                      apiUrl="/api/contas-receber/clientes"
                      value={relatParams.codcli}
                      onChange={(value) => setRelatParams((p) => ({ ...p, codcli: value }))}
                      mapResponse={(data) => data.clientes || []}
                    />
                  </div>
                )}
                {relatParams.escopo === 'V' && (
                  <div className="mt-2">
                    <Label>Vendedor</Label>
                    {/* Busca igual à do cliente — no Delphi o vendedor também é
                        escolhido por consulta, não digitando o código. */}
                    <Autocomplete
                      placeholder="Buscar vendedor..."
                      apiUrl="/api/contas-receber/vendedores"
                      value={relatParams.codvend}
                      onChange={(value) => setRelatParams((p) => ({ ...p, codvend: value }))}
                      mapResponse={(data) => data.vendedores || []}
                    />
                  </div>
                )}
              </div>
            )}
            {CAMPOS_RELATORIO[tipoRelatorio].conta && (
              <div>
                <Label>Conta (opcional)</Label>
                <Autocomplete
                  placeholder="Buscar conta (código ou nome)..."
                  apiUrl="/api/contas-receber/dbcontas"
                  value={relatParams.cod_conta}
                  onChange={(value) => setRelatParams((p) => ({ ...p, cod_conta: value }))}
                  mapResponse={(data) => data.contas || []}
                />
              </div>
            )}
            {CAMPOS_RELATORIO[tipoRelatorio].classe && (
              <div>
                <Label>Classe de pagamento</Label>
                <Select
                  value={relatParams.classe_pgto}
                  onValueChange={(v) => setRelatParams((p) => ({ ...p, classe_pgto: v }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="T">Todos</SelectItem>
                    <SelectItem value="I">À vista</SelectItem>
                    <SelectItem value="V">Inativo</SelectItem>
                    <SelectItem value="A">Classe A</SelectItem>
                    <SelectItem value="B">Classe B</SelectItem>
                    <SelectItem value="C">Classe C</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
            {CAMPOS_RELATORIO[tipoRelatorio].pagoNaoPago && (
              <div>
                <Label>Situação</Label>
                <Select
                  value={relatParams.rec_filtro || 'T'}
                  onValueChange={(v) => setRelatParams((p) => ({ ...p, rec_filtro: (v === 'T' ? '' : v) as '' | 'S' | 'N' }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="T">Todos</SelectItem>
                    <SelectItem value="N">Não pago</SelectItem>
                    <SelectItem value="S">Pago</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
            {CAMPOS_RELATORIO[tipoRelatorio].pagoNaoPago && (
              <div>
                <Label>Ramo</Label>
                {/* ckbAutoPecas / ckbFerramentas do Delphi: os dois marcados
                    mandam vazio (todos); só um marcado manda 'A' ou 'F'. */}
                <div className="flex items-center gap-4 mt-1">
                  {([
                    ['autoPecas', 'Auto Peças'],
                    ['ferramentas', 'Ferramentas'],
                  ] as const).map(([campo, rotulo]) => (
                    <label key={campo} className="flex items-center gap-1.5 text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        checked={relatParams[campo]}
                        onChange={(e) =>
                          setRelatParams((p) => ({ ...p, [campo]: e.target.checked }))
                        }
                      />
                      {rotulo}
                    </label>
                  ))}
                </div>
                <p className="text-[10px] text-gray-500 mt-1">
                  O ramo vem de quem emitiu a fatura (registro de inclusão em dbacao);
                  títulos migrados do Oracle não têm esse registro.
                </p>
              </div>
            )}
            {CAMPOS_RELATORIO[tipoRelatorio].uf && (
              <div>
                <label className="flex items-center gap-2 mb-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={relatParams.ufAtiva}
                    onChange={(e) =>
                      setRelatParams((p) => ({ ...p, ufAtiva: e.target.checked, uf: '' }))
                    }
                  />
                  <span className="text-xs font-semibold uppercase tracking-wide text-gray-600 dark:text-gray-300">
                    UF
                  </span>
                </label>
                {/* Como no Delphi: o combo só habilita com o check marcado. */}
                <select
                  disabled={!relatParams.ufAtiva}
                  value={relatParams.uf}
                  onChange={(e) => setRelatParams((p) => ({ ...p, uf: e.target.value }))}
                  className="flex h-9 w-full rounded-md border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-800 text-gray-900 dark:text-white px-3 text-sm disabled:opacity-50"
                >
                  <option value="">Selecione...</option>
                  {ufsRelat.map((u) => (
                    <option key={u.value} value={u.value}>{u.label}</option>
                  ))}
                </select>
              </div>
            )}
            {CAMPOS_RELATORIO[tipoRelatorio].juros && (
              <div>
                <Label>Taxa de juros (% mês)</Label>
                <Input
                  placeholder="8,00"
                  value={relatParams.tx_juros}
                  onChange={(e) => setRelatParams((p) => ({ ...p, tx_juros: e.target.value }))}
                />
                <p className="text-[10px] text-gray-500 mt-1">
                  Mesma conta do Oracle (CAIXA.CALULAR_JUROS): taxa/3000 × (saldo em aberto + juros em aberto) × dias de atraso.
                </p>
              </div>
            )}
            {CAMPOS_RELATORIO[tipoRelatorio].dia_juros && (
              <div>
                <Label>Com juros até</Label>
                <Input
                  type="date"
                  value={relatParams.dia_juros}
                  onChange={(e) => setRelatParams((p) => ({ ...p, dia_juros: e.target.value }))}
                />
                <p className="text-[10px] text-gray-500 mt-1">
                  Data-base do atraso e do juros (vazio = hoje), como o campo do Delphi.
                </p>
              </div>
            )}
            {CAMPOS_RELATORIO[tipoRelatorio].tarifa && (
              <div>
                <label className="flex items-center gap-2 mb-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={relatTarifaAtiva}
                    onChange={(e) => {
                      const ligado = e.target.checked;
                      setRelatTarifaAtiva(ligado);
                      // Ao marcar, o Delphi já sugere 1,57 (ckCli_TarifaBancClick).
                      setRelatParams((p) => ({ ...p, tarifa: ligado ? '1,57' : '' }));
                    }}
                  />
                  <span className="text-xs font-semibold uppercase tracking-wide text-gray-600 dark:text-gray-300">
                    Tarifa bancária (R$)
                  </span>
                </label>
                <Input
                  placeholder="1,57"
                  disabled={!relatTarifaAtiva}
                  value={relatParams.tarifa}
                  onChange={(e) => setRelatParams((p) => ({ ...p, tarifa: e.target.value }))}
                />
                <p className="text-[10px] text-gray-500 mt-1">
                  Cobrada por título: entra na coluna TARIFA e soma no valor em aberto.
                </p>
              </div>
            )}
          </div>

          {/* Barra de ações: Gerar (preview) + Colunas (toggle) + Imprimir/PDF/Excel */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={gerandoRelatorio}
              onClick={gerarPreviewRelatorio}
              className="flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white rounded-md transition-colors text-sm font-medium"
            >
              {gerandoRelatorio ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              Gerar
            </button>
            <button
              type="button"
              onClick={() => setMostrarColunasRelat((v) => !v)}
              className="flex items-center gap-1 px-3 py-2 border border-gray-300 dark:border-zinc-600 rounded-md text-sm hover:bg-gray-50 dark:hover:bg-zinc-800"
            >
              <Columns3 className="w-4 h-4" />
              Colunas ({relatColunas.filter((c) => c.visivel).length}/{relatColunas.length})
            </button>
            {relatResultado && relatResultado.rows.length > 0 && (
              <div className="flex gap-2 ml-auto">
                <button type="button" onClick={imprimirRelatorio} className="flex items-center gap-1 px-3 py-2 border border-gray-300 dark:border-zinc-600 rounded-md text-sm hover:bg-gray-50 dark:hover:bg-zinc-800">
                  <Printer className="w-4 h-4" /> Imprimir
                </button>
                <button type="button" disabled={gerandoRelatorio} onClick={() => handleGerarRelatorio('pdf')} className="flex items-center gap-1 px-3 py-2 border border-gray-300 dark:border-zinc-600 rounded-md text-sm hover:bg-gray-50 dark:hover:bg-zinc-800">
                  <FileText className="w-4 h-4" /> PDF
                </button>
                <button type="button" disabled={gerandoRelatorio} onClick={() => handleGerarRelatorio('excel')} className="flex items-center gap-1 px-3 py-2 border border-gray-300 dark:border-zinc-600 rounded-md text-sm hover:bg-gray-50 dark:hover:bg-zinc-800">
                  <Download className="w-4 h-4" /> Excel
                </button>
              </div>
            )}
          </div>

          {/* Gerenciador de colunas (colapsável) */}
          {mostrarColunasRelat && (
            <div className="border rounded-md p-3 bg-gray-50 dark:bg-zinc-900/40">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-gray-600 dark:text-gray-300">Colunas do Relatório (marque para exibir · arraste para reordenar)</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1">
                {relatColunas.map((c, i) => (
                  <div
                    key={c.key}
                    draggable
                    onDragStart={() => setDragColIdx(i)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragColIdx !== null && dragColIdx !== i) { moverColuna(dragColIdx, i); setDragColIdx(i); }
                    }}
                    onDragEnd={() => setDragColIdx(null)}
                    className={`flex items-center gap-2 px-2 py-1 rounded border text-[11px] cursor-move select-none ${
                      dragColIdx === i ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/30' : 'border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-800'
                    }`}
                    title="Arraste para reordenar"
                  >
                    <span className="text-gray-400">⠿</span>
                    <input type="checkbox" checked={c.visivel} onChange={() => toggleColunaVisivel(i)} onClick={(e) => e.stopPropagation()} className="h-3.5 w-3.5" />
                    <span className={c.visivel ? 'text-gray-800 dark:text-gray-200' : 'text-gray-400 line-through'}>{c.label}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Preview do relatório */}
          {relatResultado && relatResultado.rows.length > 0 && (() => {
            const cols = colunasVisiveisRel();
            const { grupos, total, qtd } = agruparRelat(relatResultado.rows, relatResultado.layout);
            const ehNum = (k: string) => TIPO_COL_REL[k] === 'money' || TIPO_COL_REL[k] === 'num';
            return (
              <div className="border rounded-md overflow-auto max-h-[45vh]">
                <table className="w-full text-xs whitespace-nowrap">
                  <thead className="sticky top-0 bg-gray-100 dark:bg-zinc-800">
                    <tr>{cols.map((c) => <th key={c.key} className={`px-2 py-1 border-b text-left ${ehNum(c.key) ? 'text-right' : ''}`}>{c.label}</th>)}</tr>
                  </thead>
                  <tbody>
                    {grupos.map((g, gi) => (
                      <FragmentRelGrupo key={gi} rotulo={g.rotulo} linhas={g.linhas} sub={g.sub} cols={cols} valorColRel={valorColRel} brlRel={brlRel} moneyKeys={MONEY_KEYS_REL} ehNum={ehNum} />
                    ))}
                    <tr className="bg-blue-100 dark:bg-blue-900/40 font-bold">
                      {cols.map((c, i) => (
                        <td key={c.key} className={`px-2 py-1 ${ehNum(c.key) ? 'text-right tabular-nums' : ''}`}>
                          {MONEY_KEYS_REL.includes(c.key) ? brlRel(total[c.key]) : i === 0 ? `TOTAL GERAL (${qtd})` : ''}
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            );
          })()}
          {relatResultado && relatResultado.rows.length === 0 && (
            <p className="text-sm text-muted-foreground py-6 text-center">Nenhum registro encontrado para os filtros informados.</p>
          )}
        </div>
      </Modal>

      {ConfirmacaoSalvarModal}
    </div>
  );
}

// Bloco de grupo do preview do relatório (cabeçalho opcional + linhas + subtotal).
function FragmentRelGrupo({ rotulo, linhas, sub, cols, valorColRel, brlRel, moneyKeys, ehNum }: {
  rotulo: string | null;
  linhas: any[];
  sub: Record<string, number>;
  cols: { key: string; label: string }[];
  valorColRel: (key: string, row: any) => string;
  brlRel: (v: any) => string;
  moneyKeys: string[];
  ehNum: (k: string) => boolean;
}) {
  return (
    <>
      {rotulo && (
        <tr className="bg-slate-200 dark:bg-slate-700 font-semibold">
          <td className="px-2 py-1" colSpan={cols.length}>{rotulo} — {linhas.length} título(s)</td>
        </tr>
      )}
      {linhas.map((row, i) => (
        <tr key={i} className="border-b hover:bg-gray-50 dark:hover:bg-zinc-800/50">
          {cols.map((c) => <td key={c.key} className={`px-2 py-1 ${ehNum(c.key) ? 'text-right tabular-nums' : ''}`}>{valorColRel(c.key, row)}</td>)}
        </tr>
      ))}
      {rotulo && (
        <tr className="bg-gray-100 dark:bg-zinc-800 font-semibold">
          {cols.map((c, i) => (
            <td key={c.key} className={`px-2 py-1 ${ehNum(c.key) ? 'text-right tabular-nums' : ''}`}>
              {moneyKeys.includes(c.key)
                ? brlRel(sub[c.key])
                : i === 0
                ? (rotulo?.startsWith('DIA: ') ? 'TOTAL DIA' : 'SUBTOTAL')
                : ''}
            </td>
          ))}
        </tr>
      )}
    </>
  );
}
