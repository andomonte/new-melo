import React, { useState, useEffect, useContext, useRef, ChangeEvent } from 'react';
import { AuthContext } from '@/contexts/authContexts';
import { usePode } from '@/hooks/usePode';
import Carregamento from '@/utils/carregamento';
import { mascaraInputBRL, desmascarar, formatarDecimalBR } from '@/utils/monetario';
import SelectPadrao from '@/components/common/SelectPadrao';
import { useContasPagar, ContaPagar, FiltrosContasPagar } from '@/hooks/useContasPagar';
import { DefaultButton, AuxButton } from '@/components/common/Buttons';
import { Badge } from '@/components/ui/badge';
import Modal from '@/components/common/Modal';
import ModalNotasAssociadas from '@/components/common/ModalNotasAssociadas';
import ModalNotasDoTitulo from './ModalNotasDoTitulo';
import ModalAjustarParcelamento from './ModalAjustarParcelamento';
import ModalFiltrosExportacao from '@/components/common/ModalFiltrosExportacao';
import ModalExportarExcel from '@/components/common/modalExportarExcel';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Autocomplete } from '@/components/common/Autocomplete';
import ModalPedagio from '@/components/corpo/contas-pagar/ModalPedagio';
import { toast } from 'sonner';
import { CheckCircle, Edit, XCircle, Eye, FileText, Plus, Filter, CalculatorIcon, DollarSign, History, ShoppingCart, Edit3, AlertTriangle, FileBarChart, Download, Loader2, Search, Landmark, MoreHorizontal, ChevronDown } from 'lucide-react';
import DataTableContasPagar from '@/components/common/DataTableContasPagar';
import DropdownContasPagar from '@/components/common/DropdownContasPagar';
import FiltroDinamicoDeClientes from '@/components/common/FiltroDinamico';
import { Meta } from '@/data/common/meta';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import ModalSelecionarParcelas from '@/components/common/ModalSelecionarParcelas';
import { useModaisContasPagar } from './useModaisContasPagar';
import ModaisDashboard from './ModaisDashboard';
import BotoesAcaoHeader from './BotoesAcaoHeader';
import ModalRelatoriosContasP from './ModalRelatoriosContasP';
import ModalConciliacaoPagar from './ModalConciliacaoPagar';
import ModalImportarDDA from './ModalImportarDDA';
import ModalConsultaAvancadaPag from './ModalConsultaAvancadaPag';
import ModalCadastrarFornecedor from '@/components/corpo/admin/cadastro/fornecedores/modalCadastrar';
import { formatarMoeda, formatarData, formatarDataHora, calcularDiasAtraso, obterCorStatus, obterTextoStatus } from './utils';
import { carregarFeriados, getProximoDiaUtil } from '@/components/corpo/vendas/novaVenda/prazo';

// Data local yyyy-MM-dd (sem shift de timezone) — mesmo helper do Novo Título de Contas a Receber.
const fmtLocalData = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// ---- Taxa de conversão (conta internacional): até 6 casas decimais ----
// (coluna dbpgto/dbfpgto.taxa_conversao é numeric(16,6) desde a migration 082)
/** Limpa o que foi digitado: só dígitos e UMA vírgula (ponto vira vírgula), até 6 casas. */
const textoTaxa6 = (bruto: string) => {
  let t = String(bruto || '').replace(/\./g, ',').replace(/[^\d,]/g, '');
  const i = t.indexOf(',');
  if (i >= 0) t = t.slice(0, i + 1) + t.slice(i + 1).replace(/,/g, '').slice(0, 6);
  return t;
};
const numeroTaxa6 = (texto: string) => {
  const v = Number(String(texto || '').replace(',', '.'));
  return Number.isFinite(v) ? +v.toFixed(6) : 0;
};
/** 5.4321 → "5,432100" (sempre 6 casas) */
const formatarTaxa6 = (v: number) => (Number(v) || 0).toFixed(6).replace('.', ',');

