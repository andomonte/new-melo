'use client';

import { useState, useEffect, useContext, useMemo } from 'react';
import { AuthContext } from '@/contexts/authContexts';
import { usePode } from '@/hooks/usePode';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import SelectPadrao from '@/components/common/SelectPadrao';
import { DefaultButton } from '@/components/common/Buttons';
import { mascaraInputBRL, desmascarar, formatarBRL, formatarDecimalBR } from '@/utils/monetario';
import useConfirmarSalvar from '@/hooks/useConfirmarSalvar';
import ConfirmationModal from '@/components/common/ConfirmationModal';
import { useSessaoCaixa } from '@/hooks/useSessaoCaixa';
import CaixaSessaoBar from '@/components/corpo/caixa/CaixaSessaoBar';
import ModalRelatorioDiarioAvista from '@/components/corpo/caixa/ModalRelatorioDiarioAvista';
import ModalConsultaPrePedidos from '@/components/corpo/caixa/ModalConsultaPrePedidos';
import ModalHistoricoRecebimento from '@/components/corpo/caixa/ModalHistoricoRecebimento';
import ModalConsultaCliente from '@/components/corpo/caixa/ModalConsultaCliente';
import ConsultaFaturasPage from '@/components/corpo/faturamento/ConsultaFatura/ConsultaFatura';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { registrarRecebimento } from '@/data/caixa/sessao';
import type { FormaPagamentoSessao } from '@/data/caixa/sessao';
import {
  faturarEEmitirNota,
  emitirNotaDaFatura,
  type DetalhesPreVenda,
  type ResultadoNota,
} from '@/data/caixa/faturarPreVenda';
import {
  Receipt,
  Search,
  CreditCard,
  Banknote,
  QrCode,
  Trash2,
  Loader2,
  Landmark,
  FileText,
  X,
  Printer,
  ShoppingCart,
  History,
  User,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';

// ---- Tipos ----
interface Operadora {
  codopera: string;
  descr: string;
  txopera: number;
  pzopera: number;
}

interface Titulo {
  cod_receb: string;
  codcli: string;
  nome_cliente: string | null;
  dt_venc: string | null;
  dt_emissao: string | null;
  valor_original: number;
  valor_recebido: number;
  nro_doc: string | null;
  tipo: string | null;
  rec: string | null;
  cancel: string | null;
  banco: string | null;
  cod_fat: string | null;
  cod_venda: string | null;
  status: string;
  forma_fat?: string | null; // '6' = título "cartão a receber da operadora" (regra Delphi: isolado)
  parcelaLabel?: string; // ex: "1/3" (derivado no front)
}

type Forma = 'dinheiro' | 'credito' | 'debito' | 'pix' | 'deposito' | 'credito_devolucao';

// mapeia a forma do recebimento → forma do movimento da sessão de caixa
const MAP_FORMA_SESSAO: Record<Forma, FormaPagamentoSessao> = {
  dinheiro: 'DINHEIRO',
  credito: 'CREDITO',
  debito: 'DEBITO',
  pix: 'PIX',
  deposito: 'OUTRO',
  credito_devolucao: 'OUTRO',
};

// mapeia o código real da dbforma_pagto → comportamento interno da UI.
// (04 CARTAO cai em crédito por padrão; a UI oferece o toggle crédito/débito.)
const CAT_POR_CODFPGT: Record<string, Forma> = {
  '01': 'dinheiro',
  '04': 'credito',
  '05': 'credito_devolucao',
  '09': 'deposito',
  '42': 'pix',
};

// Baldes do recebimento por código de forma (rateio do SysCaixa):
const TIPOS_TARIFA_FPGT = ['06', '07', '08', '15', '32', '44'];
const TIPOS_JUROS_FPGT = ['18', '20', '21', '22', '23', '25', '26', '43'];
function bucketDaForma(codfpgt?: string): 'tarifa' | 'juros' | 'principal' {
  if (codfpgt && TIPOS_TARIFA_FPGT.includes(codfpgt)) return 'tarifa';
  if (codfpgt && TIPOS_JUROS_FPGT.includes(codfpgt)) return 'juros';
  return 'principal';
}

interface Passada {
  id: number;
  forma: Forma;
  codopera?: string;
  descrOperadora?: string;
  taxa: number;
  vezes: number;
  valor: number; // valor bruto passado
  cvnsu?: string;
  autorizacao?: string;
  cofId?: number; // conta financeira (cad_conta_financeira.cof_id)
  cofDescricao?: string;
  codfpgt?: string; // código real da forma (dbforma_pagto.codfpgt) → dbfreceb.tipo
  obs?: string; // observação da devolução (Crédito de Devolução) → dbfreceb.nome
}

const FORMAS: { key: Forma; label: string; icon: React.ElementType }[] = [
  { key: 'dinheiro', label: 'Dinheiro', icon: Banknote },
  { key: 'credito', label: 'Crédito', icon: CreditCard },
  { key: 'debito', label: 'Débito', icon: CreditCard },
  { key: 'pix', label: 'PIX', icon: QrCode },
];

const OPCOES_VEZES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

// Venda já faturada com NF autorizada — para reimprimir a nota no caixa
interface Emitida {
  nrovenda: string;
  codcli: string;
  nome_cliente: string;
  data: string;
  codfat: string;
  nrodoc: string;
  chave: string;
  modelo: string;
}

// Pré-venda faturável (dbvenda) — busca no caixa para faturar
interface PreVenda {
  codvenda: string;
  nrovenda: string;
  data: string;
  codvend: string;
  codcli: string;
  nome_cliente: string;
  total: number;
  tipo: string;
  status: string;
  doc: string | null;
}

// Resposta de /api/contas-receber/[cod_receb] → Titulo da lista do caixa
function tituloDaApi(t: any): Titulo {
  return {
    cod_receb: t.cod_receb,
    codcli: t.codcli,
    nome_cliente: t.nome_cliente,
    dt_venc: t.dt_venc,
    dt_emissao: t.dt_emissao,
    valor_original: Number(t.valor_pgto || 0),
    valor_recebido: Number(t.valor_rec || 0),
    nro_doc: t.nro_doc,
    tipo: t.tipo,
    rec: t.rec,
    cancel: t.cancel,
    banco: t.banco,
    cod_fat: t.cod_fat,
    cod_venda: t.cod_venda,
    status: t.status,
    forma_fat: t.forma_fat,
  };
}

export default function Caixa() {
  const { user } = useContext(AuthContext);
  // Modelo novo de acessos: some a ação que o usuário não tem (os demais: como hoje).
  const pode = usePode('/admin/financeiro/caixa');
  const username = user?.usuario || 'Sistema';

  const { pedirConfirmacao, ConfirmacaoSalvarModal } = useConfirmarSalvar({
    title: 'Confirmar recebimento',
    message: 'Deseja receber e dar baixa neste título?',
  });

  // ---- Estado: busca / documento ----
  const [busca, setBusca] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [titulos, setTitulos] = useState<Titulo[]>([]);
  const [titulosPagos, setTitulosPagos] = useState<Titulo[]>([]); // já quitados (rec='S') — só p/ ver histórico
  const [selecionados, setSelecionados] = useState<Titulo[]>([]);
  // Histórico de pagamentos de um título (modal, mesma fonte do Contas a Receber)
  const [historicoCod, setHistoricoCod] = useState<string | null>(null);
  const [historicoTitulo, setHistoricoTitulo] = useState<string>('');
  // Consulta do cadastro do cliente (somente leitura) — busca própria ou por contexto
  const [modalClienteAberto, setModalClienteAberto] = useState(false);
  const [clienteConsultaCod, setClienteConsultaCod] = useState<string | null>(null);
  const [clienteConsultaNome, setClienteConsultaNome] = useState<string>('');
  const [prevendas, setPrevendas] = useState<PreVenda[]>([]); // pré-vendas faturáveis achadas na busca
  // Multi-seleção de pré-pedidos (mesmo cliente) → agrupados numa ÚNICA fatura/NF.
  const [preVendasSel, setPreVendasSel] = useState<PreVenda[]>([]); // pré-vendas escolhidas p/ faturar+receber
  const [preVendaDetalhesMap, setPreVendaDetalhesMap] = useState<Record<string, DetalhesPreVenda>>({}); // detalhes por codvenda
  const [progresso, setProgresso] = useState<string | null>(null); // etapa atual do faturar+emitir+receber
  // Erro persistente da última operação (ex.: rejeição de NF-e) + ação para tentar de novo.
  // O toast some; aqui o operador vê o motivo e pode reenviar sem reconfigurar tudo.
  const [erroOperacao, setErroOperacao] = useState<{ msg: string; retry?: () => void } | null>(null);
  // Última fatura gerada no caixa (passo "Faturar e emitir nota", padrão Delphi). A fatura e o
  // título RECIBO ficam gravados mesmo se a nota falhar — o operador reenvia a nota daqui.
  const [faturado, setFaturado] = useState<{
    codfat: string;
    cod_receb: string | null;
    valorTitulo: number;
    nrovendas: string[];
    nota: ResultadoNota;
  } | null>(null);
  const [reenviando, setReenviando] = useState(false);
  const [emitidas, setEmitidas] = useState<Emitida[]>([]); // vendas já faturadas (reimprimir)
  // Filtro da busca: mostrar Tudo, só Títulos ou só Pré-Pedidos.
  const [filtroResultado, setFiltroResultado] = useState<'tudo' | 'titulos' | 'prevendas'>('tudo');

  // Pré-venda "combinada" (compat com o restante do código que lia preVendaSel único).
  // total = soma dos selecionados; cliente/header = do 1º (são todos do mesmo cliente).
  const preVendaSel = useMemo<PreVenda | null>(() => {
    if (preVendasSel.length === 0) return null;
    const totalSoma = preVendasSel.reduce((s, pv) => s + Number(pv.total || 0), 0);
    return { ...preVendasSel[0], total: totalSoma };
  }, [preVendasSel]);

  // Detalhes combinados p/ faturar: itens concatenados, resumoFinanceiro somado.
  // Null enquanto algum detalhe ainda está carregando.
  const preVendaDetalhes = useMemo<DetalhesPreVenda | null>(() => {
    const ds = preVendasSel.map((pv) => preVendaDetalhesMap[pv.codvenda]).filter(Boolean) as DetalhesPreVenda[];
    if (ds.length === 0 || ds.length !== preVendasSel.length) return null;
    if (ds.length === 1) return ds[0];
    const dbitvenda = ds.flatMap((d) => d.dbitvenda || []);
    const resumoFinanceiro = ds.reduce(
      (acc, d) => ({
        totalProdutos: acc.totalProdutos + Number(d.resumoFinanceiro?.totalProdutos || 0),
        totalGeral: acc.totalGeral + Number(d.resumoFinanceiro?.totalGeral || 0),
      }),
      { totalProdutos: 0, totalGeral: 0 },
    );
    return { dbclien: ds[0].dbclien, dbvenda: ds[0].dbvenda, dbitvenda, resumoFinanceiro };
  }, [preVendasSel, preVendaDetalhesMap]);

  // Prefill do valor a pagar com o total combinado (recalcula ao marcar/desmarcar um pré-pedido).
  useEffect(() => {
    if (preVendaSel) setValorPassada(formatarDecimalBR(Number(preVendaSel.total || 0)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preVendaSel?.total]);
  const [notaView, setNotaView] = useState<{ url: string; titulo: string } | null>(null); // visualizador da DANFE
  const [imprimindo, setImprimindo] = useState(false);

  // ---- Estado: operadoras ----
  const [operadoras, setOperadoras] = useState<Operadora[]>([]);

  // ---- Estado: formulário de pagamento ----
  const [forma, setForma] = useState<Forma>('credito');
  const [operadoraSel, setOperadoraSel] = useState('');
  const [vezes, setVezes] = useState('1');
  const [valorPassada, setValorPassada] = useState('');
  const [cvnsu, setCvnsu] = useState('');
  const [autorizacao, setAutorizacao] = useState('');
  // Observação da devolução (Crédito de Devolução) — obrigatória, igual ao Delphi
  // (edtRefCredito); gravada em dbfreceb.nome.
  const [obsDevolucao, setObsDevolucao] = useState('');

  // ---- Estado: contas financeiras (classificação do recebimento) ----
  type ContaFin = { cof_id: number; cof_descricao: string; centro_custo: string | null };
  const [contasFin, setContasFin] = useState<ContaFin[]>([]);
  const [cofId, setCofId] = useState(''); // conta financeira escolhida p/ o pagamento (principal)

  // ---- Estado: formas de pagamento (combo data-driven — tabela real dbforma_pagto) ----
  type FormaCat = { codfpgt: string; descricao: string };
  const [formasPag, setFormasPag] = useState<FormaCat[]>([]);
  const [codFpgt, setCodFpgt] = useState('01'); // código da forma selecionado no combo

  // ---- Estado: passadas / salvar ----
  const [passadas, setPassadas] = useState<Passada[]>([]);
  const [salvando, setSalvando] = useState(false);

  // ---- Estado: novo motor (juros + receber) ----
  const hojeISO = new Date().toISOString().slice(0, 10);
  const [dadosMap, setDadosMap] = useState<Record<string, any>>({}); // cod_receb -> {principalPendente, juros, ...}
  const [codConta, setCodConta] = useState(''); // conta do operador — vem do login (user.cod_conta)
  const [deposito, setDeposito] = useState(false); // flag Depósito (Delphi): data ≤ hoje + bloqueia dinheiro
  const [dataPgto, setDataPgto] = useState(hojeISO); // data de pagamento/depósito (≤ hoje) — base do juros
  // Modo simulação removido — o recebimento é sempre REAL (já pede confirmação no botão).
  const simular = false;
  const [previa, setPrevia] = useState<any | null>(null); // resultado do dry-run

  // ---- Baixar Juros (liberar taxa) — função LIBERAR_JUROS, liberada por usuário ----
  const podeLiberarJuros = ((user as any)?.funcoes || []).some(
    (f: any) => (typeof f === 'string' ? f : f?.sigla) === 'LIBERAR_JUROS',
  );
  const [liberarAberto, setLiberarAberto] = useState(false);

  // ---- Relatório "Títulos Diário à Vista" — função REL_DIARIO_AVISTA (só caixa) ----
  const podeRelDiarioAvista = ((user as any)?.funcoes || []).some(
    (f: any) => (typeof f === 'string' ? f : f?.sigla) === 'REL_DIARIO_AVISTA',
  );
  const [modalRelDiarioAberto, setModalRelDiarioAberto] = useState(false);

  // ---- "Minhas Faturas" — Consulta de Faturas restrita às faturas criadas pelo operador
  // (função CONSULTA_FATURA_CAIXA, ou quem já tem a tela Consulta de Faturas). Serve p/ ver o
  // motivo de uma nota não autorizada e reemitir depois de sair da tela.
  const podeMinhasFaturas =
    ((user as any)?.funcoes || []).some(
      (f: any) => (typeof f === 'string' ? f : f?.sigla) === 'CONSULTA_FATURA_CAIXA',
    ) ||
    ((user as any)?.permissoes || []).some(
      (p: any) => p?.tb_telas?.PATH_TELA === '/faturamento/consultaFatura',
    );
  const [minhasFaturasAberto, setMinhasFaturasAberto] = useState(false);

  // ---- Consulta de Pré-Pedidos (somente leitura, com copiar número) ----
  const [modalPrePedidosAberto, setModalPrePedidosAberto] = useState(false);
  const [liberarTaxa, setLiberarTaxa] = useState('');
  const [liberarMotivo, setLiberarMotivo] = useState('');
  const [liberando, setLiberando] = useState(false);
  const [liberarData, setLiberarData] = useState(hojeISO);
  const [liberarPreview, setLiberarPreview] = useState<{ juros: number; total: number; dias: number } | null>(null);
  const [refetchDados, setRefetchDados] = useState(0); // força recalcular dadosMap após liberar juros

  const ehCartao = forma === 'credito' || forma === 'debito';
  const ehDevolucao = codFpgt === '05'; // Crédito de Devolução (forma 5 do Delphi)
  const formaBucket = bucketDaForma(codFpgt); // 'principal' | 'tarifa' | 'juros'

  // Conta do operador vem do login (user.cod_conta = tb_user_perfil.cod_conta da filial).
  // Fallback: se a sessão ainda não trouxe o cod_conta (login feito antes do campo),
  // busca direto do endpoint — evita ter que deslogar/reselecionar a filial.
  useEffect(() => {
    if (user?.cod_conta) {
      setCodConta(String(user.cod_conta));
      return;
    }
    if (user?.usuario && user?.filial) {
      fetch(
        `/api/perfilFilial/get?user_login_id=${encodeURIComponent(
          user.usuario,
        )}&nome_filial=${encodeURIComponent(user.filial)}`,
      )
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => setCodConta(d?.cod_conta ? String(d.cod_conta) : ''))
        .catch(() => setCodConta(''));
    } else {
      setCodConta('');
    }
  }, [user?.cod_conta, user?.usuario, user?.filial]);

  // Sessão de caixa (abertura/fechamento) — camada por cima, não altera o recebimento
  const sessaoCaixa = useSessaoCaixa(user?.filial, codConta, username);
  const caixaGate = sessaoCaixa.pronto && !sessaoCaixa.indisponivel && !sessaoCaixa.aberto;

  // Carregar operadoras de cartão
  useEffect(() => {
    fetch('/api/operadoras', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        if (Array.isArray(data)) setOperadoras(data);
      })
      .catch((err) => console.error('Erro ao carregar operadoras:', err));
  }, []);

  // Carregar contas financeiras (classificação do recebimento)
  useEffect(() => {
    fetch('/api/caixa/contas-financeiras')
      .then((r) => (r.ok ? r.json() : { contas: [] }))
      .then((d) => setContasFin(Array.isArray(d?.contas) ? d.contas : []))
      .catch((err) => console.error('Erro ao carregar contas financeiras:', err));
  }, []);

  // Carregar formas de pagamento (combo)
  useEffect(() => {
    fetch('/api/caixa/formas-pagamento')
      .then((r) => (r.ok ? r.json() : { formas: [] }))
      .then((d) => {
        const fs: FormaCat[] = Array.isArray(d?.formas) ? d.formas : [];
        setFormasPag(fs);
        if (fs.length) {
          setCodFpgt(fs[0].codfpgt);
          setForma(CAT_POR_CODFPGT[fs[0].codfpgt] ?? 'dinheiro');
        }
      })
      .catch((err) => console.error('Erro ao carregar formas de pagamento:', err));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ao (des)selecionar títulos, busca juros/dias/valor a receber de TODOS (motor validado)
  useEffect(() => {
    setPrevia(null);
    if (selecionados.length === 0) {
      setDadosMap({});
      return;
    }
    fetch('/api/caixa/dados-recebimento', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cod_receb: selecionados.map((t) => t.cod_receb),
        dataPgto,
      }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const m: Record<string, any> = {};
        (d?.titulos || []).forEach((t: any) => {
          m[t.cod_receb] = t;
        });
        setDadosMap(m);
      })
      .catch(() => setDadosMap({}));
  }, [selecionados, dataPgto, refetchDados]);

  // ---- Baixar Juros (liberar taxa) — porte do CR (UniContasR.BaixarJuros) ----
  const abrirLiberarJuros = () => {
    const taxaAtual = selecionados.map((t) => dadosMap[t.cod_receb]?.taxa).find((x) => x != null);
    setLiberarTaxa(taxaAtual != null ? String(taxaAtual) : '');
    setLiberarMotivo('');
    setLiberarData(dataPgto || hojeISO);
    setLiberarPreview(null);
    setLiberarAberto(true);
  };

  // Prévia ao vivo: juros só incide sobre atraso até a data prevista.
  useEffect(() => {
    if (!liberarAberto || selecionados.length === 0) return;
    const taxa = Number(String(liberarTaxa).replace(',', '.'));
    if (!Number.isFinite(taxa) || taxa < 0 || !liberarData) {
      setLiberarPreview(null);
      return;
    }
    const ctrl = new AbortController();
    const tmr = setTimeout(() => {
      fetch('/api/caixa/dados-recebimento', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cod_receb: selecionados.map((t) => t.cod_receb), dataPgto: liberarData, taxaOverride: taxa }),
        signal: ctrl.signal,
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!d?.totais) { setLiberarPreview(null); return; }
          const dias = (d.titulos || []).reduce((m: number, t: any) => Math.max(m, Number(t.diasAtraso || 0)), 0);
          setLiberarPreview({ juros: Number(d.totais.juros || 0), total: Number(d.totais.aReceber || 0), dias });
        })
        .catch(() => {});
    }, 300);
    return () => { clearTimeout(tmr); ctrl.abort(); };
  }, [liberarAberto, liberarTaxa, liberarData, selecionados]);

  const confirmarLiberarJuros = async () => {
    const taxa = Number(String(liberarTaxa).replace(',', '.'));
    if (!Number.isFinite(taxa) || taxa < 0) {
      toast.error('Informe uma taxa de juros válida (0 = isentar).');
      return;
    }
    if (liberarMotivo.trim().length < 15) {
      toast.error('O motivo é obrigatório (mínimo 15 caracteres).');
      return;
    }
    setLiberando(true);
    try {
      const r = await fetch('/api/contas-receber/liberar-juros', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cod_receb: selecionados.map((t) => t.cod_receb),
          taxa,
          motivo: liberarMotivo.trim(),
          usuario: username,
          codusr: (user as any)?.codusr ?? null,
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.erro || 'Erro ao liberar juros');
      toast.success(`Juros liberado em ${d.liberados} título(s) à taxa ${taxa}%.`);
      setLiberarAberto(false);
      setRefetchDados((x) => x + 1); // recalcula o juros com a taxa liberada
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setLiberando(false);
    }
  };

  const estaSelecionado = (t: Titulo) => selecionados.some((x) => x.cod_receb === t.cod_receb);
  const toggleTitulo = (t: Titulo) => {
    if (preVendaSel) {
      // receber título e faturar pré-venda são exclusivos
      setPreVendasSel([]);
      setValorPassada('');
    }
    const jaSel = selecionados.some((x) => x.cod_receb === t.cod_receb);
    if (!jaSel && selecionados.length > 0) {
      // Regra do caixa (Delphi): todos os títulos devem ser do MESMO cliente.
      if (selecionados[0].codcli !== t.codcli) {
        toast.error(`Só é possível receber títulos do MESMO cliente. Este é de "${t.nome_cliente || t.codcli}".`);
        return;
      }
      // Regra Delphi: título "cartão a receber da operadora" (forma_fat=6) deve ser recebido isolado.
      if (String(t.forma_fat) === '6' || selecionados.some((x) => String(x.forma_fat) === '6')) {
        toast.error('Título de cartão (a receber da operadora) deve ser recebido isoladamente.');
        return;
      }
    }
    setPassadas([]);
    setSelecionados((prev) =>
      prev.some((x) => x.cod_receb === t.cod_receb)
        ? prev.filter((x) => x.cod_receb !== t.cod_receb)
        : [...prev, t],
    );
  };

  // Marcar todos: respeita as regras do caixa (mesmo cliente; cartão forma_fat=6
  // é recebido isolado, então fica de fora do "todos"). Se a lista tiver mais de
  // um cliente, marca os do cliente já selecionado (ou o do 1º título) e avisa.
  const marcarTodos = () => {
    if (titulos.length === 0) return;
    if (preVendaSel) {
      setPreVendasSel([]);
      setValorPassada('');
    }
    const codcliAlvo = selecionados[0]?.codcli ?? titulos[0]?.codcli;
    const elegiveis = titulos.filter(
      (t) => t.codcli === codcliAlvo && String(t.forma_fat) !== '6',
    );
    if (elegiveis.length === 0) {
      toast.error('Nenhum título elegível para marcar (cartão a receber da operadora é recebido isoladamente).');
      return;
    }
    setPassadas([]);
    setSelecionados(elegiveis);
    const temOutroCliente = titulos.some((t) => t.codcli !== codcliAlvo);
    const temCartao = titulos.some((t) => t.codcli === codcliAlvo && String(t.forma_fat) === '6');
    if (temOutroCliente) {
      const nome = elegiveis[0]?.nome_cliente || codcliAlvo;
      toast.info(`Marcados ${elegiveis.length} título(s) de "${nome}". Só é possível receber de um cliente por vez.`);
    } else if (temCartao) {
      toast.info('Títulos de cartão (a receber da operadora) ficaram de fora — recebidos isoladamente.');
    }
  };

  const desmarcarTodos = () => {
    setPassadas([]);
    setSelecionados([]);
  };

  // Abre o histórico de pagamentos (dbfreceb) de um título — igual ao Contas a Receber.
  const abrirHistorico = (t: Titulo) => {
    setHistoricoTitulo(t.nro_doc || t.cod_receb);
    setHistoricoCod(t.cod_receb);
  };

  // Abre o cadastro do cliente (somente leitura). Com código → detalhe direto;
  // sem código → modo busca (qualquer cliente).
  const abrirCliente = (codcli?: string | null, nome?: string | null) => {
    setClienteConsultaNome(nome || '');
    setClienteConsultaCod(codcli ? String(codcli) : null);
    setModalClienteAberto(true);
  };

  // Enfileira o comprovante p/ o Robô de Impressão (imp_tipo='COMPROVANTE').
  const imprimirComprovante = async (autId?: string | null) => {
    if (!autId) return;
    try {
      const resp = await fetch('/api/caixa/imprimir-comprovante', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aut_id: autId }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(json.erro || 'Falha ao enviar o comprovante para impressão.');
      toast.success(
        json.jaNaFila ? 'Comprovante já estava na fila de impressão.' : 'Comprovante enviado para impressão.',
      );
    } catch (e: any) {
      toast.error(e?.message || 'Falha ao enviar o comprovante para impressão.');
    }
  };

  // Pergunta "Deseja imprimir o comprovante?" ao fim do recebimento (fiel ao Delphi).
  // Usa um modal DEDICADO (não o pedirConfirmacao do recebimento) com guarda de Enter,
  // para o Enter que confirmou o recebimento não disparar a impressão sozinho.
  const [comprovanteAutId, setComprovanteAutId] = useState<string | null>(null);
  const perguntarImprimirComprovante = (autId?: string | null) => {
    if (autId) setComprovanteAutId(String(autId));
  };

  // ---- Derivados (somam todos os títulos selecionados) ----
  // Principal pendente = base do recebimento; juros/tarifa são adicionais (cobrados à parte).
  const principalPend = useMemo(() => {
    // Pré-venda: o principal a receber é o total da venda (à vista, sem juros/tarifa)
    if (preVendaSel) return Number(preVendaSel.total || 0);
    return selecionados.reduce((s, t) => {
      const d = dadosMap[t.cod_receb];
      return (
        s +
        (d
          ? Number(d.principalPendente || 0)
          : Math.max(0, Number(t.valor_original || 0) - Number(t.valor_recebido || 0)))
      );
    }, 0);
  }, [selecionados, dadosMap, preVendaSel]);
  const jurosVal = useMemo(
    () => selecionados.reduce((s, t) => s + Number(dadosMap[t.cod_receb]?.juros || 0), 0),
    [selecionados, dadosMap],
  );
  const tarifaVal = useMemo(
    () => selecionados.reduce((s, t) => s + Number(dadosMap[t.cod_receb]?.tarifa || 0), 0),
    [selecionados, dadosMap],
  );
  // Quitação = principal + juros (fiel ao Delphi edtTotal). A TARIFA é OPCIONAL: fora da base de
  // quitação e do "falta"; recebimento à parte. Só o juros é obrigatório amortizar.
  const totalTitulo = principalPend + jurosVal;
  const totalReceber = totalTitulo + tarifaVal; // "A receber" exibido (com tarifa opcional)

  // Rateio do SysCaixa: cada forma cai num balde (principal / tarifa / juros).
  // A Falta conta a partir do Total a Receber (título + juros + tarifa).
  const recTitulos = useMemo(
    () => passadas.filter((p) => bucketDaForma(p.codfpgt) === 'principal').reduce((s, p) => s + p.valor, 0),
    [passadas],
  );
  const recTarifa = useMemo(
    () => passadas.filter((p) => bucketDaForma(p.codfpgt) === 'tarifa').reduce((s, p) => s + p.valor, 0),
    [passadas],
  );
  const recJuros = useMemo(
    () => passadas.filter((p) => bucketDaForma(p.codfpgt) === 'juros').reduce((s, p) => s + p.valor, 0),
    [passadas],
  );
  const recebido = recTitulos; // principal recebido (base da baixa/guard)
  const recebidoTotal = recTitulos + recTarifa + recJuros;
  const recebidoTitulo = recTitulos + recJuros; // conta p/ quitação (tarifa é opcional)
  const falta = Math.max(0, totalTitulo - recebidoTitulo);
  const faltaTarifa = Math.max(0, tarifaVal - recTarifa);
  const faltaJuros = Math.max(0, jurosVal - recJuros);
  const quitado = totalTitulo > 0 && recebidoTitulo >= totalTitulo - 0.005;
  const parcial = recTitulos > 0 && recTitulos < principalPend - 0.005;
  const podeReceber = recebidoTotal > 0;
  // Títulos selecionados cuja fatura está com a nota fiscal pendente (rejeitada/sem autorização).
  const notaPendenteDe = (t: Titulo) =>
    !!dadosMap[t.cod_receb]?.notaPendente ||
    (!!faturado && t.cod_receb === faturado.cod_receb && !faturado.nota.autorizada);
  const titulosNotaPendente = selecionados.filter(notaPendenteDe);

  // ---- Buscar título ----
  // termoArg permite buscar direto por um número (ex.: vindo da consulta de pré-pedidos).
  // Guarda contra o event do onClick={buscar} (só usa termoArg se for string).
  const buscar = async (termoArg?: string) => {
    const termo = (typeof termoArg === 'string' ? termoArg : busca).trim();
    if (!termo) {
      toast.info('Digite o número do documento ou nota para buscar.');
      return;
    }
    try {
      setBuscando(true);
      setSelecionados([]);
      setPassadas([]);
      setPrevendas([]);
      setEmitidas([]);
      setPreVendasSel([]);
      setTitulosPagos([]);
      setFiltroResultado('tudo');
      setFaturado(null);
      // Sem filtro de status: precisa achar tanto pendentes quanto VENCIDOS.
      // O front filtra os já recebidos/cancelados (cancel/rec) logo abaixo.
      const params = new URLSearchParams({
        search: termo,
        // Limite alto: a API ordena pendentes antes de vencidos; com 30 os VENCIDOS ficavam
        // de fora. O Caixa precisa dos vencidos (reordenados abaixo, vencido primeiro).
        limit: '300',
      });
      const resp = await fetch(`/api/contas-receber?${params.toString()}`);
      if (!resp.ok) {
        const e = await resp.json().catch(() => ({}));
        throw new Error(e.erro || `Erro HTTP ${resp.status}`);
      }
      const data = await resp.json();
      const lista: Titulo[] = (data.contas_receber || []).filter(
        (t: Titulo) => t.cancel !== 'S' && t.rec !== 'S'
      );
      // Títulos já QUITADOS (rec='S') — não entram no recebimento, mas ficam disponíveis
      // para consultar o histórico de pagamentos (como no Contas a Receber).
      setTitulosPagos(
        (data.contas_receber || []).filter((t: Titulo) => t.cancel !== 'S' && t.rec === 'S'),
      );
      // Caixa: VENCIDOS primeiro (mais antigos no topo), depois a vencer — ambos por data.
      // Vencido = dt_venc < hoje (data local, sem shift de fuso).
      const hoje = new Date();
      const hojeLocal = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
      const vencStr = (t: Titulo) => String(t.dt_venc || '').slice(0, 10);
      lista.sort((a, b) => {
        const oa = vencStr(a) && vencStr(a) < hojeLocal ? 0 : 1;
        const ob = vencStr(b) && vencStr(b) < hojeLocal ? 0 : 1;
        if (oa !== ob) return oa - ob; // vencidos primeiro
        const dv = vencStr(a).localeCompare(vencStr(b)); // por vencimento asc
        return dv !== 0 ? dv : String(a.nro_doc || a.cod_receb || '').localeCompare(String(b.nro_doc || b.cod_receb || ''));
      });
      // Derivar parcela "i/N": agrupa por fatura (cod_fat) ou prefixo do nro_doc (sem letra final)
      const grupoKey = (t: Titulo) =>
        (t.cod_fat && String(t.cod_fat).trim()) ||
        String(t.nro_doc || '').replace(/[A-Za-z]+$/, '') ||
        t.cod_receb;
      const grupos: Record<string, Titulo[]> = {};
      lista.forEach((t) => {
        const k = grupoKey(t);
        (grupos[k] ||= []).push(t);
      });
      Object.values(grupos).forEach((g) => {
        g.sort((a, b) => String(a.dt_venc || '').localeCompare(String(b.dt_venc || '')));
        g.forEach((t, i) => {
          t.parcelaLabel = g.length > 1 ? `${i + 1}/${g.length}` : '';
        });
      });
      setTitulos(lista);

      // Também busca PRÉ-VENDAS faturáveis (faturar) e vendas JÁ EMITIDAS (reimprimir)
      let pv: PreVenda[] = [];
      let em: Emitida[] = [];
      try {
        const rp = await fetch(`/api/caixa/buscar-prevenda?termo=${encodeURIComponent(termo)}`);
        const dp = await rp.json();
        if (rp.ok) {
          pv = dp.prevendas || [];
          em = dp.emitidas || [];
        }
      } catch {
        /* silencioso: pré-venda/emitida é complemento da busca de título */
      }
      setPrevendas(pv);
      setEmitidas(em);

      if (lista.length === 0 && pv.length === 0 && em.length === 0) {
        toast.info('Nada encontrado (título, pré-venda ou nota) para essa busca.');
      } else if (lista.length === 1 && pv.length === 0) {
        setSelecionados([lista[0]]);
      }
    } catch (err: any) {
      toast.error(`Erro ao buscar: ${err.message}`);
    } finally {
      setBuscando(false);
    }
  };

  // ---- Adicionar passada ----
  const adicionarPassada = () => {
    if (selecionados.length === 0 && !preVendaSel) {
      toast.error('Selecione um título ou pré-venda antes de adicionar o pagamento.');
      return;
    }
    const valor = desmascarar(valorPassada);
    if (!valor || valor <= 0) {
      toast.error('Informe um valor válido.');
      return;
    }
    if (ehCartao && !operadoraSel) {
      toast.error('Selecione a operadora do cartão.');
      return;
    }
    // Regra Delphi: conta financeira é obrigatória em toda forma de pagamento.
    if (!cofId) {
      toast.error('Selecione a Conta Financeira.');
      return;
    }
    // Regra Delphi (btnCreditoConfirmarClick): devolução exige a observação/referência.
    if (ehDevolucao && !obsDevolucao.trim()) {
      toast.error('Informe a observação da devolução.');
      return;
    }
    // Regra Delphi: com Depósito marcado, dinheiro é bloqueado (só cartão/PIX/depósito/boleto).
    if (deposito && forma === 'dinheiro') {
      toast.error('Com Depósito marcado não dá pra receber em dinheiro — use cartão, PIX ou depósito.');
      return;
    }
    // Rateio do SysCaixa: cada balde (principal/tarifa/juros) tem seu próprio saldo.
    const bucket = bucketDaForma(codFpgt);
    const limite =
      bucket === 'tarifa' ? faltaTarifa : bucket === 'juros' ? faltaJuros : principalPend - recTitulos;
    const nomeBucket = bucket === 'tarifa' ? 'a tarifa' : bucket === 'juros' ? 'o juros' : 'o principal';
    const nomeBucketCap = bucket === 'tarifa' ? 'A tarifa' : bucket === 'juros' ? 'O juros' : 'O principal';
    // Tarifa: só depois de existir um pagamento principal (regra Delphi).
    if (bucket === 'tarifa' && recTitulos <= 0.005) {
      toast.error('Adicione o pagamento do título antes da tarifa.');
      return;
    }
    if (limite <= 0.005) {
      toast.error(`${nomeBucketCap} já está coberto.`);
      return;
    }
    if (valor > limite + 0.005) {
      toast.error(`Valor acima do saldo de ${nomeBucket}. Máximo: ${formatarBRL(limite)}.`);
      return;
    }

    const op = operadoras.find((o) => o.codopera === operadoraSel);
    setPassadas((prev) => [
      ...prev,
      {
        id: prev.reduce((m, p) => Math.max(m, p.id), 0) + 1,
        forma,
        codopera: ehCartao ? operadoraSel : undefined,
        descrOperadora: ehCartao ? op?.descr : undefined,
        taxa: ehCartao ? Number(op?.txopera || 0) : 0,
        vezes: ehCartao ? parseInt(vezes) || 1 : 1,
        valor,
        cvnsu: ehCartao ? cvnsu.trim() || undefined : undefined,
        autorizacao: ehCartao ? autorizacao.trim() || undefined : undefined,
        cofId: Number(cofId),
        cofDescricao: contasFin.find((cf) => String(cf.cof_id) === String(cofId))?.cof_descricao,
        codfpgt: codFpgt,
        obs: ehDevolucao ? obsDevolucao.trim() : undefined,
      },
    ]);
    // limpar campos da passada
    setValorPassada('');
    setCvnsu('');
    setAutorizacao('');
    setObsDevolucao('');
  };

  const removerPassada = (id: number) =>
    setPassadas((prev) => prev.filter((p) => p.id !== id));

  // ---- Receber e dar baixa (motor novo, com simulação) ----
  const receberEDarBaixa = async () => {
    if (selecionados.length === 0) return;
    if (passadas.length === 0) {
      toast.error('Adicione ao menos uma forma de pagamento.');
      return;
    }
    if (!codConta.trim()) {
      toast.error('Informe a conta do operador.');
      return;
    }

    // Regra do Caixa (UniCaixa.bbtnSalvarClick): SEMPRE amortizar o juros. Não pode baixar o
    // principal deixando juros pendente — o juros do atraso entra integral.
    if (
      jurosVal > 0.005 &&
      (recJuros <= 0.005 || (recTitulos > 0.005 && recJuros < jurosVal - 0.005))
    ) {
      toast.error('Você deve sempre amortizar o juros. O restante baixar do valor principal.');
      return;
    }

    // Se o PRINCIPAL não é totalmente coberto, o título fica ABERTO (parcial) — confirma no salvamento real.
    if (!simular && recTitulos < principalPend - 0.005) {
      const ok = window.confirm(
        'O valor recebido é MENOR que o valor total do título.\n' +
          'Com esse valor o título permanecerá ABERTO (recebido parcial).\n\n' +
          'Deseja continuar mesmo assim?',
      );
      if (!ok) return;
    }

    setSalvando(true);
    setPrevia(null);
    setErroOperacao(null);
    try {
      // juros/tarifa efetivamente lançados (baldes) rateados por título (proporcional ao valor de cada um).
      const titulosPayload = selecionados.map((t) => {
        const dTarifa = Number(dadosMap[t.cod_receb]?.tarifa || 0);
        const dJuros = Number(dadosMap[t.cod_receb]?.juros || 0);
        return {
          cod_receb: t.cod_receb,
          principalPendente: Number(
            dadosMap[t.cod_receb]?.principalPendente ??
              Math.max(0, Number(t.valor_original || 0) - Number(t.valor_recebido || 0)),
          ),
          juros: jurosVal > 0 ? Math.round(dJuros * (recJuros / jurosVal) * 100) / 100 : 0,
          tarifa: tarifaVal > 0 ? Math.round(dTarifa * (recTarifa / tarifaVal) * 100) / 100 : 0,
        };
      });
      // pagamentos = SÓ as formas de principal (tarifa/juros vão pelos escalares acima).
      const pagamentosPrincipal = passadas
        .filter((p) => bucketDaForma(p.codfpgt) === 'principal')
        .map((p) => ({
          forma: p.forma,
          valor: p.valor,
          codopera: p.codopera,
          vezes: p.vezes,
          cvnsu: p.cvnsu,
          autorizacao: p.autorizacao,
          cof_id: p.cofId,
          tipo: p.codfpgt,
          obs: p.obs, // devolução: vai p/ dbfreceb.nome
        }));
      const resp = await fetch('/api/caixa/receber', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          titulos: titulosPayload,
          dataPgto,
          cod_conta: codConta.trim(),
          username,
          dryRun: simular,
          pagamentos: pagamentosPrincipal,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.detalhes || data.erro || 'Erro no recebimento');

      if (data.simulado) {
        setPrevia(data);
        toast.info('Simulação concluída — nada foi gravado.');
      } else {
        toast.success('Recebimento efetuado!');
        // Registra os movimentos de RECEBIMENTO na sessão aberta (auditoria + saldo da gaveta).
        // Falha aqui não desfaz a baixa: o movimento é só a camada de caixa (não gate).
        try {
          await registrarRecebimento({
            filial: user?.filial || '',
            cod_conta: codConta.trim(),
            operador: username,
            movimentos: passadas.map((p) => ({
              forma_pagamento: MAP_FORMA_SESSAO[p.forma],
              valor: p.valor,
              referencia: titulosPayload.map((t) => t.cod_receb).join(','),
            })),
          });
          await sessaoCaixa.refresh();
        } catch {
          /* silencioso: a baixa já foi confirmada */
        }
        setPassadas([]);
        setPrevia(null);
        await buscarNovamente(selecionados.map((t) => t.cod_receb));
        // Fiel ao Delphi: ao finalizar, pergunta se quer imprimir o comprovante.
        if (data.aut_id) perguntarImprimirComprovante(data.aut_id);
        else toast.warning('Recebimento gravado, mas o comprovante não foi gerado. Não há o que imprimir.');
      }
    } catch (err: any) {
      toast.error(`Erro ao receber: ${err.message}`);
      setErroOperacao({ msg: err.message || 'Erro ao receber.', retry: () => receberEDarBaixa() });
    } finally {
      setSalvando(false);
    }
  };

  // Recarrega os títulos após a baixa (remove os quitados, atualiza os parciais)
  const buscarNovamente = async (codRecebs: string[]) => {
    for (const codReceb of codRecebs) {
      try {
        const resp = await fetch(`/api/contas-receber/${codReceb}`);
        if (!resp.ok) {
          setSelecionados((prev) => prev.filter((t) => t.cod_receb !== codReceb));
          setTitulos((prev) => prev.filter((t) => t.cod_receb !== codReceb));
          continue;
        }
        const atualizado = tituloDaApi(await resp.json());
        // Quitado sai da seleção/lista; parcial permanece atualizado
        setSelecionados((prev) =>
          atualizado.rec === 'S'
            ? prev.filter((x) => x.cod_receb !== codReceb)
            : prev.map((x) => (x.cod_receb === codReceb ? atualizado : x)),
        );
        setTitulos((prev) =>
          prev.map((x) => (x.cod_receb === codReceb ? atualizado : x)).filter((x) => x.rec !== 'S'),
        );
      } catch {
        /* silencioso: baixa já foi confirmada */
      }
    }
  };

  // Selecionar/desmarcar pré-venda (multi, MESMO cliente) — exclusivo com títulos.
  // Vários pré-pedidos do mesmo cliente são agrupados numa única fatura/NF.
  // Busca os detalhes de cada venda (itens + total REAL da fatura = totalGeral).
  const selecionarPreVenda = async (pv: PreVenda) => {
    const jaSel = preVendasSel.some((x) => x.codvenda === pv.codvenda);
    if (jaSel) {
      setPreVendasSel((prev) => prev.filter((x) => x.codvenda !== pv.codvenda));
      return;
    }
    // Regra do caixa (Delphi): só pré-pedidos do MESMO cliente podem ser agrupados.
    if (preVendasSel.length > 0 && preVendasSel[0].codcli !== pv.codcli) {
      toast.error(`Só é possível agrupar pré-pedidos do MESMO cliente. Este é de "${pv.nome_cliente || pv.codcli}".`);
      return;
    }
    // receber título e faturar pré-venda são exclusivos
    setSelecionados([]);
    setPassadas([]);
    setPrevia(null);
    // adiciona otimista; se o detalhe falhar, desfaz
    setPreVendasSel((prev) => [...prev, pv]);
    if (preVendaDetalhesMap[pv.codvenda]) return; // detalhe já em cache
    try {
      // por codvenda (exato): o nrovenda de um pedido pode ser o codvenda de outra venda
      const r = await fetch(`/api/faturamento/detalhes-venda?codvenda=${encodeURIComponent(pv.codvenda)}`);
      const d = await r.json();
      if (r.ok && d?.resumoFinanceiro) {
        // usa o total da FATURA (totalGeral) — pode diferir do total da lista
        const totalFat = Number(d.resumoFinanceiro.totalGeral ?? pv.total);
        setPreVendaDetalhesMap((m) => ({
          ...m,
          [pv.codvenda]: { dbclien: d.dbclien, dbvenda: d.dbvenda, dbitvenda: d.dbitvenda, resumoFinanceiro: d.resumoFinanceiro },
        }));
        // garante que o total exibido do item bata com a fatura
        setPreVendasSel((prev) => prev.map((x) => (x.codvenda === pv.codvenda ? { ...x, total: totalFat } : x)));
      } else {
        toast.error('Não foi possível carregar os itens da pré-venda.');
        setPreVendasSel((prev) => prev.filter((x) => x.codvenda !== pv.codvenda)); // desfaz
      }
    } catch {
      toast.error('Erro ao carregar a pré-venda.');
      setPreVendasSel((prev) => prev.filter((x) => x.codvenda !== pv.codvenda));
    }
  };

  // Passo 1 do caixa (fiel ao Delphi — Avançar): FATURAR + título RECIBO em aberto + emitir NF.
  // Se a nota falhar a fatura NÃO é desfeita: fica o aviso com "Reenviar nota". O recebimento
  // é o passo 2, sobre o título gerado (mesmo fluxo de "Receber e dar baixa" de qualquer título).
  const faturarEEmitir = async () => {
    if (!preVendaSel) return;
    if (!preVendaDetalhes) {
      toast.error('Aguarde carregar os dados da pré-venda.');
      return;
    }
    if (!codConta.trim()) {
      toast.error('Sem conta de operador.');
      return;
    }
    const codvendas = preVendasSel.map((x) => x.codvenda);
    const nrovendas = preVendasSel.map((x) => x.nrovenda);
    setSalvando(true);
    setProgresso('Iniciando…');
    setErroOperacao(null);
    try {
      const r = await faturarEEmitirNota({
        detalhes: preVendaDetalhes,
        codvendas, // agrupa todas numa única fatura/NF
        codConta: codConta.trim(),
        onStep: setProgresso,
      });
      // Daqui em diante a fatura EXISTE: os pré-pedidos saem da lista (já faturados).
      setPreVendasSel([]);
      setPrevendas((prev) => prev.filter((p) => !codvendas.includes(p.codvenda)));
      setPassadas([]);
      setFaturado({ codfat: r.codfat, cod_receb: r.cod_receb, valorTitulo: r.valorTitulo, nrovendas, nota: r.nota });

      // Carrega o título gerado como selecionado → libera o Recebimento.
      if (r.cod_receb) {
        try {
          const resp = await fetch(`/api/contas-receber/${r.cod_receb}`);
          if (resp.ok) {
            const t = tituloDaApi(await resp.json());
            setTitulos((prev) => [t, ...prev.filter((x) => x.cod_receb !== t.cod_receb)]);
            setSelecionados([t]);
            setValorPassada(formatarDecimalBR(r.valorTitulo));
          }
        } catch {
          /* o operador pode buscar o título pelo número */
        }
      }

      if (r.nota.autorizada) {
        toast.success(`Fatura ${r.codfat} · ${r.nota.nomeDoc} autorizada. Receba o pagamento.`);
      } else {
        toast.warning(`Fatura ${r.codfat} gravada, mas a ${r.nota.nomeDoc} não foi autorizada.`);
      }
      if (!r.cod_receb) {
        setErroOperacao({
          msg: `Fatura ${r.codfat} gravada, mas o título a receber não foi localizado. Busque pela fatura/cliente antes de receber.`,
        });
      }
    } catch (err: any) {
      // Só chega aqui se a FATURA não foi gravada (nada foi criado) — pode tentar de novo.
      toast.error(`Erro: ${err.message}`);
      setErroOperacao({ msg: err.message || 'Erro ao faturar.', retry: () => faturarEEmitir() });
    } finally {
      setSalvando(false);
      setProgresso(null);
    }
  };

  // Reenviar a nota da fatura mantida (rejeição/timeout). Não refatura nada.
  const reenviarNota = async () => {
    if (!faturado) return;
    setReenviando(true);
    setProgresso('Reenviando a nota…');
    try {
      let nota: ResultadoNota;
      try {
        nota = await emitirNotaDaFatura({ codfat: faturado.codfat, onStep: setProgresso });
      } catch (e: any) {
        nota = { ...faturado.nota, autorizada: false, motivo: e?.message || 'Falha ao emitir a nota.' };
      }
      setFaturado((f) => (f ? { ...f, nota } : f));
      setRefetchDados((x) => x + 1); // atualiza o aviso de "nota pendente" do título
      if (nota.autorizada) toast.success(`${nota.nomeDoc} autorizada.`);
      else toast.error(`${nota.nomeDoc} não autorizada: ${nota.motivo || 'erro na SEFAZ'}`);
    } finally {
      setReenviando(false);
      setProgresso(null);
    }
  };

  // Reimprimir: abre o PDF para VISUALIZAR; só imprime se confirmar (pode querer só conferir)
  const verReimprimir = async (em: Emitida) => {
    try {
      const r = await fetch(`/api/faturamento/pdf-nota?codfat=${encodeURIComponent(em.codfat)}`);
      const d = await r.json();
      if (!r.ok || !d.pdfBase64) throw new Error(d.error || 'PDF da nota não encontrado.');
      const bin = atob(d.pdfBase64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      setNotaView({ url, titulo: `${d.tipoDocumento || 'NF'} nº ${em.nrodoc} — ${em.nome_cliente}` });
    } catch (e: any) {
      toast.error(`Não foi possível abrir a nota: ${e.message}`);
    }
  };

  const fecharNota = () => {
    if (notaView) URL.revokeObjectURL(notaView.url);
    setNotaView(null);
  };

  const imprimirNota = () => {
    if (!notaView) return;
    pedirConfirmacao(
      () => {
        // Impressão via iframe oculto (o QZ Tray silencioso entra aqui depois).
        setImprimindo(true);
        const iframe = document.createElement('iframe');
        iframe.style.display = 'none';
        iframe.src = notaView.url;
        iframe.onload = () => {
          try {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
          } catch {
            /* ignore */
          }
          setTimeout(() => {
            iframe.remove();
            setImprimindo(false);
          }, 1000);
        };
        document.body.appendChild(iframe);
      },
      { title: 'Imprimir nota', message: 'Enviar a nota para a impressora?', type: 'info' },
    );
  };

  // Data-only (DATE) sem shift de fuso: 'YYYY-MM-DD'|ISO -> 'DD/MM/YYYY'.
  // new Date(iso) interpreta como UTC e recua 1 dia em America/Manaus (UTC-4) — venc aparecia -1.
  const fmtData = (d: string | null) => {
    if (!d) return '-';
    const [y, m, dd] = String(d).slice(0, 10).split('-');
    if (y && m && dd) return `${dd}/${m}/${y}`;
    const dt = new Date(d);
    return isNaN(dt.getTime()) ? d : dt.toLocaleDateString('pt-BR');
  };

  // Badge de status igual à Contas a Receber (vencido vermelho, pendente âmbar, parcial azul).
  const statusChip = (s?: string | null): { t: string; c: string } | null => {
    switch (s) {
      case 'vencido':
        return { t: 'Vencido', c: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300' };
      case 'pendente':
        return { t: 'Pendente', c: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300' };
      case 'recebido_parcial':
        return { t: 'Parcial', c: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300' };
      default:
        return null;
    }
  };

  // ================= RENDER =================
  return (
    <div className="h-full flex flex-col flex-grow border border-gray-300 bg-white dark:bg-slate-900 dark:border-slate-700">
      {/* Barra superior */}
      <div className="flex items-center gap-4 flex-wrap px-4 py-3 border-b border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-800">
        <div className="flex items-center gap-2 font-bold">
          <span className="w-8 h-8 rounded-md bg-blue-600 text-white grid place-items-center font-black">
            M
          </span>
          <div className="leading-tight">
            <div>CAIXA</div>
            <div className="text-[10px] uppercase tracking-widest text-gray-400 font-semibold -mt-0.5">
              Melo · Distribuidora de Peças
            </div>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-6 flex-wrap text-sm">
          <button
            type="button"
            onClick={() => abrirCliente(null)}
            className="inline-flex items-center gap-1.5 text-sm font-semibold rounded-lg px-3 py-2 border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-gray-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 transition"
            title="Consultar cadastro de qualquer cliente (somente consulta)"
          >
            <User size={15} /> Cliente
          </button>
          <button
            type="button"
            onClick={() => setModalPrePedidosAberto(true)}
            className="inline-flex items-center gap-1.5 text-sm font-semibold rounded-lg px-3 py-2 border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-gray-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 transition"
            title="Consultar pré-pedidos (somente consulta)"
          >
            <ShoppingCart size={15} /> Pré-Pedidos
          </button>
          {podeRelDiarioAvista && (
            <button
              type="button"
              onClick={() => setModalRelDiarioAberto(true)}
              className="inline-flex items-center gap-1.5 text-sm font-semibold rounded-lg px-3 py-2 border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-gray-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 transition"
              title="Relatório Títulos Diário à Vista"
            >
              <FileText size={15} /> Diário à Vista
            </button>
          )}
          {podeMinhasFaturas && (
            <button
              type="button"
              onClick={() => setMinhasFaturasAberto(true)}
              className="inline-flex items-center gap-1.5 text-sm font-semibold rounded-lg px-3 py-2 border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-gray-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 transition"
              title="Faturas criadas por você: status da nota, motivo do erro/rejeição e reemissão"
            >
              <Receipt size={15} /> Minhas Faturas
            </button>
          )}
          <div>
            <div className="text-[10px] uppercase tracking-wide text-gray-400">Operador</div>
            <div className="font-semibold">{username}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wide text-gray-400">Filial</div>
            <div className="font-semibold">{user?.filial || '-'}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wide text-gray-400">Data</div>
            <div className="font-semibold tabular-nums">
              {new Date().toLocaleDateString('pt-BR')}
            </div>
          </div>
        </div>
      </div>

      <main className="flex-1 overflow-auto p-4">
        <div className="w-full max-w-[1700px] mx-auto">
          {/* NOVO: barra de abertura/fechamento — encaixa em cima, não altera o recebimento */}
          {codConta && !sessaoCaixa.indisponivel && (
            <CaixaSessaoBar
              s={sessaoCaixa}
              filial={user?.filial || ''}
              codConta={codConta}
              operador={username}
            />
          )}

          {/* Erro persistente da última operação (ex.: rejeição de NF-e) — o toast some,
              aqui o operador vê o motivo e pode REENVIAR sem reconfigurar. */}
          {erroOperacao && (
            <div className="mb-4 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 p-3 flex items-start gap-3">
              <AlertTriangle size={18} className="text-red-600 dark:text-red-400 mt-0.5 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-red-700 dark:text-red-300">Última operação rejeitada</div>
                <div className="text-sm text-red-700 dark:text-red-300 break-words whitespace-pre-wrap mt-0.5">{erroOperacao.msg}</div>
                <div className="flex items-center gap-2 mt-2">
                  {erroOperacao.retry && (
                    <button
                      type="button"
                      onClick={() => { const r = erroOperacao.retry; setErroOperacao(null); r?.(); }}
                      disabled={salvando}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold rounded-lg px-3 py-1.5 bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
                    >
                      <Loader2 size={14} className={salvando ? 'animate-spin' : 'hidden'} /> Tentar novamente
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => navigator.clipboard?.writeText(erroOperacao.msg).then(() => toast.success('Erro copiado.')).catch(() => {})}
                    className="text-xs font-semibold rounded-lg px-3 py-1.5 border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/30"
                  >
                    Copiar
                  </button>
                </div>
              </div>
              <button type="button" onClick={() => setErroOperacao(null)} title="Fechar" className="text-red-400 hover:text-red-600 shrink-0">
                <X size={18} />
              </button>
            </div>
          )}

          {/* Nota não autorizada — padrão Delphi: a fatura e o título FICAM; reenvia só a nota.
              O recebimento continua liberado (só avisa). */}
          {faturado && !faturado.nota.autorizada && (
            <div className="mb-4 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 p-3 flex items-start gap-3">
              <AlertTriangle size={18} className="text-red-600 dark:text-red-400 mt-0.5 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-red-700 dark:text-red-300">
                  {faturado.nota.nomeDoc} não autorizada — fatura {faturado.codfat} mantida
                </div>
                <div className="text-sm text-red-700 dark:text-red-300 break-words whitespace-pre-wrap mt-0.5">
                  {faturado.nota.status ? `(${faturado.nota.status}) ` : ''}
                  {faturado.nota.motivo || 'erro na SEFAZ'}
                </div>
                <div className="text-xs text-red-700 dark:text-red-300 mt-1">
                  A fatura <b>não foi desfeita</b>. Corrija e reenvie a nota desta mesma fatura.
                </div>
                <div className="flex items-center gap-2 mt-2">
                  <button
                    type="button"
                    onClick={reenviarNota}
                    disabled={reenviando || salvando || !pode('reenviar-nota')}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold rounded-lg px-3 py-1.5 bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
                  >
                    <Loader2 size={14} className={reenviando ? 'animate-spin' : 'hidden'} />
                    {reenviando ? progresso || 'Reenviando…' : 'Reenviar nota'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      navigator.clipboard
                        ?.writeText(`${faturado.nota.status || ''} ${faturado.nota.motivo || ''}`.trim())
                        .then(() => toast.success('Erro copiado.'))
                        .catch(() => {})
                    }
                    className="text-xs font-semibold rounded-lg px-3 py-1.5 border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/30"
                  >
                    Copiar
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="relative">
            {/* Véu de bloqueio enquanto o caixa não está aberto (gate visual do recebimento) */}
            {caixaGate && (
              <div className="absolute inset-0 z-20 flex items-center justify-center rounded-xl bg-white/60 dark:bg-slate-900/70 backdrop-blur-[1.5px]">
                <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 shadow-lg rounded-2xl px-7 py-6 text-center max-w-sm">
                  <div className="text-3xl">🔒</div>
                  <div className="font-bold mt-1.5">
                    {sessaoCaixa.emFechamento ? 'Caixa em fechamento' : 'Caixa fechado'}
                  </div>
                  <div className="text-sm text-gray-500 mt-1">
                    {sessaoCaixa.emFechamento
                      ? 'Conclua a conferência (Continuar fechamento) ou cancele para voltar a receber.'
                      : 'Abra o caixa (com o fundo de troco) para iniciar o recebimento.'}
                  </div>
                </div>
              </div>
            )}
            <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-5 items-start">
          {/* ---- COLUNA ESQUERDA: Documento ---- */}
          <div className="space-y-4">
            <section className="rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-sm">
              <h2 className="text-xs uppercase tracking-wider text-gray-500 font-bold px-4 py-3 border-b border-gray-200 dark:border-slate-700 flex items-center gap-2">
                <FileText size={14} /> Documento
              </h2>
              <div className="p-4">
                <div className="flex gap-2">
                  <Input
                    value={busca}
                    onChange={(e) => {
                      const v = e.target.value;
                      setBusca(v);
                      // Ao limpar o filtro, some com a lista e a seleção (não deixa resultado velho).
                      if (!v.trim()) {
                        setTitulos([]);
                        setTitulosPagos([]);
                        setSelecionados([]);
                        setPrevendas([]);
                        setEmitidas([]);
                        setPreVendasSel([]);
                      }
                    }}
                    onKeyDown={(e) => e.key === 'Enter' && buscar()}
                    placeholder="Nº do documento, nota, nome ou código do cliente"
                    className="h-11 font-mono tracking-wide"
                    aria-label="Número do documento ou nota fiscal"
                  />
                  <DefaultButton
                    text={buscando ? 'Buscando...' : 'Buscar'}
                    icon={buscando ? <Loader2 className="animate-spin" size={16} /> : <Search size={16} />}
                    onClick={buscar}
                    variant="primary"
                  />
                </div>

                {/* Filtro Tudo / Títulos / Pré-Pedidos — aparece quando há os dois tipos */}
                {(titulos.length > 0 || prevendas.length > 0) && (
                  <div className="mt-3 inline-flex rounded-lg border border-gray-200 dark:border-slate-700 overflow-hidden text-xs font-semibold">
                    {([
                      { k: 'tudo', label: `Tudo (${titulos.length + prevendas.length})` },
                      { k: 'titulos', label: `Títulos (${titulos.length})` },
                      { k: 'prevendas', label: `Pré-Pedidos (${prevendas.length})` },
                    ] as const).map((op) => (
                      <button
                        key={op.k}
                        type="button"
                        onClick={() => setFiltroResultado(op.k)}
                        className={`px-3 py-1.5 transition-colors ${
                          filtroResultado === op.k
                            ? 'bg-blue-600 text-white'
                            : 'bg-white dark:bg-slate-900 text-gray-600 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {op.label}
                      </button>
                    ))}
                  </div>
                )}

                {/* Resultados — seleção MÚLTIPLA (marque os títulos a receber) */}
                {filtroResultado !== 'prevendas' && titulos.length > 0 && (
                  <div className="mt-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[10px] uppercase tracking-wide text-gray-400">
                        {titulos.length} título(s) — marque os que vai receber
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={marcarTodos}
                          className="text-[11px] font-medium px-2 py-0.5 rounded border border-blue-200 dark:border-blue-800 text-[#347AB6] dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors"
                        >
                          Marcar todos
                        </button>
                        <button
                          type="button"
                          onClick={desmarcarTodos}
                          disabled={selecionados.length === 0}
                          className="text-[11px] font-medium px-2 py-0.5 rounded border border-gray-200 dark:border-slate-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          Desmarcar todos
                        </button>
                      </div>
                    </div>
                    {titulos.map((t) => {
                      const sel = estaSelecionado(t);
                      const d = dadosMap[t.cod_receb];
                      const principal = d
                        ? Number(d.principalPendente || 0)
                        : Number(t.valor_original || 0) - Number(t.valor_recebido || 0);
                      return (
                        <div key={t.cod_receb} className="flex items-stretch gap-1">
                        <button
                          onClick={() => toggleTitulo(t)}
                          className={`flex-1 min-w-0 text-left flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors ${
                            sel
                              ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40'
                              : 'border-gray-200 dark:border-slate-700 hover:border-blue-400'
                          }`}
                        >
                          <input type="checkbox" readOnly checked={sel} className="pointer-events-none" />
                          <span className="flex flex-col leading-tight min-w-[128px]">
                            <span className="font-mono">
                              {t.nro_doc || t.cod_receb}
                              {t.parcelaLabel && (
                                <span className="ml-1 text-[10px] text-blue-600 font-bold">{t.parcelaLabel}</span>
                              )}
                            </span>
                            <span className="flex items-center gap-1.5">
                              <span className={`text-[11px] ${t.status === 'vencido' ? 'text-red-600 font-semibold' : 'text-gray-400'}`}>
                                venc {fmtData(t.dt_venc)}
                              </span>
                              {(() => {
                                const chip = statusChip(t.status);
                                return chip ? (
                                  <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${chip.c}`}>{chip.t}</span>
                                ) : null;
                              })()}
                              {notaPendenteDe(t) && (
                                <span
                                  title={dadosMap[t.cod_receb]?.notaMotivo || 'Nota fiscal da fatura não autorizada'}
                                  className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300"
                                >
                                  NOTA PENDENTE
                                </span>
                              )}
                            </span>
                          </span>
                          <span className="truncate flex-1 text-gray-500">
                            {t.nome_cliente}
                            {t.codcli && <span className="text-gray-400"> - {t.codcli}</span>}
                          </span>
                          {d && Number(d.juros) > 0 && (
                            <span className="text-[11px] text-amber-600">+j {formatarBRL(Number(d.juros))}</span>
                          )}
                          <span className="font-mono tabular-nums font-semibold">{formatarBRL(principal)}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => abrirCliente(t.codcli, t.nome_cliente)}
                          title="Ver cadastro do cliente"
                          className="shrink-0 w-9 inline-flex items-center justify-center rounded-lg border border-gray-200 dark:border-slate-700 text-gray-400 hover:text-blue-600 hover:border-blue-400"
                        >
                          <User size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => abrirHistorico(t)}
                          title="Histórico de pagamentos"
                          className="shrink-0 w-9 inline-flex items-center justify-center rounded-lg border border-gray-200 dark:border-slate-700 text-gray-400 hover:text-blue-600 hover:border-blue-400"
                        >
                          <History size={15} />
                        </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Títulos JÁ PAGOS (quitados) — somente consulta do histórico */}
                {titulosPagos.length > 0 && filtroResultado !== 'prevendas' && (
                  <div className="mt-3 space-y-1">
                    <div className="text-[10px] uppercase tracking-wide text-gray-400">
                      {titulosPagos.length} título(s) já pago(s) — consulte o histórico
                    </div>
                    {titulosPagos.map((t) => (
                      <div
                        key={t.cod_receb}
                        className="flex items-center gap-2 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20 px-3 py-2 text-sm"
                      >
                        <span className="flex flex-col leading-tight min-w-[128px]">
                          <span className="font-mono">{t.nro_doc || t.cod_receb}</span>
                          <span className="text-[11px] text-gray-400">venc {fmtData(t.dt_venc)}</span>
                        </span>
                        <span className="truncate flex-1 text-gray-500">
                          {t.nome_cliente}
                          {t.codcli && <span className="text-gray-400"> - {t.codcli}</span>}
                        </span>
                        <span className="shrink-0 text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                          PAGO
                        </span>
                        <span className="font-mono tabular-nums font-semibold">{formatarBRL(Number(t.valor_original || 0))}</span>
                        <button
                          type="button"
                          onClick={() => abrirCliente(t.codcli, t.nome_cliente)}
                          title="Ver cadastro do cliente"
                          className="shrink-0 w-8 h-8 inline-flex items-center justify-center rounded-lg border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/30"
                        >
                          <User size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => abrirHistorico(t)}
                          title="Histórico de pagamentos"
                          className="shrink-0 inline-flex items-center gap-1.5 text-xs font-semibold rounded-lg px-2.5 py-1.5 border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/30"
                        >
                          <History size={14} /> Histórico
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Pré-vendas faturáveis — selecione um ou mais e clique em "Faturar e emitir nota" */}
                {filtroResultado !== 'titulos' && prevendas.length > 0 && (
                  <div className="mt-3 space-y-1">
                    <div className="text-[10px] uppercase tracking-wide text-gray-400">
                      {prevendas.length} pré-venda(s) a faturar — selecione um ou mais (mesmo cliente)
                    </div>
                    {prevendas.map((pv) => {
                      const sel = preVendasSel.some((x) => x.codvenda === pv.codvenda);
                      // desabilita os de outro cliente quando já há seleção
                      const outroCliente = preVendasSel.length > 0 && preVendasSel[0].codcli !== pv.codcli;
                      return (
                        <button
                          key={pv.codvenda}
                          onClick={() => selecionarPreVenda(pv)}
                          disabled={outroCliente}
                          title={outroCliente ? 'Outro cliente — só é possível agrupar pré-pedidos do mesmo cliente' : undefined}
                          className={`w-full text-left flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors ${
                            sel
                              ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40'
                              : outroCliente
                              ? 'border-gray-200 dark:border-slate-700 opacity-40 cursor-not-allowed'
                              : 'border-emerald-200 dark:border-emerald-800 hover:border-emerald-400'
                          }`}
                        >
                          <input type="checkbox" readOnly checked={sel} className="pointer-events-none accent-emerald-600" />
                          <span className="flex flex-col leading-tight min-w-[120px]">
                            <span className="font-mono">{pv.nrovenda}</span>
                            <span className="text-[11px] text-gray-400">
                              {fmtData(pv.data)} · {pv.doc && pv.doc.replace(/\D/g, '').length > 11 ? 'NF-e' : 'NFC-e'}
                            </span>
                          </span>
                          <span className="truncate flex-1 text-gray-600 dark:text-gray-300">
                            {pv.nome_cliente}
                            {pv.codcli && <span className="text-gray-400"> - {pv.codcli}</span>}
                          </span>
                          <span className="font-mono tabular-nums font-semibold">{formatarBRL(pv.total)}</span>
                        </button>
                      );
                    })}
                    {preVendasSel.length > 0 && (
                      <div className="pt-2 space-y-2">
                        <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                          Faturando <b>{preVendasSel.length}</b> pré-pedido(s) de{' '}
                          <b>{preVendasSel[0].nome_cliente || preVendasSel[0].codcli}</b> — total{' '}
                          <b>{formatarBRL(Number(preVendaSel?.total || 0))}</b> numa única nota. Clique em{' '}
                          <b>Faturar e emitir nota</b>; o recebimento é liberado em seguida.
                        </p>
                        <DefaultButton
                          text={salvando ? progresso || 'Processando...' : 'Faturar e emitir nota'}
                          icon={salvando ? <Loader2 className="animate-spin" size={16} /> : <FileText size={16} />}
                          onClick={() =>
                            preVendaSel &&
                            pedirConfirmacao(faturarEEmitir, {
                              title: 'Faturar e emitir nota',
                              message:
                                preVendasSel.length > 1
                                  ? `FATURAR ${preVendasSel.length} pré-pedidos de ${preVendaSel.nome_cliente} (${preVendasSel
                                      .map((x) => x.nrovenda)
                                      .join(', ')}) numa ÚNICA nota de ${formatarBRL(Number(preVendaSel.total || 0))} e emitir?`
                                  : `FATURAR a pré-venda ${preVendaSel.nrovenda} (${preVendaSel.nome_cliente}) de ${formatarBRL(
                                      Number(preVendaSel.total || 0),
                                    )} e emitir a nota?`,
                              type: 'info',
                            })
                          }
                          variant="primary"
                          disabled={salvando || !preVendaDetalhes || !pode('faturar-e-emitir-nota')}
                          className="w-full h-11"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Fatura gerada no caixa (passo 1) — situação da nota */}
                {faturado && (
                  <div
                    className={`mt-3 rounded-lg border px-3 py-2 text-sm flex items-center gap-3 ${
                      faturado.nota.autorizada
                        ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30'
                        : 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30'
                    }`}
                  >
                    {faturado.nota.autorizada ? (
                      <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
                    ) : (
                      <AlertTriangle size={18} className="text-amber-600 shrink-0" />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold">
                        Fatura <span className="font-mono">{faturado.codfat}</span>
                        {faturado.nota.autorizada ? (
                          <>
                            {' '}
                            · {faturado.nota.nomeDoc}{' '}
                            {faturado.nota.numero && <span className="font-mono">{faturado.nota.numero}</span>} autorizada
                          </>
                        ) : (
                          <> · {faturado.nota.nomeDoc} pendente</>
                        )}
                      </div>
                      <div className="text-[11px] text-gray-500 truncate">
                        Pré-pedido(s) {faturado.nrovendas.join(', ')}
                        {faturado.cod_receb && <> · título {faturado.cod_receb} em aberto ({formatarBRL(faturado.valorTitulo)})</>}
                      </div>
                    </div>
                    {faturado.nota.autorizada && (
                      <button
                        type="button"
                        onClick={() =>
                          verReimprimir({
                            nrovenda: faturado.nrovendas.join(', '),
                            codcli: selecionados[0]?.codcli || '',
                            nome_cliente: selecionados[0]?.nome_cliente || '',
                            data: '',
                            codfat: faturado.codfat,
                            nrodoc: faturado.nota.numero || '',
                            chave: faturado.nota.chaveAcesso || '',
                            modelo: faturado.nota.modelo,
                          })
                        }
                        className="shrink-0 inline-flex items-center gap-1.5 text-xs font-semibold rounded-lg px-2.5 py-1.5 border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/30"
                      >
                        <Printer size={14} /> DANFE
                      </button>
                    )}
                  </div>
                )}

                {/* Vendas já faturadas — reimprimir a nota */}
                {emitidas.length > 0 && (
                  <div className="mt-3 space-y-1">
                    <div className="text-[10px] uppercase tracking-wide text-gray-400">
                      {emitidas.length} nota(s) já emitida(s)
                    </div>
                    {emitidas.map((em) => (
                      <div
                        key={em.codfat}
                        className="w-full flex items-center gap-2 rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/40 dark:bg-blue-950/20 px-3 py-2 text-sm"
                      >
                        <span className="flex flex-col leading-tight min-w-[120px]">
                          <span className="font-mono">{em.nrovenda}</span>
                          <span className="text-[11px] text-gray-400">
                            {em.modelo === '65' ? 'NFC-e' : 'NF-e'} nº {em.nrodoc}
                          </span>
                        </span>
                        <span className="truncate flex-1 text-gray-600 dark:text-gray-300">
                          {em.nome_cliente}
                          {em.codcli && <span className="text-gray-400"> - {em.codcli}</span>}
                        </span>
                        <span className="shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                          ✓ emitida
                        </span>
                        <button
                          onClick={() => verReimprimir(em)}
                          className="shrink-0 inline-flex items-center gap-1.5 font-semibold text-xs rounded-lg px-3 py-1.5 border border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/30"
                        >
                          Ver / Reimprimir
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Resumo dos selecionados */}
                {selecionados.length > 0 && (
                  <div className="mt-4">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3">
                      <Campo label="Títulos" valor={String(selecionados.length)} />
                      <Campo
                        label="Cliente"
                        valor={`${selecionados[0]?.nome_cliente || '-'}${
                          selecionados[0]?.codcli ? ' - ' + selecionados[0].codcli : ''
                        }`}
                      />
                      <Campo label="Principal" valor={formatarBRL(principalPend)} mono />
                      <Campo label="A receber" valor={formatarBRL(totalReceber)} mono big />
                    </div>

                    <table className="w-full mt-4 text-sm border-collapse">
                      <thead>
                        <tr className="text-[10px] uppercase tracking-wide text-gray-400 text-left">
                          <th className="py-2 border-b border-gray-200 dark:border-slate-700">Título</th>
                          <th className="py-2 border-b border-gray-200 dark:border-slate-700">Vencimento</th>
                          <th className="py-2 border-b border-gray-200 dark:border-slate-700 text-right">Principal</th>
                          <th className="py-2 border-b border-gray-200 dark:border-slate-700 text-right">Juros</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selecionados.map((t) => {
                          const d = dadosMap[t.cod_receb];
                          const principal = d
                            ? Number(d.principalPendente || 0)
                            : Number(t.valor_original || 0) - Number(t.valor_recebido || 0);
                          return (
                            <tr key={t.cod_receb}>
                              <td className="py-2 font-mono">
                                {t.nro_doc || t.cod_receb}
                                {t.parcelaLabel && (
                                  <span className="ml-1 text-[10px] text-blue-600 font-bold">{t.parcelaLabel}</span>
                                )}
                              </td>
                              <td className="py-2">{fmtData(t.dt_venc)}</td>
                              <td className="py-2 text-right font-mono tabular-nums">{formatarBRL(principal)}</td>
                              <td className="py-2 text-right font-mono tabular-nums text-amber-600">
                                {formatarBRL(Number(d?.juros || 0))}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    <p className="text-xs text-gray-500 mt-2">
                      Títulos do <b>faturamento</b>. O pagamento é distribuído entre eles (cascata); <b>cartão</b> só em 1
                      título.
                    </p>
                  </div>
                )}

                {titulos.length === 0 && titulosPagos.length === 0 && prevendas.length === 0 && emitidas.length === 0 && (
                  <div className="mt-4 text-center text-sm text-gray-400 border border-dashed border-gray-300 dark:border-slate-700 rounded-lg py-8">
                    Busque um documento para iniciar o recebimento.
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* ---- COLUNA DIREITA: Recebimento ---- */}
          <div className="relative">
            {/* Pré-pedido selecionado: primeiro fatura e emite a nota (passo 1); o recebimento
                é do título gerado (passo 2) — igual ao Delphi. */}
            {preVendaSel && (
              <div className="absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-white/60 dark:bg-slate-900/70 backdrop-blur-[1.5px]">
                <div className="bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 shadow-lg rounded-2xl px-7 py-6 text-center max-w-sm">
                  <div className="text-3xl">🔒</div>
                  <div className="font-bold mt-1.5">Aguardando a nota fiscal</div>
                  <div className="text-sm text-gray-500 mt-1">
                    Fature e emita a nota. O recebimento é liberado com o título gerado.
                  </div>
                </div>
              </div>
            )}
            <section className="rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-sm">
              <h2 className="text-xs uppercase tracking-wider text-gray-500 font-bold px-4 py-3 border-b border-gray-200 dark:border-slate-700 flex items-center gap-2">
                <Landmark size={14} /> Recebimento
              </h2>
              <div className="p-4">
                {/* <form> só como âncora de navegação: o SelectPadrao avança o foco p/ o
                    próximo campo ao selecionar (procura o <form>/.form-compact ancestral).
                    Enter no Valor adiciona o pagamento. onSubmit previne reload. */}
                <form onSubmit={(e) => e.preventDefault()}>
                {/* Combo de forma de pagamento (tabela real dbforma_pagto — buscável por código e nome) */}
                <div>
                  <Label>Forma de Pagamento</Label>
                  <SelectPadrao
                    searchable
                    value={codFpgt}
                    onValueChange={(cod) => {
                      // grupo de comportamento p/ juros/tarifa/cartão (o tipo real = codfpgt)
                      const cat: Forma = cod === '04' ? 'credito' : cod === '42' ? 'pix' : 'dinheiro';
                      // Depósito bloqueia dinheiro (regra Delphi)
                      if (deposito && cod === '01') {
                        toast.error('Com Depósito marcado não dá pra receber em dinheiro.');
                        return;
                      }
                      setCodFpgt(cod);
                      setForma(cat);
                      // Tarifa/juros: valor travado no restante e conta financeira fixa (161/160), igual ao SysCaixa
                      const b = bucketDaForma(cod);
                      if (b === 'tarifa') {
                        setValorPassada(formatarDecimalBR(faltaTarifa));
                        setCofId('161');
                      } else if (b === 'juros') {
                        setValorPassada(formatarDecimalBR(faltaJuros));
                        setCofId('160');
                      }
                    }}
                    placeholder="Selecione a forma..."
                    options={formasPag.map((f) => ({
                      value: f.codfpgt,
                      label: `${f.codfpgt} — ${f.descricao}`,
                    }))}
                  />
                </div>

                {/* Formulário */}
                <div className="grid grid-cols-2 gap-3 mt-4">
                  <div className="col-span-2">
                    <Label>
                      Conta Financeira
                      {formaBucket === 'tarifa' && ' (tarifa → 161, fixa)'}
                      {formaBucket === 'juros' && ' (juros → 160, fixa)'}
                    </Label>
                    {/* Searchable: filtra por código e nome (o texto da opção inclui os dois). */}
                    <SelectPadrao
                      searchable
                      value={String(cofId ?? '')}
                      onValueChange={(v) => setCofId(v)}
                      disabled={formaBucket !== 'principal'}
                      placeholder="SELECIONE A CONTA..."
                      options={contasFin.map((cf) => ({
                        value: String(cf.cof_id),
                        label: `${cf.cof_id} — ${cf.cof_descricao}${cf.centro_custo ? ` · ${cf.centro_custo}` : ''}`,
                      }))}
                    />
                  </div>

                  {ehCartao && (
                    <>
                      <div className="col-span-2">
                        <Label>Tipo do cartão</Label>
                        <div className="flex gap-1.5 bg-gray-100 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg p-1">
                          {(['credito', 'debito'] as const).map((t) => (
                            <button
                              key={t}
                              type="button"
                              onClick={() => setForma(t)}
                              className={`flex-1 py-1.5 rounded-md text-[13px] font-semibold transition-colors ${
                                forma === t
                                  ? 'bg-blue-600 text-white shadow'
                                  : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
                              }`}
                            >
                              {t === 'credito' ? 'Crédito' : 'Débito'}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="col-span-2">
                        <Label>Operadora de Cartão</Label>
                        <SelectPadrao
                          searchable
                          value={operadoraSel}
                          onValueChange={setOperadoraSel}
                          placeholder="Selecione a operadora..."
                          options={operadoras.map((op) => ({
                            value: op.codopera,
                            label: `${op.descr} — tx ${op.txopera}% (${op.pzopera} dias)`,
                          }))}
                        />
                      </div>
                      <div>
                        <Label>Nº de vezes (parcelas)</Label>
                        <SelectPadrao
                          value={vezes}
                          onValueChange={setVezes}
                          options={OPCOES_VEZES.map((n) => ({
                            value: String(n),
                            label: n === 1 ? '1x — à vista' : `${n}x`,
                          }))}
                        />
                      </div>
                    </>
                  )}

                  <div className={ehCartao ? '' : 'col-span-2'}>
                    <Label>
                      {formaBucket === 'tarifa' ? 'Valor da tarifa (R$)' : formaBucket === 'juros' ? 'Valor do juros (R$)' : 'Valor principal (R$)'}
                    </Label>
                    <Input
                      value={valorPassada}
                      onChange={(e) => setValorPassada(mascaraInputBRL(e.target.value))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') { e.preventDefault(); adicionarPassada(); }
                      }}
                      placeholder="0,00"
                      readOnly={formaBucket === 'tarifa'}
                      title={formaBucket === 'tarifa' ? 'Tarifa é valor fixo do título (não editável)' : undefined}
                      className={`text-right font-mono tabular-nums ${formaBucket === 'tarifa' ? 'bg-gray-100 dark:bg-slate-800' : ''}`}
                      inputMode="decimal"
                    />
                  </div>

                  {/* Devolução: observação obrigatória (igual ao edtRefCredito do Delphi) → dbfreceb.nome */}
                  {ehDevolucao && (
                    <div className="col-span-2">
                      <Label>Observação da devolução *</Label>
                      <Input
                        value={obsDevolucao}
                        onChange={(e) => setObsDevolucao(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') { e.preventDefault(); adicionarPassada(); }
                        }}
                        placeholder="Motivo / referência da devolução"
                        className="w-full"
                      />
                    </div>
                  )}

                  {ehCartao && (
                    <>
                      <div>
                        <Label>
                          CV / NSU <span className="text-gray-400 normal-case">(opcional)</span>
                        </Label>
                        <Input
                          value={cvnsu}
                          onChange={(e) => setCvnsu(e.target.value)}
                          placeholder="comprovante"
                          className="font-mono"
                        />
                      </div>
                      <div>
                        <Label>
                          Nº Autorização <span className="text-gray-400 normal-case">(opcional)</span>
                        </Label>
                        <Input
                          value={autorizacao}
                          onChange={(e) => setAutorizacao(e.target.value)}
                          placeholder="cód. maquineta"
                          className="font-mono"
                        />
                      </div>
                    </>
                  )}

                  <div className="col-span-2">
                    <button
                      type="button"
                      onClick={adicionarPassada}
                      className="w-full border border-dashed border-gray-300 dark:border-slate-600 rounded-lg py-2 text-sm font-semibold text-blue-600 hover:border-blue-500 hover:bg-blue-50 dark:hover:bg-blue-950/30 transition-colors"
                    >
                      ＋ Adicionar {ehCartao ? 'passada do cartão' : 'pagamento'}
                    </button>
                  </div>
                </div>
                </form>

                {/* Lista de passadas */}
                {passadas.length > 0 ? (
                  <div className="mt-3 space-y-2">
                    {passadas.map((p) => {
                      const liq = p.valor * (1 - p.taxa / 100);
                      return (
                        <div
                          key={p.id}
                          className="grid grid-cols-[auto_1fr_auto_auto] gap-2.5 items-center bg-gray-50 dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg px-3 py-2"
                        >
                          <span
                            className={`px-2 py-1 rounded text-white text-[9px] font-black uppercase ${
                              bucketDaForma(p.codfpgt) === 'tarifa'
                                ? 'bg-purple-700'
                                : bucketDaForma(p.codfpgt) === 'juros'
                                ? 'bg-amber-700'
                                : 'bg-blue-700'
                            }`}
                          >
                            {bucketDaForma(p.codfpgt) === 'tarifa'
                              ? 'TAR'
                              : bucketDaForma(p.codfpgt) === 'juros'
                              ? 'JUR'
                              : p.forma === 'credito'
                              ? 'CRÉD'
                              : p.forma === 'debito'
                              ? 'DÉB'
                              : p.forma === 'pix'
                              ? 'PIX'
                              : 'DIN'}
                          </span>
                          <span className="text-[13px]">
                            {p.forma === 'credito' || p.forma === 'debito' ? (
                              <>
                                {p.descrOperadora} · {p.vezes}x
                                <small className="block text-gray-400 text-[11px]">
                                  tx {p.taxa.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}% → líq{' '}
                                  {formatarBRL(liq)}
                                  {(p.cvnsu || p.autorizacao) &&
                                    ` · ${[p.cvnsu && 'CV ' + p.cvnsu, p.autorizacao && 'Aut ' + p.autorizacao]
                                      .filter(Boolean)
                                      .join(' / ')}`}
                                </small>
                              </>
                            ) : (
                              <>
                                {formasPag.find((f) => f.codfpgt === p.codfpgt)?.descricao ??
                                  (p.forma === 'pix' ? 'PIX' : 'Dinheiro')}
                              </>
                            )}
                          </span>
                          <span className="font-mono tabular-nums font-semibold">
                            {formatarBRL(p.valor)}
                          </span>
                          <button
                            onClick={() => removerPassada(p.id)}
                            className="text-red-500 hover:text-red-700 p-1"
                            title="Remover"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="mt-3 text-center text-sm text-gray-400 border border-dashed border-gray-300 dark:border-slate-700 rounded-lg py-3">
                    Nenhum pagamento adicionado ainda.
                  </div>
                )}

                {/* Composição do recebimento — igual ao SysCaixa:
                    Valor Principal + Juros = Total do Título + Tarifa = Total a Receber */}
                <div className="mt-4 border-t border-gray-200 dark:border-slate-700 pt-3">
                  {selecionados.length > 0 && (
                    <div className="rounded-lg bg-gray-50 dark:bg-slate-800/50 border border-gray-200 dark:border-slate-700 p-3 space-y-1 text-sm">
                      <div className="flex justify-between">
                        <span className="text-gray-500">Valor Principal ({selecionados.length} tít.)</span>
                        <span className="font-mono tabular-nums">{formatarBRL(principalPend)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-500">+ Juros{jurosVal > 0 ? '' : ' (em dia)'}</span>
                        <span className={`font-mono tabular-nums ${jurosVal > 0 ? 'text-amber-600' : ''}`}>
                          {formatarBRL(jurosVal)}
                        </span>
                      </div>
                      <div className="flex justify-between border-t border-gray-200 dark:border-slate-700 pt-1 font-semibold">
                        <span>= Total do Título</span>
                        <span className="font-mono tabular-nums">{formatarBRL(principalPend + jurosVal)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-500">+ Tarifa bancária</span>
                        <span className="font-mono tabular-nums">{formatarBRL(tarifaVal)}</span>
                      </div>
                      <div className="flex justify-between border-t-2 border-gray-300 dark:border-slate-600 pt-1 font-bold text-base">
                        <span>= Total a Receber</span>
                        <span className="font-mono tabular-nums text-blue-700 dark:text-blue-400">
                          {formatarBRL(totalReceber)}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Valor Recebido (Títulos / Tarifa / Juros) — igual ao SysCaixa.
                      Tarifa e juros só contam como recebidos quando o principal é coberto
                      (são lançados automaticamente ao confirmar). */}
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    {[
                      { l: 'Títulos', v: recTitulos },
                      { l: 'Tarifa', v: recTarifa },
                      { l: 'Juros', v: recJuros },
                    ].map((x) => (
                      <div
                        key={x.l}
                        className="rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-center"
                      >
                        <div className="text-[10px] uppercase tracking-wide text-gray-400">Recebido {x.l}</div>
                        <div className="font-mono tabular-nums font-semibold text-sm">{formatarBRL(x.v)}</div>
                      </div>
                    ))}
                  </div>

                  {/* Falta = Total a Receber − recebido (rateio do SysCaixa) */}
                  <div className="flex justify-between items-baseline mt-3">
                    <span className="uppercase tracking-wide text-xs font-bold">
                      Falta (a receber){parcial ? ' — parcial' : ''}
                    </span>
                    <span
                      className={`font-mono tabular-nums text-2xl font-bold ${
                        quitado ? 'text-emerald-600' : 'text-amber-600'
                      }`}
                    >
                      {formatarBRL(falta)}
                    </span>
                  </div>
                  {selecionados.length > 0 && faltaJuros > 0.005 && (
                    <div className="text-[11px] text-amber-600 mt-1">
                      Falta amortizar o <b>juros</b> ({formatarBRL(faltaJuros)}) — <b>obrigatório</b> (escolha a forma de juros no combo).
                    </div>
                  )}
                  {selecionados.length > 0 && faltaTarifa > 0.005 && (
                    <div className="text-[11px] text-gray-500 mt-1">
                      Tarifa bancária {formatarBRL(faltaTarifa)} — <b>opcional</b>: não impede a quitação; lance no combo só se for cobrar.
                    </div>
                  )}
                  {parcial && (
                    <div className="text-[11px] text-amber-600 bg-amber-50 dark:bg-amber-950/30 rounded px-2 py-1 mt-2">
                      Principal <b>parcial</b>: o título fica <b>em aberto</b> no restante; o juros será recalculado
                      sobre esse saldo no próximo pagamento.
                    </div>
                  )}
                </div>

                {/* Baixar Juros (liberar taxa) — função LIBERAR_JUROS (liberada por usuário) */}
                {podeLiberarJuros && selecionados.length > 0 && (
                  <div className="mt-3">
                    {!liberarAberto ? (
                      <button
                        type="button"
                        onClick={abrirLiberarJuros}
                        className="text-xs font-medium text-blue-700 dark:text-blue-300 hover:underline"
                        title="Autoriza uma taxa de juros (0 = isentar) para os títulos selecionados"
                      >
                        Baixar juros (liberar taxa)…
                      </button>
                    ) : (
                      <div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/60 dark:bg-blue-950/20 p-3 space-y-2">
                        <div className="text-xs font-bold text-blue-900 dark:text-blue-100">
                          Baixar juros — {selecionados.length} título(s)
                        </div>
                        <div className="grid grid-cols-2 gap-2 items-end">
                          <div>
                            <Label className="text-[11px]">Taxa liberada (% a.m.) — 0 isenta</Label>
                            <Input value={liberarTaxa} onChange={(e) => setLiberarTaxa(e.target.value)} inputMode="decimal" placeholder="ex: 0" className="font-mono h-9" />
                          </div>
                          <div>
                            <Label className="text-[11px]">Data prevista de pagamento</Label>
                            <Input type="date" value={liberarData} onChange={(e) => setLiberarData(e.target.value)} className="font-mono h-9" />
                          </div>
                        </div>
                        <div className="text-[11px] rounded bg-white/70 dark:bg-slate-900/50 border border-blue-200 dark:border-blue-900 px-2 py-1.5">
                          {liberarPreview ? (
                            liberarPreview.dias > 0 ? (
                              <>
                                Nessa taxa, pagando em {fmtData(liberarData)}: <b>{liberarPreview.dias}</b> dia(s) de atraso → juros{' '}
                                <b className="text-amber-600">{formatarBRL(liberarPreview.juros)}</b> · total <b>{formatarBRL(liberarPreview.total)}</b>
                              </>
                            ) : (
                              <span className="text-gray-500">
                                Título <b>em dia</b> nessa data (0 dia de atraso) → <b>sem juros</b>. O juros só incide após o vencimento.
                              </span>
                            )
                          ) : (
                            <span className="text-gray-400">Informe taxa e data para ver a prévia do juros.</span>
                          )}
                        </div>
                        <div>
                          <Label className="text-[11px]">Motivo (mín. 15 caracteres)</Label>
                          <textarea
                            value={liberarMotivo}
                            onChange={(e) => setLiberarMotivo(e.target.value)}
                            rows={2}
                            className="w-full text-xs rounded-md border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5"
                            placeholder="Justificativa da liberação de juros…"
                          />
                          <div className={`text-[10px] mt-0.5 ${liberarMotivo.trim().length < 15 ? 'text-red-600' : 'text-gray-400'}`}>
                            {liberarMotivo.trim().length}/15
                          </div>
                        </div>
                        <div className="flex gap-2 justify-end">
                          <button
                            type="button"
                            onClick={() => setLiberarAberto(false)}
                            className="text-xs px-3 h-8 rounded-md bg-gray-200 hover:bg-gray-300 dark:bg-slate-700 dark:hover:bg-slate-600"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            onClick={confirmarLiberarJuros}
                            disabled={liberando}
                            className="text-xs px-3 h-8 rounded-md bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
                          >
                            {liberando ? 'Liberando…' : 'Confirmar liberação'}
                          </button>
                        </div>
                        <p className="text-[10px] text-gray-500">
                          Autoriza a taxa para o próximo recebimento (registra usuário, data e motivo). Não recebe o título.
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* Conta do operador */}
                <div className="mt-4 grid grid-cols-3 gap-3 items-end">
                  <div>
                    <Label>Conta (operador)</Label>
                    <Input
                      value={codConta}
                      readOnly
                      placeholder="—"
                      title="Conta do operador (definida no cadastro de usuário por filial)"
                      className="font-mono bg-gray-50 dark:bg-slate-800"
                    />
                    {!codConta && (
                      <p className="text-[11px] text-red-600 mt-1">
                        Operador sem conta de caixa — configure no cadastro de usuário.
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="flex items-center gap-2 h-6 cursor-pointer select-none mb-1">
                      <input
                        type="checkbox"
                        checked={deposito}
                        onChange={(e) => {
                          const on = e.target.checked;
                          setDeposito(on);
                          if (!on) setDataPgto(hojeISO); // sem depósito → juros até hoje
                          if (on && forma === 'dinheiro') setForma('credito'); // depósito não aceita dinheiro
                        }}
                      />
                      <span className="text-sm font-medium">Depósito</span>
                    </label>
                    <Input
                      type="date"
                      value={dataPgto}
                      max={hojeISO}
                      disabled={!deposito}
                      onChange={(e) => {
                        const v = e.target.value;
                        setDataPgto(v && v > hojeISO ? hojeISO : v || hojeISO);
                      }}
                      className="font-mono disabled:opacity-50"
                    />
                  </div>
                </div>

                <div className="mt-3 text-xs text-gray-600 dark:text-gray-300 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 rounded-lg px-3 py-2.5">
                  💳 No cartão, gera as <b>parcelas a receber da operadora</b> (venc. pelo prazo da operadora, valor
                  líquido) e dá <b>baixa</b> no título.
                </div>

                {/* Prévia da simulação (por título) */}
                {previa?.simulado && (
                  <div className="mt-3 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-3 text-sm">
                    <div className="font-bold text-emerald-700 dark:text-emerald-400 mb-2">
                      🧪 Simulação (nada gravado) — {(previa.resultados || []).length} título(s)
                    </div>
                    {(previa.resultados || []).map((r: any, idx: number) => (
                      <div key={idx} className="mb-2 last:mb-0">
                        <div className="flex justify-between text-[13px]">
                          <span className="font-mono">{r.cod_receb}</span>
                          <span
                            className={`font-semibold ${
                              r.baixa?.rec === 'S' ? 'text-emerald-600' : 'text-amber-600'
                            }`}
                          >
                            {r.baixa?.rec === 'S' ? 'quitado' : 'parcial'}
                            {r.baixa?.principalRecebido != null && ` · ${formatarBRL(r.baixa.principalRecebido)}`}
                          </span>
                        </div>
                        {r.titulosCartao?.length > 0 && (
                          <div className="pl-2 mt-1 space-y-0.5">
                            <div className="text-[11px] uppercase tracking-wide text-gray-500">
                              Parcelas da operadora
                            </div>
                            {r.titulosCartao.map((t: any, i: number) => (
                              <div key={i} className="flex justify-between font-mono tabular-nums text-[12px]">
                                <span>
                                  {t.parcela} · venc {fmtData(t.dt_venc)}
                                </span>
                                <span>{formatarBRL(t.valor)}</span>
                              </div>
                            ))}
                            {r.finCartao?.[0] && (
                              <div className="flex justify-between font-mono tabular-nums text-[12px] text-gray-500">
                                <span>Líquido (após taxa)</span>
                                <span className="font-semibold">{formatarBRL(r.finCartao[0].vlrliq)}</span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Fatura sem nota autorizada: Delphi só avisa e deixa receber. */}
                {titulosNotaPendente.length > 0 && (
                  <div className="mt-3 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                    <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                    <span>
                      <b>Nota fiscal pendente</b> na fatura{' '}
                      {[...new Set(titulosNotaPendente.map((t) => t.cod_fat))].join(', ')}. O recebimento é permitido;
                      reenvie a nota{faturado && !faturado.nota.autorizada ? ' pelo aviso acima' : ' na Consulta de Faturas'}.
                    </span>
                  </div>
                )}

                <DefaultButton
                  text={salvando ? 'Processando...' : parcial ? 'Receber parcial' : 'Receber e dar baixa'}
                  icon={salvando ? <Loader2 className="animate-spin" size={16} /> : undefined}
                  onClick={() =>
                    pedirConfirmacao(receberEDarBaixa, {
                      title: parcial ? 'Confirmar recebimento PARCIAL' : 'Confirmar recebimento',
                      message:
                        (parcial
                          ? `Receber PARCIAL de ${formatarBRL(recebido)} em ${selecionados.length} título(s)? O restante (${formatarBRL(
                              falta,
                            )}) fica EM ABERTO.`
                          : `GRAVAR o recebimento de ${formatarBRL(recebido)} e dar baixa em ${selecionados.length} título(s)?`) +
                        (titulosNotaPendente.length > 0 ? ' ATENÇÃO: a nota fiscal desta fatura ainda não foi autorizada.' : ''),
                      type: parcial || titulosNotaPendente.length > 0 ? 'warning' : 'info',
                    })
                  }
                  variant="confirm"
                  disabled={salvando || selecionados.length === 0 || passadas.length === 0 || !podeReceber || !pode('receber-dar-baixa')}
                  className="w-full mt-3 h-12"
                />
              </div>
            </section>
          </div>
            </div>
          </div>
        </div>
        <p className="text-center text-[11px] text-gray-400 mt-6">
          Caixa · Fase 1 — recebimento e baixa de títulos
        </p>
      </main>

      {ConfirmacaoSalvarModal}

      {/* Visualizador da nota (reimprimir): vê primeiro, imprime só se confirmar */}
      {notaView && (
        <div className="fixed inset-0 z-[55] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-3xl h-[86vh] flex flex-col overflow-hidden border border-gray-200 dark:border-slate-700">
            <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-200 dark:border-slate-700">
              <FileText size={16} />
              <span className="font-bold text-sm truncate">{notaView.titulo}</span>
              <button className="ml-auto text-gray-400 hover:text-gray-600" onClick={fecharNota}>
                <X size={20} />
              </button>
            </div>
            <iframe title="Nota fiscal" src={notaView.url} className="flex-1 w-full bg-gray-100 dark:bg-slate-800" />
            <div className="flex items-center justify-end gap-2.5 px-4 py-3 border-t border-gray-200 dark:border-slate-700">
              <span className="mr-auto text-xs text-gray-400">Confira a nota. Imprime só se você clicar em Imprimir.</span>
              <button
                onClick={fecharNota}
                className="font-semibold text-sm rounded-lg px-4 py-2 border border-gray-300 dark:border-slate-600 text-gray-700 dark:text-slate-200 hover:border-blue-500"
              >
                Fechar
              </button>
              <button
                onClick={imprimirNota}
                disabled={imprimindo}
                className="inline-flex items-center gap-1.5 font-semibold text-sm rounded-lg px-4 py-2 bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Printer size={15} /> {imprimindo ? 'Imprimindo…' : 'Imprimir'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Progresso do faturar → emitir → receber (etapas, igual ao faturamento) */}
      {progresso && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-2xl shadow-2xl px-7 py-6 w-full max-w-sm text-center">
            <Loader2 className="animate-spin mx-auto text-blue-600" size={30} />
            <div className="mt-3 font-bold">Faturando e recebendo</div>
            <div className="mt-1 text-sm text-gray-500">{progresso}</div>
            <div className="mt-3 text-[11px] text-gray-400">
              Não feche a tela — se a nota falhar, tudo é desfeito automaticamente.
            </div>
          </div>
        </div>
      )}

      {/* Relatório "Títulos Diário à Vista" (só com a função REL_DIARIO_AVISTA) */}
      <ModalRelatorioDiarioAvista isOpen={modalRelDiarioAberto} onClose={() => setModalRelDiarioAberto(false)} />

      {/* Minhas Faturas — Consulta de Faturas em modo caixa (só as próprias, só reemitir) */}
      <Dialog
        open={minhasFaturasAberto}
        onOpenChange={(aberto) => {
          setMinhasFaturasAberto(aberto);
          if (!aberto) setRefetchDados((x) => x + 1); // nota reemitida lá → atualiza o aviso aqui
        }}
      >
        <DialogContent className="w-[96vw] h-[92vh] max-w-none p-0 overflow-hidden">
          <DialogTitle className="sr-only">Minhas Faturas</DialogTitle>
          {minhasFaturasAberto && <ConsultaFaturasPage modoCaixa />}
        </DialogContent>
      </Dialog>

      {/* Consulta de Pré-Pedidos (somente leitura, copiar número / usar na busca) */}
      <ModalConsultaPrePedidos
        isOpen={modalPrePedidosAberto}
        onClose={() => setModalPrePedidosAberto(false)}
        onUsarNumero={(nro) => { setBusca(nro); buscar(nro); }}
      />

      {/* Histórico de pagamentos de um título (parcial ou quitado) */}
      <ModalHistoricoRecebimento
        isOpen={!!historicoCod}
        onClose={() => setHistoricoCod(null)}
        codReceb={historicoCod}
        titulo={historicoTitulo}
      />

      {/* Cadastro do cliente (somente consulta) — busca própria ou por contexto */}
      <ModalConsultaCliente
        isOpen={modalClienteAberto}
        onClose={() => setModalClienteAberto(false)}
        codcli={clienteConsultaCod}
        nomeCliente={clienteConsultaNome}
      />

      {/* "Deseja imprimir o comprovante?" — só enfileira ao confirmar aqui.
          enterDelayMs evita o Enter do recebimento cascatear e imprimir sozinho. */}
      <ConfirmationModal
        isOpen={!!comprovanteAutId}
        onClose={() => setComprovanteAutId(null)}
        onConfirm={() => {
          const id = comprovanteAutId;
          setComprovanteAutId(null);
          imprimirComprovante(id);
        }}
        title="Comprovante de pagamento"
        message="Deseja imprimir o comprovante de pagamento?"
        type="info"
        confirmText="Sim, imprimir"
        cancelText="Não"
        enterDelayMs={600}
      />
    </div>
  );
}

// ---- Componente auxiliar de campo ----
function Campo({
  label,
  valor,
  mono,
  big,
}: {
  label: string;
  valor: string;
  mono?: boolean;
  big?: boolean;
}) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wide text-gray-400">{label}</div>
      <div
        className={`font-semibold ${mono ? 'font-mono tabular-nums' : ''} ${
          big ? 'text-xl' : 'text-[15px]'
        }`}
      >
        {valor}
      </div>
    </div>
  );
}
