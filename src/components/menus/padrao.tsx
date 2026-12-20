import React, { lazy, Suspense } from 'react';
import Padrao from '@/components/template/layout/padrao';
import Carregamento from '@/utils/carregamento';
import {
  ShoppingBag,
  LayoutDashboardIcon,
  DiamondPlusIcon,
  BadgeDollarSignIcon,
  BoxesIcon,
  Building2Icon,
  ChartLineIcon,
  CircleDollarSignIcon,
  CogIcon,
  HandCoinsIcon,
  HandshakeIcon,
  LandmarkIcon,
  ListCheckIcon,
  LockIcon,
  ShieldIcon,
  ShoppingBasketIcon,
  Monitor,
  UserCheckIcon,
  WarehouseIcon,
  Warehouse,
  Briefcase,
  LayoutDashboard,
  LockOpenIcon,
  Package,
  PackageCheck,
  BookText,
  UploadIcon,
  FileTextIcon,
  Truck,
  PackageSearch,
  Repeat,
  ClipboardList,
  Store,
  CircleHelpIcon,
} from 'lucide-react';
import {
  LiaFileInvoiceSolid,
  LiaFileInvoiceDollarSolid,
} from 'react-icons/lia';
import { TbCashRegister } from 'react-icons/tb';
import { ajudasLiberadas, hrefAjuda } from '@/lib/ajuda/catalogo';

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
import PrecosKickbackPage from '@/components/corpo/admin/cadastro/precosKickback';
import DadosEmpresa from '@/components/corpo/admin/cadastro/dadosEmpresa';
import TransportadorasPage from '../corpo/admin/cadastro/transportadoras';
import CfopPage from '../corpo/admin/cadastro/cfop';
import OperadorasPage from '../corpo/admin/cadastro/operadoras';
import FormaPgtoPage from '../corpo/admin/cadastro/formaPgto';
import LocacoesProdutoPage from '../corpo/admin/cadastro/locacoes';
import TipoOperacaoFiscalPage from '../corpo/admin/cadastro/tipoOperacaoFiscal';
import FormacaoPrecoVendaPage from '../corpo/admin/cadastro/formacao-preco';
import TabelasPrecoPage from '../corpo/admin/cadastro/tabelasPreco';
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
import DashboardFinanceiro from '@/components/corpo/financeiro/dashboard';
import HistoricoNF from '@/components/corpo/faturamento/historicoNF';
import NovoFaturamento from '@/components/corpo/faturamento/novoFaturamento';
import ConsultaFaturasPage from '../corpo/faturamento/ConsultaFatura/ConsultaFatura';

// Vendas / Operacional - Lazy loading para componentes pesados
const Vendas = lazy(() => import('@/components/corpo/admin/vendas'));
const ConfigOrcamento = lazy(() => import('@/components/corpo/admin/configuracoes/orcamento'));
const CreditoFornecedor = lazy(() => import('@/components/corpo/admin/financeiro/creditoFornecedor'));
const NotasServico = lazy(() => import('@/components/corpo/faturamento/notasServico'));
const NotasServicoTomadas = lazy(() => import('@/components/corpo/faturamento/notasServico/Tomadas'));
const ManualCompras = lazy(() => import('@/components/corpo/ajuda/ManualCompras'));
const ManualEstoque = lazy(() => import('@/components/corpo/ajuda/ManualEstoque'));
const ManualFinanceiro = lazy(() => import('@/components/corpo/ajuda/ManualFinanceiro'));
const ManualVendas = lazy(() => import('@/components/corpo/ajuda/ManualVendas'));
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
const ReposicaoEstoque = lazy(() => import('@/components/corpo/comprador/Reposicao'));
const TransferenciaReferencia = lazy(() => import('@/components/corpo/estoque/TransferenciaReferencia'));
const InventarioPainel = lazy(() => import('@/components/corpo/estoque/Inventario'));
const DevolucaoEstacao = lazy(() => import('@/pages/devolucao-estacao'));
const VendaBalcao = lazy(() => import('@/components/corpo/vendas/vendaBalcao'));
const PortalPedidos = lazy(() => import('@/components/corpo/portalClientes/Pedidos'));
const PortalAcessos = lazy(() => import('@/components/corpo/portalClientes/Acessos'));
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
import { MENU_RELATORIOS_POR_GRUPO } from '@/components/corpo/relatorios/gerenciais';
import { GRUPOS_RELATORIOS } from '@/lib/relatorios/gerenciais/catalogo';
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


