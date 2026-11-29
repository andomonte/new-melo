import React, { lazy, Suspense } from 'react';
import Padrao from '@/components/template/layout/padrao';
import Carregamento from '@/utils/carregamento';
import {
  ShoppingBag,
  LayoutDashboardIcon,
  CheckCircle,
  FileCheck,
  Tv,
  Printer,
  DiamondPlusIcon,
  BadgeDollarSignIcon,
  BoxesIcon,
  Building2Icon,
  ChartLineIcon,
  CircleDollarSignIcon,
  CogIcon,
  GroupIcon,
  HandCoinsIcon,
  HandshakeIcon,
  HexagonIcon,
  LandmarkIcon,
  ListCheckIcon,
  LockIcon,
  ShieldIcon,
  ShoppingBasketIcon,
  SquareUserRoundIcon,
  Monitor,
  UserCheckIcon,
  WalletIcon,
  WarehouseIcon,
  Plus,
  Warehouse,
  Briefcase,
  LayoutDashboard,
  LockOpenIcon,
  Package,
  FileText,
  Search,
  PackageCheck,
  MapPin,
  BookText,
  Upload,
  ListCheck,
  CreditCardIcon,
  UploadIcon,
  FileTextIcon,
  Calculator,
  RotateCcw,
  TrendingUpIcon,
  CalendarClock,
} from 'lucide-react';
import {
  LiaFileInvoiceSolid,
  LiaFileInvoiceDollarSolid,
} from 'react-icons/lia';
import { TbCashRegister } from 'react-icons/tb';

// Admin / Cadastros / etc.
import DashBoard from '@/components/corpo/admin/dashBoard';
import Clientes from '@/components/corpo/admin/cadastro/clientes';
import CreditoTemporario from '@/components/corpo/admin/cadastro/clientes/creditoTemporario';
import Fornecedores from '@/components/corpo/admin/cadastro/fornecedores';
import Produtos from '@/components/corpo/admin/cadastro/produtos';
import Vendedores from '@/components/corpo/admin/cadastro/vendedores';
import Marcas from '@/components/corpo/admin/cadastro/marcas';
import GrupoDeProdutos from '@/components/corpo/admin/cadastro/grupoDeProdutos';
import Informativos from '@/components/corpo/admin/cadastro/informativos';
import GruposFuncao from '@/components/corpo/admin/cadastro/gruposFuncao';
import ClassificacaoFiscal from '@/components/corpo/admin/cadastro/classificacaoFiscal';
import RefFabrica from '@/components/corpo/admin/cadastro/refFabrica';
import Armazens from '@/components/corpo/admin/cadastro/armazens';
import BancosContas from '@/components/corpo/admin/cadastro/bancosContas';
import ContaFinanceira from '@/components/corpo/admin/cadastro/contaFinanceira';
import FormaPagamento from '@/components/corpo/admin/cadastro/formaPagamento';
import KickbackBosch from '@/components/corpo/gerenciamento/produtos/kickback';
import DadosEmpresa from '@/components/corpo/admin/cadastro/dadosEmpresa';
import TransportadorasPage from '../corpo/admin/cadastro/transportadoras';
import CfopPage from '../corpo/admin/cadastro/cfop';
import OperadorasPage from '../corpo/admin/cadastro/operadoras';
import FormaPgtoPage from '../corpo/admin/cadastro/formaPgto';
import LocacoesProdutoPage from '../corpo/admin/cadastro/locacoes';
import TipoOperacaoFiscalPage from '../corpo/admin/cadastro/tipoOperacaoFiscal';
import FormacaoPrecoVendaPage from '../corpo/admin/cadastro/formacao-preco';
import LocaisPage from '../corpo/admin/cadastro/locais';
//import CalculadoraTributariaManual from '@/components/corpo/admin/calculadora/CalculadoraTributariaManual';

// Financeiro / Faturamento
import ContasAPagar from '@/components/corpo/admin/financeiro/contasAPagar';
import ContasAReceber from '@/components/corpo/admin/financeiro/contasAReceber';
import Caixa from '@/components/corpo/admin/financeiro/caixa';
import Faturar from '@/components/corpo/admin/financeiro/faturar';
import Transferencia from '@/components/corpo/admin/financeiro/transferencia';
import FluxoCaixa from '@/components/corpo/admin/financeiro/fluxoCaixa';
import CaixaDiario from '@/components/corpo/admin/financeiro/caixaDiario';
import PrevistoRecebido from '@/components/corpo/admin/financeiro/previstoRecebido';
import DashboardFinanceiro from '@/components/common/DashboardFinanceiro';
import HistoricoNF from '@/components/corpo/faturamento/historicoNF';
import NovoFaturamento from '@/components/corpo/faturamento/novoFaturamento';
import ConsultaFaturasPage from '../corpo/faturamento/ConsultaFatura/ConsultaFatura';

