import React, { useContext, useEffect, useState, useCallback } from 'react';
import { Menu, X, LockOpen, Tag, ShoppingCart, BarChart3, Receipt, DollarSign, Settings2, Package, Users, FileText, Truck, Star, Wallet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import PerfilPagina from '@/components/template/perfil';
import { AuthContext } from '@/contexts/authContexts';
import { ComponentType } from 'react';
import { useRouter } from 'next/router';

interface LayoutPaginaProps {
  ampliar?: boolean;
  readonly handleAmpliar: (arg0: boolean) => void;
  Corpo?: ComponentType<any>;
  tela?: string;
}

const LayoutPagina: React.FC<LayoutPaginaProps> = ({
  ampliar,
  handleAmpliar,
  Corpo,
}) => {
  const { user } = useContext(AuthContext);
  const perfilUser = user;
  const router = useRouter();
  const [vendasBloqueadas, setVendasBloqueadas] = useState(0);
  const [solicitacoesCredito, setSolicitacoesCredito] = useState(0);
  const [promoAlerta, setPromoAlerta] = useState<{ total: number; msg: string }>({ total: 0, msg: '' });
  const [showAtalhoConfig, setShowAtalhoConfig] = useState(false);

  // Mapa de ícones disponíveis para atalhos
  const ICONES_MAP: Record<string, any> = { ShoppingCart, BarChart3, Receipt, DollarSign, Package, Users, FileText, Truck, Star, Settings2 };
  const ATALHOS_DISPONIVEIS = [
    { icon: 'ShoppingCart', label: 'Central de Vendas', href: '/vendas/centralVendasV2' },
    { icon: 'BarChart3', label: 'Dashboard', href: '/vendas/dashboard' },
    { icon: 'Receipt', label: 'Faturamento', href: '/faturamento/consulta' },
    { icon: 'DollarSign', label: 'Caixa', href: '/financeiro/caixa' },
    { icon: 'Package', label: 'Produtos', href: '/cadastro/produtos' },
    { icon: 'Users', label: 'Clientes', href: '/cadastro/clientes' },
    { icon: 'FileText', label: 'Contas a Receber', href: '/financeiro/contasReceber' },
    { icon: 'Truck', label: 'Compras', href: '/compras/ordens' },
    { icon: 'Star', label: 'Promoções', href: '/vendas/promocoes' },
  ];
  const ATALHOS_PADRAO = ['/vendas/centralVendasV2', '/vendas/dashboard', '/faturamento/consulta', '/financeiro/caixa'];
  const [atalhosSelecionados, setAtalhosSelecionados] = useState<string[]>(ATALHOS_PADRAO);

  // Carregar atalhos salvos do usuário
  useEffect(() => {
    if (!user?.login_user_login) return;
    fetch(`/api/userPreferences?user=${encodeURIComponent(user.login_user_login)}&screen=atalhos_cabecalho`)
      .then(r => r.json())
      .then(d => { if (d.preferences?.hrefs) setAtalhosSelecionados(d.preferences.hrefs); })
      .catch(() => {});
  }, [user?.login_user_login]);

  const salvarAtalhos = (novos: string[]) => {
    setAtalhosSelecionados(novos);
    if (!user?.login_user_login) return;
    fetch('/api/userPreferences', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user: user.login_user_login, screen: 'atalhos_cabecalho', preferences: { hrefs: novos } }),
    }).catch(() => {});
  };

  const toggleAtalho = (href: string) => {
    const novos = atalhosSelecionados.includes(href)
      ? atalhosSelecionados.filter(h => h !== href)
      : atalhosSelecionados.length < 5 ? [...atalhosSelecionados, href] : atalhosSelecionados;
    salvarAtalhos(novos);
  };

  // Verificar se o usuário tem função DBV (Desbloquear Venda)
  const temDBV = user?.funcoes?.some((f: any) => (typeof f === 'string' ? f : f?.sigla) === 'DBV');
  const isAdmin = user?.perfil === 'ADMINISTRAÇÃO';

  // Buscar contagem de vendas bloqueadas
  const fetchBloqueadas = useCallback(async () => {
    if (!temDBV) return;
    try {
      const url = isAdmin
        ? '/api/vendas/get?page=1&perPage=1&status=bloqueada'
        : `/api/vendas/get?page=1&perPage=1&status=bloqueada&codvend_usuario=${user?.codusr || ''}`;
      const resp = await fetch(url);
      const data = await resp.json();
      setVendasBloqueadas(data?.meta?.total || 0);
    } catch { /* ignora */ }
  }, [temDBV, isAdmin, user?.codusr]);

  // Solicitações de crédito da venda aguardando o Financeiro (CLI_FIN ou CLI_FIN_RES)
  const podeLiberarCredito = user?.funcoes?.some((f: any) => ['CLI_FIN', 'CLI_FIN_RES'].includes(typeof f === 'string' ? f : f?.sigla));
  const fetchSolicitacoesCredito = useCallback(async () => {
    if (!podeLiberarCredito) return;
    try {
      const resp = await fetch('/api/vendas/solicitacao-credito?pendentes=1');
      const data = await resp.json();
      setSolicitacoesCredito(Number(data?.total || 0));
    } catch { /* ignora */ }
  }, [podeLiberarCredito]);

  // A tela do Financeiro avisa quando aprova/recusa, para o número cair na hora
  useEffect(() => {
    const atualizar = () => { fetchSolicitacoesCredito(); };
    window.addEventListener('solicitacaoCredito:atualizar', atualizar);
    return () => window.removeEventListener('solicitacaoCredito:atualizar', atualizar);
  }, [fetchSolicitacoesCredito]);

  // Buscar notificações de promoção (expirando por data ou estoque acabando)
  const fetchPromoAlerta = useCallback(async () => {
    try {
      const resp = await fetch('/api/vendas/notificacoes');
      const data = await resp.json();
      const qtdPromo = (data?.promoExpirando?.qtd || 0) + (data?.promoEstoque?.qtd || 0);
      const msgs: string[] = [];
      if (data?.promoExpirando?.qtd > 0) msgs.push(`${data.promoExpirando.qtd} expirando por data`);
      if (data?.promoEstoque?.qtd > 0) msgs.push(`${data.promoEstoque.qtd} com estoque acabando`);
      setPromoAlerta({ total: qtdPromo, msg: msgs.join(' | ') });
    } catch { /* ignora */ }
  }, []);

  // Aviso de ambiente de teste: no endereço de homologação (sistemahomolog...),
  // no localhost (usa o mesmo banco de teste) ou com NEXT_PUBLIC_AMBIENTE=homologacao.
  // Em produção não aparece.
  const [emHomologacao, setEmHomologacao] = useState(false);
  useEffect(() => {
    const host = window.location.hostname.toLowerCase();
    setEmHomologacao(
      host.includes('homolog') ||
        host === 'localhost' ||
        host === '127.0.0.1' ||
        process.env.NEXT_PUBLIC_AMBIENTE === 'homologacao',
    );
  }, []);

  useEffect(() => {
    fetchBloqueadas();
    fetchPromoAlerta();
    fetchSolicitacoesCredito();
    const interval = setInterval(() => { fetchBloqueadas(); fetchPromoAlerta(); fetchSolicitacoesCredito(); }, 60000);
    return () => clearInterval(interval);
  }, [fetchBloqueadas, fetchPromoAlerta, fetchSolicitacoesCredito]);

  return (
    <div className="flex flex-col flex-1 min-w-0 h-full overflow-hidden">
      {/* Header Bar */}
      <div className="flex-none flex h-20 items-center justify-center w-full bg-[#347AB6] dark:bg-[#1f517c] text-white border-b border-gray-300 dark:border-slate-700">
        <div className="w-[6%] sm:w-[8%] md:w-[5%] lg:w-[4%] ml-2 h-full flex items-center justify-start">
          <Button
            className="w-8 h-8 text-black dark:text-white"
            size="icon"
            variant="outline"
            onClick={() => {
              handleAmpliar(!ampliar);
            }}
          >
            {!ampliar ? (
              <Menu className="h-[4] w-full" />
            ) : (
              <X className="h-4 w-4" />
            )}
            <span className="sr-only">Abrir / fechar menu</span>
          </Button>
        </div>
        <div className={`w-[93%] flex items-center justify-end`}>
          <div className="h-auto w-[75%] flex items-center justify-start gap-4">
            <div className="text-[14px]">{perfilUser.filial}</div>
            <div className="hidden md:flex items-center gap-1 ml-4 relative">
              {ATALHOS_DISPONIVEIS.filter(a => atalhosSelecionados.includes(a.href)).map((atalho) => {
                const Icone = ICONES_MAP[atalho.icon] || Star;
                return (
                  <button
                    key={atalho.href}
                    onClick={() => router.push(atalho.href)}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs text-white/80 hover:text-white hover:bg-white/15 transition-colors"
                    title={atalho.label}
                  >
                    <Icone size={15} />
                    <span className="hidden lg:inline">{atalho.label}</span>
                  </button>
                );
              })}
              <button onClick={() => setShowAtalhoConfig(!showAtalhoConfig)} className="p-1 rounded-md text-white/50 hover:text-white hover:bg-white/15 transition-colors" title="Configurar atalhos">
                <Settings2 size={14} />
              </button>
              {showAtalhoConfig ? (
                <div className="absolute top-full left-0 mt-1 bg-white dark:bg-zinc-800 border dark:border-zinc-600 rounded-lg shadow-xl p-3 z-50 min-w-[220px]"
                  onMouseLeave={() => setShowAtalhoConfig(false)}>
                  <div className="text-xs font-semibold text-gray-700 dark:text-gray-300 mb-2">Atalhos (máx. 5)</div>
                  {ATALHOS_DISPONIVEIS.map(a => {
                    const ativo = atalhosSelecionados.includes(a.href);
                    const Icone = ICONES_MAP[a.icon] || Star;
                    return (
                      <button key={a.href} onClick={() => toggleAtalho(a.href)}
                        className={`flex items-center gap-2 w-full px-2 py-1.5 rounded text-xs ${ativo ? 'bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-semibold' : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-zinc-700'}`}>
                        <Icone size={14} />
                        {a.label}
                        {ativo ? <span className="ml-auto text-blue-500">✓</span> : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
            {emHomologacao ? (
              <div
                className="ml-2 px-3 py-1 rounded-md bg-amber-400 text-amber-950 text-xs sm:text-sm font-bold uppercase tracking-wide whitespace-nowrap shadow-sm"
                title="Ambiente de testes: os dados aqui não valem para a operação real"
              >
                Sistema em Homologação (TESTE)
              </div>
            ) : null}
          </div>
          <div className="w-[25%] flex items-center justify-end gap-3">
            {/* Notificação de promoções expirando / estoque acabando */}
            {promoAlerta.total > 0 ? (
              <button
                onClick={() => {
                  if (window.location.pathname.includes('promocoes')) {
                    window.location.reload();
                  } else {
                    router.push('/vendas/promocoes');
                  }
                }}
                className="relative p-2 rounded-lg hover:bg-white/10 transition-colors"
                title={`Promoções: ${promoAlerta.msg}`}
              >
                <Tag size={20} className="text-yellow-300" />
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] flex items-center justify-center bg-yellow-500 text-black text-[10px] font-bold rounded-full px-1">
                  {promoAlerta.total > 99 ? '99+' : promoAlerta.total}
                </span>
              </button>
            ) : null}
            {/* Notificação de solicitações de crédito (Financeiro) */}
            {podeLiberarCredito && solicitacoesCredito > 0 ? (
              <button
                onClick={() => {
                  if (window.location.pathname.includes('creditoTemporario')) {
                    window.dispatchEvent(new CustomEvent('creditoTemp:abrirSolicitacoes'));
                  } else {
                    sessionStorage.setItem('creditoTemp_abaSolicitacoes', '1');
                    router.push('/admin/cadastros/creditoTemporario');
                  }
                }}
                className="relative p-2 rounded-lg hover:bg-white/10 transition-colors"
                title={`${solicitacoesCredito} solicitação(ões) de crédito aguardando o Financeiro`}
              >
                <Wallet size={20} className="text-white" />
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] flex items-center justify-center bg-orange-500 text-white text-[10px] font-bold rounded-full px-1">
                  {solicitacoesCredito > 99 ? '99+' : solicitacoesCredito}
                </span>
              </button>
            ) : null}
            {/* Notificação de vendas bloqueadas */}
            {temDBV && vendasBloqueadas > 0 ? (
              <button
                onClick={() => {
                  // Se já está na Central V2, muda o filtro direto
                  if (window.location.pathname.includes('centralVendasV2')) {
                    window.dispatchEvent(new CustomEvent('centralV2:filtro', { detail: 'bloqueada' }));
                  } else {
                    // Navega e seta flag para a Central V2 ler ao montar
                    sessionStorage.setItem('centralV2_filtroInicial', 'bloqueada');
                    router.push('/vendas/centralVendasV2');
                  }
                }}
                className="relative p-2 rounded-lg hover:bg-white/10 transition-colors"
                title={`${vendasBloqueadas} venda(s) bloqueada(s) aguardando liberação`}
              >
                <LockOpen size={20} className="text-white" />
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] flex items-center justify-center bg-red-500 text-white text-[10px] font-bold rounded-full px-1">
                  {vendasBloqueadas > 99 ? '99+' : vendasBloqueadas}
                </span>
              </button>
            ) : null}
            <PerfilPagina perfilUser={perfilUser} />
          </div>
        </div>
      </div>
      {/* Main Content Area */}
      <div className="flex-1 min-h-0 w-full text-black dark:text-gray-50 bg-white dark:bg-black overflow-hidden">
        {Corpo ? <Corpo /> : null}
      </div>
    </div>
  );
};
export default LayoutPagina;