// Ícone de cada grupo do menu Relatórios.
const ICONE_GRUPO_RELATORIO: Record<string, React.ComponentType<any>> = {
  Vendas: ShoppingBasketIcon,
  Faturamento: LiaFileInvoiceDollarSolid,
  'Vendedores e Comissão': HandCoinsIcon,
  'Extratos de Produto': FileTextIcon,
  Estoque: WarehouseIcon,
  Compras: ShoppingBag,
  Marcas: ChartLineIcon,
};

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
            name: 'ICMS-ST',
            href: '/admin/legislacao/legislacaoIcmsst',
            icon: ListCheckIcon,
            corpo: LegislacaoIcmsstPage,
          },
          {
            name: 'ICMS-ST - NCM',
            href: '/admin/legislacao/legislacaoNcm',
            icon: ListCheckIcon,
            corpo: LegislacaoNcmPage,
          },
          {
            name: 'Signatários',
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
        // Agrupado em 05/12/2026 (3º nível). Os hrefs NÃO mudam: a permissão de tela (tb_telas) é por href.
        subItems: [
          {
            name: 'Pessoas',
            icon: HandshakeIcon,
            hasSubmenu: true,
            subMenuItems: [
              { name: 'Clientes', href: '/admin/cadastros/clientes', corpo: Clientes },
              { name: 'Fornecedores', href: '/admin/cadastros/fornecedores', corpo: Fornecedores },
              { name: 'Transportadoras', href: '/admin/cadastros/transportadora', corpo: TransportadorasPage },
              { name: 'Vendedores', href: '/admin/cadastros/vendedores', corpo: Vendedores },
            ],
          },
          {
            name: 'Produtos',
            icon: BoxesIcon,
            hasSubmenu: true,
            subMenuItems: [
              // Produtos primeiro (mais usado); o resto em ordem alfabética.
              { name: 'Produtos', href: '/admin/cadastros/produtos', corpo: Produtos },
              { name: 'Consulta de Preços', href: '/admin/cadastros/preco', corpo: FormacaoPrecoVendaPage },
              { name: 'Grupo de Produtos', href: '/admin/cadastros/grupoDeProdutos', corpo: GrupoDeProdutos },
              { name: 'Grupos de Função', href: '/admin/cadastros/gruposFuncao', corpo: GruposFuncao },
              { name: 'Marcas', href: '/admin/cadastros/marcas', corpo: Marcas },
              { name: 'Preços Kickback Bosch', href: '/admin/cadastros/precosKickback', corpo: PrecosKickbackPage },
              { name: 'Referência de Fábrica', href: '/admin/cadastros/refFabrica', corpo: RefFabrica },
              { name: 'Tabelas de Preço', href: '/admin/cadastros/tabelasPreco', corpo: TabelasPrecoPage },
            ],
          },
          {
            name: 'Estoque',
            icon: Warehouse,
            hasSubmenu: true,
            subMenuItems: [
              { name: 'Armazéns', href: '/admin/cadastros/armazens', corpo: Armazens },
              { name: 'Locais', href: '/admin/cadastros/locais', corpo: LocaisPage },
              { name: 'Locações do Produto', href: '/admin/cadastros/locacoes', corpo: LocacoesProdutoPage },
            ],
          },
          {
            name: 'Fiscal',
            icon: FileTextIcon,
            hasSubmenu: true,
            subMenuItems: [
              { name: 'CFOP', href: '/admin/cadastros/cfop', corpo: CfopPage },
              { name: 'Classificação Fiscal', href: '/admin/cadastros/classificacaoFiscal', corpo: ClassificacaoFiscal },
              { name: 'Tipos de Operação Fiscal', href: '/admin/cadastros/tiposOperacaoFiscal', corpo: TipoOperacaoFiscalPage },
            ],
          },
          {
            name: 'Financeiro',
            icon: LandmarkIcon,
            hasSubmenu: true,
            subMenuItems: [
              { name: 'Bancos e Contas', href: '/admin/cadastros/bancos', corpo: BancosContas },
              { name: 'Conta Financeira', href: '/admin/cadastros/contaFinanceira', corpo: ContaFinanceira },
              { name: 'Forma de Pagamento', href: '/admin/cadastros/formaPgto', corpo: FormaPgtoPage },
              { name: 'Forma de Recebimento', href: '/admin/cadastros/formaPagamento', corpo: FormaPagamento },
              { name: 'Operadoras de Cartão', href: '/admin/cadastros/operadoras', corpo: OperadorasPage },
            ],
          },
          // Unidades Melo = unidades de "Entrega em"/"Destinado para" das compras (href /compras/unidades).
          {
            name: 'Empresa',
            icon: Briefcase,
            hasSubmenu: true,
            subMenuItems: [
              // Dados Empresa primeiro (principal); o resto em ordem alfabética.
              { name: 'Dados Empresa', href: '/admin/cadastros/dadosEmpresa', corpo: DadosEmpresa },
              { name: 'Configuração SMTP', href: '/admin/cadastros/smtp', corpo: SMTPList },
              { name: 'Informativos', href: '/admin/cadastros/informativos', corpo: Informativos },
              { name: 'Unidades Melo', href: '/compras/unidades', corpo: UnidadesMeloMain },
            ],
          },
        ],
      },

      // ======= FINANCEIRO =======
      // Agrupado em 06/12/2026 (3º nível, como o Cadastro). Os hrefs NÃO mudam: a permissão
      // de tela (tb_telas) é por href, e cada grupo só mostra as telas que o perfil pode ver.
      {
        name: 'Financeiro',
        href: '',
        icon: BadgeDollarSignIcon,
        corpo: '',
        subItems: [
          {
            name: 'Dashboard',
            href: '/admin/financeiro/dashboard',
            icon: ChartLineIcon,
            corpo: DashboardFinanceiro,
          },
          {
            name: 'Contas a Receber',
            icon: HandCoinsIcon,
            hasSubmenu: true,
            subMenuItems: [
              { name: 'Contas a Receber', href: '/admin/financeiro/contasAReceber', corpo: ContasAReceber },
              // Mesmo href de antes (era Cadastro › Pessoas): o acesso dos perfis não muda.
              { name: 'Crédito Temporário', href: '/admin/cadastros/creditoTemporario', corpo: CreditoTemporario },
              { name: 'Previsto x Recebido (Atrasados)', href: '/admin/previstoRecebido', corpo: PrevistoRecebido },
              { name: 'Relatório de Cartão', href: '/admin/financeiro/relatorio-cartao', corpo: RelatorioConciliacaoCartao },
              // CNAB 400: gera remessa e importa retorno de cobrança
              { name: 'Remessa de Cobrança', href: '/admin/financeiro/remessa', corpo: RemessaEquifax },
            ],
          },
          {
            name: 'Contas a Pagar',
            icon: LandmarkIcon,
            hasSubmenu: true,
            subMenuItems: [
              { name: 'Contas a Pagar', href: '/admin/financeiro/contasAPagar', corpo: ContasAPagar },
              { name: 'Comissão de Vendedor', href: '/admin/financeiro/comissao', corpo: RelatorioComissao },
              // roteiro docs/saldo-fornecedor/roteiro-adiantamento-nfe-credito.md (fase 4)
              { name: 'Crédito de Fornecedor', href: '/admin/financeiro/creditoFornecedor', corpo: CreditoFornecedor },
              // gera o título a pagar do frete
              { name: 'Nota de Conhecimento', href: '/admin/financeiro/faturar', corpo: Faturar },
            ],
          },
          {
            name: 'Caixa e Bancos',
            icon: TbCashRegister,
            hasSubmenu: true,
            subMenuItems: [
              { name: 'Caixa', href: '/admin/financeiro/caixa', corpo: Caixa },
              { name: 'Fluxo de Caixa', href: '/admin/fluxoCaixa', corpo: FluxoCaixa },
              { name: 'Movimento Diário do Caixa', href: '/admin/caixaDiario', corpo: CaixaDiario },
            ],
          },
          {
            // Como no Delphi (Financeiro › Faturamento). Era menu próprio até 06/12/2026.
            name: 'Faturamento',
            icon: LiaFileInvoiceDollarSolid,
            hasSubmenu: true,
            subMenuItems: [
              { name: 'Consultar Faturas', href: '/faturamento/consultaFatura', corpo: ConsultaFaturasPage },
              { name: 'Novo Faturamento', href: '/faturamento/novoFaturamento', corpo: NovoFaturamento },
              { name: 'Histórico de NF', href: '/faturamento/historicoNF', corpo: HistoricoNF },
              // Delphi: Financeiro › Faturamento › Devolução. A NF de devolução de compra é
              // emitida daqui; o path continua /compras/devolucao (permissões em tb_telas).
              { name: 'Devolução', href: '/compras/devolucao', corpo: DevolucaoMain },
            ],
          },
          {
            // NFS-e (no Delphi: Financeiro > Nota Fiscal de Serviço > Prestado / Tomado)
            name: 'Notas de Serviço',
            icon: LiaFileInvoiceSolid,
            hasSubmenu: true,
            subMenuItems: [
              { name: 'Prestadas', href: '/admin/financeiro/notasServico', corpo: NotasServico },
              { name: 'Tomadas', href: '/admin/financeiro/notasServicoTomadas', corpo: NotasServicoTomadas },
            ],
          },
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
          {
            // Delphi: Operação de venda > Venda Balcão (pré-pedido → FAG + NFC-e do 99999 BALCAO)
            name: 'Venda Balcão',
            href: '/vendas/venda-balcao',
            icon: Store,
            corpo: VendaBalcao,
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

      // ======= PORTAL CLIENTES (lado da Melo do Portal do Cliente; migration 139) =======
      {
        name: 'Portal Clientes',
        icon: HandshakeIcon,
        href: '',
        corpo: '',
        subItems: [
          {
            name: 'Pedidos do Portal',
            href: '/portal-clientes/pedidos',
            icon: ShoppingBag,
            corpo: PortalPedidos,
          },
          {
            name: 'Acessos e Convites',
            href: '/portal-clientes/acessos',
            icon: UserCheckIcon,
            corpo: PortalAcessos,
          },
        ],
      },

      // ======= COMPRAS =======
      // Agrupado em 06/12/2026 (3º nível). Os hrefs NÃO mudam: a permissão de tela é por href.
      // Recebimento de Nota e Alocação foram para Estoque › Chegada de Mercadoria.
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
            name: 'Reposição de Estoque',
            href: '/compras/reposicao',
            icon: PackageSearch,
            corpo: ReposicaoEstoque,
          },
          {
            name: 'Pedidos',
            icon: ListCheckIcon,
            hasSubmenu: true,
            subMenuItems: [
              { name: 'Requisições de Compra', href: '/compras/requisicoes-compra', corpo: RequisicoesCompra },
              { name: 'Ordem de Compra', href: '/compras/ordens-compra', corpo: ComprasTabManagerOrdens },
              { name: 'Histórico de Compras', href: '/comprador/historicoCompra', corpo: HistoricoCompra },
            ],
          },
          {
            name: 'Entrada de Nota',
            icon: Package,
            hasSubmenu: true,
            subMenuItems: [
              { name: 'Entrada por XML de NFe', href: '/compras/entrada-xml/importar-nfe', corpo: EntradaXmlMain },
              { name: 'Entradas', href: '/compras/entradas', corpo: EntradasMain },
              // Como no Delphi (Operação de compra › Transferencia, FrmTransfVenda): parte de uma
              // entrada e distribui os itens para as filiais (gera a venda de transferência).
              { name: 'Transferência', href: '/admin/financeiro/transferencia', corpo: Transferencia },
            ],
          },
          {
            name: 'Importação',
            icon: CircleDollarSignIcon,
            hasSubmenu: true,
            subMenuItems: [
              { name: 'Importação (DI)', href: '/compras/importacao', corpo: ImportacaoMain },
              { name: 'Gerar Entrada (Importação)', href: '/compras/importacao/gerar-entrada', corpo: GerarEntradaImportacaoMain },
              { name: 'Embarque', href: '/compras/embarque', corpo: EmbarqueOrigemMain },
              { name: 'Entrada por XML de Embarque', href: '/compras/entrada-xml/embarque', corpo: EmbarqueXmlMain },
            ],
          },
        ],
      },

      // ======= ESTOQUE =======
      // Agrupado em 06/12/2026: a chegada de mercadoria (compras) separada da expedição (vendas).
      // Os itens mantêm o href antigo porque a permissão de tela é pelo href. Os que têm
      // linkFilial abrem, em nova aba, a tela solta da FILIAL LOGADA (/tv/1 = MANAUS).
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
            // Delphi: Estoque › Transferência por Referência (troca o estoque de uma referência para outra).
            name: 'Transferência por Referência',
            href: '/estoque/transferencia-referencia',
            icon: Repeat,
            corpo: TransferenciaReferencia,
          },
          {
            // Delphi: INVENTARIO.exe. Contar (só os marcados), abrir, acompanhar e bloquear para venda.
            name: 'Inventário',
            href: '/estoque/inventario',
            icon: ClipboardList,
            corpo: InventarioPainel,
          },
          {
            // Mercadoria que chega das compras: recebe a nota e guarda no endereço.
            name: 'Chegada de Mercadoria',
            icon: PackageCheck,
            hasSubmenu: true,
            subMenuItems: [
              { name: 'Recebimento de Nota', href: '/entrada/recebimento', corpo: RecebimentoEntradaPage, linkFilial: '/entrada/recebimento' },
              { name: 'Alocação', href: '/alocacao', corpo: AlocacaoPage, linkFilial: '/alocacao' },
            ],
          },
          {
            // Pedidos de venda: fila de impressão → separação → conferência → finalizar.
            name: 'Expedição de Vendas',
            icon: Truck,
            hasSubmenu: true,
            subMenuItems: [
              { name: 'Recebimento de Pedidos', href: '/vendas/operacional/recebimento', corpo: TelaRecebimentoPage },
              { name: 'Separação', href: '/vendas/separacao', corpo: SeparacaoPage, linkFilial: '/separacao-estacao' },
              { name: 'Conferência', href: '/vendas/conferencia', corpo: ConferenciaPage, linkFilial: '/conferencia-estacao' },
              { name: 'Pedidos Conferidos', href: '/vendas/conferidos', corpo: TelaFinalizarPage },
              // Peças separadas de venda cancelada/reduzida ou de nota cancelada: voltam ao armazém.
              { name: 'Devolver à Prateleira', href: '/estoque/devolver-prateleira', corpo: DevolucaoEstacao, linkFilial: '/devolucao-estacao' },
              { name: 'Tela TV', href: '/vendas/operacional/tv', corpo: TelaTVPage, linkFilial: '/tv' },
            ],
          },
        ],
      },
      // ======= RELATÓRIOS (menu &Relatórios do Delphi) =======
      {
        name: 'Relatórios',
        icon: ChartLineIcon,
        href: '',
        corpo: '',
        // Agrupado por assunto em 06/12/2026 (antes: tudo em "Gerenciais"). Grupo e "oculto" de
        // cada relatório ficam em src/lib/relatorios/gerenciais/catalogo.ts; os hrefs não mudam.
        subItems: MENU_RELATORIOS_POR_GRUPO.map((g) => ({
          name: g.grupo,
          icon: ICONE_GRUPO_RELATORIO[g.grupo] || ChartLineIcon,
          hasSubmenu: true,
          subMenuItems: g.itens,
        })),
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

      // ======= AJUDA (manuais; quem tem alguma tela do módulo vê o manual dele) =======
      {
        name: 'Ajuda',
        icon: CircleHelpIcon,
        href: '',
        corpo: '',
        subItems: [
          { name: 'Compras', href: hrefAjuda('compras'), icon: ShoppingBasketIcon, corpo: ManualCompras },
          { name: 'Estoque', href: hrefAjuda('estoque'), icon: WarehouseIcon, corpo: ManualEstoque },
          { name: 'Financeiro', href: hrefAjuda('financeiro'), icon: CircleDollarSignIcon, corpo: ManualFinanceiro },
          { name: 'Vendas', href: hrefAjuda('vendas'), icon: TbCashRegister, corpo: ManualVendas },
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
  openInNewTab?: boolean;
  /** Abre em nova aba a tela solta da filial logada: `${linkFilial}/${codigo_filial}`. */
  linkFilial?: string;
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

const PageSidebar: React.FC<PageSidebarProps> = ({ tela, permissoes: telas }) => {
  const permissoes = React.useMemo(() => [...(telas ?? []), ...ajudasLiberadas(telas ?? [])], [telas]);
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
      // Grupos do Cadastro: os mais usados primeiro, o resto A-Z.
      const PRIORIDADE_CADASTRO = ['Pessoas', 'Produtos'];
      // Financeiro: ordem do dia a dia (não alfabética); dentro dos grupos fica a ordem declarada.
      const ORDEM_FINANCEIRO = ['Dashboard', 'Contas a Receber', 'Contas a Pagar', 'Caixa e Bancos', 'Faturamento', 'Notas de Serviço', 'Arquivos'];
      // Compras tem ordem definida pelo negócio (não alfabética).
      const ORDEM_COMPRAS = ['Dashboard', 'Pedidos', 'Entrada de Nota', 'Importação'];
      const ORDEM_ESTOQUE = ['Estoque', 'Chegada de Mercadoria', 'Expedição de Vendas'];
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
        } else if (it.name === 'Relatórios') {
          const ordem: string[] = GRUPOS_RELATORIOS;
          it.subItems.sort((a, b) => ordem.indexOf(a.name || '') - ordem.indexOf(b.name || ''));
        } else if (it.name === 'Estoque') {
          it.subItems.sort((a, b) => {
            const ia = ORDEM_ESTOQUE.indexOf(a.name || '');
            const ib = ORDEM_ESTOQUE.indexOf(b.name || '');
            return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib) || (a.name || '').localeCompare(b.name || '');
          });
        } else if (it.name === 'Financeiro') {
          it.subItems.sort((a, b) => {
            const ia = ORDEM_FINANCEIRO.indexOf(a.name || '');
            const ib = ORDEM_FINANCEIRO.indexOf(b.name || '');
            return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib) || (a.name || '').localeCompare(b.name || '');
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
      // Ajuda fica sempre por último.
      outros.sort((a, b) => Number(a.name === 'Ajuda') - Number(b.name === 'Ajuda') || (a.name || '').localeCompare(b.name || ''));

      // Contador de devoluções pendentes (Financeiro › Faturamento › Devolução, 3º nível).
      // Objetos novos: os itens do menu são compartilhados (não mutar o original).
      const DEV = '/compras/devolucao';
      const comContador = (s: SubMenuItem): SubMenuItem => {
        if (s.href === DEV) return { ...s, name: `${s.name} (${devolucoesPendentes})` };
        if (s.subMenuItems?.some((t) => t.href === DEV)) {
          return {
            ...s,
            name: `${s.name} (${devolucoesPendentes})`,
            subMenuItems: s.subMenuItems.map((t) => (t.href === DEV ? { ...t, name: `${t.name} (${devolucoesPendentes})` } : t)),
          };
        }
        return s;
      };
      const itensFinais = (dash ? [dash, ...outros] : outros).map((it) =>
        devolucoesPendentes > 0 && it.subItems?.some((s) => s.href === DEV || s.subMenuItems?.some((t) => t.href === DEV))
          ? { ...it, subItems: it.subItems.map(comContador) }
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