// Vendas / Operacional - Lazy loading para componentes pesados
const Vendas = lazy(() => import('@/components/corpo/admin/vendas'));
const ConfigOrcamento = lazy(() => import('@/components/corpo/admin/configuracoes/orcamento'));
const CreditoFornecedor = lazy(() => import('@/components/corpo/admin/financeiro/creditoFornecedor'));
const NotasServico = lazy(() => import('@/components/corpo/faturamento/notasServico'));
const NotasServicoTomadas = lazy(() => import('@/components/corpo/faturamento/notasServico/Tomadas'));
const NovasVendas = lazy(() => import('@/components/corpo/vendas/novaVenda'));
const NovaVendaV2 = lazy(() => import('@/components/corpo/vendas/novaVendaV2'));
const CentralVendas = lazy(() => import('@/components/corpo/vendas/centralVendas'));
const CentralVendasV2 = lazy(() => import('@/components/corpo/vendas/centralVendasV2'));
const Promocoes = lazy(() => import('@/components/corpo/vendas/promocoes'));
const VendasDashboard = lazy(() => import('../corpo/vendas/dashboard'));
const VendasBloqueadasPage = lazy(() => import('../corpo/vendas/bloqueadas'));
// const LocaisPecasPage = lazy(() => import('../corpo/vendas/locaisPecas')); // removido do menu (tela legada/solta)
// Garantias de Produtos — porte do TFrmGarantiaProd do Delphi
const GarantiasPage = lazy(() => import('../corpo/vendas/garantias'));
const SeparacaoPage = lazy(() => import('../corpo/separacao'));
const ConferenciaPage = lazy(() => import('../corpo/conferencia'));
const TelaFinalizarPage = lazy(() => import('../corpo/conferencia/TelaFinalizar'));
const TelaTVPage = lazy(() => import('../corpo/operacional/tv'));
const TelaRecebimentoPage = lazy(() => import('../corpo/operacional/recebimento'));

// Compras - Lazy loading para componentes pesados
const RequisicoesCompra = lazy(() => import('@/components/corpo/comprador/RequisicoesCompra/'));
const ComprasTabManagerOrdens = lazy(() =>
  import('@/components/corpo/comprador/RequisicoesCompra/components/ComprasTabManagerOrdens').then(
    module => ({ default: module.ComprasTabManagerOrdens })
  )
);
const HistoricoCompra = lazy(() => import('@/components/corpo/comprador/historicoCompra'));
const NovaCompra = lazy(() => import('@/components/corpo/comprador/novaCompra'));
const DashBoardCompras = lazy(() => import('@/components/corpo/comprador/DashBoard'));
const EntradasMain = lazy(() => import('@/components/corpo/comprador/Entradas'));
const EntradaXmlMain = lazy(() => import('@/components/corpo/comprador/EntradaXml'));
const RecebimentoEntradaPage = lazy(() => import('@/components/corpo/recebimento-entrada'));
const AlocacaoPage = lazy(() => import('@/components/corpo/alocacao'));
const ImportacaoMain = lazy(() => import('@/components/corpo/comprador/Importacao'));
const GerarEntradaImportacaoMain = lazy(() =>
  import('@/components/corpo/comprador/Importacao/components/GerarEntradaImportacaoMain').then(
    module => ({ default: module.GerarEntradaImportacaoMain })
  )
);
const DevolucaoMain = lazy(() => import('@/components/corpo/comprador/Devolucao'));
const EmbarqueXmlMain = lazy(() => import('@/components/corpo/comprador/EmbarqueXml'));
const EmbarqueOrigemMain = lazy(() => import('@/components/corpo/comprador/EmbarqueOrigem'));
const AcessosNovo = lazy(() => import('@/components/corpo/admin/acessosNovo'));
// Cadastro das unidades de "Entrega em"/"Destinado para" (cad_unidade_melo)
const UnidadesMeloMain = lazy(() => import('@/components/corpo/comprador/UnidadesMelo'));

// Relatórios / Config / Acessos / Estoque
import Estoque from '@/components/corpo/admin/estoque';
import { MENU_RELATORIOS_GERENCIAIS } from '@/components/corpo/relatorios/gerenciais';
import Parametros from '@/components/corpo/admin/configuracoes/parametros';
import Funcoes from '@/components/corpo/admin/controleAcesso/funcoes';
import Filiais from '@/components/corpo/admin/controleAcesso/filiais';
import Grupos from '@/components/corpo/admin/controleAcesso/perfis';
import Telas from '@/components/corpo/admin/controleAcesso/telas';
import Usuarios from '@/components/corpo/admin/controleAcesso/usuarios';