export function ContasAPagar() {
  const { user } = useContext(AuthContext);
  // Modelo novo de acessos: some a ação que o usuário não tem (os demais: como hoje).
  const pode = usePode('/admin/financeiro/contasAPagar');
  // Usuário logado p/ gravar em pagamentos e estornos (antes o lote e o estorno não enviavam → 'Sistema').
  const usuarioLogado = (): string => {
    if (user?.usuario) return String(user.usuario);
    try {
      const perfil = JSON.parse(localStorage.getItem('perfilUserMelo') || 'null');
      if (perfil?.usuario) return String(perfil.usuario);
    } catch { /* ignora */ }
    return 'Sistema';
  };

  const { contasPagar: contasPagarOriginal, paginacao, carregando, erro, consultarContasPagar: consultarOriginal, marcarComoPago, editarConta, cancelarConta } = useContasPagar();

  // Controle de primeiro carregamento
  const [primeiroCarregamento, setPrimeiroCarregamento] = useState(true);

  // Estado local para armazenar contas consolidadas (pendentes + pagos parcialmente)
  const [contasPagar, setContasPagar] = useState<ContaPagar[]>([]);
  const [todasContasConsolidadas, setTodasContasConsolidadas] = useState<ContaPagar[]>([]);
  const [paginacaoLocal, setPaginacaoLocal] = useState<{ total: number; totalPaginas: number } | null>(null);
  const [carregandoConsolidado, setCarregandoConsolidado] = useState(true);

  // Função para buscar contas com múltiplos status
  const consultarContasPagar = async (pagina: number, limite: number, filtrosBase: FiltrosContasPagar) => {
    setCarregandoConsolidado(true);
    try {
      // Se o usuário especificou um status específico no filtro, usar apenas ele
      if (filtrosBase.status) {
        setPaginacaoLocal(null); // Usar paginação da API
        const params = new URLSearchParams({
          page: pagina.toString(),
          limit: limite.toString(),
          ...filtrosBase as any
        });

        const response = await fetch(`/api/contas-pagar?${params}`);
        if (response.ok) {
          const data = await response.json();
          setContasPagar(data.contas_pagar || []);
          setTodasContasConsolidadas([]);
        } else {
          setContasPagar([]);
          setTodasContasConsolidadas([]);
        }
      } else {
        // Se não tem status específico, buscar todos os status
        const statusParaBuscar = ['pendente', 'pago_parcial', 'pendente_parcial', 'pago', 'cancelado'];

        const promises = statusParaBuscar.map(status => {
          const filtrosComStatus = { ...filtrosBase, status };
          const params = new URLSearchParams({
            page: '1',
            limit: '10000',
            ...filtrosComStatus as any
          });

          return fetch(`/api/contas-pagar?${params}`)
            .then(res => res.ok ? res.json() : { contas_pagar: [] })
            .catch(() => ({ contas_pagar: [] }));
        });

        const results = await Promise.all(promises);
        const todasContas = results.flatMap(data => data.contas_pagar || []);

        // Remover duplicados pelo ID
        const contasUnicas = Array.from(
          new Map(todasContas.map((conta: ContaPagar) => [conta.id, conta])).values()
        ) as ContaPagar[];

        // Guardar todas as contas e calcular paginação local
        setTodasContasConsolidadas(contasUnicas);
        const total = contasUnicas.length;
        const totalPaginas = Math.ceil(total / limite);
        setPaginacaoLocal({ total, totalPaginas });

        // Aplicar paginação local
        const inicio = (pagina - 1) * limite;
        const fim = inicio + limite;
        setContasPagar(contasUnicas.slice(inicio, fim));
      }
    } catch (error) {
      console.error('Erro ao consultar contas:', error);
      setContasPagar([]);
      setTodasContasConsolidadas([]);
      setPaginacaoLocal(null);
    } finally {
      setCarregandoConsolidado(false);
      if (primeiroCarregamento) setPrimeiroCarregamento(false);
    }
  };

  // Função para calcular início e fim da semana atual
  const calcularSemanaAtual = () => {
    const hoje = new Date();
    const diaSemana = hoje.getDay(); // 0 = domingo, 1 = segunda, etc.
    
    // Início da semana (domingo)
    const inicioSemana = new Date(hoje);
    inicioSemana.setDate(hoje.getDate() - diaSemana);
    inicioSemana.setHours(0, 0, 0, 0);
    
    // Fim da semana (sábado)
    const fimSemana = new Date(inicioSemana);
    fimSemana.setDate(inicioSemana.getDate() + 6);
    fimSemana.setHours(23, 59, 59, 999);
    
    return {
      dataInicio: inicioSemana.toISOString().split('T')[0],
      dataFim: fimSemana.toISOString().split('T')[0]
    };
  };

  // Estados para paginação e filtros
  const [paginaAtual, setPaginaAtual] = useState(1);
  const [limite, setLimite] = useState(20);
  const semanaAtual = calcularSemanaAtual();
  const [filtros, setFiltros] = useState<FiltrosContasPagar>({
    data_inicio: semanaAtual.dataInicio,
    data_fim: semanaAtual.dataFim,
    status: 'pendente_parcial'
  });
  // Filtros de coluna ativos na tela (modo local) — usados para o relatório refletir o filtrado
  const [filtrosColunaRelatorio, setFiltrosColunaRelatorio] = useState<{ campo: string; tipo: string; valor: string }[]>([]);

  // Colunas disponíveis para filtro dinâmico
  const colunasDisponiveis = [
    'cod_pgto',
    'tipo',
    'cod_credor',
    'cod_transp',
    'cod_conta',
    'cod_ccusto',
    'dt_venc',
    'dt_pgto',
    'dt_emissao',
    'valor_pgto',
    'valor_pago',
    'valor_juros',
    'nro_nf',
    'nro_dup',
    'obs',
    'banco',
    'codcomprador',
    'paga',
    'cancel',
    'eh_internacional',
    'moeda',
    'taxa_conversao',
    'valor_moeda',
    'nro_invoice',
    'nro_contrato',
    // 'possui_entrada'
  ];

  // Estados para modais (usando hook customizado)
  const modais = useModaisContasPagar();

  // Estados para notas associadas
  const [notasAssociadas, setNotasAssociadas] = useState<{
    titulo: any;
    notas: any[];
    resumo: any;
  } | null>(null);
  const [carregandoNotas, setCarregandoNotas] = useState(false);

  // Estados para exportação
  const [filtrosExportacao, setFiltrosExportacao] = useState({
    dataInicio: '',
    dataFim: '',
    status: 'todos',
  });
  const [exportando, setExportando] = useState(false);
  const [modalRelatorioAberto, setModalRelatorioAberto] = useState(false);
  const [modalConciliacaoAberto, setModalConciliacaoAberto] = useState(false);
  const [modalDDAAberto, setModalDDAAberto] = useState(false);
  const [ddaFornecedorAberto, setDdaFornecedorAberto] = useState(false);
  const [ddaFornecedorInicial, setDdaFornecedorInicial] = useState<any>(null);
  const [ddaReprocessar, setDdaReprocessar] = useState(0);
  const [menuAcoesAberto, setMenuAcoesAberto] = useState(false);
  const [modalConsultaAvancadaPagAberto, setModalConsultaAvancadaPagAberto] = useState(false);
  const [gerandoRelatorio, setGerandoRelatorio] = useState(false);
  const [dadosParaExportar, setDadosParaExportar] = useState<ContaPagar[]>([]);
  const [colunasParaExportar, setColunasParaExportar] = useState<string[]>([]);

  // Estados para dados dinâmicos da API
  const [bancosDisponiveis, setBancosDisponiveis] = useState<{ value: string; label: string }[]>([]);
  const [contasDbconta, setContasDbconta] = useState<{ value: string; label: string }[]>([]);
  // Formas de pagamento (Contas a Pagar) — vêm do cadastro cad_forma_pgto; grava a LETRA em tp_pgto
  const [formasPgtoOpcoes, setFormasPgtoOpcoes] = useState<{ letra: string; descricao: string }[]>([]);
  const [contaSelecionadaPgto, setContaSelecionadaPgto] = useState('');
  const [historicoPagamentos, setHistoricoPagamentos] = useState<{
    historico: any[];
    total_pago: number;
    total_juros?: number;
    total_multa?: number;
    total_desconto?: number;
    total_geral?: number;
    qtd_pagamentos: number;
  } | null>(null);
  const [carregandoHistorico, setCarregandoHistorico] = useState(false);
  const [detalhesParcela, setDetalhesParcela] = useState<any>(null);
  // Modal "notas do título" (coluna NF): cod_pgto do título aberto
  const [notasDoTitulo, setNotasDoTitulo] = useState<string | null>(null);
  // Selo "CRÉDITO": credores (fornecedor/filiais) com crédito em aberto — roteiro fase 4
  const [credoresComCredito, setCredoresComCredito] = useState<Set<string>>(new Set());
  useEffect(() => {
    fetch('/api/financeiro/credito-fornecedor?credores=1')
      .then((r) => (r.ok ? r.json() : { credores: [] }))
      .then((j) => setCredoresComCredito(new Set((j.credores || []).map(String))))
      .catch(() => undefined);
  }, []);
  const [carregandoDetalhes, setCarregandoDetalhes] = useState(false);
  const [pagamentoParaCancelar, setPagamentoParaCancelar] = useState<any>(null);

  // Estados para formulários
  const [dataPagamento, setDataPagamento] = useState('');
  const [valorPago, setValorPago] = useState('');
  const [valorJuros, setValorJuros] = useState('');
  const [bancoSelecionado, setBancoSelecionado] = useState('');
  const [formaPgto, setFormaPgto] = useState('');
  const [nroCheque, setNroCheque] = useState(''); // Número do cheque
  const [centroCustoSelecionado, setCentroCustoSelecionado] = useState('');
  const [contaBancariaSelecionada, setContaBancariaSelecionada] = useState('');
  const [obsPagamento, setObsPagamento] = useState('');
  const [motivoCancelamento, setMotivoCancelamento] = useState('');
  const [descricaoTitulo, setDescricaoTitulo] = useState('');
  const [dadosEdicao, setDadosEdicao] = useState({
    dt_venc: '',
    dt_emissao: '',
    valor_pgto: '',
    obs: '',
    nro_nf: '',
    nro_dup: '',
    cod_credor: '',
    cod_conta: '',
    pag_cof_id: '',
    cod_ccusto: '',
    // mesmos campos do cadastro (Nova Conta a Pagar)
    tipo: 'F',
    cod_transp: '',
    cod_comprador: '',
    eh_internacional: false,
    moeda: '',
    taxa_conversao: 0,
    valor_moeda: 0,
    nro_invoice: '',
    nro_contrato: '',
  });
  // textos dos campos de moeda estrangeira na edição (taxa com 6 casas; valor com máscara)
  const [taxaEdicaoInput, setTaxaEdicaoInput] = useState('');
  const [valorMoedaEdicaoInput, setValorMoedaEdicaoInput] = useState('');
  const [dadosValidacaoValor, setDadosValidacaoValor] = useState<{
    valorEsperado: number;
    valorDigitado: number;
    valorFaltara: number;
    diferenca: number;
    percentual: number;
  } | null>(null);

  // Estados para dados do resumo (cards informativos)
  const [resumoContas, setResumoContas] = useState<{
    cod_pgto: string;
    status: 'pendente' | 'pago' | 'pago_parcial' | 'cancelado';
    valor_pgto: number;
    valor_pago: number;
  }[]>([]);
  const [carregandoResumo, setCarregandoResumo] = useState(false);

  // Estados para filtros rápidos
  const [filtroCredor, setFiltroCredor] = useState('');
  const [filtroStatus, setFiltroStatus] = useState<'pendente' | 'pago_parcial' | 'pago' | 'cancelado' | 'pendente_parcial' | ''>('');
  const [filtroDataInicio, setFiltroDataInicio] = useState('');
  const [filtroDataFim, setFiltroDataFim] = useState('');
  const [termoBusca, setTermoBusca] = useState('');
  // Filtro digitado nas colunas OU busca geral ativos → a tabela recebe TODOS os títulos do
  // período (não só a página), para o filtro e o subtotal valerem sobre tudo. Sem filtro,
  // volta à paginação normal.
  const filtroColunaAtivo =
    filtrosColunaRelatorio.some((f) => String(f?.valor ?? '').trim() !== '') || termoBusca.trim() !== '';
  const LIMITE_TODOS = 100000;
  const paginaConsulta = filtroColunaAtivo ? 1 : paginaAtual;
  const limiteConsulta = filtroColunaAtivo ? LIMITE_TODOS : limite;

  // Estados para filtro de range de data
  const [rangeDataAtivo, setRangeDataAtivoLocal] = useState<'semana' | 'mes' | 'personalizado' | 'todos'>('semana');
  const rangeInteracaoRef = useRef(false);
  const [prefsProntas, setPrefsProntas] = useState(false);

  // Carregar preferência de período ao montar — aplica filtros e libera consulta
  useEffect(() => {
    if (!user?.usuario) {
      setPrefsProntas(true);
      return;
    }
    fetch(`/api/userPreferences?user=${encodeURIComponent(user.usuario)}&screen=contas-a-pagar_rangeData`)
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
        body: JSON.stringify({ user: user.usuario, screen: 'contas-a-pagar_rangeData', preferences: { value } }),
      }).catch(() => {});
    }
  };
  const [contasDaSemana, setContasDaSemana] = useState({ pendentes: 0, valorTotal: 0 });
  const [dataInicioPersonalizada, setDataInicioPersonalizada] = useState('');
  const [dataFimPersonalizada, setDataFimPersonalizada] = useState('');

  // Estados para modal de resultado do pagamento em lote
  const [modalResultadoPagamentoAberto, setModalResultadoPagamentoAberto] = useState(false);
  const [resultadoPagamento, setResultadoPagamento] = useState<{
    pagos: Array<{ id: string; nome_credor: string; valor: number }>;
    erros: Array<{ id: string; nome_credor: string; erro: string }>;
  }>({ pagos: [], erros: [] });

  // Estados para seleção múltipla e pagamento em lote
  // TODO: trocar o state para um autcomplete
  const [titulosSelecionados, setTitulosSelecionados] = useState<Set<string>>(new Set());
  const [modalPagamentoLoteAberto, setModalPagamentoLoteAberto] = useState(false);
  // Modal dedicado "Lançar Pedágio" (vários pedágios de um fornecedor pagos juntos no dia).
  const [modalPedagioAberto, setModalPedagioAberto] = useState(false);
  const [bancoLote, setBancoLote] = useState('');
  const [dataPagamentoLote, setDataPagamentoLote] = useState('');
  const [obsPagamentoLote, setObsPagamentoLote] = useState('');
  const [formaPgtoLote, setFormaPgtoLote] = useState('');
  const [nroChequeLote, setNroChequeLote] = useState('');
  const [taxaConversaoInput, setTaxaConversaoInput] = useState('');
  const [valorPgtoInput, setValorPgtoInput] = useState('');
  const [valorMoedaInput, setValorMoedaInput] = useState('');
  const [modalKey, setModalKey] = useState(0);

  // Estados para nova conta
  const dataHoje = new Date().toISOString().split('T')[0];
  const [novaContaDados, setNovaContaDados] = useState({
    tipo: 'F' as 'F' | 'T',
    cod_credor: null as string | null,
    cod_transp: null as string | null,
    cod_conta: null as string | null,
    pag_cof_id: null as string | null,
    cod_ccusto: null as string | null,
    cod_comprador: null as string | null,
    dt_emissao: dataHoje,
    dt_venc: dataHoje,
    valor_pgto: 0,
    nro_nf: '',
    tem_nota: false,
    obs: '',
    tem_cobr: false,
    nro_dup: '',
    parcelado: false,
    num_parcelas: 1,
    intervalo_dias: 30,
    banco: null as string | null,
    // Campos para pagamento internacional
    eh_internacional: false,
    moeda: '',
    taxa_conversao: 0,
    valor_moeda: 0,
    nro_invoice: '',
    nro_contrato: '',
    // possui_entrada: false,
  });

  const [parcelas, setParcelas] = useState<{ dias: number; vencimento: string; valor: number }[]>([]);
  // Quantidade de parcelas do Novo Título (default 1 = conta não parcelada, vencimento em dias).
  const [prazoSelecionado, setPrazoSelecionado] = useState('1');

  // Função para limpar dados do modal de nova conta
  const limparDadosNovaConta = () => {
    const dataHojeReset = new Date().toISOString().split('T')[0];
    const novosDados: typeof novaContaDados = {
      tipo: 'F' as 'F' | 'T',
      cod_credor: null,
      cod_transp: null,
      cod_conta: null,
      pag_cof_id: null,
      cod_ccusto: null,
      cod_comprador: null,
      dt_emissao: dataHojeReset,
      dt_venc: dataHojeReset,
      valor_pgto: 0,
      nro_nf: '',
      tem_nota: false,
      obs: '',
      tem_cobr: false,
      nro_dup: '',
      parcelado: false,
      num_parcelas: 1,
      intervalo_dias: 30,
      banco: null,
      eh_internacional: false,
      moeda: '',
      taxa_conversao: 0,
      valor_moeda: 0,
      nro_invoice: '',
      nro_contrato: '',
      // possui_entrada: false,
    };
    setNovaContaDados(novosDados);
    setTaxaConversaoInput('');
    setValorPgtoInput('');
    setValorMoedaInput('');
    setParcelas([]);
    setPrazoSelecionado('1');
    // Forçar re-renderização dos componentes Autocomplete
    const novoModalKey = Math.random(); // Usar Math.random para garantir unicidade
    setModalKey(novoModalKey);
  };

  // Carrega feriados (para o ajuste de dia útil das parcelas — igual ao Novo Título do Contas a Receber).
  useEffect(() => {
    const ano = new Date().getFullYear();
    carregarFeriados(ano);
    carregarFeriados(ano + 1);
  }, []);

  // --- Parcelas do Novo Título: mesma mecânica do Contas a Receber (dia útil/feriado),
  //     com a base do prazo na DATA DE EMISSÃO (fiel ao Delphi UniContasP/UniContasR). ---
  const baseEmissaoNT = () => {
    const iso = novaContaDados.dt_emissao || new Date().toISOString().split('T')[0];
    const d = new Date(iso + 'T00:00:00');
    d.setHours(0, 0, 0, 0);
    return d;
  };

  // Valor de cada parcela: divide o total, resto de centavos na 1ª (igual criar.ts do CR).
  const valorParcelaNT = (i: number, n: number) => {
    const total = Number(novaContaDados.valor_pgto) || 0;
    if (n <= 0) return 0;
    const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
    const base = Math.floor((total / n) * 100) / 100;
    const resto = r2(total - base * n);
    // 1ª parcela leva o resto de centavos; arredonda p/ evitar dízima (ex.: 1666,6799999).
    return i === 0 ? r2(base + resto) : base;
  };

  const gerarParcelasNT = () => {
    const num = parseInt(prazoSelecionado);
    const intervalo = Number(novaContaDados.intervalo_dias) || 30;
    if (!num || num < 1 || num > 48) {
      toast.error('Informe a quantidade de parcelas (1 a 48).');
      return;
    }
    if (!novaContaDados.dt_emissao) {
      toast.error('Informe a data de emissão primeiro.');
      return;
    }
    const base = baseEmissaoNT();
    const novas: { dias: number; vencimento: string; valor: number }[] = [];
    let acum = 0;
    for (let i = 0; i < num; i++) {
      acum += intervalo;
      const venc = new Date(base.getTime());
      venc.setDate(venc.getDate() + acum);
      const util = getProximoDiaUtil(venc);
      novas.push({ dias: acum, vencimento: fmtLocalData(util), valor: valorParcelaNT(i, num) });
    }
    setParcelas(novas);
    setNovaContaDados((prev) => ({ ...prev, dt_venc: novas[0].vencimento }));
  };

  const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

  // Redistribui igualmente o `total` pelas parcelas a partir do índice `from` (inclusive);
  // a 1ª redistribuída leva o resto de centavos. Mantém as parcelas anteriores fixas.
  const redistribuir = (arr: { dias: number; vencimento: string; valor: number }[], from: number, total: number) => {
    const n = arr.length - from;
    if (n <= 0) return;
    const base = Math.floor((total / n) * 100) / 100;
    const resto = round2(total - base * n);
    for (let j = from; j < arr.length; j++) arr[j].valor = j === from ? round2(base + resto) : base;
  };

  // Edita o VALOR de uma parcela: fixa as anteriores + a editada, e divide a sobra nas
  // seguintes. A soma NUNCA passa do valor do título (cap na parcela editada).
  const atualizarValorNT = (idx: number, valorNum: number) => {
    const total = round2(Number(novaContaDados.valor_pgto) || 0);
    setParcelas((prev) => {
      const arr = prev.map((p) => ({ ...p }));
      if (idx < 0 || idx >= arr.length) return prev;
      const somaAntes = round2(arr.slice(0, idx).reduce((a, p) => a + (p.valor || 0), 0));
      const restante = round2(total - somaAntes);            // teto para esta parcela + as seguintes
      let novo = round2(Number(valorNum) || 0);
      if (novo < 0) novo = 0;
      if (novo > restante) novo = restante;                  // soma nunca > total
      arr[idx].valor = novo;
      const seguintes = arr.length - (idx + 1);
      if (seguintes > 0) redistribuir(arr, idx + 1, round2(restante - novo));
      return arr;
    });
  };

  const diasEntre = (ate: Date, de: Date) =>
    Math.max(0, Math.ceil((ate.getTime() - de.getTime()) / (1000 * 60 * 60 * 24)));

  // Edita pela quantidade de DIAS → vencimento = emissão + dias (próximo dia útil).
  // dias = 0 → vence na própria data de emissão (dia atual), ajustando feriado/domingo.
  // Campo vazio/negativo: zera os dias sem mexer no vencimento (deixa continuar digitando).
  const atualizarDiasNT = (idx: number, diasStr: string) => {
    const dias = parseInt(diasStr, 10);
    if (isNaN(dias) || dias < 0) {
      setParcelas((prev) => prev.map((p, i) => (i === idx ? { ...p, dias: 0 } : p)));
      return;
    }
    const base = baseEmissaoNT();
    base.setDate(base.getDate() + dias);
    const util = getProximoDiaUtil(base);
    setParcelas((prev) => prev.map((p, i) => (i === idx ? { ...p, dias, vencimento: fmtLocalData(util) } : p)));
  };

  // Digitação da DATA (onChange): tolerante — só guarda o valor digitado e recalcula os
  // dias quando a data já é válida (≥ emissão). Sem rejeitar/avisar, senão o ano digitado
  // dígito a dígito (0002, 0020…) dispararia erro e travaria a digitação.
  const onChangeVencimentoNT = (idx: number, isoDate: string) => {
    setParcelas((prev) => prev.map((p, i) => {
      if (i !== idx) return p;
      if (!isoDate) return { ...p, vencimento: '' };
      const d = new Date(isoDate + 'T00:00:00');
      const emis = baseEmissaoNT();
      const dias = !isNaN(d.getTime()) && d >= emis ? diasEntre(d, emis) : p.dias;
      return { ...p, vencimento: isoDate, dias };
    }));
  };

  // Confirmação da DATA (onBlur): ajusta p/ o próximo dia útil e valida contra a emissão.
  // Se ficou anterior à emissão, avisa e volta para a emissão (dia atual).
  const onBlurVencimentoNT = (idx: number) => {
    const emis = baseEmissaoNT();
    setParcelas((prev) => prev.map((p, i) => {
      if (i !== idx || !p.vencimento) return p;
      const d = new Date(p.vencimento + 'T00:00:00');
      if (isNaN(d.getTime())) return p;
      if (d < emis) {
        toast.error('O vencimento não pode ser anterior à data de emissão.');
        const util = getProximoDiaUtil(emis);
        return { ...p, vencimento: fmtLocalData(util), dias: diasEntre(util, emis) };
      }
      const util = getProximoDiaUtil(d);
      return { ...p, vencimento: fmtLocalData(util), dias: diasEntre(util, emis) };
    }));
  };

  const removerParcelaNT = (idx: number) => setParcelas((prev) => {
    const arr = prev.filter((_, i) => i !== idx).map((p) => ({ ...p }));
    // ao remover, redistribui igualmente o total pelas parcelas restantes
    if (arr.length > 0) redistribuir(arr, 0, round2(Number(novaContaDados.valor_pgto) || 0));
    return arr;
  });

  // Ao mudar o VALOR TOTAL com parcelas já geradas, redistribui igualmente (a 1ª leva o resto).
  useEffect(() => {
    setParcelas((prev) => {
      if (prev.length === 0) return prev;
      const arr = prev.map((p) => ({ ...p }));
      redistribuir(arr, 0, round2(Number(novaContaDados.valor_pgto) || 0));
      return arr;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [novaContaDados.valor_pgto]);

  // Lançar um título NOVO do DDA como conta a pagar: pré-preenche o form Nova Conta
  // (credor, valor, emissão, duplicata, Tem Cobrança=boleto) + a parcela do vencimento.
  // O usuário completa Conta Financeira / Comprador / Conta e salva.
  const handleLancarDda = (t: any) => {
    const dataHoje = new Date().toISOString().split('T')[0];
    const emissao = t.dtEmissao || dataHoje;
    setNovaContaDados({
      tipo: 'F',
      cod_credor: t.cod_credor || null,
      cod_transp: null,
      cod_conta: null,
      pag_cof_id: null,
      cod_ccusto: null,
      cod_comprador: null,
      dt_emissao: emissao,
      dt_venc: t.dtVenc || emissao,
      valor_pgto: Number(t.valor) || 0,
      nro_nf: '',
      tem_nota: false,
      obs: `Lançado do DDA (${t.cnpjFmt || ''} - ${t.nome || ''})`.slice(0, 200),
      tem_cobr: true, // boleto DDA = tem cobrança
      nro_dup: t.documento || '',
      parcelado: true,
      num_parcelas: 1,
      intervalo_dias: 30,
      banco: null,
      eh_internacional: false,
      moeda: '',
      taxa_conversao: 0,
      valor_moeda: 0,
      nro_invoice: '',
      nro_contrato: '',
    });
    setValorPgtoInput((Number(t.valor) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
    // parcela única com o vencimento do DDA
    if (t.dtVenc) {
      const base = new Date(emissao + 'T00:00:00');
      const venc = new Date(t.dtVenc + 'T00:00:00');
      const dias = Math.max(1, Math.ceil((venc.getTime() - base.getTime()) / (1000 * 60 * 60 * 24)));
      setParcelas([{ dias, vencimento: t.dtVenc, valor: round2(Number(t.valor) || 0) }]);
    } else {
      setParcelas([]);
    }
    setPrazoSelecionado('1');
    setModalKey(Math.random()); // re-renderiza os Autocomplete com o novo credor
    setModalDDAAberto(false);
    modais.setModalNovaContaAberto(true);
    toast.info('Complete Conta Financeira, Comprador e Conta, e salve.');
  };

  // Cadastrar fornecedor a partir do cedente do DDA: abre o modal de cadastro de fornecedor
  // PRÉ-PREENCHIDO (tipo/CNPJ/nome); o usuário completa os obrigatórios e salva. Ao salvar,
  // re-processa o DDA para atualizar "Cadastrado?" e liberar o "Lançar".
  const handlePedirCadastroDda = (cedente: { nome: string; cnpjFmt: string; tipo: 'F' | 'J' }) => {
    setDdaFornecedorInicial({ tipo: cedente.tipo, cpf_cgc: cedente.cnpjFmt, nome: cedente.nome });
    setDdaFornecedorAberto(true);
  };

  // Headers da tabela (adicionar mais colunas conforme dbpgto)
  const headers = [
    'Ações',
    'Status',
    '☑️',  // Checkbox
    'ID',
    'Tipo',
    'Fornecedor',
    'Emissão',
    'Vencimento', 
    'Pagamento',
    'Valor Total',
    'Valor Pago',
    'Juros',
    'Nº NF',
    'Nº Duplicata',
    'Parcela',
    'Tem Nota',
    'Tem Cobrança',
    'Banco',
    'Ordem Compra',
    'Centro Custo',
    'Conta',
    'Conta Financeira',
    'Comprador',
    'Internacional',
    'Moeda',
    'Taxa Conversão',
    'Valor Moeda',
    'Nº Invoice',
    'Nº Contrato',
    'Obs',
    // 'Possui Entrada',
  ];

  // Converter paginação para formato Meta (usa paginação local quando busca múltiplos status)
  const paginacaoAtual = paginacaoLocal || paginacao;
  // Com filtro de coluna: todos os títulos numa página só (o DataTable filtra e soma sobre eles)
  const contasNaTabela: ContaPagar[] = filtroColunaAtivo
    ? (todasContasConsolidadas.length > 0 && !filtros.status ? todasContasConsolidadas : contasPagar)
    : contasPagar;
  const meta: Meta = filtroColunaAtivo ? {
    total: contasNaTabela.length,
    lastPage: 1,
    currentPage: 1,
    perPage: limite,
    to: contasNaTabela.length,
    from: contasNaTabela.length ? 1 : 0,
  } : {
    total: paginacaoAtual?.total || 0,
    lastPage: paginacaoAtual?.totalPaginas || 1,
    currentPage: paginaAtual,
    perPage: limite,
    to: Math.min(paginaAtual * limite, paginacaoAtual?.total || 0),
    from: ((paginaAtual - 1) * limite) + 1
  };

  // Função para buscar resumo (dados para os cards)
  const buscarResumo = async (filtrosAplicados: FiltrosContasPagar) => {
    setCarregandoResumo(true);
    try {
      const params = new URLSearchParams();
      
      Object.entries(filtrosAplicados).forEach(([chave, valor]) => {
        if (valor !== undefined && valor !== null && valor !== '') {
          params.append(chave, String(valor));
        }
      });

      const response = await fetch(`/api/contas-pagar/resumo?${params.toString()}`);
      const data = await response.json();
      
      if (data.sucesso) {
        // Converter valores para número
        const dadosProcessados = data.dados.map((conta: any) => ({
          ...conta,
          valor_pgto: parseFloat(conta.valor_pgto) || 0,
          valor_pago: parseFloat(conta.valor_pago) || 0,
          valor_juros: parseFloat(conta.valor_juros) || 0,
        }));
        console.log('📊 Resumo carregado:', dadosProcessados.length, 'contas');
        setResumoContas(dadosProcessados);
      }
    } catch (error) {
      console.error('Erro ao buscar resumo:', error);
    } finally {
      setCarregandoResumo(false);
    }
  };

  // Efeito para buscar dados quando filtros mudam (só após preferências carregadas)
  useEffect(() => {
    if (!prefsProntas) return;
    consultarContasPagar(paginaConsulta, limiteConsulta, filtros);
    buscarResumo(filtros);
  }, [filtros, prefsProntas]);

  // Ligou/desligou o filtro de coluna com uma situação escolhida (consulta paginada na API):
  // busca de novo — tudo, ou de volta só a página.
  const filtroColunaAtivoAnterior = useRef(filtroColunaAtivo);
  useEffect(() => {
    if (filtroColunaAtivoAnterior.current === filtroColunaAtivo) return;
    filtroColunaAtivoAnterior.current = filtroColunaAtivo;
    if (!prefsProntas) return;
    setPaginaAtual(1);
    if (filtros.status) consultarContasPagar(1, filtroColunaAtivo ? LIMITE_TODOS : limite, filtros);
  }, [filtroColunaAtivo]);

  // Efeito para aplicar paginação local quando página ou limite mudam (sem refazer busca)
  useEffect(() => {
    if (todasContasConsolidadas.length > 0 && !filtros.status) {
      // Temos dados consolidados, aplicar paginação local
      const total = todasContasConsolidadas.length;
      const totalPaginas = Math.ceil(total / limite);
      setPaginacaoLocal({ total, totalPaginas });

      const inicio = (paginaAtual - 1) * limite;
      const fim = inicio + limite;
      setContasPagar(todasContasConsolidadas.slice(inicio, fim));
    } else if (filtros.status) {
      // Status específico, buscar via API
      consultarContasPagar(paginaConsulta, limiteConsulta, filtros);
    }
  }, [paginaAtual, limite]);

  // Calcular contas do período ativo (semana/mês/personalizado)
  useEffect(() => {
    // Calcula totais a partir dos dados já carregados na listagem
    const dados = todasContasConsolidadas.length > 0 ? todasContasConsolidadas : contasPagar;
    const valorTotal = dados.reduce((acc: number, conta: any) => {
      return acc + Number(conta.valor_pgto || 0);
    }, 0);

    setContasDaSemana({
      pendentes: dados.length,
      valorTotal
    });
  }, [contasPagar, todasContasConsolidadas]);

  // Aplicar filtro de range de data (só por interação do usuário)
  useEffect(() => {
    if (!rangeInteracaoRef.current) return;
    const hoje = new Date();
    setFiltros(prev => {
    let novosFiltros = { ...prev };

    if (rangeDataAtivo === 'semana') {
      const inicioSemana = new Date(hoje);
      inicioSemana.setDate(hoje.getDate() - hoje.getDay()); // Domingo
      const fimSemana = new Date(inicioSemana);
      fimSemana.setDate(inicioSemana.getDate() + 6); // Sábado

      novosFiltros.data_inicio = inicioSemana.toISOString().split('T')[0];
      novosFiltros.data_fim = fimSemana.toISOString().split('T')[0];
    } else if (rangeDataAtivo === 'mes') {
      const inicioMes = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
      const fimMes = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0);

      novosFiltros.data_inicio = inicioMes.toISOString().split('T')[0];
      novosFiltros.data_fim = fimMes.toISOString().split('T')[0];
    } else if (rangeDataAtivo === 'personalizado') {
      // Usar datas personalizadas se ambas estiverem preenchidas
      if (dataInicioPersonalizada && dataFimPersonalizada) {
        novosFiltros.data_inicio = dataInicioPersonalizada;
        novosFiltros.data_fim = dataFimPersonalizada;
      } else {
        // Se não tiver datas, remover filtros
        delete novosFiltros.data_inicio;
        delete novosFiltros.data_fim;
      }
    } else {
      // Remover filtros de data
      delete novosFiltros.data_inicio;
      delete novosFiltros.data_fim;
    }

    return novosFiltros;
    });
    setPaginaAtual(1);
  }, [rangeDataAtivo, dataInicioPersonalizada, dataFimPersonalizada]);

  // Pesquisar: aplica o período/datas selecionados e dispara a consulta.
  // Útil principalmente em "Todos" e "Personalizado" (busca só ao clicar).
  const handlePesquisar = () => {
    rangeInteracaoRef.current = true;
    const novosFiltros = { ...filtros };
    if (rangeDataAtivo === 'personalizado') {
      if (dataInicioPersonalizada && dataFimPersonalizada) {
        novosFiltros.data_inicio = dataInicioPersonalizada;
        novosFiltros.data_fim = dataFimPersonalizada;
      } else {
        delete novosFiltros.data_inicio;
        delete novosFiltros.data_fim;
      }
    } else if (rangeDataAtivo === 'todos') {
      delete novosFiltros.data_inicio;
      delete novosFiltros.data_fim;
    }
    setFiltros(novosFiltros); // objeto novo → dispara a consulta via useEffect
    setPaginaAtual(1);
  };

  // Buscar bancos disponíveis da API
  useEffect(() => {
    async function carregarBancos() {
      try {
        const response = await fetch('/api/contas-pagar/bancos');
        if (response.ok) {
          const bancos = await response.json();
          setBancosDisponiveis(bancos);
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

  // Buscar contas do dbconta para o modal de pagamento
  useEffect(() => {
    async function carregarContasDbconta() {
      try {
        const response = await fetch('/api/contas-pagar/contas-dbconta?limit=2000');
        if (response.ok) {
          const data = await response.json();
          const contas = (data.contas || []).map((conta: any) => ({
            value: conta.value || conta.cod_conta,
            label: conta.label || `${conta.cod_conta} - ${conta.descricao || conta.nome || ''}`
          }));
          setContasDbconta(contas);
        } else {
          console.error('Erro ao buscar contas:', await response.text());
        }
      } catch (error) {
        console.error('Erro ao buscar contas:', error);
      }
    }
    carregarContasDbconta();
  }, []);

  // Buscar formas de pagamento ativas (cadastro) para o modal de pagamento
  useEffect(() => {
    async function carregarFormasPgto() {
      try {
        const response = await fetch('/api/forma-pgto?ativos=1');
        if (response.ok) {
          const data = await response.json();
          const formas = (data.data || []).map((f: any) => ({
            letra: f.fpg_letra,
            descricao: f.fpg_descricao,
          }));
          setFormasPgtoOpcoes(formas);
        } else {
          console.error('Erro ao buscar formas de pagamento:', await response.text());
        }
      } catch (error) {
        console.error('Erro ao buscar formas de pagamento:', error);
      }
    }
    carregarFormasPgto();
  }, []);

  // ✅ OTIMIZAÇÃO 8: Atalhos de Teclado
  useEffect(() => {
    const handleKeyPress = (e: KeyboardEvent) => {
      // Ignorar se estiver digitando em um input/textarea
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
        return;
      }

      // Ctrl + N = Nova Conta
      if (e.ctrlKey && e.key === 'n') {
        e.preventDefault();
        modais.setModalNovaContaAberto(true);
      }

      // Esc = Fechar modais
      if (e.key === 'Escape') {
        if (modais.modalNovaContaAberto) {
          // Para o modal de nova conta, limpar dados antes de fechar
          limparDadosNovaConta();
        }
        modais.fecharTodosModais();
      }

      // Ctrl + S = Salvar (dentro dos modais)
      if (e.ctrlKey && e.key === 's') {
        e.preventDefault();
        if (modais.modalPagoAberto) {
          handleMarcarPago();
        } else if (modais.modalNovaContaAberto) {
          handleCriarNovaConta();
        }
      }
    };

    window.addEventListener('keydown', handleKeyPress);
    return () => window.removeEventListener('keydown', handleKeyPress);
  }, [
    modais.modalPagoAberto,
    modais.modalCancelarAberto,
    modais.modalEditarAberto,
    modais.modalDetalhesAberto,
    modais.modalGerarTituloAberto,
    modais.modalNovaContaAberto
  ]);

  const aplicarFiltros = () => {
    const novosFiltros: FiltrosContasPagar = {};
    
    if (filtroCredor) novosFiltros.credor = filtroCredor;
    if (filtroStatus) novosFiltros.status = filtroStatus;
    if (filtroDataInicio) novosFiltros.data_inicio = filtroDataInicio;
    if (filtroDataFim) novosFiltros.data_fim = filtroDataFim;
    
    setFiltros(novosFiltros);
    setPaginaAtual(1);
    
    toast.success('Filtros aplicados com sucesso!', {
      position: 'top-right',
    });
  };

  const limparFiltros = () => {
    setFiltroCredor('');
    setFiltroStatus('');
    setFiltroDataInicio('');
    setFiltroDataFim('');
    setFiltros({});
    setPaginaAtual(1);
    
    toast.info('Filtros limpos', {
      position: 'top-right',
    });
  };

  // Funções de seleção múltipla
  const toggleSelecionarTitulo = (idTitulo: string) => {
    setTitulosSelecionados(prev => {
      const novo = new Set(prev);
      if (novo.has(idTitulo)) {
        novo.delete(idTitulo);
      } else {
        novo.add(idTitulo);
      }
      return novo;
    });
  };

  const toggleSelecionarTodos = () => {
    // Filtrar apenas títulos pendentes (incluindo vencidos)
    const titulosPendentes = contasPagar.filter(c => {
      return c.status !== 'pago' && c.status !== 'cancelado';
    });
    
    if (titulosSelecionados.size === titulosPendentes.length) {
      setTitulosSelecionados(new Set());
    } else {
      setTitulosSelecionados(new Set(titulosPendentes.map(c => c.id.toString())));
    }
  };

  const limparSelecao = () => {
    setTitulosSelecionados(new Set());
  };

  const abrirModalPagamentoLote = () => {
    if (titulosSelecionados.size === 0) {
      toast.error('Selecione pelo menos um título para pagamento');
      return;
    }
    // Mesma regra do pagamento individual: começa na última forma usada (letra), senão Dinheiro.
    let ultimaForma = localStorage.getItem('ultimaFormaPgto') || 'D';
    if (ultimaForma.length !== 1) ultimaForma = 'D';
    setFormaPgtoLote(ultimaForma);
    setNroChequeLote('');
    setModalPagamentoLoteAberto(true);
  };

  const getTitulosSelecionadosDetalhes = () => {
    return contasPagar.filter(c => titulosSelecionados.has(c.id.toString()));
  };

  const calcularTotalSelecionado = () => {
    const titulos = getTitulosSelecionadosDetalhes();
    return titulos.reduce((acc, t) => {
      const valorPago = Number(t.valor_pago || 0);
      const valorTotal = Number(t.valor_pgto);
      const saldoRestante = valorTotal - valorPago;
      return acc + saldoRestante;
    }, 0);
  };

  const handlePagamentoLote = async () => {
    if (!bancoLote || !dataPagamentoLote || !formaPgtoLote) {
      toast.error('Preencha todos os campos obrigatórios');
      return;
    }
    if (formaPgtoLote === 'C' && !nroChequeLote.trim()) {
      toast.error('Número do cheque é obrigatório');
      return;
    }
    localStorage.setItem('ultimaFormaPgto', formaPgtoLote);
    // Observação: só grava se o operador digitou algo; vazio mantém a obs do título.
    const obsLote = obsPagamentoLote.trim() || null;

    const titulos = getTitulosSelecionadosDetalhes();
    
    const pagos: Array<{ id: string; nome_credor: string; valor: number }> = [];
    const errosLista: Array<{ id: string; nome_credor: string; erro: string }> = [];

    toast.loading(`Processando pagamento de ${titulos.length} título(s)...`, { id: 'pagamento-lote' });

    for (const conta of titulos) {
      try {
        // Calcular saldo restante: valor original - valor já pago
        const valorPago = Number(conta.valor_pago || 0);
        const valorTotal = Number(conta.valor_pgto);
        const saldoRestante = valorTotal - valorPago;

        // Se já está totalmente pago, pular
        if (saldoRestante <= 0.01) {
          errosLista.push({
            id: conta.id.toString(),
            nome_credor: conta.nome_credor || conta.nome_exibicao || 'Credor não informado',
            erro: 'Título já está totalmente pago'
          });
          continue;
        }

        // Pagar apenas o saldo restante (permite títulos vencidos)
        const response = await fetch(`/api/contas-pagar/${conta.id}/marcar-pago`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dt_pgto: dataPagamentoLote,
            valor_pago: saldoRestante,
            valor_juros: 0,
            banco: bancoLote,
            cod_conta: bancoLote, // Usar conta ao invés de banco
            obs: obsLote,
            forma_pgto: formaPgtoLote, // cod_fpgto = letra do cadastro (igual ao pagamento individual)
            tp_pgto: formaPgtoLote,
            nro_cheque: formaPgtoLote === 'C' ? nroChequeLote.trim() : null,
            username: usuarioLogado(),
          }),
        });

        if (!response.ok) {
          const errorData = await response.json();
          errosLista.push({
            id: conta.id.toString(),
            nome_credor: conta.nome_credor || conta.nome_exibicao || 'Credor não informado',
            erro: errorData.erro || 'Erro desconhecido'
          });
        } else {
          pagos.push({
            id: conta.id.toString(),
            nome_credor: conta.nome_credor || conta.nome_exibicao || 'Credor não informado',
            valor: saldoRestante
          });
        }
      } catch (error: any) {
        errosLista.push({
          id: conta.id.toString(),
          nome_credor: conta.nome_credor || conta.nome_exibicao || 'Credor não informado',
          erro: error.message
        });
      }
    }

    toast.dismiss('pagamento-lote');

    // Atualizar lista de contas
    consultarContasPagar(paginaConsulta, limiteConsulta, filtros);

    // Fechar modal de pagamento e abrir modal de resultado
    setModalPagamentoLoteAberto(false);
    limparSelecao();
    setBancoLote('');
    setDataPagamentoLote('');
    setObsPagamentoLote('');

    // Mostrar modal com resultado
    setResultadoPagamento({ pagos, erros: errosLista });
    setModalResultadoPagamentoAberto(true);
  };

  const handleFiltroAvancado = (filtrosDinamicos: { campo: string; tipo: string; valor: string }[]) => {
    console.log('🔍 Filtros dinâmicos recebidos:', filtrosDinamicos);
    
    // Converter filtros dinâmicos para o formato da API
    const novosFiltros: FiltrosContasPagar = {};
    
    // Lista de campos que estão sendo atualizados nesta chamada
    const camposAtualizados = new Set<string>();
    
    filtrosDinamicos.forEach(filtro => {
      const { campo, tipo, valor } = filtro;
      console.log(`  📋 Processando: campo="${campo}", tipo="${tipo}", valor="${valor}"`);
      
      // Mapeamento de campos (considerando headers lowercase)
      switch (campo) {
        case 'id':
        case 'cod_pgto':
          novosFiltros.cod_pgto = valor;
          camposAtualizados.add('cod_pgto');
          break;
          
        case 'credor':
        case 'cod_credor':
        case 'nome_credor':
          novosFiltros.credor = valor;
          camposAtualizados.add('credor');
          break;
          break;
          
        case 'tipo':
          novosFiltros.tipo = valor as 'F' | 'T';
          break;
          
        case 'nº nf':
        case 'nro_nf':
          novosFiltros.nro_nf = valor;
          break;
          
        case 'nº duplicata':
        case 'nro_dup':
          novosFiltros.nro_dup = valor;
          break;
          
        case 'banco':
          novosFiltros.banco = valor;
          break;
          
        case 'ordem compra':
        case 'ordem_compra':
          novosFiltros.ordem_compra = valor;
          break;
          
        case 'centro custo':
        case 'cod_ccusto':
          novosFiltros.cod_ccusto = valor;
          break;
          
        case 'comprador':
        case 'codcomprador':
          novosFiltros.codcomprador = valor;
          break;
          
        case 'conta':
        case 'cod_conta':
          novosFiltros.conta = valor;
          break;
        
        case 'status':
          novosFiltros.status = valor as 'pendente' | 'pago_parcial' | 'pago' | 'cancelado' | 'pendente_parcial';
          camposAtualizados.add('status');
          break;
          
        case 'paga':
          if (valor === 'S') novosFiltros.status = 'pago';
          else if (valor === 'N') novosFiltros.status = 'pendente';
          break;
          
        case 'cancel':
          if (valor === 'S') novosFiltros.status = 'cancelado';
          break;
          
        case 'vencimento':
        case 'dt_venc':
          if (tipo === 'maior' || tipo === 'maior_igual' || tipo === 'igual') {
            novosFiltros.data_inicio = valor;
          }
          if (tipo === 'menor' || tipo === 'menor_igual' || tipo === 'igual') {
            novosFiltros.data_fim = valor;
          }
          break;
          
        case 'emissão':
        case 'emissao':
        case 'dt_emissao':
          // Pode adicionar filtro de data de emissão se necessário na API
          break;
          
        case 'valor total':
        case 'valor_pgto':
          const valorNum = parseFloat(valor);
          if (!isNaN(valorNum)) {
            if (tipo === 'maior' || tipo === 'maior_igual') {
              novosFiltros.valor_min = valorNum;
            }
            if (tipo === 'menor' || tipo === 'menor_igual') {
              novosFiltros.valor_max = valorNum;
            }
            if (tipo === 'igual') {
              novosFiltros.valor_min = valorNum;
              novosFiltros.valor_max = valorNum;
            }
          }
          break;
      }
    });
    
    console.log('🔍 Filtros convertidos para API:', novosFiltros);
    console.log('📋 Filtros existentes antes de mesclar:', filtros);
    
    // Mesclar com os filtros atuais usando a forma FUNCIONAL do setState,
    // garantindo o estado mais recente (evita corrida com a troca de período).
    setFiltros(prev => {
      const filtrosMesclados = { ...prev };

      // Limpar status se não veio nos filtros (usuário selecionou "Todos")
      if (!novosFiltros.status) {
        delete filtrosMesclados.status;
      }

      // Aplicar novos filtros sobre os existentes
      Object.keys(novosFiltros).forEach(key => {
        const valor = novosFiltros[key as keyof FiltrosContasPagar];
        if (valor === '' || valor === undefined || valor === null) {
          delete filtrosMesclados[key as keyof FiltrosContasPagar];
        } else {
          (filtrosMesclados as any)[key] = valor;
        }
      });

      return filtrosMesclados;
    });
    setPaginaAtual(1);

    toast.success('Filtros aplicados!', {
      position: 'top-right',
    });
  };

  // Limpa todos os filtros (colunas, busca e status), mantendo o período selecionado
  const handleLimparFiltros = () => {
    setTermoBusca('');
    setFiltros(prev => {
      const novos = { ...prev } as any;
      ['cod_pgto', 'credor', 'nro_nf', 'nro_dup', 'banco', 'ordem_compra', 'cod_ccusto',
       'codcomprador', 'conta', 'tipo', 'valor_min', 'valor_max', 'status', 'search'
      ].forEach(k => delete novos[k]);
      return novos; // mantém data_inicio/data_fim (período)
    });
    setPaginaAtual(1);
  };

  // Formatar taxa de conversão: 626 -> "6,26" (display)
  const formatarTaxaConversao = (valor: string): string => {
    // Remove tudo exceto números
    const numeros = valor.replace(/[^0-9]/g, '');
    if (!numeros) return '';
    
    // Converte para número e divide por 100
    const numero = parseInt(numeros);
    const resultado = (numero / 100).toFixed(4);
    return resultado.replace('.', ',');
  };

  // Converter taxa formatada para número do banco: "6,26" -> 6.2600
  const taxaParaBanco = (valorFormatado: string): number => {
    const numero = parseFloat(valorFormatado.replace(',', '.'));
    return isNaN(numero) ? 0 : parseFloat(numero.toFixed(4));
  };

  // Obter ícone da moeda
  const obterIconeMoeda = (moeda: string): string => {
    const icones: { [key: string]: string } = {
      'USD': '$',
      'EUR': '€',
      'GBP': '£',
      'JPY': '¥',
      'CNY': '¥',
      'CHF': 'CHF',
      'CAD': 'C$',
      'AUD': 'A$',
      'BRL': 'R$'
    };
    return icones[moeda] || moeda;
  };

  // Formatar valor monetário para exibição: 1234.56 -> "1.234,56"
  const formatarValorParaInput = (valor: number | string): string => {
    if (!valor || valor === '0' || valor === 0) return '';
    const num = typeof valor === 'string' ? parseFloat(valor) : valor;
    return num.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };

  // Converter valor formatado para número: "1.234,56" -> 1234.56
  const valorFormatadoParaNumero = (valorFormatado: string): number => {
    if (!valorFormatado) return 0;
    const valorSemPontos = valorFormatado.replace(/\./g, '');
    const valorComPonto = valorSemPontos.replace(',', '.');
    return parseFloat(valorComPonto) || 0;
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'pago':
        return <Badge className="bg-green-500 hover:bg-green-600">Pago</Badge>;
      case 'pago_parcial':
        return <Badge className="bg-blue-500 hover:bg-blue-600">Pago Parcialmente</Badge>;
      case 'cancelado':
        return <Badge className="bg-red-500 hover:bg-red-600">Cancelado</Badge>;
      default:
        return <Badge className="bg-yellow-500 hover:bg-yellow-600">Pendente</Badge>;
    }
  };

  // Preparar dados no formato que o DataTable espera
  const prepararDadosTabela = () => {
    return contasNaTabela.map(conta => {
      // "Vencido" só quando a DATA de vencimento é ANTERIOR a hoje. Compara pela DATA
      // (string yyyy-mm-dd), MESMA base do formatarData (que faz split('T')[0]). Usar
      // new Date() convertia p/ fuso local e, com dt_venc em UTC (…T00:00Z), marcava
      // o dia anterior → vencimento de HOJE aparecia "Vencido".
      let vencido = false;
      if (conta.dt_venc && conta.status === 'pendente') {
        const venc = String(conta.dt_venc).split('T')[0];
        const h = new Date();
        const hoje = `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, '0')}-${String(h.getDate()).padStart(2, '0')}`;
        vencido = !!venc && venc < hoje;
      }
      const idStr = conta.id.toString();
      const isSelecionado = titulosSelecionados.has(idStr);
      const podeSelecionar = conta.status !== 'pago' && conta.status !== 'cancelado';
      
      const getTipoTexto = (tipo: string) => {
        switch (tipo) {
          case 'F': return 'Fornecedor';
          case 'T': return 'Transporte';
          default: return tipo;
        }
      };
      
      // Retornar array na mesma ordem dos headers
      const _linha: any[] = [
        // Ações
        (
          <DropdownContasPagar
            conta={conta}
            onVisualizarClick={() => abrirModalDetalhes(conta)}
            onMarcarPagoClick={() => abrirModalPago(conta)}
            onEditarClick={() => abrirModalEditar(conta)}
            onCancelarClick={() => abrirModalCancelar(conta)}
            onGerarTituloClick={() => abrirModalGerarTitulo(conta)}
            onHistoricoClick={() => abrirModalHistorico(conta)}
            onVerParcelasClick={() => abrirModalParcelas(conta)}
            onExportarIndividualClick={() => exportarContaIndividual(conta)}
            onVerNotasAssociadasClick={() => abrirModalNotasAssociadas(conta)}
            onVerObservacoesClick={() => abrirModalObservacoes(conta)}
          />
        ),
        // Status
        getStatusBadge(conta.status),
        // ☑️ - Checkbox
        podeSelecionar ? (
          <input
            type="checkbox"
            checked={isSelecionado}
            onChange={() => toggleSelecionarTitulo(idStr)}
            className="w-4 h-4 text-blue-600 bg-gray-100 border-gray-300 rounded focus:ring-blue-500 dark:focus:ring-blue-600 dark:ring-offset-gray-800 focus:ring-2 dark:bg-gray-700 dark:border-gray-600 cursor-pointer"
          />
        ) : (
          <span className="text-gray-300 dark:text-gray-600">-</span>
        ),
        // ID
        <span className="font-mono text-xs">{conta.id}</span>,
        // Tipo
        (
          <div className="flex items-center gap-1">
            <Badge variant="outline" className="text-[10px] px-1 py-0">
              {getTipoTexto(conta.tipo || '')}
            </Badge>
            {conta.titulo_importado && (
              <Badge className="text-[9px] px-1 py-0 bg-orange-500 hover:bg-orange-600">CT-e</Badge>
            )}
          </div>
        ),
        // Credor
        (
          <div>
            <div className="flex items-center gap-1">
              <span className="text-xs text-gray-900 dark:text-white">
                <span className="font-mono text-[10px] text-gray-500 dark:text-gray-400">
                  {conta.tipo === 'T' ? conta.cod_transp : conta.cod_credor}
                </span>
                {" - "}
                {conta.nome_exibicao || conta.nome_credor}
              </span>
              <span
                className="ml-1 px-1.5 rounded bg-gray-200 dark:bg-zinc-700 text-[9px] font-bold"
                title={conta.tipo === 'T' ? 'Transportadora' : 'Fornecedor'}
              >
                {conta.tipo === 'T' ? 'T' : 'F'}
              </span>
              {/* Fornecedor (ou filial dele) com crédito em aberto → atalho para a tela de crédito */}
              {conta.tipo !== 'T' && conta.cod_credor && credoresComCredito.has(String(conta.cod_credor)) && (
                <button
                  type="button"
                  className="ml-1 px-1.5 rounded bg-green-100 text-green-800 dark:bg-green-900/50 dark:text-green-300 text-[9px] font-bold hover:underline"
                  title="Fornecedor tem crédito em aberto — abrir Crédito de Fornecedor"
                  onClick={(e) => {
                    e.stopPropagation();
                    window.location.href = `/admin/financeiro/creditoFornecedor?cod_credor=${encodeURIComponent(String(conta.cod_credor))}`;
                  }}
                >
                  CRÉDITO
                </button>
              )}
            </div>
          </div>
        ),
        // Emissão
        (
          <span className="text-xs">
            {formatarData(conta.dt_emissao)}
          </span>
        ),
        // Vencimento
        (
          <span className={vencido ? 'text-xs text-red-600 font-semibold' : 'text-xs'}>
            {formatarData(conta.dt_venc)}
            {vencido && <div className="text-[10px] text-red-500">Vencido</div>}
          </span>
        ),
        // Pagamento
        (
          <span className="text-xs">
            {conta.dt_pgto ? formatarData(conta.dt_pgto) : '-'}
          </span>
        ),
        // Valor Total
        <span className="font-mono text-xs font-medium">{formatarMoeda(conta.valor_pgto)}</span>,
        // Valor Pago
        (
          <span className="font-mono text-xs text-green-600">
            {conta.total_pago_historico ? formatarMoeda(conta.total_pago_historico) : '-'}
          </span>
        ),
        // Juros
        (
          <span className="font-mono text-xs text-orange-600">
            {conta.valor_juros ? formatarMoeda(conta.valor_juros) : '-'}
          </span>
        ),
        // Nº NF — várias notas ("78239/78301") mostram a primeira + "…"; o clique abre as
        // notas do título (valor de cada uma e quanto foi atendido). Roteiro etapa 3.
        (() => {
          const nf = String(conta.nro_nf || '').trim();
          if (!nf) return <span className="text-xs">-</span>;
          const varias = nf.includes('/');
          // toda NF abre o modal: notas, valores e o RECEBIMENTO de cada uma (azul = falta alguma)
          return (
            <button
              type="button"
              className="text-xs text-blue-600 hover:underline dark:text-blue-400"
              title={varias ? `Notas: ${nf.split('/').join(', ')} — ver o recebimento de cada uma` : 'Ver a nota e o recebimento'}
              onClick={(e) => { e.stopPropagation(); setNotasDoTitulo(String(conta.id)); }}
            >
              {varias ? `${nf.split('/')[0]}…` : nf}
            </button>
          );
        })(),
        // Nº Duplicata — no padrão novo ("OC123/1/3", "78239/2/2") já vem com a fração; no
        // antigo ("OC27915/01") troca o sufixo "/NN" pela fração da parcela ("1/3")
        (
          <span className="text-xs font-mono">
            {conta.nro_dup
              ? (conta.parcela_atual && !/\/\d+\/\d+$/.test(conta.nro_dup)
                  ? conta.nro_dup.replace(/\/\d+$/, '/' + conta.parcela_atual.replace(' de ', '/'))
                  : conta.nro_dup)
              : '-'}
          </span>
        ),
        // Parcela (formato "1/2")
        (
          <span className="text-xs font-mono">
            {conta.parcela_atual ? conta.parcela_atual.replace(' de ', '/') : '-'}
          </span>
        ),
        // Tem Nota
        (
          <Badge
            variant={conta.tem_nota === 'S' ? 'default' : 'secondary'}
            className="text-[10px] px-1 py-0"
          >
            {conta.tem_nota === 'S' ? 'Sim' : 'Não'}
          </Badge>
        ),
        // Tem Cobrança
        (
          <Badge
            variant={conta.tem_cobr === 'S' ? 'default' : 'secondary'}
            className="text-[10px] px-1 py-0"
          >
            {conta.tem_cobr === 'S' ? 'Sim' : 'Não'}
          </Badge>
        ),
        // Banco
        (
          <span className="text-xs">
            {conta.banco ? (
              <>
                <span className="font-mono text-[10px] text-gray-500 dark:text-gray-400">{conta.banco}</span>
                {conta.nome_banco && (
                  <>
                    {" - "}
                    <span className="text-gray-900 dark:text-white">{conta.nome_banco}</span>
                  </>
                )}
              </>
            ) : '-'}
          </span>
        ),
        // Ordem Compra
        (
          <span className="text-xs font-mono text-blue-600">
            {conta.ordem_compra ? `#${conta.ordem_compra}` : '-'}
          </span>
        ),
        // Centro Custo
        (
          <span className="text-xs">
            {conta.cod_ccusto ? (
              <>
                <span className="font-mono text-[10px] text-gray-500 dark:text-gray-400">{conta.cod_ccusto}</span>
                {conta.descricao_ccusto && (
                  <>
                    {" - "}
                    <span className="text-gray-900 dark:text-white">{conta.descricao_ccusto}</span>
                  </>
                )}
              </>
            ) : '-'}
          </span>
        ),
        // Conta (código - nome)
        (
          <span className="text-xs">
            {conta.cod_conta ? (
              <>
                <span className="font-mono text-[10px] text-gray-500 dark:text-gray-400">{conta.cod_conta}</span>
                {conta.descricao_conta && (
                  <>
                    {" - "}
                    <span className="text-gray-900 dark:text-white">{conta.descricao_conta}</span>
                  </>
                )}
              </>
            ) : '-'}
          </span>
        ),
        // Conta Financeira (código - nome)
        (
          <span className="text-xs">
            {conta.pag_cof_id ? (
              <>
                <span className="font-mono text-[10px] text-gray-500 dark:text-gray-400">{conta.pag_cof_id}</span>
                {conta.descricao_conta_financeira && (
                  <>
                    {" - "}
                    <span className="text-gray-900 dark:text-white">{conta.descricao_conta_financeira}</span>
                  </>
                )}
              </>
            ) : '-'}
          </span>
        ),
        // Comprador
        (
          <span className="text-xs">
            {conta.codcomprador ? (
              <>
                <span className="font-mono text-[10px] text-gray-500 dark:text-gray-400">{conta.codcomprador}</span>
                {conta.nome_comprador && (
                  <>
                    {" - "}
                    <span className="text-gray-900 dark:text-white">{conta.nome_comprador}</span>
                  </>
                )}
              </>
            ) : '-'}
          </span>
        ),
        // Internacional
        (
          <Badge variant={conta.eh_internacional === 'S' ? 'default' : 'secondary'} className="text-[10px] px-1 py-0">
            {conta.eh_internacional === 'S' ? 'Sim' : 'Não'}
          </Badge>
        ),
        // Moeda
        <span className="text-xs font-mono">{conta.moeda || '-'}</span>,
        // Taxa Conversão
        (
          <span className="text-xs font-mono">
            {conta.taxa_conversao ? formatarTaxa6(Number(conta.taxa_conversao)) : '-'}
          </span>
        ),
        // Valor Moeda
        (
          <span className="text-xs font-mono">
            {conta.valor_moeda ? formatarMoeda(conta.valor_moeda) : '-'}
          </span>
        ),
        // Nº Invoice
        <span className="text-xs font-mono">{conta.nro_invoice || '-'}</span>,
        // Nº Contrato
        <span className="text-xs font-mono">{conta.nro_contrato || '-'}</span>,
        // Obs
        (
          <div className="max-w-[200px]" title={conta.obs || undefined}>
            <span className="text-xs text-gray-700 dark:text-gray-300 line-clamp-2 break-words">
              {conta.obs || '-'}
            </span>
          </div>
        ),
        // Possui Entrada
        // (
        //   <Badge variant={conta.possui_entrada ? 'default' : 'secondary'} className="text-xs">
        //     {conta.possui_entrada ? 'Sim' : 'Não'}
        //   </Badge>
        // ),
      ];
      // Anexa o status da entrada à linha (sobrevive a filtro/ordenação local do DataTable)
      (_linha as any).entradaStatus = conta.entrada_status ?? null;
      // Valores crus das colunas somáveis (linha de subtotal do DataTable). Valor Moeda fica
      // de fora: soma moedas diferentes.
      (_linha as any)._valores = {
        'Valor Total': Number(conta.valor_pgto) || 0,
        'Valor Pago': Number(conta.total_pago_historico) || 0,
        'Juros': Number(conta.valor_juros) || 0,
      };
      return _linha;
    });
  };

  const handleSearch = (e: ChangeEvent<HTMLInputElement>) => {
    setTermoBusca(e.target.value);
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      // Aplicar busca geral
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

  const abrirModalPago = async (conta: ContaPagar) => {
    modais.setContaSelecionada(conta);
    
    // Se não for parcelada, seguir fluxo normal
    abrirFormularioPagamento(conta);
  };

  // Nova função para abrir o formulário de pagamento (separada para ser reutilizada)
  const abrirFormularioPagamento = async (conta: ContaPagar) => {
    // ✅ OTIMIZAÇÃO 1: Auto-preencher data atual
    setDataPagamento(new Date().toISOString().split('T')[0]);
    
    // ✅ OTIMIZAÇÃO 2: Auto-preencher com saldo restante (valor total - já pago)
    const valorOriginal = parseFloat(conta.valor_pgto.toString());
    const totalJaPago = parseFloat(conta.total_pago_historico?.toString() || '0');
    const saldoRestante = valorOriginal - totalJaPago;
    setValorPago(formatarValorParaInput(saldoRestante));
    
    // ✅ OTIMIZAÇÃO 4: Lembrar última forma de pagamento usada
    let ultimaForma = localStorage.getItem('ultimaFormaPgto') || 'D'; // Dinheiro (letra) como padrão
    // Ignora valores antigos (códigos numéricos '001'..'007'): agora é LETRA de 1 caractere
    if (ultimaForma.length !== 1) ultimaForma = 'D';
    setFormaPgto(ultimaForma);
    
    setCentroCustoSelecionado(conta.cod_ccusto?.toString() || '');
    setObsPagamento(conta.obs || '');
    setNroCheque('');

    // Pré-preencher o combobox "Conta" com a conta cadastrada no título (dbpgto.cod_conta),
    // quando houver — assim o operador não precisa reselecionar a cada pagamento.
    setContaSelecionadaPgto(conta.cod_conta ? conta.cod_conta.toString() : '');
    
    // ✅ OTIMIZAÇÃO 5: Buscar conta bancária e banco preferencial do credor
    const codCredor = conta.cod_credor || (conta as any).cod_transp;
    if (codCredor) {
      try {
        const response = await fetch(`/api/contas-pagar/conta-preferencial?cod_credor=${codCredor}`);
        if (response.ok) {
          const data = await response.json();
          
          // Preencher conta bancária preferencial
          if (data.cod_conta) {
            setContaBancariaSelecionada(data.cod_conta);
            console.log(`✅ Conta preferencial: ${data.cod_conta} (${data.cod_conta_uso} usos)`);
          } else {
            setContaBancariaSelecionada(conta.cod_conta?.toString() || '');
          }
          
          // Preencher banco preferencial
          if (data.banco) {
            setBancoSelecionado(data.banco);
            console.log(`✅ Banco preferencial: ${data.banco} (${data.banco_uso} usos)`);
            
            // Mostrar toast informativo
            toast.info(
              `Banco "${data.banco}" auto-selecionado (usado ${data.banco_uso}x por este credor)`,
              { position: 'top-right', duration: 3000 }
            );
          } else {
            setBancoSelecionado(conta.banco || '');
          }
        } else {
          setContaBancariaSelecionada(conta.cod_conta?.toString() || '');
          setBancoSelecionado(conta.banco || '');
        }
      } catch (error) {
        console.error('Erro ao buscar preferências do credor:', error);
        setContaBancariaSelecionada(conta.cod_conta?.toString() || '');
        setBancoSelecionado(conta.banco || '');
      }
    } else {
      setContaBancariaSelecionada(conta.cod_conta?.toString() || '');
      setBancoSelecionado(conta.banco || '');
    }
    
    // Juros SEMPRE zerado em Contas a Pagar: não cobramos juros automaticamente ao
    // marcar como paga. O "Valor a Pagar" fica no saldo restante (setado acima); se
    // houver juros/multa a cobrar, o usuário digita manualmente no campo.
    setValorJuros('0');

    modais.setContaSelecionada(conta);
    modais.setModalPagoAberto(true);
  };

  const abrirModalEditar = (conta: ContaPagar) => {
    console.log('📋 [Editar] Dados da conta:', {
      cod_credor: conta.cod_credor,
      nome_credor: conta.nome_credor,
      nome_exibicao: conta.nome_exibicao,
      cod_conta: conta.cod_conta,
      descricao_conta: conta.descricao_conta,
      cod_ccusto: conta.cod_ccusto,
      descricao_ccusto: conta.descricao_ccusto,
    });
    modais.setContaSelecionada(conta);
    setDadosEdicao({
      dt_venc: conta.dt_venc || '',
      dt_emissao: conta.dt_emissao || '',
      valor_pgto: mascaraInputBRL(String(Math.round(Number(conta.valor_pgto) * 100))),
      obs: conta.obs || '',
      nro_nf: conta.nro_nf || '',
      nro_dup: conta.nro_dup || '',
      cod_credor: conta.cod_credor?.toString() || '',
      cod_conta: conta.cod_conta?.toString() || '',
      pag_cof_id: conta.pag_cof_id?.toString() || '',
      cod_ccusto: conta.cod_ccusto?.toString() || '',
      tipo: conta.tipo === 'T' ? 'T' : 'F',
      cod_transp: (conta as any).cod_transp?.toString() || '',
      cod_comprador: conta.codcomprador != null ? String(conta.codcomprador) : '',
      eh_internacional: String(conta.eh_internacional || '') === 'S',
      moeda: conta.moeda || '',
      taxa_conversao: Number(conta.taxa_conversao) || 0,
      valor_moeda: Number(conta.valor_moeda) || 0,
      nro_invoice: conta.nro_invoice || '',
      nro_contrato: conta.nro_contrato || '',
    });
    setTaxaEdicaoInput(Number(conta.taxa_conversao) > 0 ? formatarTaxa6(Number(conta.taxa_conversao)) : '');
    setValorMoedaEdicaoInput(
      Number(conta.valor_moeda) > 0 ? mascaraInputBRL(String(Math.round(Number(conta.valor_moeda) * 100))) : '',
    );
    modais.setModalEditarAberto(true);
  };

  const abrirModalCancelar = (conta: ContaPagar) => {
    modais.setContaSelecionada(conta);
    setMotivoCancelamento('');
    modais.setModalCancelarAberto(true);
  };

  const abrirModalDetalhes = (conta: ContaPagar) => {
    modais.setContaSelecionada(conta);
    modais.setModalDetalhesAberto(true);
  };

  const abrirModalDashboard = (conta: ContaPagar) => {
    modais.setContaSelecionada(conta);
    modais.setModalDashboardAberto(true);
  };

  const abrirModalDashboardGeral = () => {
    modais.setModalDashboardGeralAberto(true);
  };

  const abrirModalHistorico = async (conta: ContaPagar) => {
    modais.setContaSelecionada(conta);
    setCarregandoHistorico(true);
    modais.setModalHistoricoAberto(true);
    
    try {
      // Buscar histórico da parcela específica usando o cod_pgto (id) da conta
      const response = await fetch(`/api/contas-pagar/${conta.id}/historico`);
      if (!response.ok) throw new Error('Erro ao carregar histórico');
      
      const data = await response.json();
      setHistoricoPagamentos(data);
    } catch (error) {
      console.error('Erro ao buscar histórico:', error);
      toast.error('Erro ao carregar histórico de pagamentos desta parcela');
      modais.setModalHistoricoAberto(false);
    } finally {
      setCarregandoHistorico(false);
    }
  };

  const abrirModalObservacoes = (conta: ContaPagar) => {
    modais.setContaSelecionada(conta);
    modais.setModalObservacoesAberto(true);
  };

  const abrirModalParcelas = async (conta: ContaPagar) => {
    modais.setContaSelecionada(conta);
    setCarregandoDetalhes(true);
    modais.setModalParcelasAberto(true);
    
    try {
      // Buscar detalhes completos da parcela específica
      const response = await fetch(`/api/contas-pagar/${conta.id}`);
      if (!response.ok) throw new Error('Erro ao carregar detalhes');
      
      const data = await response.json();
      setDetalhesParcela(data.conta);
    } catch (error) {
      console.error('Erro ao buscar detalhes da parcela:', error);
      toast.error('Erro ao carregar detalhes desta parcela');
      modais.setModalParcelasAberto(false);
    } finally {
      setCarregandoDetalhes(false);
    }
  };

  // Nova função: Ao selecionar uma parcela, abrir o modal de pagamento
  const handleParcelaSelecionada = async (parcela: any) => {
    if (!modais.contaSelecionada) {
      console.error('Conta selecionada não encontrada');
      toast.error('Erro ao selecionar parcela');
      return;
    }

    // Criar objeto ContaPagar temporário com os dados da parcela
    const contaParcela: ContaPagar = {
      ...modais.contaSelecionada,
      id: parcela.cod_pgto,
      valor_pgto: Number(parcela.valor_pgto) || 0,
      valor_pago: Number(parcela.valor_pago) || 0,
      dt_venc: parcela.dt_venc || '',
      nro_dup: parcela.nro_dup || '',
    };

    modais.setContaSelecionada(contaParcela);
    await abrirFormularioPagamento(contaParcela);
  };

  // Nova função: Exportar Excel individual da conta com histórico e parcelas
  const exportarContaIndividual = async (conta: ContaPagar) => {
    try {
      setExportando(true);
      
      // Buscar histórico de pagamentos
      const historicoResponse = await fetch(`/api/contas-pagar/${conta.id}/historico`);
      const historicoData = historicoResponse.ok ? await historicoResponse.json() : { historico: [], total_pago: 0 };
      
      // Buscar parcelas
      const parcelasResponse = await fetch(`/api/contas-pagar/${conta.id}/parcelas`);
      const parcelasData = parcelasResponse.ok ? await parcelasResponse.json() : { parcelas: [], total_parcelas: 0 };
      
      // Importar ExcelJS dinamicamente
      const ExcelJS = await import('exceljs');
      
      // Criar workbook
      const workbook = new ExcelJS.Workbook();
      
      // ===== ABA 1: Dados da Conta Principal =====
      const wsDados = workbook.addWorksheet('Dados da Conta');
      
      // Definir larguras das colunas
      wsDados.columns = [
        { width: 25 },
        { width: 35 },
      ];
      
      // Título principal
      wsDados.mergeCells('A1:B1');
      const tituloCell = wsDados.getCell('A1');
      tituloCell.value = `CONTA A PAGAR - ${conta.id}`;
      tituloCell.font = { bold: true, size: 16, color: { argb: 'FFFFFFFF' } };
      tituloCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } };
      tituloCell.alignment = { vertical: 'middle', horizontal: 'center' };
      wsDados.getRow(1).height = 30;
      
      // Dados principais
      const dadosPrincipais = [
        ['Código', conta.id],
        ['Tipo', conta.tipo === 'F' ? 'Fornecedor' : conta.tipo === 'T' ? 'Transporte' : '-'],
        ['Fornecedor', conta.nome_exibicao || conta.nome_credor || '-'],
        ['Parcela', conta.parcela_atual ? `Parcela ${conta.parcela_atual}` : '-'],
        ['', ''],
        ['Valor Total', `R$ ${Number(conta.valor_pgto || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`],
        ['Valor Pago', `R$ ${Number(conta.valor_pago || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`],
        ['Saldo Restante', `R$ ${(Number(conta.valor_pgto || 0) - Number(conta.valor_pago || 0)).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`],
        ['Status', conta.status === 'pago' ? 'Pago' : conta.status === 'pendente' ? 'Pendente' : conta.status === 'pago_parcial' ? 'Parcial' : 'Cancelado'],
        ['', ''],
        ['Data Emissão', conta.dt_emissao ? formatarData(conta.dt_emissao) : '-'],
        ['Data Vencimento', conta.dt_venc ? formatarData(conta.dt_venc) : '-'],
        ['Data Pagamento', conta.dt_pgto ? formatarData(conta.dt_pgto) : '-'],
        ['', ''],
        ['Nº NF', conta.nro_nf || '-'],
        ['Nº Duplicata', conta.nro_dup || '-'],
        ['Banco/Conta', conta.banco || '-'],
        ['Centro de Custo', conta.descricao_ccusto || '-'],
        ['Conta Contábil', conta.descricao_conta || '-'],
        ['', ''],
        ['Internacional', conta.eh_internacional === 'S' ? 'Sim' : 'Não'],
        ...(conta.eh_internacional === 'S' ? [
          ['Moeda', conta.moeda || '-'],
          ['Taxa Conversão', conta.taxa_conversao || '-'],
          ['Nº Invoice', conta.nro_invoice || '-'],
          ['Nº Contrato', conta.nro_contrato || '-'],
        ] : []),
        ['', ''],
        ['Observações', conta.obs || '-'],
      ];
      
      dadosPrincipais.forEach((linha, index) => {
        const rowNum = index + 2;
        wsDados.getCell(`A${rowNum}`).value = linha[0];
        wsDados.getCell(`B${rowNum}`).value = linha[1];
        
        // Estilizar labels
        if (linha[0]) {
          wsDados.getCell(`A${rowNum}`).font = { bold: true };
          wsDados.getCell(`A${rowNum}`).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } };
        }
        
        // Bordas
        ['A', 'B'].forEach(col => {
          const cell = wsDados.getCell(`${col}${rowNum}`);
          if (linha[0]) {
            cell.border = {
              top: { style: 'thin' },
              left: { style: 'thin' },
              bottom: { style: 'thin' },
              right: { style: 'thin' },
            };
          }
        });
      });
      
      // ===== ABA 2: Histórico de Pagamentos =====
      const wsHistorico = workbook.addWorksheet('Histórico Pagamentos');
      
      wsHistorico.columns = [
        { header: 'Data Pagamento', key: 'dt_pgto', width: 15 },
        { header: 'Valor Pago', key: 'valor_pgto', width: 15 },
        { header: 'Forma Pagamento', key: 'forma_pgto', width: 18 },
        { header: 'Juros', key: 'juros', width: 12 },
        { header: 'Multa', key: 'multa', width: 12 },
        { header: 'Desconto', key: 'desconto', width: 12 },
        { header: 'Conta', key: 'conta', width: 15 },
        { header: 'Cancelado', key: 'cancelado', width: 10 },
      ];
      
      // Estilizar cabeçalho
      wsHistorico.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      wsHistorico.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF10B981' } };
      wsHistorico.getRow(1).alignment = { vertical: 'middle', horizontal: 'center' };
      wsHistorico.getRow(1).height = 20;
      
      if (historicoData.historico && historicoData.historico.length > 0) {
        historicoData.historico.forEach((h: any) => {
          wsHistorico.addRow({
            dt_pgto: h.dt_pgto ? formatarData(h.dt_pgto) : '-',
            valor_pgto: `R$ ${Number(h.valor_pgto || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
            forma_pgto: h.cod_fpgto || '-',
            juros: `R$ ${Number(h.juros || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
            multa: `R$ ${Number(h.multa || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
            desconto: `R$ ${Number(h.desconto || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
            conta: h.cod_conta || '-',
            cancelado: h.cancel === 'S' ? 'Sim' : 'Não',
          });
        });
        
        // Aplicar zebra e bordas
        wsHistorico.eachRow((row, rowNumber) => {
          if (rowNumber > 1) {
            if (rowNumber % 2 === 0) {
              row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F0F0' } };
            }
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
      } else {
        wsHistorico.addRow({ dt_pgto: 'Nenhum histórico de pagamento encontrado' });
      }
      
      // ===== ABA 3: Parcelas =====
      const wsParcelas = workbook.addWorksheet('Parcelas');
      
      wsParcelas.columns = [
        { header: 'Código', key: 'cod_pgto', width: 12 },
        { header: 'Parcela', key: 'parcela', width: 15 },
        { header: 'Valor Parcela', key: 'valor_pgto', width: 15 },
        { header: 'Valor Pago', key: 'valor_pago', width: 15 },
        { header: 'Status', key: 'status', width: 12 },
        { header: 'Data Vencimento', key: 'dt_venc', width: 15 },
        { header: 'Data Pagamento', key: 'dt_pgto', width: 15 },
        { header: 'Nº Duplicata', key: 'nro_dup', width: 15 },
      ];
      
      // Estilizar cabeçalho
      wsParcelas.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      wsParcelas.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF8B5CF6' } };
      wsParcelas.getRow(1).alignment = { vertical: 'middle', horizontal: 'center' };
      wsParcelas.getRow(1).height = 20;
      
      if (parcelasData.parcelas && parcelasData.parcelas.length > 0) {
        parcelasData.parcelas.forEach((p: any) => {
          wsParcelas.addRow({
            cod_pgto: p.cod_pgto || '-',
            parcela: p.nro_parcela || '-',
            valor_pgto: `R$ ${Number(p.valor_pgto || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
            valor_pago: `R$ ${Number(p.valor_pago || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
            status: p.paga === 'S' ? 'Pago' : (p.cancel === 'S' ? 'Cancelado' : 'Pendente'),
            dt_venc: p.dt_venc ? formatarData(p.dt_venc) : '-',
            dt_pgto: p.dt_pgto ? formatarData(p.dt_pgto) : '-',
            nro_dup: p.nro_dup || '-',
          });
        });
        
        // Aplicar zebra e bordas
        wsParcelas.eachRow((row, rowNumber) => {
          if (rowNumber > 1) {
            if (rowNumber % 2 === 0) {
              row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F0F0' } };
            }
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
      } else {
        wsParcelas.addRow({ cod_pgto: 'Esta conta não possui parcelas' });
      }
      
      // Gerar e baixar o arquivo
      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const nomeArquivo = `Conta_${conta.id}_${new Date().toISOString().split('T')[0]}.xlsx`;
      
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = nomeArquivo;
      link.click();
      window.URL.revokeObjectURL(url);
      
      toast.success(`Excel exportado com sucesso! ${historicoData.historico?.length || 0} pagamento(s) e ${parcelasData.parcelas?.length || 0} parcela(s)`);
    } catch (error) {
      console.error('❌ Erro ao exportar Excel:', error);
      toast.error('Erro ao exportar Excel');
    } finally {
      setExportando(false);
    }
  };

  const abrirModalGerarTitulo = (conta: ContaPagar) => {
    modais.setContaSelecionada(conta);
    setBancoSelecionado('');
    setDescricaoTitulo('');
    modais.setModalGerarTituloAberto(true);
  };

  const abrirModalNotasAssociadas = async (conta: ContaPagar) => {
    try {
      setCarregandoNotas(true);
      modais.setModalNotasAssociadasAberto(true);

      console.log('🔍 Buscando notas associadas ao título:', conta.id);

      const response = await fetch(`/api/contas-pagar/notas-associadas?cod_pgto=${conta.id}`);

      if (!response.ok) {
        throw new Error('Erro ao buscar notas associadas');
      }

      const data = await response.json();
      setNotasAssociadas(data);

    } catch (error) {
      console.error('❌ Erro ao buscar notas associadas:', error);
      toast.error('Erro ao carregar notas associadas');
      modais.setModalNotasAssociadasAberto(false);
    } finally {
      setCarregandoNotas(false);
    }
  };

  const handleCancelarPagamento = async () => {
    if (!pagamentoParaCancelar || !modais.contaSelecionada) return;

    try {
      const response = await fetch('/api/contas-pagar/cancelar-pagamento', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cod_pgto: modais.contaSelecionada.id,
          fpg_cof_id: pagamentoParaCancelar.fpg_cof_id,
          username: usuarioLogado(),
        }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.erro || 'Erro ao cancelar pagamento');
      }

      toast.success('Pagamento cancelado com sucesso!', { position: 'top-right' });
      
      // Recarregar histórico
      await abrirModalHistorico(modais.contaSelecionada);
      
      // Recarregar lista de contas
      await consultarContasPagar(paginaConsulta, limiteConsulta, filtros);
      
      modais.setModalCancelarPagamentoAberto(false);
      setPagamentoParaCancelar(null);
    } catch (error: any) {
      console.error('Erro ao cancelar pagamento:', error);
      toast.error(error.message || 'Erro ao cancelar pagamento', { position: 'top-right' });
    }
  };

  const handleMarcarPago = async () => {
    if (!modais.contaSelecionada) return;

    // Validações
    if (!dataPagamento) {
      toast.error('Data de pagamento é obrigatória', { position: 'top-right' });
      return;
    }
    
    const valorPagoNumero = desmascarar(valorPago);
    if (!valorPago || valorPagoNumero <= 0) {
      toast.error('Valor pago deve ser maior que zero', { position: 'top-right' });
      return;
    }

    if (!formaPgto) {
      toast.error('Selecione a forma de pagamento', { position: 'top-right' });
      return;
    }

    if (formaPgto === 'C' && !nroCheque) {
      toast.error('Número do cheque é obrigatório', { position: 'top-right' });
      return;
    }

    // ✅ OTIMIZAÇÃO 7: Validação inteligente de valores
    const valorOriginal = parseFloat(modais.contaSelecionada.valor_pgto.toString());
    const totalJaPago = parseFloat(modais.contaSelecionada.total_pago_historico?.toString() || '0');
    const saldoRestante = valorOriginal - totalJaPago; // Saldo restante atual
    const valorDigitado = desmascarar(valorPago);
    const valorJurosNum = desmascarar(valorJuros) || 0;

    // Cálculo correto: quanto faltará após este pagamento
    const totalPagoAposPagamento = totalJaPago + valorDigitado + valorJurosNum;
    const faltaraAposPagamento = Math.max(0, valorOriginal - totalPagoAposPagamento);
    const diferenca = Math.abs(faltaraAposPagamento);

    // Percentual baseado no valor original da conta
    const percentualDiferenca = valorOriginal > 0 ? (diferenca / valorOriginal) * 100 : 0;

    // Se ainda faltará valor significativo após o pagamento, mostrar modal de confirmação
    if (faltaraAposPagamento > 1.00) { // Se faltar mais de R$ 1,00
      setDadosValidacaoValor({
        valorEsperado: saldoRestante, // Saldo atual
        valorDigitado,
        valorFaltara: faltaraAposPagamento, // Quanto faltará após este pagamento
        diferenca: faltaraAposPagamento,
        percentual: percentualDiferenca
      });
      modais.setModalConfirmacaoValor(true);
      return;
    }

    // Continuar com o pagamento
    await processarPagamento();
  };

  // Função separada para processar o pagamento
  const processarPagamento = async () => {
    if (!modais.contaSelecionada) return;

    // A forma de pagamento agora É a LETRA vinda do cadastro (cad_forma_pgto).
    // A mesma letra vai para tp_pgto e cod_fpgto (convenção MELO: D/C/B/A/F/R/V/N).
    try {
      // Capturar username do sessionStorage
      const username = usuarioLogado();

      await marcarComoPago(modais.contaSelecionada.id, {
        dt_pgto: dataPagamento,
        valor_pago: desmascarar(valorPago),
        obs: obsPagamento || modais.contaSelecionada.obs,
        banco: bancoSelecionado || null,
        forma_pgto: formaPgto, // cod_fpgto = a mesma letra selecionada
        tp_pgto: formaPgto, // tp_pgto = LETRA do cadastro (discriminador real)
        nro_cheque: formaPgto === 'C' ? nroCheque : null, // Apenas se for cheque
        cod_ccusto: centroCustoSelecionado || modais.contaSelecionada.cod_ccusto?.toString() || null,
        valor_juros: desmascarar(valorJuros) || 0,
        cod_conta: contaSelecionadaPgto || contaBancariaSelecionada || modais.contaSelecionada.cod_conta?.toString() || null,
        username: username // Nome do usuário logado
      });

      // ✅ OTIMIZAÇÃO: Salvar última forma de pagamento usada
      localStorage.setItem('ultimaFormaPgto', formaPgto);

      toast.success('Conta marcada como paga e forma de pagamento registrada!', {
        position: 'top-right',
      });

      modais.setModalPagoAberto(false);
      // Limpar formulário
      setDataPagamento('');
      setValorPago('');
      setValorJuros('');
      setBancoSelecionado('');
      setFormaPgto('');
      setNroCheque('');
      setCentroCustoSelecionado('');
      setContaBancariaSelecionada('');
      setContaSelecionadaPgto('');
      setObsPagamento('');
      
      consultarContasPagar(paginaConsulta, limiteConsulta, filtros);
    } catch (error: any) {
      toast.error(error.message || 'Erro ao marcar conta como paga', {
        position: 'top-right',
      });
    }
  };

  const [ajusteParcelamentoAberto, setAjusteParcelamentoAberto] = useState(false);

  const handleEditar = async () => {
    if (!modais.contaSelecionada) return;

    try {
      const inter = dadosEdicao.eh_internacional;
      if (inter) {
        if (!dadosEdicao.moeda) throw new Error('Selecione a moeda.');
        if (!(dadosEdicao.taxa_conversao > 0)) throw new Error('Informe a taxa de conversão.');
        if (!(dadosEdicao.valor_moeda > 0)) throw new Error('Informe o valor na moeda estrangeira.');
      }
      // internacional: o valor em reais é calculado (valor na moeda × taxa), como no cadastro
      const valorReais = inter
        ? Math.round(dadosEdicao.valor_moeda * dadosEdicao.taxa_conversao * 100) / 100
        : desmascarar(dadosEdicao.valor_pgto);
      await editarConta(modais.contaSelecionada.id, {
        dt_venc: dadosEdicao.dt_venc || undefined,
        dt_emissao: dadosEdicao.dt_emissao || undefined,
        valor_pgto: valorReais || undefined,
        // texto vai como está ('' = limpar o campo)
        obs: dadosEdicao.obs,
        nro_nf: dadosEdicao.nro_nf,
        nro_dup: dadosEdicao.nro_dup,
        // STRING (mantém zeros à esquerda; parseInt quebrava o vínculo do credor/conta).
        cod_credor: dadosEdicao.tipo === 'F' ? dadosEdicao.cod_credor || undefined : undefined,
        cod_transp: dadosEdicao.tipo === 'T' ? dadosEdicao.cod_transp || undefined : undefined,
        cod_conta: dadosEdicao.cod_conta,
        pag_cof_id: dadosEdicao.pag_cof_id || undefined,
        cod_ccusto: dadosEdicao.cod_ccusto || undefined,
        cod_comprador: dadosEdicao.cod_comprador,
        eh_internacional: inter,
        moeda: dadosEdicao.moeda,
        taxa_conversao: dadosEdicao.taxa_conversao,
        valor_moeda: dadosEdicao.valor_moeda,
        nro_invoice: dadosEdicao.nro_invoice,
        nro_contrato: dadosEdicao.nro_contrato,
      });

      toast.success('Conta atualizada com sucesso!', {
        position: 'top-right',
      });

      modais.setModalEditarAberto(false);
      consultarContasPagar(paginaConsulta, limiteConsulta, filtros);
    } catch (error: any) {
      toast.error(error.message || 'Erro ao editar conta', {
        position: 'top-right',
      });
    }
  };

  const handleCancelar = async () => {
    if (!modais.contaSelecionada) return;

    try {
      await cancelarConta(modais.contaSelecionada.id, motivoCancelamento);

      toast.success('Conta cancelada com sucesso!', {
        position: 'top-right',
      });

      modais.setModalCancelarAberto(false);
      consultarContasPagar(paginaConsulta, limiteConsulta, filtros);
    } catch (error: any) {
      toast.error(error.message || 'Erro ao cancelar conta', {
        position: 'top-right',
      });
    }
  };

  const handleGerarTitulo = async () => {
    if (!modais.contaSelecionada || !bancoSelecionado) return;

    try {
      const response = await fetch('/api/contas-pagar/gerar-titulo', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          id_conta: modais.contaSelecionada.id,
          banco: bancoSelecionado,
          descricao: descricaoTitulo || undefined,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.erro || `Erro HTTP: ${response.status}`);
      }

      if (data.sucesso && data.boleto) {
        toast.success(`Título gerado com sucesso! Linha digitável: ${data.boleto.linhaDigitavel}`, {
          position: 'top-right',
          duration: 5000,
        });

        // TODO: Abrir visualizador de boleto ou modal com os dados
        console.log('Boleto gerado:', data.boleto);
      }

      modais.setModalGerarTituloAberto(false);
    } catch (error: any) {
      toast.error(error.message || 'Erro ao gerar título', {
        position: 'top-right',
      });
    }
  };

  const handleCriarNovaConta = async () => {
    try {
      console.log('Estado atual novaContaDados:', novaContaDados);
      
      // Validação básica
      if (!novaContaDados.tipo) {
        toast.error('Selecione o tipo de conta (Fornecedor ou Transportadora)', {
          position: 'top-right',
        });
        return;
      }

      if (novaContaDados.tipo === 'F' && !novaContaDados.cod_credor) {
        console.log('Validação falhou - cod_credor:', novaContaDados.cod_credor);
        toast.error('Informe o código do fornecedor', {
          position: 'top-right',
        });
        return;
      }

      if (novaContaDados.tipo === 'T' && !novaContaDados.cod_transp) {
        toast.error('Informe o código da transportadora', {
          position: 'top-right',
        });
        return;
      }

      if (!novaContaDados.cod_conta) {
        toast.error('Selecione a conta', {
          position: 'top-right',
        });
        return;
      }

      // Vencimento não é mais campo avulso — é governado por "Tem Cobrança" (validado adiante).

      if (!novaContaDados.valor_pgto || novaContaDados.valor_pgto <= 0) {
        toast.error('Informe um valor válido', {
          position: 'top-right',
        });
        return;
      }

      // "Tem Cobrança" governa o parcelamento:
      // - COM cobrança → parcela(s) por emissão + dias (Qtd 1 = não parcelado) + duplicata obrigatória;
      //   a soma das parcelas (valores editáveis) precisa fechar com o valor do título.
      // - SEM cobrança → 1 parcela única, vencimento = data de EMISSÃO, valor total.
      const temCobr = !!novaContaDados.tem_cobr;
      if (temCobr) {
        if (parcelas.length === 0) {
          toast.error('Com cobrança: gere ao menos uma parcela (informe a quantidade e clique em "Gerar Parcelas").', { position: 'top-right' });
          return;
        }
        if (!String(novaContaDados.nro_dup || '').trim()) {
          toast.error('Parcelar Título marcado: informe o número da duplicata.', { position: 'top-right' });
          return;
        }
        const somaParc = round2(parcelas.reduce((a, p) => a + (p.valor || 0), 0));
        if (Math.abs(somaParc - round2(Number(novaContaDados.valor_pgto) || 0)) > 0.01) {
          toast.error(`A soma das parcelas (R$ ${somaParc.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}) deve ser igual ao valor do título (R$ ${Number(novaContaDados.valor_pgto).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}).`, { position: 'top-right' });
          return;
        }
      }

      const response = await fetch('/api/contas-pagar/criar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...novaContaDados,
          // Com cobrança: vencimento = 1ª parcela + parcelas (com valor editado). Sem cobrança: 1 parcela na EMISSÃO.
          dt_venc: temCobr ? parcelas[0].vencimento : novaContaDados.dt_emissao,
          parcelado: temCobr,
          parcelas: temCobr ? parcelas : [],
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.erro || `Erro HTTP: ${response.status}`);
      }

      if (data.sucesso) {
        // Limpar formulário
        limparDadosNovaConta();
        modais.setModalNovaContaAberto(false);

        // Verificar se a data de vencimento cai dentro do período ativo
        const dtVenc = new Date(novaContaDados.dt_venc + 'T00:00:00');
        const dtInicio = filtros.data_inicio ? new Date(filtros.data_inicio + 'T00:00:00') : null;
        const dtFim = filtros.data_fim ? new Date(filtros.data_fim + 'T23:59:59') : null;
        const foraDoPeriodo = dtInicio && dtFim && (dtVenc < dtInicio || dtVenc > dtFim);

        if (foraDoPeriodo && rangeDataAtivo !== 'todos') {
          toast.success('Conta criada com sucesso! A data de vencimento está fora do período selecionado. Deseja ver todos os registros?', {
            position: 'top-right',
            duration: 8000,
            action: {
              label: 'Ver Todos',
              onClick: () => setRangeDataAtivo('todos'),
            },
          });
        } else {
          toast.success('Conta criada com sucesso!', { position: 'top-right' });
        }

        consultarContasPagar(paginaConsulta, limiteConsulta, filtros);
      }
    } catch (error: any) {
      toast.error(error.message || 'Erro ao criar conta', {
        position: 'top-right',
      });
    }
  };

  // Função para abrir modal de exportação com filtros
  const handleAbrirExportacao = () => {
    modais.setModalExportarAberto(true);
  };

  // Função para confirmar filtros e exportar
  const handleConfirmarExportacao = () => {
    modais.setModalExportarAberto(false);
    
    // Filtrar contas com base nos filtros selecionados
    let contasFiltradas = [...contasPagar];

    // Filtrar por data
    if (filtrosExportacao.dataInicio) {
      contasFiltradas = contasFiltradas.filter(conta => {
        if (!conta.dt_venc) return false;
        const dataVenc = new Date(conta.dt_venc);
        const dataInicio = new Date(filtrosExportacao.dataInicio);
        return dataVenc >= dataInicio;
      });
    }

    if (filtrosExportacao.dataFim) {
      contasFiltradas = contasFiltradas.filter(conta => {
        if (!conta.dt_venc) return false;
        const dataVenc = new Date(conta.dt_venc);
        const dataFim = new Date(filtrosExportacao.dataFim);
        return dataVenc <= dataFim;
      });
    }

    // Filtrar por status
    if (filtrosExportacao.status !== 'todos') {
      if (filtrosExportacao.status === 'parcial') {
        contasFiltradas = contasFiltradas.filter(conta => conta.status === 'pago_parcial');
      } else {
        contasFiltradas = contasFiltradas.filter(conta => conta.paga === filtrosExportacao.status);
      }
    }

    if (contasFiltradas.length === 0) {
      toast.warning('Nenhuma conta encontrada com os filtros selecionados', {
        position: 'top-right',
      });
      return;
    }

    // Preparar colunas para exportação
    const colunasParaExportar = [
      'id',
      'dt_venc',
      'valor_pgto',
      'valor_pago',
      'nro_dup',
      'nro_nf',
      'nome_credor',
      'status',
      'paga',
      'obs',
    ];

    // Abrir modal de seleção de colunas
    setDadosParaExportar(contasFiltradas);
    setColunasParaExportar(colunasParaExportar);
    modais.setModalSelecaoColunas(true);
  };

  // Função para gerar relatório (PDF ou Excel)
  const handleGerarRelatorio = async (formato: 'pdf' | 'excel') => {
    try {
      setGerandoRelatorio(true);

      // Construir filtros de data baseado no range ativo
      const params = new URLSearchParams();
      params.append('formato', formato);

      const hoje = new Date();
      if (rangeDataAtivo === 'semana') {
        const inicioSemana = new Date(hoje);
        inicioSemana.setDate(hoje.getDate() - hoje.getDay());
        const fimSemana = new Date(inicioSemana);
        fimSemana.setDate(inicioSemana.getDate() + 6);
        params.append('data_inicio', inicioSemana.toISOString().split('T')[0]);
        params.append('data_fim', fimSemana.toISOString().split('T')[0]);
      } else if (rangeDataAtivo === 'mes') {
        const inicioMes = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
        const fimMes = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0);
        params.append('data_inicio', inicioMes.toISOString().split('T')[0]);
        params.append('data_fim', fimMes.toISOString().split('T')[0]);
      } else if (rangeDataAtivo === 'personalizado' && dataInicioPersonalizada && dataFimPersonalizada) {
        params.append('data_inicio', dataInicioPersonalizada);
        params.append('data_fim', dataFimPersonalizada);
      }

      if (filtros.status && filtros.status !== 'todos') {
        params.append('status', filtros.status);
      }

      // Aplica os filtros de coluna ativos na tela (para o relatório refletir o filtrado)
      filtrosColunaRelatorio.forEach(({ campo, valor }) => {
        const v = (valor ?? '').trim();
        if (!v) return;
        switch (campo) {
          case 'id':
          case 'cod_pgto':
            params.set('cod_pgto', v); break;
          case 'fornecedor':
          case 'credor':
          case 'cod_credor':
          case 'nome_credor':
            params.set('credor', v); break;
          case 'nº nf':
          case 'nro_nf':
            params.set('nro_nf', v); break;
          case 'nº duplicata':
          case 'nro_dup':
            params.set('nro_dup', v); break;
        }
      });

      // Busca geral (caixa do topo) também reflete no relatório
      if (termoBusca && termoBusca.trim()) {
        params.set('search', termoBusca.trim());
      }

      const response = await fetch(`/api/contas-pagar/relatorio?${params.toString()}`);

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || 'Erro ao gerar relatório');
      }

      // Download do arquivo
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = formato === 'pdf' ? 'contas_a_pagar.pdf' : 'contas_a_pagar.xlsx';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);

      toast.success(`Relatório ${formato.toUpperCase()} gerado com sucesso!`);
      setModalRelatorioAberto(false);
    } catch (error: any) {
      console.error('Erro ao gerar relatório:', error);
      toast.error(error.message || 'Erro ao gerar relatório');
    } finally {
      setGerandoRelatorio(false);
    }
  };

  // Função para exportar diretamente com filtros aplicados
  const handleExportarDireto = async () => {
    try {
      setExportando(true);

      // Construir filtros incluindo range de data ativo
      let filtrosExport = { ...filtros };

      // Aplicar filtro de range de data se estiver ativo
      const hoje = new Date();
      if (rangeDataAtivo === 'semana') {
        const inicioSemana = new Date(hoje);
        inicioSemana.setDate(hoje.getDate() - hoje.getDay());
        const fimSemana = new Date(inicioSemana);
        fimSemana.setDate(inicioSemana.getDate() + 6);
        filtrosExport.data_inicio = inicioSemana.toISOString().split('T')[0];
        filtrosExport.data_fim = fimSemana.toISOString().split('T')[0];
      } else if (rangeDataAtivo === 'mes') {
        const inicioMes = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
        const fimMes = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0);
        filtrosExport.data_inicio = inicioMes.toISOString().split('T')[0];
        filtrosExport.data_fim = fimMes.toISOString().split('T')[0];
      } else if (rangeDataAtivo === 'personalizado' && dataInicioPersonalizada && dataFimPersonalizada) {
        filtrosExport.data_inicio = dataInicioPersonalizada;
        filtrosExport.data_fim = dataFimPersonalizada;
      }

      // Buscar TODOS os registros da API com os filtros aplicados (sem paginação)
      const params = new URLSearchParams();
      
      Object.entries(filtrosExport).forEach(([chave, valor]) => {
        if (valor !== undefined && valor !== null && valor !== '') {
          params.append(chave, String(valor));
        }
      });

      // Não aplicar paginação para exportar tudo (usar parâmetros em inglês que a API espera)
      params.append('limit', '999999'); // Buscar todos os registros
      params.append('page', '1');

      const response = await fetch(`/api/contas-pagar?${params.toString()}`);
      
      if (!response.ok) {
        throw new Error('Erro ao buscar dados para exportação');
      }

      const resultado = await response.json();
      const contasFiltradas = resultado.contas_pagar || resultado.contas || [];

      if (contasFiltradas.length === 0) {
        toast.warning('Nenhuma conta encontrada para exportar', {
          position: 'top-right',
        });
        setExportando(false);
        return;
      }

      // Importar biblioteca ExcelJS dinamicamente
      const ExcelJS = await import('exceljs');

      // Criar workbook e worksheet
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Contas a Pagar');

      // Definir colunas com cabeçalhos
      worksheet.columns = [
        { header: 'ID', key: 'id', width: 10 },
        { header: 'Data Vencimento', key: 'dt_venc', width: 15 },
        { header: 'Data Pagamento', key: 'dt_pgto', width: 15 },
        { header: 'Parcela', key: 'parcela', width: 15 },
        { header: 'Valor', key: 'valor_pgto', width: 15 },
        { header: 'Valor Pago', key: 'valor_pago', width: 15 },
        { header: 'Nº Duplicata', key: 'nro_dup', width: 15 },
        { header: 'Nº NF', key: 'nro_nf', width: 15 },
        { header: 'Fornecedor', key: 'nome_exibicao', width: 30 },
        { header: 'Conta', key: 'descricao_conta', width: 25 },
        { header: 'Centro de Custo', key: 'descricao_ccusto', width: 25 },
        { header: 'Status', key: 'status', width: 12 },
        { header: 'Pago', key: 'paga', width: 8 },
        { header: 'Banco', key: 'banco', width: 15 },
        { header: 'Internacional', key: 'eh_internacional', width: 12 },
        { header: 'Moeda', key: 'moeda', width: 10 },
        { header: 'Observações', key: 'obs', width: 30 },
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
      contasFiltradas.forEach((conta: ContaPagar) => {
        worksheet.addRow({
          id: conta.id,
          dt_venc: conta.dt_venc ? formatarData(conta.dt_venc) : '',
          dt_pgto: conta.dt_pgto ? formatarData(conta.dt_pgto) : '',
          parcela: conta.parcela_atual || '',
          valor_pgto: Number(conta.valor_pgto || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }),
          valor_pago: Number(conta.valor_pago || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }),
          nro_dup: conta.nro_dup || '',
          nro_nf: conta.nro_nf || '',
          nome_exibicao: conta.nome_exibicao || conta.nome_credor || '',
          descricao_conta: conta.descricao_conta || '',
          descricao_ccusto: conta.descricao_ccusto || '',
          status: conta.status === 'pago' ? 'Pago' : conta.status === 'pendente' ? 'Pendente' : conta.status === 'pago_parcial' ? 'Parcial' : conta.status === 'cancelado' ? 'Cancelado' : '',
          paga: conta.paga === 'S' ? 'Sim' : 'Não',
          banco: conta.banco || '',
          eh_internacional: conta.eh_internacional === 'S' ? 'Sim' : 'Não',
          moeda: conta.moeda || '',
          obs: conta.obs || '',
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
      const nomeArquivo = `contas-pagar-${dataAtual}.xlsx`;

      // Criar link de download
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = nomeArquivo;
      link.click();
      window.URL.revokeObjectURL(url);

      toast.success(`Arquivo ${nomeArquivo} exportado com sucesso! (${contasFiltradas.length} registros)`, {
        position: 'top-right',
      });

    } catch (error) {
      console.error('Erro ao exportar Excel:', error);
      toast.error('Erro ao exportar dados para Excel', {
        position: 'top-right',
      });
    } finally {
      setExportando(false);
    }
  };

  // Função para exportar para Excel
  const handleExportarExcel = async (colunasSelecionadas: string[]) => {
    try {
      setExportando(true);

      // Importar biblioteca XLSX dinamicamente
      const XLSX = await import('xlsx');

      // Preparar dados para exportação
      const dadosFormatados = dadosParaExportar.map(conta => {
        const row: any = {};

        colunasSelecionadas.forEach(coluna => {
          switch (coluna) {
            case 'id':
              row['ID'] = conta.id;
              break;
            case 'dt_venc':
              row['Data Vencimento'] = conta.dt_venc ? new Date(conta.dt_venc).toLocaleDateString('pt-BR') : '';
              break;
            case 'valor_pgto':
              row['Valor'] = Number(conta.valor_pgto || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
              break;
            case 'valor_pago':
              row['Valor Pago'] = Number(conta.valor_pago || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
              break;
            case 'nro_dup':
              row['Nº Duplicata'] = conta.nro_dup || '';
              break;
            case 'nro_nf':
              row['Nº NF'] = conta.nro_nf || '';
              break;
            case 'nome_credor':
              row['Fornecedor'] = conta.nome_credor || '';
              break;
            case 'status':
              row['Status'] = conta.status === 'pago' ? 'Pago' : conta.status === 'pendente' ? 'Pendente' : conta.status === 'pago_parcial' ? 'Parcial' : conta.status === 'cancelado' ? 'Cancelado' : '';
              break;
            case 'paga':
              row['Pago'] = conta.paga === 'S' ? 'Sim' : 'Não';
              break;
            case 'obs':
              row['Observações'] = conta.obs || '';
              break;
            default:
              row[coluna] = (conta as any)[coluna];
          }
        });

        return row;
      });

      // Criar planilha
      const ws = XLSX.utils.json_to_sheet(dadosFormatados);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Contas a Pagar');

      // Gerar arquivo e download
      const dataAtual = new Date().toISOString().split('T')[0];
      const nomeArquivo = `contas-pagar-${dataAtual}.xlsx`;
      XLSX.writeFile(wb, nomeArquivo);

      toast.success(`Arquivo ${nomeArquivo} exportado com sucesso!`, {
        position: 'top-right',
      });

      modais.setModalSelecaoColunas(false);
      setDadosParaExportar([]);
      setColunasParaExportar([]);
    } catch (error: any) {
      toast.error(error.message || 'Erro ao exportar dados', {
        position: 'top-right',
      });
    } finally {
      setExportando(false);
    }
  };

  return (
    <div className="h-full flex flex-col flex-grow border border-gray-300 bg-white dark:bg-slate-900">
      <main className="flex-1 flex flex-col p-4 overflow-hidden">
        {/* Header com título e ações */}
        <div className="flex items-center justify-between mb-4 flex-shrink-0">
          <div>
            <h1 className="text-base font-semibold text-black dark:text-white">
              Contas a Pagar
            </h1>
            <p className="text-xs text-gray-600 dark:text-gray-400 mt-0.5">
              {rangeDataAtivo === 'semana' && 'Da semana: '}
              {rangeDataAtivo === 'mes' && 'Do mês: '}
              {rangeDataAtivo === 'personalizado' && 'Do período: '}
              {rangeDataAtivo === 'todos' && 'Total: '}
              {carregandoConsolidado && contasPagar.length === 0 ? (
                <span className="inline-flex gap-2 items-center">
                  <span className="inline-block h-3 w-8 bg-gray-200 dark:bg-zinc-700 rounded animate-pulse" />
                  registros -
                  <span className="inline-block h-3 w-24 bg-gray-200 dark:bg-zinc-700 rounded animate-pulse" />
                </span>
              ) : (
                <><strong>{contasDaSemana.pendentes}</strong> {filtros.status === 'pago' ? 'pagos' : filtros.status === 'cancelado' ? 'cancelados' : filtros.status === 'pago_parcial' ? 'pagos parcialmente' : 'registros'} - <strong>R$ {contasDaSemana.valorTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></>
              )}
            </p>
          </div>

          <div className="flex gap-2 items-center">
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

            {/* Inputs de data personalizada */}
            {rangeDataAtivo === 'personalizado' && (
              <div className="flex gap-2 items-center">
                <Input
                  type="date"
                  value={dataInicioPersonalizada}
                  onChange={(e) => setDataInicioPersonalizada(e.target.value)}
                  className="w-36 h-8 text-xs"
                  placeholder="Data Início"
                />
                <span className="text-gray-500 dark:text-gray-400">até</span>
                <Input
                  type="date"
                  value={dataFimPersonalizada}
                  onChange={(e) => setDataFimPersonalizada(e.target.value)}
                  className="w-36 h-8 text-xs"
                  placeholder="Data Fim"
                />
              </div>
            )}

            {titulosSelecionados.size > 0 && pode('pagar-em-lote') && (
              <DefaultButton
                variant="secondary"
                size="default"
                onClick={abrirModalPagamentoLote}
                icon={<ShoppingCart className="w-4 h-4" />}
                text={`Pagar (${titulosSelecionados.size})`}
                className="relative"
              />
            )}
            <DefaultButton
              variant="primary"
              size="default"
              onClick={handlePesquisar}
              icon={<Search className="w-4 h-4" />}
              text="Pesquisar"
            />
            {/* Ações secundárias agrupadas num menu (espelha o Contas a Receber) */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuAcoesAberto((v) => !v)}
                aria-expanded={menuAcoesAberto}
                aria-haspopup="true"
                className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-md text-sm font-medium transition ${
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
                      Ações do Contas a Pagar
                    </div>
                    {[
                      { icon: <FileBarChart className="w-4 h-4" />, label: 'Relatório', onClick: () => setModalRelatorioAberto(true) },
                      { icon: <FileBarChart className="w-4 h-4" />, label: 'Consulta Avançada', onClick: () => setModalConsultaAvancadaPagAberto(true) },
                      ...(pode('conciliacao') ? [{ icon: <Landmark className="w-4 h-4" />, label: 'Conciliação', onClick: () => setModalConciliacaoAberto(true) }] : []),
                      ...(pode('importar-dda') ? [{ icon: <FileText className="w-4 h-4" />, label: 'Importar DDA', onClick: () => setModalDDAAberto(true) }] : []),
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
            {pode('pedagio') && (
            <DefaultButton
              variant="secondary"
              size="default"
              onClick={() => setModalPedagioAberto(true)}
              icon={<DollarSign className="w-4 h-4" />}
              text="Pedágio"
            />
            )}
            {pode('incluir') && (
            <DefaultButton
              variant="primary"
              size="default"
              onClick={() => {
                modais.setModalNovaContaAberto(true);
              }}
              icon={<Plus className="w-4 h-4" />}
              text="Novo"
            />
            )}
          </div>
        </div>

        {/* Barra: filtros de origem do Compras + legenda de cores da entrada */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1 px-1">
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs text-gray-600 dark:text-gray-300">Origem Compras:</label>
            <select
              value={filtros.origem_compras || ''}
              onChange={(e) => {
                const v = e.target.value as any;
                setFiltros(prev => { const n = { ...prev }; if (v) n.origem_compras = v; else delete n.origem_compras; return n; });
                setPaginaAtual(1);
              }}
              className="border rounded px-2 py-1 text-xs bg-white dark:bg-zinc-800 dark:border-zinc-600"
            >
              <option value="">Todos</option>
              <option value="antecipado">Pagamento Antecipado</option>
              <option value="xml">Gerado por XML/NFe</option>
              <option value="compras">Todos do Compras</option>
            </select>
            <label className="text-xs text-gray-600 dark:text-gray-300 ml-1" title="Chegada física da mercadoria (tela de Recebimento)">Recebimento:</label>
            <select
              value={filtros.entrada_status || ''}
              onChange={(e) => {
                const v = e.target.value as any;
                setFiltros(prev => { const n = { ...prev }; if (v) n.entrada_status = v; else delete n.entrada_status; return n; });
                setPaginaAtual(1);
              }}
              className="border rounded px-2 py-1 text-xs bg-white dark:bg-zinc-800 dark:border-zinc-600"
            >
              <option value="">Todas</option>
              <option value="recebida">Recebida</option>
              <option value="em_recebimento">Saldo Parcial</option>
              <option value="nao_recebida">Pendente</option>
              <option value="cancelada">NFe Cancelada</option>
              <option value="avulso">Avulso (NF fora do sistema)</option>
            </select>
          </div>
          {/* Legenda de cores (fonte da linha) */}
          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <span className="flex items-center gap-1" title="Conferência finalizada na tela de Recebimento (entradas antigas do Delphi contam como recebidas)"><span className="w-3 h-3 rounded-sm bg-green-600 inline-block" /> Recebida</span>
            <span className="flex items-center gap-1" title="Conferência em andamento, ou só parte das notas do título recebida — clique no Nº NF para ver cada nota"><span className="w-3 h-3 rounded-sm bg-blue-600 inline-block" /> Saldo Parcial</span>
            <span className="flex items-center gap-1" title="A mercadoria ainda não chegou"><span className="w-3 h-3 rounded-sm bg-yellow-500 inline-block" /> Pendente</span>
            <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-sm bg-red-600 inline-block" /> NFe Cancelada</span>
            <span className="flex items-center gap-1" title="NF digitada no título que não está na tabela de entradas"><span className="w-3 h-3 rounded-sm bg-purple-600 inline-block" /> Avulso (NF fora do sistema)</span>
            <span className="flex items-center gap-1" title="Título sem NF e fora do Compras (ex.: impostos, despesas)"><span className="w-3 h-3 rounded-sm bg-gray-900 dark:bg-gray-100 inline-block" /> Sem NF</span>
          </div>
        </div>

        {/* Container da tabela com altura calculada */}
        <div className="flex-1 min-h-20 flex flex-col">
          <DataTableContasPagar
            screenKey="contas-a-pagar"
            userName={user?.usuario}
            filtroLocal
            onFiltrosLocaisChange={setFiltrosColunaRelatorio}
            onLimparFiltros={handleLimparFiltros}
            initialFilters={{ status: { tipo: 'igual', valor: 'pendente_parcial' } }}
            statusFilterOptions={[
              { value: 'pendente_parcial', label: 'Pendente/Parcial' },
              { value: 'pendente', label: 'Pendente' },
              { value: 'pago_parcial', label: 'Pago Parcial' },
              { value: 'pago', label: 'Pago' },
              { value: 'cancelado', label: 'Cancelado' },
            ]}
            headers={headers}
            rows={prepararDadosTabela()}
            meta={meta}
            onPageChange={setPaginaAtual}
            onPerPageChange={(perPage) => {
              setLimite(perPage);
              setPaginaAtual(1);
            }}
            onSearch={handleSearch}
            onSearchKeyDown={handleSearchKeyDown}
            searchInputPlaceholder="Buscar (ID, credor, NF, duplicata...)"
            loading={carregandoConsolidado}
            noDataMessage="Nenhuma conta a pagar encontrada"
            onFiltroChange={handleFiltroAvancado}
            colunasFiltro={colunasDisponiveis}
            onExportarExcel={handleExportarDireto}
          />
        </div>
      </main>

      {/* Modal Pagamento em Lote */}
      <Modal
        isOpen={modalPagamentoLoteAberto}
        onClose={() => {
          setModalPagamentoLoteAberto(false);
          setBancoLote('');
          setDataPagamentoLote('');
          setObsPagamentoLote('');
        }}
        title="Pagamento em Lote"
      >
        <div className="space-y-4">
          {/* Resumo dos Títulos Selecionados */}
          <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
            <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-100 mb-3">
              📋 Resumo dos Títulos Selecionados
            </h3>
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-blue-700 dark:text-blue-300">Quantidade de títulos:</span>
                <span className="font-semibold text-blue-900 dark:text-blue-100">{titulosSelecionados.size}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-blue-700 dark:text-blue-300">Valor total:</span>
                <span className="font-bold text-lg text-blue-900 dark:text-blue-100">
                  {formatarMoeda(calcularTotalSelecionado())}
                </span>
              </div>
            </div>
          </div>

          {/* Lista de Títulos */}
          <div className="max-h-60 overflow-y-auto border border-gray-200 dark:border-gray-700 rounded-lg">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 dark:bg-gray-800 sticky top-0">
                <tr>
                  <th className="px-3 py-2 text-left text-xs font-medium text-gray-700 dark:text-gray-300">ID</th>
                  <th className="px-3 py-2 text-left text-xs font-medium text-gray-700 dark:text-gray-300">Credor</th>
                  <th className="px-3 py-2 text-left text-xs font-medium text-gray-700 dark:text-gray-300">Vencimento</th>
                  <th className="px-3 py-2 text-right text-xs font-medium text-gray-700 dark:text-gray-300">Valor Total</th>
                  <th className="px-3 py-2 text-right text-xs font-medium text-gray-700 dark:text-gray-300">Já Pago</th>
                  <th className="px-3 py-2 text-right text-xs font-medium text-green-700 dark:text-green-400">A Pagar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                {getTitulosSelecionadosDetalhes().map((titulo) => {
                  const valorPago = Number(titulo.valor_pago || 0);
                  const valorTotal = Number(titulo.valor_pgto);
                  const saldoRestante = valorTotal - valorPago;
                  
                  return (
                    <tr key={titulo.id} className="hover:bg-gray-50 dark:hover:bg-gray-800">
                      <td className="px-3 py-2 font-mono text-xs">{titulo.id}</td> 
                      <td className="px-3 py-2 text-xs truncate max-w-[150px]">{titulo.nome_credor}</td>
                      <td className="px-3 py-2 text-xs">{formatarData(titulo.dt_venc)}</td>
                      <td className="px-3 py-2 text-xs text-right">{formatarMoeda(valorTotal)}</td>
                      <td className="px-3 py-2 text-xs text-right text-orange-600 dark:text-orange-400">
                        {valorPago > 0 ? formatarMoeda(valorPago) : '-'}
                      </td>
                      <td className="px-3 py-2 text-xs text-right font-bold text-green-700 dark:text-green-400">
                        {formatarMoeda(saldoRestante)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Formulário de Pagamento */}
          <div className="space-y-4 pt-4 border-t border-gray-200 dark:border-gray-700">
            <div className="grid grid-cols-2 gap-4">
              <div className="min-w-0">
                <Label htmlFor="data-pagamento-lote">Data do Pagamento *</Label>
                <Input
                  id="data-pagamento-lote"
                  type="date"
                  value={dataPagamentoLote}
                  onChange={(e) => setDataPagamentoLote(e.target.value)}
                  className="mt-1 w-full"
                  required
                />
              </div>

              <div className="min-w-0">
                <Label htmlFor="banco-lote">Conta *</Label>
                <SelectPadrao searchable
                  value={bancoLote}
                  onValueChange={setBancoLote}
                  placeholder="Selecione a conta"
                  options={contasDbconta}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="min-w-0">
                <Label htmlFor="forma-lote">Forma de Pagamento *</Label>
                <Select value={formaPgtoLote} onValueChange={setFormaPgtoLote}>
                  <SelectTrigger id="forma-lote" className="mt-1">
                    <SelectValue placeholder="Selecione..." />
                  </SelectTrigger>
                  <SelectContent>
                    {formasPgtoOpcoes.map((f) => (
                      <SelectItem key={f.letra} value={f.letra}>
                        {f.letra} - {f.descricao}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {formaPgtoLote === 'C' && (
                <div className="min-w-0">
                  <Label htmlFor="cheque-lote">Nº Cheque *</Label>
                  <Input
                    id="cheque-lote"
                    value={nroChequeLote}
                    onChange={(e) => setNroChequeLote(e.target.value)}
                    className="mt-1"
                  />
                </div>
              )}
            </div>

            <div>
              <Label htmlFor="obs-lote">Observações</Label>
              <Textarea
                id="obs-lote"
                name="obs-lote"
                value={obsPagamentoLote}
                onChange={(e) => setObsPagamentoLote(e.target.value)}
                placeholder="Opcional — em branco, mantém a observação de cada título"
                className="mt-1"
                rows={3}
              />
            </div>
          </div>

          {/* Botões de Ação */}
          <div className="flex justify-end gap-3 pt-4 border-t border-gray-200 dark:border-gray-700">
            <DefaultButton
              variant="secondary"
              size="default"
              onClick={() => {
                setModalPagamentoLoteAberto(false);
                limparSelecao();
              }}
              text="Cancelar"
            />
            <DefaultButton
              variant="primary"
              size="default"
              onClick={handlePagamentoLote}
              text={`Confirmar Pagamento (${titulosSelecionados.size})`}
              disabled={!bancoLote || !dataPagamentoLote || !formaPgtoLote || (formaPgtoLote === 'C' && !nroChequeLote.trim())}
            />
          </div>
        </div>
      </Modal>

      {/* Modal Resultado do Pagamento em Lote */}
      <Modal
        isOpen={modalResultadoPagamentoAberto}
        onClose={() => {
          setModalResultadoPagamentoAberto(false);
          setResultadoPagamento({ pagos: [], erros: [] });
        }}
        title="Resultado do Pagamento em Lote"
      >
        <div className="space-y-6">
          {/* Títulos Pagos com Sucesso */}
          {resultadoPagamento.pagos.length > 0 && (
            <div className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-lg p-4">
              <h3 className="text-lg font-semibold text-green-800 dark:text-green-300 mb-3 flex items-center">
                <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                Pagos com Sucesso ({resultadoPagamento.pagos.length})
              </h3>
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {resultadoPagamento.pagos.map((pago, index) => (
                  <div key={index} className="flex items-center justify-between bg-white dark:bg-gray-800 p-3 rounded border border-green-300 dark:border-green-700">
                    <div className="flex-1">
                      <p className="font-medium text-gray-900 dark:text-gray-100">
                        #{pago.id} - {pago.nome_credor}
                      </p>
                      <p className="text-sm text-gray-600 dark:text-gray-400">
                        Valor: R$ {pago.valor.toFixed(2).replace('.', ',')}
                      </p>
                    </div>
                    <svg className="w-6 h-6 text-green-600 dark:text-green-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Erros no Pagamento */}
          {resultadoPagamento.erros.length > 0 && (
            <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
              <h3 className="text-lg font-semibold text-red-800 dark:text-red-300 mb-3 flex items-center">
                <svg className="w-5 h-5 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                Erros e Falhas ({resultadoPagamento.erros.length})
              </h3>
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {resultadoPagamento.erros.map((erro, index) => (
                  <div key={index} className="bg-white dark:bg-gray-800 p-3 rounded border border-red-300 dark:border-red-700">
                    <div className="flex items-start">
                      <svg className="w-5 h-5 text-red-600 dark:text-red-400 mr-2 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                      <div className="flex-1">
                        <p className="font-medium text-gray-900 dark:text-gray-100">
                          #{erro.id} - {erro.nome_credor}
                        </p>
                        <p className="text-sm text-red-600 dark:text-red-400 mt-1">
                          {erro.erro}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Resumo */}
          <div className="border-t border-gray-200 dark:border-gray-700 pt-4">
            <div className="grid grid-cols-2 gap-4 text-center">
              <div className="bg-green-50 dark:bg-green-900/20 p-4 rounded-lg">
                <p className="text-2xl font-bold text-green-600 dark:text-green-400">
                  {resultadoPagamento.pagos.length}
                </p>
                <p className="text-sm text-gray-600 dark:text-gray-400">Pagos</p>
              </div>
              <div className="bg-red-50 dark:bg-red-900/20 p-4 rounded-lg">
                <p className="text-2xl font-bold text-red-600 dark:text-red-400">
                  {resultadoPagamento.erros.length}
                </p>
                <p className="text-sm text-gray-600 dark:text-gray-400">Falhas</p>
              </div>
            </div>
          </div>

          {/* Botão Fechar */}
          <div className="flex justify-end pt-4 border-t border-gray-200 dark:border-gray-700">
            <DefaultButton
              variant="primary"
              size="default"
              onClick={() => {
                setModalResultadoPagamentoAberto(false);
                setResultadoPagamento({ pagos: [], erros: [] });
              }}
              text="Fechar"
            />
          </div>
        </div>
      </Modal>

      {/* Modal Marcar como Pago */}
      <Modal
        isOpen={modais.modalPagoAberto}
        onClose={() => modais.setModalPagoAberto(false)}
        title="Marcar Conta como Paga"
      >
        <div className="form-compact space-y-3">
          <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-2">
            <p className="text-xs text-blue-800 dark:text-blue-200 font-medium">
              Pagamento para: <strong>{modais.contaSelecionada?.nome_credor}</strong>
              {modais.contaSelecionada?.parcela_atual && (
                <span className="ml-2 text-blue-600 dark:text-blue-300">
                  | Parcela {modais.contaSelecionada.parcela_atual} - Dup: {modais.contaSelecionada.nro_dup}
                </span>
              )}
            </p>
            <div className="flex gap-4 mt-1 text-[11px]">
              <span className="text-blue-600 dark:text-blue-300">
                <strong>Original:</strong> {formatarMoeda(modais.contaSelecionada?.valor_pgto || 0)}
              </span>
              {modais.contaSelecionada && (modais.contaSelecionada.total_pago_historico || 0) > 0 && (
                <span className="text-green-600 dark:text-green-300">
                  <strong>Já Pago:</strong> {formatarMoeda(modais.contaSelecionada.total_pago_historico || 0)}
                </span>
              )}
              <span className="text-purple-600 dark:text-purple-300 font-bold">
                <strong>Restante:</strong> {formatarMoeda((modais.contaSelecionada?.valor_pgto || 0) - (modais.contaSelecionada?.total_pago_historico || 0))}
              </span>
            </div>
          </div>

          {/* Linha 1: Data + Valor + Juros + Forma */}
          <div className="grid grid-cols-4 gap-3">
            <div>
              <Label htmlFor="dt_pgto">Data do Pagamento *</Label>
              <Input
                id="dt_pgto"
                type="date"
                value={dataPagamento}
                onChange={(e) => setDataPagamento(e.target.value)}
                required
              />
            </div>

            <div>
              <Label htmlFor="valor_pago">Valor a Pagar *</Label>
              <div className="relative">
                <span className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground text-xs font-semibold">
                  R$
                </span>
                <Input
                  id="valor_pago"
                  type="text"
                  value={valorPago}
                  onChange={(e) => {
                    const mascarado = mascaraInputBRL(e.target.value);
                    setValorPago(mascarado);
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
              <Label htmlFor="forma_pgto">Forma de Pagamento *</Label>
              <Select value={formaPgto} onValueChange={setFormaPgto}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione..." />
                </SelectTrigger>
                <SelectContent>
                  {formasPgtoOpcoes.map((f) => (
                    <SelectItem key={f.letra} value={f.letra}>
                      {f.letra} - {f.descricao}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Linha 2: Conta + Cheque (condicional) + Obs */}
          <div className="grid grid-cols-4 gap-3">
            <div>
              <Label htmlFor="conta_pgto">Conta *</Label>
              <SelectPadrao searchable
                value={contaSelecionadaPgto}
                onValueChange={setContaSelecionadaPgto}
                placeholder="Selecione a conta..."
                options={contasDbconta}
              />
            </div>

            {formaPgto === 'C' && (
              <div>
                <Label htmlFor="nro_cheque">Nº Cheque</Label>
                <Input
                  id="nro_cheque"
                  type="text"
                  value={nroCheque}
                  onChange={(e) => setNroCheque(e.target.value)}
                  placeholder="Ex: 000123"
                  maxLength={15}
                />
              </div>
            )}

            <div className={formaPgto === 'C' ? 'col-span-2' : 'col-span-3'}>
              <Label htmlFor="obs_pgto">Observações</Label>
              <Input
                id="obs_pgto"
                type="text"
                value={obsPagamento}
                onChange={(e) => setObsPagamento(e.target.value)}
                placeholder="Observações sobre o pagamento"
              />
            </div>
          </div>

          <div className="flex gap-2 justify-end pt-3 border-t">
            <AuxButton
              variant="cancel"
              onClick={() => modais.setModalPagoAberto(false)}
              text="Cancelar"
            />
            <DefaultButton
              variant="confirm"
              onClick={handleMarcarPago}
              text="Confirmar Pagamento"
            />
          </div>
        </div>
      </Modal>

      {/* Modal Confirmação de Valor */}
      <Modal
        isOpen={modais.modalConfirmacaoValor}
        onClose={() => {
          modais.setModalConfirmacaoValor(false);
          setDadosValidacaoValor(null);
        }}
        title="⚠️ Pagamento Parcial"
      >
        <div className="space-y-6">
          {/* Alerta Principal */}
          <div className="bg-gradient-to-r from-amber-50 to-yellow-50 dark:from-amber-900/20 dark:to-yellow-900/20 border-l-4 border-amber-400 rounded-r-lg p-4 shadow-sm">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-amber-600 mt-0.5 flex-shrink-0" />
              <div>
                <h3 className="text-sm font-semibold text-amber-800 dark:text-amber-200 mb-1">
                  Pagamento Parcial Detectado
                </h3>
                <p className="text-sm text-amber-700 dark:text-amber-300">
                  Este pagamento não quitará totalmente a conta. {dadosValidacaoValor && dadosValidacaoValor.valorFaltara > 0
                    ? `Após o pagamento, ainda faltarão ${formatarMoeda(dadosValidacaoValor.valorFaltara)}.`
                    : 'A conta será totalmente quitada.'
                  }
                </p>
              </div>
            </div>
          </div>

          {dadosValidacaoValor && (
            <div className="space-y-4">
              {/* Resumo da Conta */}
              <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-4 border">
                <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3 flex items-center gap-2">
                  <FileText className="w-4 h-4" />
                  Resumo da Conta
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {/* Valor Original */}
                  {modais.contaSelecionada && (
                    <div className="bg-white dark:bg-gray-700 rounded-lg p-3 border border-gray-200 dark:border-gray-600">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-gray-500 dark:text-gray-400">Valor Original</span>
                        <FileText className="w-4 h-4 text-blue-500" />
                      </div>
                      <div className="text-lg font-bold text-gray-900 dark:text-white mt-1">
                        {formatarMoeda(modais.contaSelecionada.valor_pgto)}
                      </div>
                    </div>
                  )}

                  {/* Total Já Pago */}
                  {modais.contaSelecionada && (modais.contaSelecionada.total_pago_historico || 0) > 0 && (
                    <div className="bg-white dark:bg-gray-700 rounded-lg p-3 border border-gray-200 dark:border-gray-600">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-gray-500 dark:text-gray-400">Já Pago</span>
                        <CheckCircle className="w-4 h-4 text-green-500" />
                      </div>
                      <div className="text-lg font-bold text-green-600 dark:text-green-400 mt-1">
                        {formatarMoeda(modais.contaSelecionada.total_pago_historico || 0)}
                      </div>
                    </div>
                  )}

                  {/* Saldo Restante */}
                  <div className="bg-white dark:bg-gray-700 rounded-lg p-3 border border-gray-200 dark:border-gray-600">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-gray-500 dark:text-gray-400">Saldo Restante</span>
                      <DollarSign className="w-4 h-4 text-purple-500" />
                    </div>
                    <div className="text-lg font-bold text-purple-600 dark:text-purple-400 mt-1">
                      {formatarMoeda(dadosValidacaoValor.valorEsperado)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Comparação de Valores */}
              <div className="bg-white dark:bg-gray-800 rounded-lg p-4 border border-gray-200 dark:border-gray-700">
                <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3 flex items-center gap-2">
                  <CalculatorIcon className="w-4 h-4" />
                  Resultado Após Este Pagamento
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Valor que será pago */}
                  <div className="bg-blue-50 dark:bg-blue-900/20 rounded-lg p-4 border-2 border-blue-200 dark:border-blue-800">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-medium text-blue-700 dark:text-blue-300">Valor a Pagar Agora</span>
                      <Edit3 className="w-5 h-5 text-blue-600" />
                    </div>
                    <div className="text-2xl font-bold text-blue-900 dark:text-blue-100">
                      {formatarMoeda(dadosValidacaoValor.valorDigitado)}
                    </div>
                    <div className="text-xs text-blue-600 dark:text-blue-400 mt-1">
                      Valor digitado pelo usuário
                    </div>
                  </div>

                  {/* Valor que ainda faltará */}
                  <div className={`${dadosValidacaoValor.valorFaltara > 0 ? 'bg-orange-50 dark:bg-orange-900/20 border-orange-200 dark:border-orange-800' : 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800'}`}>
                    <div className="rounded-lg p-4 border-2">
                      <div className="flex items-center justify-between mb-2">
                        <span className={`text-sm font-medium ${dadosValidacaoValor.valorFaltara > 0 ? 'text-orange-700 dark:text-orange-300' : 'text-green-700 dark:text-green-300'}`}>
                          {dadosValidacaoValor.valorFaltara > 0 ? 'Ainda Faltará' : 'Conta Quitada'}
                        </span>
                        {dadosValidacaoValor.valorFaltara > 0 ? (
                          <AlertTriangle className="w-5 h-5 text-orange-600" />
                        ) : (
                          <CheckCircle className="w-5 h-5 text-green-600" />
                        )}
                      </div>
                      <div className={`text-2xl font-bold ${dadosValidacaoValor.valorFaltara > 0 ? 'text-orange-900 dark:text-orange-100' : 'text-green-900 dark:text-green-100'}`}>
                        {formatarMoeda(dadosValidacaoValor.valorFaltara)}
                      </div>
                      <div className={`text-xs mt-1 ${dadosValidacaoValor.valorFaltara > 0 ? 'text-orange-600 dark:text-orange-400' : 'text-green-600 dark:text-green-400'}`}>
                        {dadosValidacaoValor.valorFaltara > 0
                          ? `Após este pagamento`
                          : `Conta será totalmente paga`
                        }
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Ações */}
              <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-4 border">
                <p className="text-sm text-gray-600 dark:text-gray-400 text-center mb-4">
                  <strong>Importante:</strong> Após este pagamento de {formatarMoeda(dadosValidacaoValor.valorDigitado)}, {dadosValidacaoValor.valorFaltara > 0
                    ? `ainda faltarão ${formatarMoeda(dadosValidacaoValor.valorFaltara)} para quitar a conta.`
                    : 'a conta será totalmente quitada.'
                  }
                  <br />
                  Deseja continuar mesmo assim?
                </p>

                <div className="flex gap-3 justify-end">
                  <AuxButton
                    variant="cancel"
                    onClick={() => {
                      modais.setModalConfirmacaoValor(false);
                      setDadosValidacaoValor(null);
                    }}
                    text="Cancelar e Corrigir"
                  />
                  <DefaultButton
                    variant="confirm"
                    onClick={async () => {
                      modais.setModalConfirmacaoValor(false);
                      setDadosValidacaoValor(null);
                      await processarPagamento();
                    }}
                    text="Continuar Mesmo Assim"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* Modal Editar */}
      <Modal
        isOpen={modais.modalEditarAberto}
        onClose={() => modais.setModalEditarAberto(false)}
        title="Editar Conta a Pagar"
      >
        <div className="form-compact space-y-3">
          <p className="text-xs text-gray-600 dark:text-gray-400">
            Editando conta de <strong>{modais.contaSelecionada?.nome_credor}</strong>
          </p>

          {/* Mesmos campos do cadastro (Nova Conta a Pagar). Cada parcela é um título: aqui se
              edita este título; o parcelamento não muda pela edição. */}
          {(() => {
            const c = modais.contaSelecionada;
            const inter = dadosEdicao.eh_internacional;
            const valorReaisCalc = Math.round(dadosEdicao.valor_moeda * dadosEdicao.taxa_conversao * 100) / 100;
            return (
              <>
                {/* Informações básicas */}
                <div className="grid grid-cols-4 gap-3">
                  <div>
                    <Label>Tipo de Conta</Label>
                    <Input value={dadosEdicao.tipo === 'T' ? 'TRANSPORTADORA' : 'FORNECEDOR'} disabled className="opacity-70" />
                  </div>
                  {dadosEdicao.tipo === 'T' ? (
                    <div>
                      <Label>Transportadora *</Label>
                      <Autocomplete
                        placeholder="Buscar transportadora..."
                        apiUrl="/api/contas-pagar/transportadoras"
                        value={dadosEdicao.cod_transp}
                        initialLabel={c?.nome_exibicao || (dadosEdicao.cod_transp ? `Cód: ${dadosEdicao.cod_transp}` : undefined)}
                        onChange={(value) => setDadosEdicao(prev => ({ ...prev, cod_transp: value }))}
                        mapResponse={(data) => data.transportadoras || []}
                      />
                    </div>
                  ) : (
                    <div>
                      <Label>Fornecedor/Credor *</Label>
                      <Autocomplete
                        placeholder="Buscar fornecedor..."
                        apiUrl="/api/contas-pagar/fornecedores"
                        value={dadosEdicao.cod_credor}
                        initialLabel={c?.nome_exibicao || c?.nome_credor || (c?.cod_credor ? `Cód: ${c.cod_credor}` : undefined)}
                        onChange={(value, selectedItem: any) => setDadosEdicao(prev => ({
                          ...prev,
                          cod_credor: value,
                          // fornecedor do exterior (codpais ≠ 1058) liga os campos de moeda, como no cadastro
                          eh_internacional: selectedItem ? !!selectedItem.eh_internacional || prev.eh_internacional : prev.eh_internacional,
                        }))}
                        mapResponse={(data) => data.fornecedores || []}
                      />
                    </div>
                  )}
                  <div>
                    <Label>Conta Financeira</Label>
                    <Autocomplete
                      placeholder="Buscar conta financeira..."
                      apiUrl="/api/contas-pagar/contas"
                      value={dadosEdicao.pag_cof_id}
                      initialLabel={
                        c?.pag_cof_id && c?.descricao_conta_financeira
                          ? `${c.pag_cof_id} - ${c.descricao_conta_financeira}`
                          : undefined
                      }
                      onChange={(value, selectedItem: any) => setDadosEdicao(prev => ({
                        ...prev,
                        pag_cof_id: value,
                        eh_internacional: selectedItem ? !!selectedItem.eh_internacional : prev.eh_internacional,
                      }))}
                      mapResponse={(data) => data.contas || []}
                    />
                  </div>
                  <div>
                    <Label>Código da Conta</Label>
                    <Autocomplete
                      placeholder="Buscar conta..."
                      apiUrl="/api/contas-pagar/contas-dbconta"
                      value={dadosEdicao.cod_conta}
                      initialLabel={
                        c?.cod_conta
                          ? `${c.cod_conta}${c.descricao_conta ? ` - ${c.descricao_conta}` : ''}`
                          : undefined
                      }
                      onChange={(value) => setDadosEdicao(prev => ({ ...prev, cod_conta: value }))}
                      mapResponse={(data) => data.contas || []}
                    />
                  </div>
                </div>

                {/* Valores, datas e documentos */}
                <div className="grid grid-cols-4 gap-3">
                  <div>
                    <Label>Comprador</Label>
                    <Autocomplete
                      placeholder="Buscar..."
                      apiUrl="/api/contas-pagar/compradores"
                      value={dadosEdicao.cod_comprador}
                      initialLabel={
                        c?.codcomprador
                          ? `${c.codcomprador}${(c as any).nome_comprador ? ` - ${(c as any).nome_comprador}` : ''}`
                          : undefined
                      }
                      onChange={(value) => setDadosEdicao(prev => ({ ...prev, cod_comprador: value }))}
                      mapResponse={(data) => data.compradores || []}
                    />
                  </div>
                  <div>
                    <Label htmlFor="dt_emissao_edit">Data de Emissão</Label>
                    <Input
                      id="dt_emissao_edit"
                      type="date"
                      value={String(dadosEdicao.dt_emissao || '').slice(0, 10)}
                      onChange={(e) => setDadosEdicao(prev => ({ ...prev, dt_emissao: e.target.value }))}
                    />
                  </div>
                  <div>
                    <Label htmlFor="dt_venc_edit">Data de Vencimento *</Label>
                    <Input
                      id="dt_venc_edit"
                      type="date"
                      value={String(dadosEdicao.dt_venc || '').slice(0, 10)}
                      onChange={(e) => setDadosEdicao(prev => ({ ...prev, dt_venc: e.target.value }))}
                      required
                    />
                  </div>
                  <div>
                    <Label htmlFor="valor_pgto_edit">Valor {inter ? '(Calculado)' : '*'}</Label>
                    <div className="relative">
                      <span className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground text-xs font-semibold">
                        R$
                      </span>
                      <Input
                        id="valor_pgto_edit"
                        type="text"
                        value={inter
                          ? (valorReaisCalc > 0 ? valorReaisCalc.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '')
                          : dadosEdicao.valor_pgto}
                        onChange={(e) => {
                          const mascarado = mascaraInputBRL(e.target.value);
                          setDadosEdicao(prev => ({ ...prev, valor_pgto: mascarado }));
                        }}
                        disabled={inter}
                        className={`pl-8 ${inter ? 'bg-gray-100 dark:bg-gray-800' : ''}`}
                        placeholder={inter ? 'Calculado automaticamente' : '0,00'}
                        required
                      />
                    </div>
                  </div>
                </div>

                {/* Documentos fiscais (internacional: invoice e contrato, como no cadastro) */}
                <div className="grid grid-cols-4 gap-3">
                  <div>
                    <Label htmlFor="nro_nf_edit">Nº NF</Label>
                    <Input
                      id="nro_nf_edit"
                      value={dadosEdicao.nro_nf}
                      onChange={(e) => setDadosEdicao(prev => ({ ...prev, nro_nf: e.target.value }))}
                      placeholder="Ex: 12345"
                    />
                  </div>
                  <div>
                    <Label htmlFor="nro_dup_edit">Nº Duplicata</Label>
                    <Input
                      id="nro_dup_edit"
                      value={dadosEdicao.nro_dup}
                      maxLength={20}
                      onChange={(e) => setDadosEdicao(prev => ({ ...prev, nro_dup: e.target.value }))}
                      placeholder="Ex: bc223/01"
                    />
                  </div>
                  {inter && (
                    <>
                      <div>
                        <Label htmlFor="nro_invoice_edit">Número da Invoice</Label>
                        <Input
                          id="nro_invoice_edit"
                          value={dadosEdicao.nro_invoice}
                          maxLength={30}
                          onChange={(e) => setDadosEdicao(prev => ({ ...prev, nro_invoice: e.target.value }))}
                          placeholder="Ex: INV-2025-001"
                        />
                      </div>
                      <div>
                        <Label htmlFor="nro_contrato_edit">Número do Contrato</Label>
                        <Input
                          id="nro_contrato_edit"
                          value={dadosEdicao.nro_contrato}
                          maxLength={30}
                          onChange={(e) => setDadosEdicao(prev => ({ ...prev, nro_contrato: e.target.value }))}
                          placeholder="Ex: CONT-2025-001"
                        />
                      </div>
                    </>
                  )}
                </div>

                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={inter}
                    onChange={(e) => setDadosEdicao(prev => ({ ...prev, eh_internacional: e.target.checked }))}
                  />
                  Conta internacional (moeda estrangeira)
                </label>

                {/* Conversão de moeda estrangeira — igual ao cadastro */}
                {inter && (
                  <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-3 bg-gray-50 dark:bg-gray-900/50">
                    <h4 className="text-xs font-semibold mb-2 text-gray-600 dark:text-gray-300 uppercase tracking-wide">
                      Conversão de Moeda Estrangeira
                    </h4>
                    <div className="grid grid-cols-4 gap-3">
                      <div>
                        <Label>Moeda *</Label>
                        <Select
                          value={dadosEdicao.moeda}
                          onValueChange={(value) => setDadosEdicao(prev => ({ ...prev, moeda: value }))}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Selecione a moeda" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="EUR">EUR - Euro (€)</SelectItem>
                            <SelectItem value="USD">USD - Dólar Americano ($)</SelectItem>
                            <SelectItem value="GBP">GBP - Libra Esterlina (£)</SelectItem>
                            <SelectItem value="JPY">JPY - Iene Japonês (¥)</SelectItem>
                            <SelectItem value="CNY">CNY - Yuan Chinês (¥)</SelectItem>
                            <SelectItem value="CHF">CHF - Franco Suíço (CHF)</SelectItem>
                            <SelectItem value="CAD">CAD - Dólar Canadense (C$)</SelectItem>
                            <SelectItem value="AUD">AUD - Dólar Australiano (A$)</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label>Taxa de Conversão (Convenção) *</Label>
                        <div className="relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground font-semibold">
                            {dadosEdicao.moeda ? obterIconeMoeda(dadosEdicao.moeda) : '💱'}
                          </span>
                          <Input
                            type="text"
                            inputMode="decimal"
                            value={taxaEdicaoInput}
                            onChange={(e) => {
                              const texto = textoTaxa6(e.target.value);
                              setTaxaEdicaoInput(texto);
                              const taxa = numeroTaxa6(texto);
                              setDadosEdicao(prev => ({ ...prev, taxa_conversao: taxa }));
                            }}
                            onBlur={() => {
                              const taxa = numeroTaxa6(taxaEdicaoInput);
                              setTaxaEdicaoInput(taxa > 0 ? formatarTaxa6(taxa) : '');
                            }}
                            placeholder="0,000000"
                            className="pl-10"
                          />
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">
                          {dadosEdicao.taxa_conversao > 0
                            ? `1 ${dadosEdicao.moeda || 'Moeda'} = R$ ${formatarTaxa6(dadosEdicao.taxa_conversao)}`
                            : 'Até 6 casas decimais (ex: 5,4321 vira 5,432100)'}
                        </p>
                      </div>
                      <div>
                        <Label>Valor na Moeda Estrangeira *</Label>
                        <div className="relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground font-semibold">
                            {dadosEdicao.moeda ? obterIconeMoeda(dadosEdicao.moeda) : '💵'}
                          </span>
                          <Input
                            type="text"
                            value={valorMoedaEdicaoInput}
                            onChange={(e) => {
                              const mascarado = mascaraInputBRL(e.target.value);
                              setValorMoedaEdicaoInput(mascarado);
                              setDadosEdicao(prev => ({ ...prev, valor_moeda: desmascarar(mascarado) }));
                            }}
                            placeholder="0,00"
                            className="pl-10"
                          />
                        </div>
                      </div>
                      <div>
                        <Label>Valor em Reais (Calculado)</Label>
                        <div className="relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground font-semibold">R$</span>
                          <Input
                            type="text"
                            value={valorReaisCalc > 0 ? valorReaisCalc.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}
                            placeholder="Calculado automaticamente"
                            disabled
                            className="pl-10 bg-gray-100 dark:bg-gray-800"
                          />
                        </div>
                      </div>
                    </div>
                    {dadosEdicao.moeda && dadosEdicao.taxa_conversao > 0 && dadosEdicao.valor_moeda > 0 && (
                      <p className="mt-2 text-xs text-blue-800 dark:text-blue-200">
                        💱 {obterIconeMoeda(dadosEdicao.moeda)} {dadosEdicao.valor_moeda.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} × {formatarTaxa6(dadosEdicao.taxa_conversao)} = R$ {valorReaisCalc.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </p>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">
                    {c?.parcela_atual
                      ? `Parcela ${c.parcela_atual} — cada parcela é um título próprio; a edição altera só este título.`
                      : 'Título único — para dividir em parcelas use Ajustar parcelamento.'}
                  </p>
                  {pode('ajustar-parcelamento') && <button type="button" onClick={() => setAjusteParcelamentoAberto(true)}
                    className="rounded-md border border-blue-300 px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 dark:border-blue-700 dark:text-blue-300 dark:hover:bg-blue-950/40">
                    Ajustar parcelamento
                  </button>}
                </div>

                {/* Observações */}
                <div>
                  <Label htmlFor="obs_edit">Observações</Label>
                  <Textarea
                    id="obs_edit"
                    name="obs_edit"
                    value={dadosEdicao.obs}
                    onChange={(e) => setDadosEdicao(prev => ({ ...prev, obs: e.target.value }))}
                    rows={2}
                    placeholder="Observações sobre a conta"
                  />
                </div>
              </>
            );
          })()}

          <div className="flex gap-2 justify-end pt-3 border-t">
            <AuxButton
              variant="secondary"
              onClick={() => modais.setModalEditarAberto(false)}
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

      <ModalAjustarParcelamento
        aberto={ajusteParcelamentoAberto}
        codPgto={modais.contaSelecionada?.cod_pgto || modais.contaSelecionada?.id || null}
        usuario={user?.usuario}
        onFechar={() => setAjusteParcelamentoAberto(false)}
        onAjustado={() => {
          setAjusteParcelamentoAberto(false);
          modais.setModalEditarAberto(false);
          consultarContasPagar(paginaConsulta, limiteConsulta, filtros);
        }}
      />


      {/* Modal Cancelar */}
      <Modal
        isOpen={modais.modalCancelarAberto}
        onClose={() => modais.setModalCancelarAberto(false)}
        title="Cancelar Conta a Pagar"
      >
        <div className="space-y-4">
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Tem certeza que deseja cancelar a conta de <strong>{modais.contaSelecionada?.nome_credor}</strong>?
            Esta ação não pode ser desfeita.
          </p>

          <div>
            <Label htmlFor="motivo">Motivo do Cancelamento</Label>
            <Textarea
              id="motivo"
              name="motivo"
              placeholder="Opcional: informe o motivo do cancelamento"
              value={motivoCancelamento}
              onChange={(e) => setMotivoCancelamento(e.target.value)}
              className="mt-1"
              rows={3}
            />
          </div>

          <div className="flex gap-2 justify-end pt-4">
            <AuxButton
              variant="secondary"
              onClick={() => modais.setModalCancelarAberto(false)}
              text="Voltar"
            />
            <DefaultButton
              variant="destructive"
              onClick={handleCancelar}
              text="Confirmar Cancelamento"
            />
          </div>
        </div>
      </Modal>

      {/* Modal Cancelar Pagamento Individual — abre POR CIMA do Histórico (z-50),
          por isso precisa de z maior, senão fica atrás. */}
      <Modal
        isOpen={modais.modalCancelarPagamentoAberto}
        onClose={() => {
          modais.setModalCancelarPagamentoAberto(false);
          setPagamentoParaCancelar(null);
        }}
        title="Cancelar Pagamento"
        zClass="z-[60]"
      >
        <div className="space-y-4">
          <div className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-lg p-4">
            <p className="text-sm text-yellow-800 dark:text-yellow-200">
              ⚠️ <strong>Atenção:</strong> Você está prestes a cancelar um pagamento específico do histórico.
            </p>
          </div>

          {pagamentoParaCancelar && (
            <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-4 space-y-2">
              <h4 className="font-semibold text-gray-900 dark:text-white mb-3">Detalhes do Pagamento:</h4>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <span className="text-gray-600 dark:text-gray-400">Data:</span>
                  <p className="font-semibold">{formatarData(pagamentoParaCancelar.dt_pgto)}</p>
                </div>
                <div>
                  <span className="text-gray-600 dark:text-gray-400">Valor:</span>
                  <p className="font-semibold text-green-600 dark:text-green-400">
                    {formatarMoeda(pagamentoParaCancelar.valor_pgto)}
                  </p>
                </div>
              </div>
            </div>
          )}

          <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
            <p className="text-sm text-blue-800 dark:text-blue-200">
              💡 <strong>O que acontecerá:</strong>
            </p>
            <ul className="text-sm text-blue-700 dark:text-blue-300 mt-2 ml-4 list-disc space-y-1">
              <li>O pagamento será marcado como cancelado no histórico</li>
              <li>O valor será descontado do total pago</li>
              <li>O saldo restante do título será recalculado</li>
              <li>Você poderá gerar um novo pagamento com o valor correto</li>
            </ul>
          </div>

          <p className="text-sm text-gray-700 dark:text-gray-300">
            Tem certeza que deseja cancelar este pagamento? Esta ação não pode ser desfeita.
          </p>

          <div className="flex gap-2 justify-end pt-4">
            <AuxButton
              variant="secondary"
              onClick={() => {
                modais.setModalCancelarPagamentoAberto(false);
                setPagamentoParaCancelar(null);
              }}
              text="Voltar"
            />
            <DefaultButton
              variant="destructive"
              onClick={handleCancelarPagamento}
              text="Confirmar Cancelamento"
            />
          </div>
        </div>
      </Modal>

      {/* Modal Detalhes */}
      <Modal
        isOpen={modais.modalDetalhesAberto}
        onClose={() => modais.setModalDetalhesAberto(false)}
        title={`Detalhes da Conta #${modais.contaSelecionada?.id}`}
      >
        {modais.contaSelecionada && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label className="text-sm font-medium text-gray-600 dark:text-gray-400">Credor</Label>
                <p className="text-sm font-semibold mt-1">{modais.contaSelecionada.nome_credor}</p>
              </div>
              <div>
                <Label className="text-sm font-medium text-gray-600 dark:text-gray-400">Status</Label>
                <div className="mt-1">{getStatusBadge(modais.contaSelecionada.status)}</div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label className="text-sm font-medium text-gray-600 dark:text-gray-400">Data de Vencimento</Label>
                <p className="text-sm mt-1">{formatarData(modais.contaSelecionada.dt_venc)}</p>
              </div>
              <div>
                <Label className="text-sm font-medium text-gray-600 dark:text-gray-400">Data de Pagamento</Label>
                <p className="text-sm mt-1">{formatarData(modais.contaSelecionada.dt_pgto)}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label className="text-sm font-medium text-gray-600 dark:text-gray-400">Valor Original</Label>
                <p className="text-sm font-mono font-semibold mt-1">{formatarMoeda(modais.contaSelecionada.valor_pgto)}</p>
              </div>
              <div>
                <Label className="text-sm font-medium text-gray-600 dark:text-gray-400">Valor Pago</Label>
                <p className="text-sm font-mono font-semibold mt-1">{formatarMoeda(modais.contaSelecionada.valor_pago)}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label className="text-sm font-medium text-gray-600 dark:text-gray-400">Nº NF</Label>
                <p className="text-sm mt-1">{modais.contaSelecionada.nro_nf || '-'}</p>
              </div>
              <div>
                <Label className="text-sm font-medium text-gray-600 dark:text-gray-400">Conta</Label>
                <p className="text-sm mt-1">{modais.contaSelecionada.descricao_conta}</p>
              </div>
            </div>

            <div>
              <Label className="text-sm font-medium text-gray-600 dark:text-gray-400">Centro de Custo</Label>
              <p className="text-sm mt-1">{modais.contaSelecionada.descricao_ccusto || '-'}</p>
            </div>

            <div>
              <Label className="text-sm font-medium text-gray-600 dark:text-gray-400">Observações</Label>
              <p className="text-sm mt-1">{modais.contaSelecionada.obs || 'Nenhuma observação'}</p>
            </div>

            <div className="flex justify-end pt-4">
              <DefaultButton
                variant="secondary"
                onClick={() => modais.setModalDetalhesAberto(false)}
                text="Fechar"
              />
            </div>
          </div>
        )}
      </Modal>

      {/* Modal Gerar Título */}
      <Modal
        isOpen={modais.modalGerarTituloAberto}
        onClose={() => modais.setModalGerarTituloAberto(false)}
        title="Gerar Título Bancário"
      >
        <div className="space-y-4">
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Configure os dados para gerar o título da conta de <strong>{modais.contaSelecionada?.nome_credor}</strong>
          </p>

          <div>
            <Label htmlFor="titulo_vencimento">Vencimento</Label>
            <Input
              id="titulo_vencimento"
              type="date"
              value={modais.contaSelecionada?.dt_venc || ''}
              className="mt-1"
              disabled
            />
          </div>

          <div>
            <Label htmlFor="titulo_valor">Valor</Label>
            <Input
              id="titulo_valor"
              type="text"
              value={modais.contaSelecionada ? formatarMoeda(modais.contaSelecionada.valor_pgto) : ''}
              className="mt-1"
              disabled
            />
          </div>

          <div>
            <Label htmlFor="titulo_banco">Banco</Label>
            <SelectPadrao searchable
              value={bancoSelecionado}
              onValueChange={setBancoSelecionado}
              placeholder="Selecione o banco"
              options={bancosDisponiveis}
            />
          </div>

          <div>
            <Label htmlFor="titulo_descricao">Descrição</Label>
            <Textarea
              id="titulo_descricao"
              name="titulo_descricao"
              value={descricaoTitulo}
              onChange={(e) => setDescricaoTitulo(e.target.value)}
              placeholder="Descrição do título (opcional)"
              className="mt-1"
              rows={3}
            />
          </div>

          <div className="flex gap-2 justify-end pt-4">
            <AuxButton
              variant="secondary"
              onClick={() => modais.setModalGerarTituloAberto(false)}
              text="Cancelar"
            />
            <DefaultButton
              variant="primary"
              onClick={handleGerarTitulo}
              disabled={!bancoSelecionado}
              text="Gerar Título"
            />
          </div>
        </div>
      </Modal>

      {/* Modal Histórico de Pagamentos */}
      <Modal
        isOpen={modais.modalHistoricoAberto}
        onClose={() => {
          modais.setModalHistoricoAberto(false);
          setHistoricoPagamentos(null);
        }}
        title={`Histórico de Pagamentos${modais.contaSelecionada?.parcela_atual ? ` - Parcela ${modais.contaSelecionada.parcela_atual}` : ''} - ${modais.contaSelecionada?.nome_credor || ''}`}
      >
        <div className="space-y-4">
          {/* Card com informações da parcela */}
          {modais.contaSelecionada?.parcela_atual && (
            <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-3">
              <p className="text-sm text-blue-800 dark:text-blue-200 font-medium">
                📋 Parcela {modais.contaSelecionada.parcela_atual} - Nº Duplicata: {modais.contaSelecionada.nro_dup} | 💰 Valor: {formatarMoeda(modais.contaSelecionada?.valor_pgto || 0)}
              </p>
            </div>
          )}
          
          {carregandoHistorico ? (
            <div className="flex items-center justify-center py-8">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
              <span className="ml-3 text-gray-600 dark:text-gray-400">Carregando histórico...</span>
            </div>
          ) : historicoPagamentos && historicoPagamentos.historico.length > 0 ? (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-200 dark:border-gray-700">
                      <th className="text-left py-2 px-3 font-semibold text-gray-700 dark:text-gray-300">Data</th>
                      <th className="text-right py-2 px-3 font-semibold text-gray-700 dark:text-gray-300">Valor</th>
                      <th className="text-left py-2 px-3 font-semibold text-gray-700 dark:text-gray-300">Forma/Detalhes</th>
                      <th className="text-left py-2 px-3 font-semibold text-gray-700 dark:text-gray-300">Banco/Conta</th>
                      <th className="text-right py-2 px-3 font-semibold text-gray-700 dark:text-gray-300">Juros</th>
                      <th className="text-right py-2 px-3 font-semibold text-gray-700 dark:text-gray-300">Multa</th>
                      <th className="text-right py-2 px-3 font-semibold text-gray-700 dark:text-gray-300">Desconto</th>
                      <th className="text-left py-2 px-3 font-semibold text-gray-700 dark:text-gray-300">Usuário</th>
                      <th className="text-center py-2 px-3 font-semibold text-gray-700 dark:text-gray-300">Status</th>
                      <th className="text-center py-2 px-3 font-semibold text-gray-700 dark:text-gray-300">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historicoPagamentos.historico.map((pagamento, index) => {
                      // Determinar a forma de pagamento com base em tp_pgto e outros campos
                      let formaPgtoNome = '';
                      let detalhes = '';

                      // 1º: resolve pela LETRA do cadastro (cad_forma_pgto) — pagamentos novos
                      const formaCadastro = formasPgtoOpcoes.find(
                        (f) => f.letra === pagamento.tp_pgto,
                      );
                      if (pagamento.tp_pgto === 'C') {
                        detalhes = pagamento.nro_cheque ? `Nº ${pagamento.nro_cheque}` : '';
                      }

                      if (pagamento.tp_pgto === 'Z') {
                        // forma inativa (não sai na lista do Pagar): baixa com crédito de fornecedor
                        formaPgtoNome = 'Abatimento de saldo (crédito de fornecedor)';
                      } else if (formaCadastro) {
                        formaPgtoNome = formaCadastro.descricao;
                      } else if (pagamento.tp_pgto === 'C') {
                        formaPgtoNome = 'Cheque';
                      } else if (pagamento.tp_pgto === 'D') {
                        // Legado: Dinheiro/Débito
                        formaPgtoNome =
                          pagamento.nro_cheque === 'DEB.AUTOM' ? 'Débito Automático' : 'Dinheiro';
                      } else if (pagamento.tp_pgto === 'X') {
                        formaPgtoNome = 'PIX';
                      } else if (pagamento.tp_pgto === 'T') {
                        formaPgtoNome = 'Transferência';
                      } else if (pagamento.tp_pgto === 'B') {
                        formaPgtoNome = 'Boleto';
                      } else if (pagamento.tp_pgto === 'CC') {
                        formaPgtoNome = 'Cartão Crédito';
                      } else if (pagamento.tp_pgto === 'CD') {
                        formaPgtoNome = 'Cartão Débito';
                      } else {
                        // Fallback para o código legado da forma de pagamento
                        const formasPagamento: { [key: string]: string } = {
                          '01': 'Dinheiro',
                          '02': 'Cheque',
                          '03': 'Cartão Crédito',
                          '04': 'Cartão Débito',
                          '05': 'PIX',
                          '06': 'Transferência',
                          '07': 'Boleto',
                          '001': 'Pagamento',
                        };
                        formaPgtoNome = formasPagamento[pagamento.cod_fpgto] || pagamento.cod_fpgto || 'Outro';
                      }

                      const estaCancelado = pagamento.cancel === 'S';
                      
                      return (
                        <tr key={index} className={`border-b border-gray-100 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800/50 ${estaCancelado ? 'opacity-60 bg-red-50 dark:bg-red-900/10' : ''}`}>
                          <td className="py-2 px-3">{formatarData(pagamento.dt_pgto)}</td>
                          <td className="py-2 px-3 text-right font-mono font-semibold text-green-600 dark:text-green-400">
                            {formatarMoeda(pagamento.valor_pgto)}
                          </td>
                          <td className="py-2 px-3">
                            <div className="flex flex-col">
                              <span className="font-medium">{formaPgtoNome}</span>
                              {detalhes && (
                                <span className="text-xs text-gray-500 dark:text-gray-400">
                                  {detalhes}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2 px-3">
                            <span className="text-xs">{pagamento.cod_conta || '-'}</span>
                          </td>
                          <td className="py-2 px-3 text-right font-mono">
                            {pagamento.juros ? formatarMoeda(pagamento.juros) : '-'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono">
                            {pagamento.multa ? formatarMoeda(pagamento.multa) : '-'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono">
                            {pagamento.desconto ? formatarMoeda(pagamento.desconto) : '-'}
                          </td>
                          <td className="py-2 px-3">
                            <span className="text-sm">{pagamento.username || '-'}</span>
                          </td>
                          <td className="py-2 px-3 text-center">
                            {estaCancelado ? (
                              <div className="flex flex-col items-center gap-0.5">
                                <Badge variant="destructive" className="text-xs">
                                  Cancelado
                                </Badge>
                                {pagamento.cancel_username && (
                                  <span className="text-[11px] text-gray-600 dark:text-gray-300 whitespace-nowrap">
                                    por {pagamento.cancel_username}
                                    {pagamento.dt_cancel ? ` em ${new Date(pagamento.dt_cancel).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}` : ''}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <Badge variant="default" className="text-xs bg-green-600">
                                Ativo
                              </Badge>
                            )}
                          </td>
                          <td className="py-2 px-3 text-center">
                            {!estaCancelado && pode('cancelar-pagamento') && (
                              <button
                                onClick={() => {
                                  setPagamentoParaCancelar(pagamento);
                                  modais.setModalCancelarPagamentoAberto(true);
                                }}
                                className="p-1 rounded hover:bg-red-100 dark:hover:bg-red-900/20 text-red-600 dark:text-red-400 transition"
                                title="Cancelar este pagamento"
                              >
                                <XCircle className="w-4 h-4" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Resumo */}
              <div className="bg-gray-100 dark:bg-gray-800 rounded-lg p-4 mt-4">
                <div className="grid grid-cols-3 gap-4">
                  <div>
                    <Label className="text-xs text-gray-600 dark:text-gray-400">Valor Original</Label>
                    <p className="text-lg font-mono font-bold text-gray-900 dark:text-white">
                      {formatarMoeda(modais.contaSelecionada?.valor_pgto || 0)}
                    </p>
                  </div>
                  <div>
                    <Label className="text-xs text-gray-600 dark:text-gray-400">Total Pago</Label>
                    <p className="text-lg font-mono font-bold text-green-600 dark:text-green-400">
                      {formatarMoeda(historicoPagamentos.total_geral ?? historicoPagamentos.total_pago)}
                    </p>
                    {(() => {
                      const juros = historicoPagamentos.total_juros || 0;
                      const multa = historicoPagamentos.total_multa || 0;
                      const desc = historicoPagamentos.total_desconto || 0;
                      if (!juros && !multa && !desc) return null;
                      const extras: string[] = [];
                      if (juros) extras.push(`juros ${formatarMoeda(juros)}`);
                      if (multa) extras.push(`multa ${formatarMoeda(multa)}`);
                      if (desc) extras.push(`desc. −${formatarMoeda(desc)}`);
                      return (
                        <p className="text-[10px] text-gray-500 dark:text-gray-400">
                          principal {formatarMoeda(historicoPagamentos.total_pago)} + {extras.join(' + ')}
                        </p>
                      );
                    })()}
                  </div>
                  <div>
                    <Label className="text-xs text-gray-600 dark:text-gray-400">Saldo Restante</Label>
                    <p className="text-lg font-mono font-bold text-orange-600 dark:text-orange-400">
                      {formatarMoeda((modais.contaSelecionada?.valor_pgto || 0) - historicoPagamentos.total_pago)}
                    </p>
                    <p className="text-[10px] text-gray-400 dark:text-gray-500">sobre o principal</p>
                  </div>
                </div>
                <div className="mt-3 pt-3 border-t border-gray-200 dark:border-gray-700">
                  <Label className="text-xs text-gray-600 dark:text-gray-400">Quantidade de Pagamentos</Label>
                  <p className="text-sm font-semibold text-gray-900 dark:text-white">
                    {historicoPagamentos.qtd_pagamentos} {historicoPagamentos.qtd_pagamentos === 1 ? 'pagamento' : 'pagamentos'}
                  </p>
                </div>
              </div>
            </>
          ) : (
            <div className="py-8 text-center text-gray-500 dark:text-gray-400">
              <p>Nenhum pagamento registrado para esta conta.</p>
            </div>
          )}

          <div className="flex justify-end pt-4">
            <DefaultButton
              variant="secondary"
              onClick={() => {
                modais.setModalHistoricoAberto(false);
                setHistoricoPagamentos(null);
              }}
              text="Fechar"
            />
          </div>
        </div>
      </Modal>

      {/* Modal Detalhes da Parcela */}
      <Modal
        isOpen={modais.modalParcelasAberto}
        onClose={() => {
          modais.setModalParcelasAberto(false);
          setDetalhesParcela(null);
        }}
        title={`Detalhes da Parcela - ${modais.contaSelecionada?.nome_credor || ''}`}
      >
        <div className="space-y-4">
          {carregandoDetalhes ? (
            <div className="flex items-center justify-center py-8">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-purple-600"></div>
              <span className="ml-3 text-gray-600 dark:text-gray-400">Carregando detalhes...</span>
            </div>
          ) : detalhesParcela ? (
            <>
              {/* Card de Informações da Parcela */}
              <div className="bg-gradient-to-r from-purple-50 to-blue-50 dark:from-purple-900/20 dark:to-blue-900/20 rounded-lg p-4 border border-purple-200 dark:border-purple-800">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs text-gray-600 dark:text-gray-400">Código</Label>
                    <p className="text-lg font-mono font-bold text-gray-900 dark:text-white">
                      #{detalhesParcela.id}
                    </p>
                  </div>
                  <div>
                    <Label className="text-xs text-gray-600 dark:text-gray-400">Número da Duplicata</Label>
                    <p className="text-lg font-mono font-bold text-gray-900 dark:text-white">
                      {detalhesParcela.nro_dup || '-'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Grid de Valores */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="bg-white dark:bg-gray-800 rounded-lg p-3 border border-gray-200 dark:border-gray-700">
                  <Label className="text-xs text-gray-600 dark:text-gray-400">Valor da Parcela</Label>
                  <p className="text-xl font-mono font-bold text-purple-600 dark:text-purple-400 mt-1">
                    {formatarMoeda(detalhesParcela.valor_pgto || 0)}
                  </p>
                </div>

                <div className="bg-white dark:bg-gray-800 rounded-lg p-3 border border-gray-200 dark:border-gray-700">
                  <Label className="text-xs text-gray-600 dark:text-gray-400">Valor Pago</Label>
                  <p className="text-xl font-mono font-bold text-green-600 dark:text-green-400 mt-1">
                    {formatarMoeda(detalhesParcela.valor_pago || 0)}
                  </p>
                </div>

                <div className="bg-white dark:bg-gray-800 rounded-lg p-3 border border-gray-200 dark:border-gray-700">
                  <Label className="text-xs text-gray-600 dark:text-gray-400">Juros</Label>
                  <p className="text-xl font-mono font-bold text-orange-600 dark:text-orange-400 mt-1">
                    {formatarMoeda(detalhesParcela.valor_juros || 0)}
                  </p>
                </div>

                <div className="bg-white dark:bg-gray-800 rounded-lg p-3 border border-gray-200 dark:border-gray-700">
                  <Label className="text-xs text-gray-600 dark:text-gray-400">Saldo</Label>
                  <p className="text-xl font-mono font-bold text-red-600 dark:text-red-400 mt-1">
                    {formatarMoeda((detalhesParcela.valor_pgto || 0) - (detalhesParcela.valor_pago || 0))}
                  </p>
                </div>
              </div>

              {/* Datas */}
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-white dark:bg-gray-800 rounded-lg p-3 border border-gray-200 dark:border-gray-700">
                  <Label className="text-xs text-gray-600 dark:text-gray-400">Data Emissão</Label>
                  <p className="text-sm font-medium text-gray-900 dark:text-white mt-1">
                    {formatarData(detalhesParcela.dt_emissao)}
                  </p>
                </div>

                <div className="bg-white dark:bg-gray-800 rounded-lg p-3 border border-gray-200 dark:border-gray-700">
                  <Label className="text-xs text-gray-600 dark:text-gray-400">Data Vencimento</Label>
                  <p className="text-sm font-medium text-gray-900 dark:text-white mt-1">
                    {formatarData(detalhesParcela.dt_venc)}
                  </p>
                </div>

                <div className="bg-white dark:bg-gray-800 rounded-lg p-3 border border-gray-200 dark:border-gray-700">
                  <Label className="text-xs text-gray-600 dark:text-gray-400">Data Pagamento</Label>
                  <p className="text-sm font-medium text-gray-900 dark:text-white mt-1">
                    {detalhesParcela.dt_pgto ? formatarData(detalhesParcela.dt_pgto) : '-'}
                  </p>
                </div>
              </div>

              {/* Status e Outras Informações */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="bg-white dark:bg-gray-800 rounded-lg p-3 border border-gray-200 dark:border-gray-700">
                  <Label className="text-xs text-gray-600 dark:text-gray-400">Status</Label>
                  <div className="mt-1">
                    {getStatusBadge(detalhesParcela.status)}
                  </div>
                </div>

                <div className="bg-white dark:bg-gray-800 rounded-lg p-3 border border-gray-200 dark:border-gray-700">
                  <Label className="text-xs text-gray-600 dark:text-gray-400">Nº NF</Label>
                  <p className="text-sm font-medium text-gray-900 dark:text-white mt-1">
                    {detalhesParcela.nro_nf || '-'}
                  </p>
                </div>

                <div className="bg-white dark:bg-gray-800 rounded-lg p-3 border border-gray-200 dark:border-gray-700">
                  <Label className="text-xs text-gray-600 dark:text-gray-400">Banco</Label>
                  <p className="text-sm font-medium text-gray-900 dark:text-white mt-1">
                    {detalhesParcela.banco || '-'}
                  </p>
                </div>

                <div className="bg-white dark:bg-gray-800 rounded-lg p-3 border border-gray-200 dark:border-gray-700">
                  <Label className="text-xs text-gray-600 dark:text-gray-400">Centro Custo</Label>
                  <p className="text-sm font-medium text-gray-900 dark:text-white mt-1">
                    {detalhesParcela.cod_ccusto || '-'}
                  </p>
                </div>
              </div>

              {/* Observações */}
              {detalhesParcela.obs && (
                <div className="bg-amber-50 dark:bg-amber-900/20 rounded-lg p-4 border border-amber-200 dark:border-amber-800">
                  <Label className="text-xs font-semibold text-amber-700 dark:text-amber-300 mb-2 block">Observações</Label>
                  <p className="text-sm text-gray-900 dark:text-white leading-relaxed whitespace-pre-wrap break-words">
                    {detalhesParcela.obs}
                  </p>
                </div>
              )}

              {/* Ações Rápidas */}
              <div className="flex gap-2 pt-2">
                <DefaultButton
                  variant="primary"
                  onClick={() => {
                    modais.setModalParcelasAberto(false);
                    abrirModalPago(detalhesParcela);
                  }}
                  text="Pagar Esta Parcela"
                  icon={<DollarSign className="w-4 h-4" />}
                  disabled={detalhesParcela.status === 'pago' || detalhesParcela.status === 'cancelado' || !pode('pagar-esta-parcela')}
                />
                <DefaultButton
                  variant="secondary"
                  onClick={() => {
                    modais.setModalParcelasAberto(false);
                    abrirModalHistorico(detalhesParcela);
                  }}
                  text="Ver Histórico"
                  icon={<History className="w-4 h-4" />}
                />
              </div>
            </>
          ) : (
            <div className="py-8 text-center text-gray-500 dark:text-gray-400">
              <p>Erro ao carregar detalhes da parcela.</p>
            </div>
          )}

          <div className="flex justify-end pt-4 border-t">
            <DefaultButton
              variant="cancel"
              onClick={() => {
                modais.setModalParcelasAberto(false);
                setDetalhesParcela(null);
              }}
              text="Fechar"
            />
          </div>
        </div>
      </Modal>

      {/* Modal Selecionar Parcela para Pagar */}
      {modais.contaSelecionada && (
        <ModalSelecionarParcelas
          isOpen={modais.modalSelecionarParcelaAberto}
          onClose={() => modais.setModalSelecionarParcelaAberto(false)}
          contaId={modais.contaSelecionada.id}
          nomeCredor={modais.contaSelecionada.nome_credor || 'Credor'}
          onParcelaSelecionada={handleParcelaSelecionada}
        />
      )}

      {/* Modal dedicado Lançar Pedágio */}
      <ModalPedagio
        isOpen={modalPedagioAberto}
        onClose={() => setModalPedagioAberto(false)}
        onCriado={async (codPgtos) => {
          // Atualiza a lista e já abre o Pagamento em Lote com os pedágios criados
          // pré-selecionados — o usuário decide quais dar baixa (pode não pagar algum hoje).
          await consultarContasPagar(paginaConsulta, limiteConsulta, filtros);
          setTitulosSelecionados(new Set(codPgtos));
          const ult = localStorage.getItem('ultimaFormaPgto') || 'D';
          setFormaPgtoLote(ult.length === 1 ? ult : 'D');
          setNroChequeLote('');
          setModalPagamentoLoteAberto(true);
        }}
      />

      {/* Modal Nova Conta */}
      <Modal
        isOpen={modais.modalNovaContaAberto}
        onClose={() => {
          limparDadosNovaConta();
          modais.setModalNovaContaAberto(false);
        }}
        title="Nova Conta a Pagar"
      >
        <div className="form-compact space-y-3">
          {/* Seção: Informações Básicas + Credor */}
          <div className="border-b pb-3">
            <h3 className="text-xs font-semibold mb-2 text-gray-600 dark:text-gray-300 uppercase tracking-wide">Informações Básicas</h3>
            <div className="grid grid-cols-4 gap-3">
              <div>
                <Label>Tipo de Conta *</Label>
                <Select
                  value={novaContaDados.tipo}
                  onValueChange={(value: 'F' | 'T') => setNovaContaDados({ ...novaContaDados, tipo: value })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione o tipo" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="F">Fornecedor</SelectItem>
                    <SelectItem value="T">Transportadora</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {novaContaDados.tipo === 'F' ? (
                <div>
                  <Label>Código do Fornecedor *</Label>
                  <Autocomplete
                    resetKey={modalKey}
                    placeholder="Buscar fornecedor..."
                    apiUrl="/api/contas-pagar/fornecedores"
                    value={novaContaDados.cod_credor}
                    onChange={(value, selectedItem: any) => {
                      // Verificar se fornecedor é internacional (codpais != 1058)
                      const ehInternacional = selectedItem?.eh_internacional || false;
                      setNovaContaDados({
                        ...novaContaDados,
                        cod_credor: value,
                        eh_internacional: ehInternacional
                      });
                    }}
                    mapResponse={(data) => data.fornecedores || []}
                  />
                </div>
              ) : (
                <div>
                  <Label>Código da Transportadora *</Label>
                  <Autocomplete
                    resetKey={modalKey}
                    placeholder="Buscar transportadora..."
                    apiUrl="/api/contas-pagar/transportadoras"
                    value={novaContaDados.cod_transp}
                    onChange={(value) => {
                      setNovaContaDados({ ...novaContaDados, cod_transp: value });
                    }}
                    mapResponse={(data) => data.transportadoras || []}
                  />
                </div>
              )}

              <div>
                <Label>Conta Financeira *</Label>
                <Autocomplete
                  resetKey={modalKey}
                  placeholder="Buscar conta financeira..."
                  apiUrl="/api/contas-pagar/contas"
                  value={novaContaDados.pag_cof_id}
                  onChange={(value, selectedItem: any) => {
                    const ehInternacional = selectedItem?.eh_internacional || false;
                    setNovaContaDados({
                      ...novaContaDados,
                      pag_cof_id: value,
                      eh_internacional: ehInternacional
                    });
                  }}
                  mapResponse={(data) => data.contas || []}
                />
              </div>

              <div>
                <Label>Código da Conta</Label>
                <Autocomplete
                  resetKey={modalKey}
                  placeholder="Buscar conta..."
                  apiUrl="/api/contas-pagar/contas-dbconta"
                  value={novaContaDados.cod_conta}
                  onChange={(value) => setNovaContaDados({ ...novaContaDados, cod_conta: value })}
                  mapResponse={(data) => data.contas || []}
                />
                
              </div>

            </div>
          </div>

          {/* Seção: Valores, Datas e Documentos */}
          <div className="border-b pb-3">
            <h3 className="text-xs font-semibold mb-2 text-gray-600 dark:text-gray-300 uppercase tracking-wide">Valores, Datas e Documentos</h3>
            <div className="grid grid-cols-4 gap-3">
              <div>
                <Label>Comprador</Label>
                <Autocomplete
                  resetKey={modalKey}
                  placeholder="Buscar..."
                  apiUrl="/api/contas-pagar/compradores"
                  value={novaContaDados.cod_comprador}
                  onChange={(value) => setNovaContaDados({ ...novaContaDados, cod_comprador: value })}
                  mapResponse={(data) => data.compradores || []}
                />
              </div>
              <div>
                <Label>Data de Emissão</Label>
                <Input
                  type="date"
                  value={novaContaDados.dt_emissao}
                  onChange={(e) => {
                    const novaEmissao = e.target.value;
                    setNovaContaDados((prev) => ({ ...prev, dt_emissao: novaEmissao }));
                    // Recalcula os vencimentos das parcelas já geradas a partir da nova emissão.
                    if (novaEmissao && parcelas.length > 0) {
                      const base = new Date(novaEmissao + 'T00:00:00');
                      base.setHours(0, 0, 0, 0);
                      setParcelas((prev) =>
                        prev.map((p) => {
                          const venc = new Date(base.getTime());
                          venc.setDate(venc.getDate() + (p.dias || 0));
                          return { ...p, vencimento: fmtLocalData(getProximoDiaUtil(venc)) };
                        }),
                      );
                    }
                  }}
                />
                <p className="text-xs text-muted-foreground mt-1">
                  O vencimento é definido pelas parcelas (data de emissão + dias).
                </p>
              </div>
              <div>
                <Label>Valor {novaContaDados.eh_internacional ? '(Calculado)' : '*'}</Label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground font-semibold">
                    R$
                  </span>
                  <Input
                    type="text"
                    value={novaContaDados.eh_internacional
                      ? (novaContaDados.valor_pgto > 0 ? novaContaDados.valor_pgto.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '')
                      : valorPgtoInput}
                    onChange={(e) => {
                      if (novaContaDados.eh_internacional) return;

                      const mascarado = mascaraInputBRL(e.target.value);
                      setValorPgtoInput(mascarado);

                      const valorNumero = desmascarar(mascarado);
                      if (valorNumero <= 999999999.99) {
                        setNovaContaDados({ ...novaContaDados, valor_pgto: valorNumero });
                      }
                    }}
                    disabled={novaContaDados.eh_internacional}
                    className={`pl-10 ${novaContaDados.eh_internacional ? 'bg-gray-100 dark:bg-gray-800 cursor-not-allowed' : ''}`}
                    placeholder={novaContaDados.eh_internacional ? 'Calculado automaticamente' : '0,00'}
                  />
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  {novaContaDados.eh_internacional
                    ? 'Calculado automaticamente pela conversão'
                    : 'Máximo: R$ 999.999.999,99'}
                </p>
              </div>
            </div>
          </div>

          {/* Seção: Documentos Fiscais.
              Fiel ao Delphi (UniContasP): "Tem Nota" é derivado (marcado quando há Nº NF,
              aparece só na listagem). "Tem Cobrança" é um flag independente que habilita e
              exige o Nº da Duplicata; desmarcado grava tem_cobr='N' e nro_dup=NULL — o título
              é criado do mesmo jeito (não bloqueia nem força parcelamento). */}
          <div className="border-b pb-3">
            <h3 className="text-xs font-semibold mb-2 text-gray-600 dark:text-gray-300 uppercase tracking-wide">Documentos Fiscais</h3>
            {/* Checkbox "Tem Cobrança" em LINHA PRÓPRIA, acima dos campos que ele controla.
                Estilos inline (specificity máxima) p/ vencer o CSS global de input e garantir
                o alinhamento box↔texto igual ao mockup aprovado. */}
            <label
              htmlFor="tem_cobr"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '10px',
                cursor: 'pointer',
                userSelect: 'none',
                marginBottom: '12px',
                padding: '4px 0',
              }}
            >
              <input
                id="tem_cobr"
                type="checkbox"
                checked={novaContaDados.tem_cobr}
                onChange={(e) => {
                  const marcado = e.target.checked;
                  // Não limpa mais a duplicata ao desmarcar: a duplicata pode ser
                  // informada também em título único (o cliente digita o número).
                  setNovaContaDados({
                    ...novaContaDados,
                    tem_cobr: marcado,
                  });
                }}
                style={{
                  flex: '0 0 auto',
                  width: '16px',
                  height: '16px',
                  margin: 0,
                  accentColor: '#2f6fa8',
                  cursor: 'pointer',
                }}
              />
              <span style={{ fontSize: '14px', fontWeight: 600, lineHeight: '20px' }}>
                Parcelar Título
              </span>
              <span style={{ fontSize: '13px', fontWeight: 400 }} className="text-muted-foreground">
                — define o vencimento, as parcelas e a duplicata
              </span>
            </label>

            <div className="grid grid-cols-2 gap-4 items-start">
              {/* Número da NF (dirige o Tem Nota, que aparece só na listagem) */}
              <div>
                <Label>{novaContaDados.eh_internacional ? 'Número da Invoice' : 'Número da NF'}</Label>
                <Input
                  type="text"
                  value={novaContaDados.eh_internacional ? novaContaDados.nro_invoice : novaContaDados.nro_nf}
                  onChange={(e) => {
                    const valor = e.target.value;
                    const temValor = valor.trim().length > 0;
                    if (novaContaDados.eh_internacional) {
                      setNovaContaDados({
                        ...novaContaDados,
                        nro_invoice: valor,
                        tem_nota: temValor, // Tem Nota derivado da NF/Invoice
                      });
                    } else {
                      setNovaContaDados({
                        ...novaContaDados,
                        nro_nf: valor,
                        tem_nota: temValor, // Tem Nota derivado da NF
                      });
                    }
                  }}
                  placeholder={novaContaDados.eh_internacional ? 'Ex: INV-2025-001' : 'Ex: 12345'}
                />
              </div>
              {/* Nº da Duplicata — SEMPRE habilitado: pode ser informado também em
                  título único (o cliente digita o número). Obrigatório só com cobrança. */}
              <div>
                <Label>
                  {novaContaDados.eh_internacional ? 'Número do Contrato' : 'Número da Duplicata'}
                  {novaContaDados.tem_cobr && !novaContaDados.eh_internacional ? ' *' : ''}
                </Label>
                <Input
                  type="text"
                  value={novaContaDados.eh_internacional ? novaContaDados.nro_contrato : novaContaDados.nro_dup}
                  onChange={(e) => {
                    const valor = e.target.value;
                    if (novaContaDados.eh_internacional) {
                      setNovaContaDados({ ...novaContaDados, nro_contrato: valor });
                    } else {
                      setNovaContaDados({ ...novaContaDados, nro_dup: valor });
                    }
                  }}
                  placeholder={novaContaDados.eh_internacional ? 'Ex: CONT-2025-001' : 'Nº da duplicata (ex: 001)'}
                />
              </div>
            </div>
          </div>

          {/* Campos de Conversão de Moeda (Condicional - apenas se internacional) */}
          {novaContaDados.eh_internacional && (
            <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-3 bg-gray-50 dark:bg-gray-900/50">
              <h4 className="text-xs font-semibold mb-2 text-gray-600 dark:text-gray-300 uppercase tracking-wide">
                Conversão de Moeda Estrangeira
              </h4>

              <div className="grid grid-cols-4 gap-3">
                <div>
                  <Label>Moeda *</Label>
                  <Select
                    value={novaContaDados.moeda}
                    onValueChange={(value) => setNovaContaDados({ ...novaContaDados, moeda: value })}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Selecione a moeda" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="EUR">EUR - Euro (€)</SelectItem>
                      <SelectItem value="USD">USD - Dólar Americano ($)</SelectItem>
                      <SelectItem value="GBP">GBP - Libra Esterlina (£)</SelectItem>
                      <SelectItem value="JPY">JPY - Iene Japonês (¥)</SelectItem>
                      <SelectItem value="CNY">CNY - Yuan Chinês (¥)</SelectItem>
                      <SelectItem value="CHF">CHF - Franco Suíço (CHF)</SelectItem>
                      <SelectItem value="CAD">CAD - Dólar Canadense (C$)</SelectItem>
                      <SelectItem value="AUD">AUD - Dólar Australiano (A$)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label>Taxa de Conversão (Convenção) *</Label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground font-semibold">
                      {novaContaDados.moeda ? obterIconeMoeda(novaContaDados.moeda) : '💱'}
                    </span>
                    <Input
                      type="text"
                      inputMode="decimal"
                      value={taxaConversaoInput}
                      onChange={(e) => {
                        // Taxa com até 6 casas decimais: digita livre (vírgula ou ponto);
                        // ao sair do campo completa com zeros até 6 casas (ex.: 5,43 → 5,430000).
                        const texto = textoTaxa6(e.target.value);
                        setTaxaConversaoInput(texto);
                        const taxa = numeroTaxa6(texto);
                        setNovaContaDados({
                          ...novaContaDados,
                          taxa_conversao: taxa,
                          valor_pgto: novaContaDados.valor_moeda * taxa
                        });
                      }}
                      onBlur={() => {
                        const taxa = numeroTaxa6(taxaConversaoInput);
                        setTaxaConversaoInput(taxa > 0 ? formatarTaxa6(taxa) : '');
                      }}
                      placeholder="0,000000"
                      className="pl-10"
                    />
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    {novaContaDados.taxa_conversao > 0
                      ? `1 ${novaContaDados.moeda || 'Moeda'} = R$ ${formatarTaxa6(novaContaDados.taxa_conversao)}`
                      : 'Até 6 casas decimais (ex: 5,4321 vira 5,432100)'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-3 mt-2">
                <div>
                  <Label>Valor na Moeda Estrangeira *</Label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground font-semibold">
                      {novaContaDados.moeda ? obterIconeMoeda(novaContaDados.moeda) : '💵'}
                    </span>
                    <Input
                      type="text"
                      value={valorMoedaInput}
                      onChange={(e) => {
                        const mascarado = mascaraInputBRL(e.target.value);
                        setValorMoedaInput(mascarado);

                        const valorMoeda = desmascarar(mascarado);
                        setNovaContaDados({
                          ...novaContaDados,
                          valor_moeda: valorMoeda,
                          valor_pgto: valorMoeda * novaContaDados.taxa_conversao
                        });
                      }}
                      placeholder="0,00"
                      className="pl-10"
                    />
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    {novaContaDados.moeda && novaContaDados.valor_moeda > 0 
                      ? `${obterIconeMoeda(novaContaDados.moeda)} ${novaContaDados.valor_moeda.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                      : 'Valor original na moeda estrangeira'}
                  </p>
                </div>

                <div>
                  <Label>Valor em Reais (Calculado) *</Label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground font-semibold">
                      R$
                    </span>
                    <Input
                      type="text"
                      value={novaContaDados.valor_pgto > 0 ? novaContaDados.valor_pgto.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}
                      placeholder="Calculado automaticamente"
                      disabled
                      className="pl-10 bg-gray-100 dark:bg-gray-800"
                    />
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    {novaContaDados.valor_pgto > 0 
                      ? `R$ ${novaContaDados.valor_pgto.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                      : 'Será calculado automaticamente'}
                  </p>
                </div>
              </div>

              {novaContaDados.moeda && novaContaDados.taxa_conversao > 0 && novaContaDados.valor_moeda > 0 && (
                <div className="mt-3 p-3 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-md text-sm">
                  <strong className="text-blue-900 dark:text-blue-100">💱 Resumo da Conversão:</strong>
                  <p className="mt-1 text-blue-800 dark:text-blue-200">
                    {obterIconeMoeda(novaContaDados.moeda)} {novaContaDados.valor_moeda.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} × {formatarTaxa6(novaContaDados.taxa_conversao)} = R$ {novaContaDados.valor_pgto.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Vencimento / Parcelas — fiel ao MELOSYS: só existe quando "Tem Cobrança".
              Sem cobrança → título em aberto sem vencimento (dt_venc NULL, sem parcela).
              Com cobrança → vencimento por emissão + dias (Qtd 1 = não parcelado),
              igual ao Novo Título de Contas a Receber. */}
          <div className="border-b pb-4">
            <h3 className="text-xs font-semibold mb-3 text-gray-600 dark:text-gray-300 uppercase tracking-wide">
              Vencimento / Parcelas
            </h3>

            {!novaContaDados.tem_cobr && (
              <p className="text-sm text-muted-foreground pl-6 border-l-2 border-gray-200">
                Sem cobrança: o título é gravado como <strong>1 parcela única</strong>, com
                vencimento na <strong>data de emissão</strong> e o valor total. Marque
                <strong> “Parcelar Título”</strong> (em Documentos Fiscais) para <strong>parcelar</strong>.
              </p>
            )}

            {novaContaDados.tem_cobr && (
            <div className="pl-6 border-l-2 border-blue-200 space-y-3">
              <div className="flex flex-wrap items-end gap-2">
                  <div>
                    <Label htmlFor="qtd_parcelas">Quantidade de Parcelas</Label>
                    <Input
                      id="qtd_parcelas"
                      type="number"
                      min="1"
                      max="48"
                      value={prazoSelecionado}
                      onChange={(e) => setPrazoSelecionado(e.target.value)}
                      placeholder="Ex: 3"
                      className="w-24 mt-1"
                    />
                  </div>
                  <div>
                    <Label htmlFor="intervalo_dias">Intervalo (dias)</Label>
                    <Input
                      id="intervalo_dias"
                      type="number"
                      min="1"
                      value={novaContaDados.intervalo_dias}
                      onChange={(e) =>
                        setNovaContaDados({
                          ...novaContaDados,
                          intervalo_dias: parseInt(e.target.value) || 0,
                        })
                      }
                      placeholder="30"
                      className="w-24 mt-1"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={gerarParcelasNT}
                    className="bg-blue-600 text-white px-3 py-2 rounded hover:bg-blue-700 whitespace-nowrap text-sm"
                  >
                    Gerar Parcelas
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setParcelas([]);
                      setPrazoSelecionado('1');
                    }}
                    className="bg-gray-500 text-white px-3 py-2 rounded hover:bg-gray-600 whitespace-nowrap text-sm"
                  >
                    Limpar
                  </button>
                </div>
                <p className="text-xs text-gray-500">
                  As parcelas são geradas a partir da <strong>data de emissão</strong>, somando o
                  intervalo a cada parcela e ajustando o vencimento para o próximo dia útil
                  (feriados/fins de semana), igual ao Novo Título de Contas a Receber.
                </p>

                {/* Lista de Parcelas — dias e vencimento editáveis, com remover (igual ao CR) */}
                {parcelas.length > 0 && (
                  <div>
                    <p className="text-sm font-medium mb-2">
                      Parcelas Geradas ({parcelas.length}):
                    </p>
                    <div className="space-y-2 max-h-48 overflow-y-auto bg-gray-50 dark:bg-gray-800 p-2 rounded">
                      {parcelas.map((p, i) => (
                        <div
                          key={i}
                          className="flex items-center gap-2 bg-white dark:bg-gray-700 p-2 rounded text-sm"
                        >
                          <span className="font-medium text-blue-600 dark:text-blue-400 min-w-[80px]">
                            {i + 1}ª Parcela
                          </span>
                          <div className="flex items-center gap-1">
                            <Input
                              type="number"
                              min="0"
                              value={p.dias}
                              onChange={(e) => atualizarDiasNT(i, e.target.value)}
                              className="w-20 text-xs"
                              title="Dias a partir da emissão (0 = vence no dia da emissão, ajustado para o próximo dia útil)"
                            />
                            <span className="text-gray-500 text-xs">dias</span>
                          </div>
                          <Input
                            type="date"
                            value={p.vencimento}
                            onChange={(e) => onChangeVencimentoNT(i, e.target.value)}
                            onBlur={() => onBlurVencimentoNT(i)}
                            className="w-36 text-xs"
                            title="Pode digitar a data; ao sair do campo ela é ajustada para o próximo dia útil"
                          />
                          <div className="flex items-center gap-1">
                            <span className="text-gray-500 text-xs">R$</span>
                            <Input
                              type="text"
                              inputMode="decimal"
                              value={formatarDecimalBR(p.valor)}
                              onChange={(e) => atualizarValorNT(i, desmascarar(mascaraInputBRL(e.target.value)))}
                              className="w-28 text-xs text-right"
                              title="Valor da parcela — a diferença é redistribuída nas parcelas seguintes"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => removerParcelaNT(i)}
                            className="text-red-500 hover:text-red-700 ml-auto"
                            title="Remover parcela"
                          >
                            <XCircle className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Resumo */}
                {parcelas.length > 0 && novaContaDados.valor_pgto > 0 && (() => {
                  const somaParc = round2(parcelas.reduce((a, p) => a + (p.valor || 0), 0));
                  const totalT = round2(Number(novaContaDados.valor_pgto) || 0);
                  const dif = round2(totalT - somaParc);
                  return (
                    <div className="bg-blue-50 dark:bg-blue-900/20 p-3 rounded">
                      <p className="text-sm font-medium text-blue-900 dark:text-blue-100">Resumo do Parcelamento:</p>
                      <p className="text-xs text-blue-700 dark:text-blue-300 mt-1">
                        • {parcelas.length}x · Soma das parcelas: <strong>R$ {somaParc.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong>
                      </p>
                      <p className="text-xs text-blue-700 dark:text-blue-300">
                        • Total do título: R$ {totalT.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </p>
                      {Math.abs(dif) > 0.005 && (
                        <p className="text-xs text-amber-600 dark:text-amber-400">
                          • Diferença a distribuir: R$ {dif.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} (edite uma parcela ou gere novamente)
                        </p>
                      )}
                      <p className="text-xs text-blue-700 dark:text-blue-300">
                        • Primeira: {parcelas[0]?.vencimento ? new Date(parcelas[0].vencimento + 'T00:00:00').toLocaleDateString('pt-BR') : '-'}
                        {' · '}Última: {parcelas[parcelas.length - 1]?.vencimento ? new Date(parcelas[parcelas.length - 1].vencimento + 'T00:00:00').toLocaleDateString('pt-BR') : '-'}
                      </p>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>

          {/* Observações */}
          <div>
            <Label>Observações</Label>
            <Textarea
              name="obs"
              value={novaContaDados.obs}
              onChange={(e) => setNovaContaDados({ ...novaContaDados, obs: e.target.value })}
              placeholder="Digite observações sobre esta conta..."
              rows={3}
            />
          </div>

          <div className="flex gap-2 justify-end pt-4 border-t">
            <AuxButton
              variant="secondary"
              onClick={() => {
                limparDadosNovaConta();
                modais.setModalNovaContaAberto(false);
              }}
              text="Cancelar"
            />
            <DefaultButton
              variant="primary"
              onClick={handleCriarNovaConta}
              text="Criar Conta"
            />
          </div>
        </div>
      </Modal>
      
      {/* Modal Filtros de Exportação - Desabilitado (usando exportação direta) */}
      {/* <ModalFiltrosExportacao
        aberto={modalExportarAberto}
        onFechar={() => setModalExportarAberto(false)}
        filtros={filtrosExportacao}
        onFiltrosChange={setFiltrosExportacao}
        onConfirmar={handleConfirmarExportacao}
      /> */}

      {/* Modal Seleção de Colunas para Exportação - Desabilitado (usando exportação direta) */}
      {/* {modalSelecaoColunas && (
        <Modal
          isOpen={modalSelecaoColunas}
          onClose={() => setModalSelecaoColunas(false)}
          title="Selecionar Colunas para Exportar"
        >
          <ModalExportarExcel
            colunas={colunasParaExportar}
            colunasVisiveis={colunasParaExportar}
            onExportar={handleExportarExcel}
            exportando={exportando}
          />
        </Modal>
      )} */}

      {/* Modais de Dashboard */}
      <ModaisDashboard
        modalDashboardAberto={modais.modalDashboardAberto}
        setModalDashboardAberto={modais.setModalDashboardAberto}
        contaSelecionada={modais.contaSelecionada}
        setContaSelecionada={modais.setContaSelecionada}
        modalDashboardGeralAberto={modais.modalDashboardGeralAberto}
        setModalDashboardGeralAberto={modais.setModalDashboardGeralAberto}
        contasPagar={contasPagar}
        resumoContas={resumoContas}
      />

      {/* Modal Observações */}
      <Modal
        isOpen={modais.modalObservacoesAberto}
        onClose={() => {
          modais.setModalObservacoesAberto(false);
          modais.setContaSelecionada(null);
        }}
        title="Observações"
      >
        <div className="space-y-4">
          {modais.contaSelecionada ? (
            <>
              {/* Informações da Conta */}
              <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs font-medium text-blue-700 dark:text-blue-300">Credor</Label>
                    <p className="text-sm font-semibold text-gray-900 dark:text-white mt-1">
                      {modais.contaSelecionada.nome_credor}
                    </p>
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-blue-700 dark:text-blue-300">ID do Título</Label>
                    <p className="text-sm font-mono font-semibold text-gray-900 dark:text-white mt-1">
                      #{modais.contaSelecionada.id}
                    </p>
                  </div>
                  {modais.contaSelecionada.nro_dup && (
                    <div>
                      <Label className="text-xs font-medium text-blue-700 dark:text-blue-300">Nº Duplicata</Label>
                      <p className="text-sm font-mono text-gray-900 dark:text-white mt-1">
                        {modais.contaSelecionada.nro_dup}
                      </p>
                    </div>
                  )}
                  {modais.contaSelecionada.nro_nf && (
                    <div>
                      <Label className="text-xs font-medium text-blue-700 dark:text-blue-300">Nº NF</Label>
                      <p className="text-sm font-mono text-gray-900 dark:text-white mt-1">
                        {modais.contaSelecionada.nro_nf}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Observações */}
              <div className="bg-amber-50 dark:bg-amber-900/20 rounded-lg p-5 border border-amber-200 dark:border-amber-800">
                <Label className="text-sm font-semibold text-amber-800 dark:text-amber-200 mb-3 flex items-center gap-2">
                  <FileText className="w-4 h-4" />
                  Observações do Título
                </Label>
                {modais.contaSelecionada?.obs ? (
                  <div className="bg-white dark:bg-gray-800 rounded-md p-4 border border-amber-100 dark:border-amber-900">
                    <p className="text-sm text-gray-900 dark:text-white leading-relaxed whitespace-pre-wrap break-words">
                      {modais.contaSelecionada.obs}
                    </p>
                  </div>
                ) : (
                  <div className="text-center py-6">
                    <p className="text-sm text-gray-500 dark:text-gray-400 italic">
                      Nenhuma observação registrada para este título.
                    </p>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="py-8 text-center text-gray-500 dark:text-gray-400">
              <p>Erro ao carregar informações da conta.</p>
            </div>
          )}

          <div className="flex justify-end pt-4 border-t border-gray-200 dark:border-gray-700">
            <DefaultButton
              variant="secondary"
              onClick={() => {
                modais.setModalObservacoesAberto(false);
                modais.setContaSelecionada(null);
              }}
              text="Fechar"
            />
          </div>
        </div>
      </Modal>

      {/* Notas do título (coluna NF: adiantamento com várias NFs / parcela da NF) */}
      <ModalNotasDoTitulo codPgto={notasDoTitulo} onFechar={() => setNotasDoTitulo(null)} />

      {/* Modal Notas Associadas */}
      <ModalNotasAssociadas
        aberto={modais.modalNotasAssociadasAberto}
        onFechar={() => {
          modais.setModalNotasAssociadasAberto(false);
          setNotasAssociadas(null);
        }}
        titulo={notasAssociadas?.titulo || null}
        notas={notasAssociadas?.notas || []}
        resumo={notasAssociadas?.resumo || null}
        carregando={carregandoNotas}
      />

      {/* Modal Relatórios — 7 tipos fiéis ao Delphi (Por Período, Conta Financeira,
          Pagas sem NF, Comprador, Filtro da Tela, Centro de Custo, Grupo de Centros) */}
      <ModalRelatoriosContasP
        isOpen={modalRelatorioAberto}
        onClose={() => setModalRelatorioAberto(false)}
        userName={user?.usuario}
      />

      {/* Conciliação bancária — lê o extrato (saídas) e casa com títulos a pagar em aberto */}
      <ModalConciliacaoPagar
        isOpen={modalConciliacaoAberto}
        onClose={() => setModalConciliacaoAberto(false)}
        usuario={user?.usuario}
        onBaixaConcluida={() => consultarContasPagar(paginaConsulta, limiteConsulta, filtros)}
      />

      {/* Consulta Avançada do Financeiro — Pagamentos (pivô por conta financeira × mês) */}
      <ModalConsultaAvancadaPag
        isOpen={modalConsultaAvancadaPagAberto}
        onClose={() => setModalConsultaAvancadaPagAberto(false)}
        usuario={user?.usuario}
      />

      {/* Importar Arquivo DDA (CNAB240) — lê os títulos registrados no banco e checa cedentes */}
      <ModalImportarDDA
        isOpen={modalDDAAberto}
        onClose={() => setModalDDAAberto(false)}
        onLancarConta={pode('incluir') ? handleLancarDda : undefined}
        onPedirCadastro={pode('cadastrar-fornecedor') ? handlePedirCadastroDda : undefined}
        reprocessarSignal={ddaReprocessar}
      />

      {/* Cadastro de fornecedor a partir do DDA (pré-preenchido) */}
      {ddaFornecedorAberto && (
        <ModalCadastrarFornecedor
          isOpen={ddaFornecedorAberto}
          onClose={() => setDdaFornecedorAberto(false)}
          dadosIniciais={ddaFornecedorInicial}
          onSuccess={() => {
            setDdaFornecedorAberto(false);
            setDdaReprocessar((n) => n + 1); // re-processa o DDA e atualiza "Cadastrado?"
          }}
        />
      )}
    </div>
  );
}