import SMTPList from '@/components/corpo/admin/smtp/SMTPList';
import LegislacaoNcmPage from '../corpo/admin/legislacao/legislacao-icmsst_ncm';
import LegislacaoIcmsstPage from '../corpo/admin/legislacao/legislacao-icmsst';
import LegislacaoSignatarioPage from '../corpo/admin/legislacao/legislacao-signatario';
import RemessaEquifax from '../corpo/remessa/remessa';
import { FaNoteSticky } from 'react-icons/fa6';
import RelatorioConciliacaoCartao from '../corpo/contas-receber/RelatorioConciliacaoCartao';
import RelatorioComissao from '../corpo/admin/relatorios/comissao';
import CalculadoraTributariaManual from '../corpo/admin/calculadora/CalculadoraTributariaManual';

// Financeiro > Arquivos — porte do menu homônimo do Delphi (UniPrincipal.dfm)
import ArqCompradores from '../corpo/admin/financeiro/arquivos/compradores';
import ArqCentrosCusto from '../corpo/admin/financeiro/arquivos/centrosCusto';
import ArqUf from '../corpo/admin/financeiro/arquivos/uf';
import ArqBancosCentrais from '../corpo/admin/financeiro/arquivos/bancosCentrais';
import ArqAgencias from '../corpo/admin/financeiro/arquivos/agencias';
import ArqContasBancarias from '../corpo/admin/financeiro/arquivos/contasBancarias';
import ArqOperadorCaixa from '../corpo/admin/financeiro/arquivos/operadorCaixa';
import ArqServicos from '../corpo/admin/financeiro/arquivos/servicos';
import { useAlertaDevolucoes } from '../corpo/comprador/Devolucao/useAlertaDevolucoes';


export const menus = [
  {
    titulo: '',
    items: [
      {
        name: 'DashBoard',
        href: '/admin/dashBoard',
        icon: LayoutDashboardIcon,
        subItems: [],
        corpo: DashBoard,
      },

      // ======= LEGISLAÇÃO (do primeiro arquivo) =======
      {
        name: 'Legislação',
        href: '',
        icon: BookText,
        corpo: '',
        subItems: [
          {
            name: 'IMC',
            href: '/admin/legislacao/legislacaoIcmsst',
            icon: ListCheckIcon,
            corpo: LegislacaoIcmsstPage,
          },
          {
            name: 'IMC - NCM',
            href: '/admin/legislacao/legislacaoNcm',
            icon: ListCheckIcon,
            corpo: LegislacaoNcmPage,
          },
          {
            name: 'Signatário',
            href: '/admin/legislacao/legislacaoSignatario',
            icon: ListCheckIcon,
            corpo: LegislacaoSignatarioPage,
          },
        ],
      },

      // ======= CADASTRO (mescla dos dois) =======
      {
        name: 'Cadastro',
        href: '',
        icon: DiamondPlusIcon,
        corpo: '',
        subItems: [
          // Unidades de "Entrega em"/"Destinado para" das compras. Mantém o href
          // /compras/unidades: a permissão de tela (tb_telas) é por href.
          {
            name: 'Unidades Melo',
            icon: WarehouseIcon,
            href: '/compras/unidades',
            corpo: UnidadesMeloMain,
          },
          {
            name: 'Dados Empresa',
            href: '/admin/cadastros/dadosEmpresa',
            icon: Briefcase,
            corpo: DadosEmpresa,
          },
          {
            name: 'Clientes',
            href: '/admin/cadastros/clientes',
            icon: HandshakeIcon,
            corpo: Clientes,
          },
          {
            name: 'Fornecedores',
            href: '/admin/cadastros/fornecedores',
            icon: Building2Icon,
            corpo: Fornecedores,
          },
          {
            name: 'Transportadoras',
            href: '/admin/cadastros/transportadora',
            icon: Building2Icon,
            corpo: TransportadorasPage,
          },
          {
            name: 'Produtos',
            href: '/admin/cadastros/produtos',
            icon: BoxesIcon,
            corpo: Produtos,
          },
          {
            name: 'Crédito Temporário',
            href: '/admin/cadastros/creditoTemporario',
            icon: CreditCardIcon,
            corpo: CreditoTemporario,
          },
          {
            name: 'Vendedores',
            href: '/admin/cadastros/vendedores',
            icon: SquareUserRoundIcon,
            corpo: Vendedores,
          },
          {
            name: 'CFOP',
            href: '/admin/cadastros/cfop',
            icon: ListCheckIcon,
            corpo: CfopPage,
          },
          {
            name: 'Operadoras de Cartão',
            href: '/admin/cadastros/operadoras',
            icon: ListCheckIcon,
            corpo: OperadorasPage,
          },
          {
            name: 'Forma de Pagamento',
            href: '/admin/cadastros/formaPgto',
            icon: WalletIcon,
            corpo: FormaPgtoPage,
          },
          {
            name: 'Locações do Produto',
            href: '/admin/cadastros/locacoes',
            icon: MapPin,
            corpo: LocacoesProdutoPage,
          },
          {
            name: 'Tipos de Operação Fiscal',
            href: '/admin/cadastros/tiposOperacaoFiscal',
            icon: Calculator,
            corpo: TipoOperacaoFiscalPage,
          },
          {
            name: 'Preços',
            href: '/admin/cadastros/preco',
            icon: ListCheckIcon,
            corpo: FormacaoPrecoVendaPage,
          },
          {
            name: 'Locais',
            href: '/admin/cadastros/locais',
            icon: MapPin,
            corpo: LocaisPage,
          },
          {
            name: 'Marcas',
            href: '/admin/cadastros/marcas',
            icon: HexagonIcon,
            corpo: Marcas,
          },
          {
            name: 'Grupo de produtos',
            href: '/admin/cadastros/grupoDeProdutos',
            icon: GroupIcon,
            corpo: GrupoDeProdutos,
          },
          {
            name: 'Grupos de Função',
            href: '/admin/cadastros/gruposFuncao',
            icon: GroupIcon,
            corpo: GruposFuncao,
          },
          {
            name: 'Classificação Fiscal',
            href: '/admin/cadastros/classificacaoFiscal',
            icon: FileTextIcon,
            corpo: ClassificacaoFiscal,
          },
          {
            name: 'Referência de Fábrica',
            href: '/admin/cadastros/refFabrica',
            icon: BoxesIcon,
            corpo: RefFabrica,
          },
          {
            name: 'Informativos',
            href: '/admin/cadastros/informativos',
            icon: HexagonIcon,
            corpo: Informativos,
          },
          {
            name: 'Armazens',
            href: '/admin/cadastros/armazens',
            icon: Warehouse,
            corpo: Armazens,
          },
          {
            name: 'Bancos e Contas',
            href: '/admin/cadastros/bancos',
            icon: LandmarkIcon,
            corpo: BancosContas,
          },
          {
            name: 'Conta Financeira',
            href: '/admin/cadastros/contaFinanceira',
            icon: WalletIcon,
            corpo: ContaFinanceira,
          },
          {
            name: 'Forma de Recebimento',
            href: '/admin/cadastros/formaPagamento',
            icon: BadgeDollarSignIcon,
            corpo: FormaPagamento,
          },

          {
            name: 'Configuração SMTP',
            href: '/admin/cadastros/smtp',
            icon: CogIcon,
            corpo: SMTPList,
          },
        ],
      },

      // ======= FINANCEIRO =======
      {
        name: 'Financeiro',
        href: '',
        icon: BadgeDollarSignIcon,
        corpo: '',
        subItems: [
          {
            // Espelha "Financeiro > Arquivos" do Delphi, na mesma ordem
            // (o separador do menu Delphi fica entre UF e Bancos Centrais).
            name: 'Arquivos',
            icon: DiamondPlusIcon,
            hasSubmenu: true,
            subMenuItems: [
              {
                name: 'Compradores',
                href: '/financeiro/arquivos/compradores',
                corpo: ArqCompradores,
              },
              {
                name: 'Centro de Custos',
                href: '/financeiro/arquivos/centrosCusto',
                corpo: ArqCentrosCusto,
              },
              {
                name: 'CFOP',
                href: '/financeiro/arquivos/cfop',
                corpo: CfopPage,
              },
              {
                name: 'UF',
                href: '/financeiro/arquivos/uf',
                corpo: ArqUf,
              },
              {
                name: 'Bancos Centrais',
                href: '/financeiro/arquivos/bancosCentrais',
                corpo: ArqBancosCentrais,
              },
              {
                name: 'Agências',
                href: '/financeiro/arquivos/agencias',
                corpo: ArqAgencias,
              },
              {
                name: 'Contas Bancárias',
                href: '/financeiro/arquivos/contasBancarias',
                corpo: ArqContasBancarias,
              },
              {
                name: 'Operador Caixa',
                href: '/financeiro/arquivos/operadorCaixa',
                corpo: ArqOperadorCaixa,
              },
              {
                name: 'Serviços',
                href: '/financeiro/arquivos/servicos',
                corpo: ArqServicos,
              },
            ],
          },
          {
            name: 'Dashboard',
            href: '/admin/financeiro/dashboard',
            icon: ChartLineIcon,
            corpo: DashboardFinanceiro,
          },
          {
            name: 'Fluxo de Caixa',
            href: '/admin/fluxoCaixa',
            icon: TrendingUpIcon,
            corpo: FluxoCaixa,
          },
          {
            name: 'Movimento Diário do Caixa',
            href: '/admin/caixaDiario',
            icon: WalletIcon,
            corpo: CaixaDiario,
          },
          {
            name: 'Previsto x Recebido (Atrasados)',
            href: '/admin/previstoRecebido',
            icon: CalendarClock,
            corpo: PrevistoRecebido,
          },
          {
            name: 'Contas a Pagar',
            href: '/admin/financeiro/contasAPagar',
            icon: LandmarkIcon,
            corpo: ContasAPagar,
          },
          {
            // roteiro docs/saldo-fornecedor/roteiro-adiantamento-nfe-credito.md (fase 4)
            name: 'Crédito de Fornecedor',
            href: '/admin/financeiro/creditoFornecedor',
            icon: WalletIcon,
            corpo: CreditoFornecedor,
          },
          {
            // NFS-e (no Delphi: Financeiro > Nota Fiscal de Serviço > Prestado / Tomado)
            name: 'Notas de Serviço',
            icon: LiaFileInvoiceSolid,
            hasSubmenu: true,
            subMenuItems: [
              {
                name: 'Prestadas',
                href: '/admin/financeiro/notasServico',
                corpo: NotasServico,
              },
              {
                name: 'Tomadas',
                href: '/admin/financeiro/notasServicoTomadas',
                corpo: NotasServicoTomadas,
              },
            ],
          },
          {
            name: 'Contas a Receber',
            href: '/admin/financeiro/contasAReceber',
            icon: HandCoinsIcon,
            corpo: ContasAReceber,
          },
          {
            name: 'Caixa',
            href: '/admin/financeiro/caixa',
            icon: TbCashRegister,
            corpo: Caixa,
          },
              {
            name: 'Relatório Cartao',
            href: '/admin/financeiro/relatorio-cartao',
            icon: FileTextIcon,
            corpo: RelatorioConciliacaoCartao,
          },
          {
            name: 'Comissão de Vendedor',
            href: '/admin/financeiro/comissao',
            icon: HandCoinsIcon,
            corpo: RelatorioComissao,
          },
          {
            name: 'Nota de Conhecimento',
            href: '/admin/financeiro/faturar',
            icon: ListCheck,
            corpo: Faturar,
          },
          {
            name: 'Transferência',
            href: '/admin/financeiro/transferencia',
            icon: WalletIcon,
            corpo: Transferencia,
          },
          {
            name: 'Remessa',
            href: '/admin/financeiro/remessa',
            icon: BadgeDollarSignIcon,
            corpo: RemessaEquifax,
          },
         
        ],
      },

      // ======= VENDAS (mescla; inclui itens extras do primeiro) =======
      {
        name: 'Vendas',
        icon: TbCashRegister,
        href: '',
        corpo: '',
        subItems: [
          {
            name: 'Dashboard',
            href: '/vendas/dashboard',
            icon: LayoutDashboard,
            corpo: VendasDashboard,
          },
          {
            name: 'Central de Vendas',
            href: '/vendas/centralVendasV2',
            icon: ShoppingBag,
            corpo: CentralVendasV2,
          },
          {
            name: 'Promoções',
            href: '/vendas/promocoes',
            icon: ShoppingBag,
            corpo: Promocoes,
          },
          {
            // No Delphi: Operação de venda > Garantias de Produtos
            name: 'Garantias de Produtos',
            href: '/vendas/garantias',
            icon: ShieldIcon,
            corpo: GarantiasPage,
          },
          // Removido do menu: "Locais de Peças" (dblocal) — tela solta/legada,
          // só dado de teste (1 registro por schema) e não referenciada em nenhum
          // fluxo. Código/API mantidos. Reativar reinserindo o item abaixo.
          // {
          //   name: 'Locais',
          //   href: '/vendas/locaisPecas',
          //   icon: WarehouseIcon,
          //   corpo: LocaisPecasPage,
          // },
          // Separação, Conferência, Pedidos Conferidos, Tela TV e Recebimento
          // foram para o menu Estoque.
        ],
      },

      // ======= COMPRAS (do segundo arquivo) =======
      {
        name: 'Compras',
        icon: ShoppingBag,
        href: '',
        corpo: '',
        subItems: [
          {
            name: 'Dashboard',
            href: '/compras/dashBoard',
            icon: LayoutDashboard,
            corpo: DashBoardCompras,
          },
          {
            name: 'Requisições de Compra',
            href: '/compras/requisicoes-compra',
            icon: ListCheckIcon,
            corpo: RequisicoesCompra,
          },
          {
            name: 'Ordem de Compra',
            href: '/compras/ordens-compra',
            icon: FileCheck,
            corpo: ComprasTabManagerOrdens,
          },
          {
            name: 'Histórico de Compras',
            href: '/comprador/historicoCompra',
            icon: LiaFileInvoiceSolid,
            corpo: HistoricoCompra,
          },
          {
            name: 'Entradas',
            href: '/compras/entradas',
            icon: Package,
            corpo: EntradasMain,
          },
          {
            name: 'Entrada por XML de NFe',
            icon: FileText,
            href: '/compras/entrada-xml/importar-nfe',
            corpo: EntradaXmlMain,
          },
          {
            name: 'Entrada por XML de Embarque',
            icon: FileText,
            href: '/compras/entrada-xml/embarque',
            corpo: EmbarqueXmlMain,
          },
          {
            name: 'Embarque',
            icon: FileText,
            href: '/compras/embarque',
            corpo: EmbarqueOrigemMain,
          },
          {
            name: 'Importação',
            icon: CircleDollarSignIcon,
            href: '/compras/importacao',
            corpo: ImportacaoMain,
          },
          {
            name: 'Gerar Entrada (Importação)',
            icon: PackageCheck,
            href: '/compras/importacao/gerar-entrada',
            corpo: GerarEntradaImportacaoMain,
          },
          {
            name: 'Recebimento',
            href: '/entrada/recebimento',
            icon: PackageCheck,
            corpo: RecebimentoEntradaPage,
            // abre /entrada/recebimento/<codigo da filial logada> em nova aba
            linkFilial: '/entrada/recebimento',
          },
          {
            name: 'Alocação',
            href: '/alocacao',
            icon: MapPin,
            corpo: AlocacaoPage,
            // abre /alocacao/<codigo da filial logada> em nova aba
            linkFilial: '/alocacao',
          },
        ],
      },

      // ======= ESTOQUE =======
      // Os itens mantêm o href antigo (de Vendas) porque a permissão de tela é
      // pelo href. Tela TV, Conferência e Separação abrem, em nova aba, a tela
      // solta da FILIAL LOGADA (linkFilial + código: /tv/1 = MANAUS).
      {
        name: 'Estoque',
        icon: WarehouseIcon,
        href: '',
        corpo: '',
        subItems: [
          {
            name: 'Estoque',
            href: '/admin/estoque',
            icon: WarehouseIcon,
            corpo: Estoque,
          },
          {
            name: 'Tela TV',
            href: '/vendas/operacional/tv',
            icon: Tv,
            corpo: TelaTVPage,
            linkFilial: '/tv',
          },
          {
            name: 'Conferência',
            href: '/vendas/conferencia',
            icon: CheckCircle,
            corpo: ConferenciaPage,
            linkFilial: '/conferencia-estacao',
          },
          {
            name: 'Separação',
            href: '/vendas/separacao',
            icon: PackageCheck,
            corpo: SeparacaoPage,
            linkFilial: '/separacao-estacao',
          },
          {
            name: 'Recebimento',
            href: '/vendas/operacional/recebimento',
            icon: Printer,
            corpo: TelaRecebimentoPage,
          },
          {
            name: 'Pedidos Conferidos',
            href: '/vendas/conferidos',
            icon: FileCheck,
            corpo: TelaFinalizarPage,
          },
        ],
      },
      // ======= RELATÓRIOS (menu &Relatórios do Delphi) =======
      {
        name: 'Relatórios',
        icon: ChartLineIcon,
        href: '',
        corpo: '',
        subItems: [
          {
            // Relatórios › Gerenciais — mesma ordem do Delphi (src/lib/relatorios/gerenciais/catalogo.ts)
            name: 'Gerenciais',
            icon: ChartLineIcon,
            hasSubmenu: true,
            subMenuItems: MENU_RELATORIOS_GERENCIAIS,
          },
        ],
      },

      // ======= CONFIGURAÇÕES =======
      {
        name: 'Configurações',
        icon: CogIcon,
        href: '',
        corpo: '',
        subItems: [
          {
            name: 'Parâmetros',
            icon: ListCheckIcon,
            href: '/admin/configuracoes/parametros',
            corpo: Parametros,
          },
          {
            name: 'Vendas',
            icon: ShoppingBasketIcon,
            href: '/admin/configuracoes/vendas',
            corpo: Vendas,
          },
          {
            // prazo de validade do orçamento (tb_parametros) — migration 084
            name: 'Orçamento',
            icon: FileTextIcon,
            href: '/admin/configuracoes/orcamento',
            corpo: ConfigOrcamento,
          },
        ],
      },

      // ======= ACESSOS =======
      {
        name: 'Acessos',
        icon: LockIcon,
        href: '',
        corpo: '',
        subItems: [
          {
            name: 'Filiais',
            icon: Building2Icon,
            href: '/admin/controleAcesso/filiais',
            corpo: Filiais,
          },
          {
            name: 'Perfis',
            icon: BoxesIcon,
            href: '/admin/controleAcesso/perfis',
            corpo: Grupos,
          },
          {
            name: 'Telas',
            icon: Monitor,
            href: '/admin/controleAcesso/telas',
            corpo: Telas,
          },
          {
            name: 'Funções',
            icon: ShieldIcon,
            href: '/admin/controleAcesso/funcoes',
            corpo: Funcoes,
          },
          {
            name: 'Usuários',
            icon: UserCheckIcon,
            href: '/admin/controleAcesso/usuarios',
            corpo: Usuarios,
          },
          {
            name: 'Perfis e Usuários (novo)',
            icon: ShieldIcon,
            href: '/admin/acessos',
            corpo: AcessosNovo,
          },
        ],
      },

      // ======= FATURAMENTO (mescla) =======
      {
        name: 'Faturamento',
        icon: LiaFileInvoiceDollarSolid,
        href: '',
        subItems: [
          {
            name: 'Consultar Faturas',
            href: '/faturamento/consultaFatura',
            icon: Search,
            corpo: ConsultaFaturasPage,
          },
          {
            name: 'Novo Faturamento',
            href: '/faturamento/novoFaturamento',
            icon: Plus,
            corpo: NovoFaturamento,
          },
          {
            name: 'Histórico de NF',
            href: '/faturamento/historicoNF',
            icon: LiaFileInvoiceSolid,
            corpo: HistoricoNF,
          },
          {
            // Como no Delphi (Financeiro › Faturamento › Devolução): a NF de devolução de
            // compra é emitida daqui. O path continua /compras/devolucao (permissões em tb_telas).
            name: 'Devolução',
            icon: RotateCcw,
            href: '/compras/devolucao',
            corpo: DevolucaoMain,
          },

          // "Fechar Vendas" virou ação no Novo Faturamento (fecha as vendas selecionadas).
          // Tela dedicada aposentada — endpoint fechar-vendas.ts reutilizado lá.
        ],
      },

      // ======= GERENCIAMENTO =======
      {
        name: 'Gerenciamento',
        icon: CogIcon,
        href: '',
        corpo: '',
        subItems: [
          {
            name: 'Kickback Bosch',
            href: '/gerenciamento/produtos/kickback',
            icon: Upload,
            corpo: KickbackBosch,
          },
        ],
      },
    ],
  },
];

interface PageSidebarProps {
  tela: string;
  permissoes: string[] | undefined;
}
interface SubMenuItemThirdLevel {
  name: string;
  href: string;
  corpo?: React.ComponentType<any> | string;
}

interface SubMenuItem {
  name: string;
  href?: string;
  icon?: React.ComponentType<any>;
  corpo?: React.ComponentType<any> | string;
  hasSubmenu?: boolean;
  subMenuItems?: SubMenuItemThirdLevel[];
  openInNewTab?: boolean;
  /** Abre em nova aba a tela solta da filial logada: `${linkFilial}/${codigo_filial}`. */
  linkFilial?: string;
}

interface MenuItem {
  name: string;
  href: string;
  icon?: React.ComponentType<any>;
  corpo?: React.ComponentType<any> | string;
  subItems?: SubMenuItem[];
  hasSubmenu?: boolean;
  subMenuItems?: SubMenuItemThirdLevel[];
}
/**
 * Mantém só os subitens permitidos. Num grupo de 3º nível (ex.: Financeiro >
 * Arquivos) também poda os filhos, para o usuário ver apenas as telas às quais
 * tem direito — e some com o grupo inteiro quando não sobra nenhuma.
 */
function filtrarSubItems(
  subItems: SubMenuItem[],
  permitidos: string[],
): SubMenuItem[] {
  return subItems
    .map((sub) => {
      if (sub.hasSubmenu && sub.subMenuItems) {
        const filhos = sub.subMenuItems.filter((t) =>
          permitidos.includes(t.href),
        );
        return filhos.length ? { ...sub, subMenuItems: filhos } : null;
      }
      return sub.href && permitidos.includes(sub.href) ? sub : null;
    })
    .filter(Boolean) as SubMenuItem[];
}

function encontrarCorpoPorTela(
  tela: string,
  menus: any[],
): React.ComponentType | typeof Carregamento {
  // Casos especiais (do segundo arquivo)
  if (tela === '/compras/importacao/gerar-entrada') return GerarEntradaImportacaoMain;
  if (tela === '/compras/importacao') return ImportacaoMain;
  if (tela === '/compras/devolucao') return DevolucaoMain;
  if (tela === '/compras/entrada-xml/embarque') return EmbarqueXmlMain;
  if (tela === '/compras/embarque') return EmbarqueOrigemMain;
  if (tela === '/compras/ordens-compra') return ComprasTabManagerOrdens;
  if (
    tela === '/compras/entrada-xml/gerar-nfe' ||
    tela === '/compras/entrada-xml/importar-nfe'
  ) {
    return EntradaXmlMain;
  }

  for (const menu of menus) {
    for (const item of menu.items) {
      if (item.href && item.href === tela) return item.corpo;
      for (const terceiro of item.subMenuItems ?? []) {
        if (terceiro.href === tela) return terceiro.corpo;
      }
      if (item.subItems?.length > 0) {
        for (const subItem of item.subItems) {
          if (subItem.href && subItem.href === tela) return subItem.corpo;
          // 3º nível (ex.: Financeiro > Arquivos > Compradores)
          for (const terceiro of subItem.subMenuItems ?? []) {
            if (terceiro.href === tela) return terceiro.corpo;
          }
        }
      }
    }
  }
  return Carregamento;
}

const PageSidebar: React.FC<PageSidebarProps> = ({ tela, permissoes }) => {
  const [telaMudou, setTelaMudou] = React.useState(tela);
  const handleTelaMudou = (newTela: string) => setTelaMudou(newTela);

  const [valorF, setValorF] = React.useState<any[]>([]);
  // Faturamento: devoluções de compra aguardando NF (contador no menu + alerta de nova).
  const devolucoesPendentes = useAlertaDevolucoes((permissoes ?? []).includes('/compras/devolucao'));
  const corpoAtual = encontrarCorpoPorTela(tela, valorF);

  React.useEffect(() => {
    const novoValorF = menus.map((menu) => {
      // 1) Filtra itens conforme permissões (suportando 3º nível)
      const itensFiltrados = menu.items
        .map((item) => {
          const novoItem: MenuItem = { ...item };

          // Se item tem subMenuItems (3º nível) diretamente
          if (novoItem.hasSubmenu && novoItem.subMenuItems) {
            const temPermissaoFilho = novoItem.subMenuItems.some((sub) =>
              (permissoes ?? []).includes(sub.href),
            );
            if (temPermissaoFilho) return novoItem;
          }

          // Se item principal é permitido
          if (novoItem.href && (permissoes ?? []).includes(novoItem.href)) {
            if (novoItem.subItems?.length) {
              novoItem.subItems = filtrarSubItems(
                novoItem.subItems,
                permissoes ?? [],
              );
            }
            return novoItem;
          }

          // Se não é permitido no principal, verificar subItems
          if (novoItem.subItems?.length) {
            const novosSubItems = filtrarSubItems(
              novoItem.subItems,
              permissoes ?? [],
            );

            if (novosSubItems.length > 0)
              return { ...novoItem, subItems: novosSubItems };
          }

          return null;
        })
        .filter(Boolean) as MenuItem[];

      // 2) Ordenar subitems A-Z (no Cadastro, prioriza Cliente/Fornecedor/Transportadora/Produto)
      const PRIORIDADE_CADASTRO = [
        'Clientes',
        'Fornecedores',
        'Transportadoras',
        'Produtos',
      ];
      // Compras tem ordem definida pelo negócio (não alfabética).
      const ORDEM_COMPRAS = [
        'Dashboard',
        'Requisições de Compra',
        'Ordem de Compra',
        'Entrada por XML de NFe',
        'Entradas',
        'Importação',
        'Gerar Entrada (Importação)',
        'Recebimento',
        'Alocação',
        'Histórico de Compras',
      ];
      itensFiltrados.forEach((it) => {
        if (!it.subItems?.length) return;
        if (it.name === 'Cadastro') {
          it.subItems.sort((a, b) => {
            const ia = PRIORIDADE_CADASTRO.indexOf(a.name || '');
            const ib = PRIORIDADE_CADASTRO.indexOf(b.name || '');
            if (ia !== -1 || ib !== -1) {
              return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
            }
            return (a.name || '').localeCompare(b.name || '');
          });
        } else if (it.name === 'Compras') {
          it.subItems.sort((a, b) => {
            const ia = ORDEM_COMPRAS.indexOf(a.name || '');
            const ib = ORDEM_COMPRAS.indexOf(b.name || '');
            const va = ia === -1 ? 999 : ia;
            const vb = ib === -1 ? 999 : ib;
            if (va !== vb) return va - vb;
            return (a.name || '').localeCompare(b.name || '');
          });
        } else {
          it.subItems.sort((a, b) =>
            (a.name || '').localeCompare(b.name || ''),
          );
        }
      });

      // 3) Garantir DashBoard no topo e ordenar o resto A-Z
      const dash = itensFiltrados.find((i) => i.name === 'DashBoard');
      const outros = itensFiltrados.filter((i) => i.name !== 'DashBoard');
      outros.sort((a, b) => (a.name || '').localeCompare(b.name || ''));

      const itensFinais = (dash ? [dash, ...outros] : outros).map((it) =>
        devolucoesPendentes > 0 && it.subItems?.some((s) => s.href === '/compras/devolucao')
          ? {
              ...it,
              // objeto novo: os itens do menu são compartilhados (não mutar o original)
              subItems: it.subItems.map((s) =>
                s.href === '/compras/devolucao' ? { ...s, name: `${s.name} (${devolucoesPendentes})` } : s,
              ),
            }
          : it,
      );
      return { ...menu, items: itensFinais };
    });

    setValorF(novoValorF);
  }, [permissoes, tela, devolucoesPendentes]);

  return (
    <div className="flex w-full flex-col bg-muted/40">
      <Suspense fallback={<div className="h-full w-full" />}>
        <Padrao
          setTelaMudou={handleTelaMudou}
          menus={valorF}
          tela={tela}
          Corpo={corpoAtual}
        />
      </Suspense>
    </div>
  );
};

export default PageSidebar;
