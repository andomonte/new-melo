// src/contexts/AuthContext.tsx

import React, { createContext, useEffect, useState } from 'react';
import { setCookie, deleteCookie, getCookie } from 'cookies-next';
import { useRouter } from 'next/router';

// ---
// Tipos
// ---

export type Permissao = {
  editar: boolean;
  grupoId: string;
  id: number;
  tb_telas: {
    CODIGO_TELA: number;
    PATH_TELA: string;
    NOME_TELA: string;
  };
  cadastrar: boolean;
  remover: boolean;
  exportar: boolean;
};

export type ArmazemInfo = {
  id_armazem: number;
  nome: string;
  // Adicione outros campos do dbarmazem aqui se precisar.
  // Ex: ativo?: boolean;
};

type User = {
  usuario: string;
  perfil: string;
  obs: string;
  codusr: string; // Este campo receberá o codvend
  cod_conta?: string | null; // conta do operador de caixa (da filial atual) — usado no Caixa
  filial: string;
  permissoes?: Permissao[];
  funcoes?: string[];
  armazens?: ArmazemInfo[];
  // Modelo novo de acessos (acs_*): só para quem está com "usar acesso novo" ligado.
  acessoNovo?: boolean;
  acoes?: string[]; // "<tela_path>:<chave>"
  perfilLegado?: string; // perfil do modelo atual (tb_user_perfil), usado se a chave for desligada
};

type Filial = { filial: string };
type Pagina = { pagina: string };

type AuthContextType = {
  user: User;
  signIn: (data: User) => Promise<void>;
  filialSet: (data: Filial) => Promise<void>;
  paginaAtual: (data: Pagina) => Promise<void>;
  ultimaPagina: string;
  isLoading: boolean;
  refreshPermissoes: () => Promise<void>;
};

// ---
// Contexto de Autenticação
// ---

export const AuthContext = createContext({} as AuthContextType);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User>({
    usuario: '',
    perfil: '',
    obs: '',
    codusr: '',
    filial: '',
    permissoes: [],
    funcoes: [],
    armazens: [],
  });

  const [ultimaPagina, setUltimaPagina] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const router = useRouter();

  // ---
  // Funções de Busca de Dados
  // ---

  async function fetchFuncoes(
    login_user_login: string,
    grupoId?: string,
  ): Promise<any[]> {
    try {
      const url = `/api/grupoFuncoes/get?login_user_login=${login_user_login}${
        grupoId ? `&grupoId=${grupoId}` : ''
      }`;
      const response = await fetch(url);
      if (!response.ok) {
        console.error(
          'Erro na resposta da API de funções:',
          response.statusText,
        );
        return [];
      }
      const data = await response.json();
      // Retorna objetos com {sigla, descricao} para verificação no frontend
      return data.funcoes || [];
    } catch (error) {
      console.error('Erro ao buscar funções:', error);
      return [];
    }
  }

  async function fetchPermissoes(grupoId: string): Promise<Permissao[]> {
    try {
      const response = await fetch(
        `/api/grupoPermissoes/get?grupoId=${grupoId}`,
      );
      if (!response.ok) {
        console.error(
          'Erro na resposta da API de permissões:',
          response.statusText,
        );
        return [];
      }
      const data = await response.json();
      return (
        data.permissoes.map((p: any) => ({
          id: p.id,
          grupoId: p.grupoId,
          editar: p.editar,
          cadastrar: p.cadastrar,
          remover: p.remover,
          exportar: p.exportar,
          tb_telas: {
            CODIGO_TELA: p.tb_telas.CODIGO_TELA,
            PATH_TELA: p.tb_telas.PATH_TELA,
            NOME_TELA: p.tb_telas.NOME_TELA,
          },
        })) || []
      );
    } catch (error) {
      console.error('Erro ao buscar permissões:', error);
      return [];
    }
  }

  async function fetchArmazens(
    login_user_login: string,
    grupoId?: string,
    filial?: string,
  ): Promise<ArmazemInfo[]> {
    try {
      // ✅ Se não tiver filial, não chama a API e retorna lista vazia
      if (!filial) return [];

      const url = `/api/armazensUsuario/get?login_user_login=${login_user_login}${
        grupoId ? `&grupoId=${grupoId}` : ''
      }${filial ? `&filial=${filial}` : ''}`;

      const response = await fetch(url);
      if (!response.ok) {
        console.error(
          'Erro na resposta da API de armazéns:',
          response.statusText,
        );
        return [];
      }
      const data = await response.json();
      return data.data || [];
    } catch (error) {
      console.error('Erro ao buscar armazéns:', error);
      return [];
    }
  }

  /**
   * Permissões e funções do usuário. Se ele está no modelo novo de acessos, vêm de
   * /api/acessos/efetivo (mesmo formato); senão, do modelo atual, exatamente como antes.
   * `perfilLegado` é sempre o perfil do modelo atual.
   */
  async function carregarAcesso(
    usuario: string,
    perfilLegado: string,
    filial?: string,
  ): Promise<Pick<User, 'perfil' | 'permissoes' | 'funcoes' | 'acessoNovo' | 'acoes' | 'perfilLegado'>> {
    try {
      const r = await fetch(
        `/api/acessos/efetivo?login=${encodeURIComponent(usuario)}${filial ? `&filial=${encodeURIComponent(filial)}` : ''}`,
      );
      if (r.ok) {
        const d = await r.json();
        if (d?.ativo) {
          return {
            perfil: d.perfil || perfilLegado,
            permissoes: d.permissoes || [],
            funcoes: d.funcoes || [],
            acoes: d.acoes || [],
            acessoNovo: true,
            perfilLegado,
          };
        }
      } else {
        console.error('Erro na API de acesso novo:', r.statusText);
      }
    } catch (error) {
      console.error('Erro ao consultar acesso novo:', error);
    }
    const [funcoes, permissoes] = await Promise.all([
      fetchFuncoes(usuario, perfilLegado),
      fetchPermissoes(perfilLegado),
    ]);
    return { perfil: perfilLegado, permissoes, funcoes, acoes: [], acessoNovo: false, perfilLegado };
  }

  // ---
  // Efeitos e Funções Principais
  // ---

  /** Consolida a lógica de inicialização e paginação */
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const session = localStorage.getItem('perfilUserMelo');
    const pagina = sessionStorage.getItem('paginaAtualMelo');

    let userData: User = {
      usuario: '',
      perfil: '',
      obs: '',
      codusr: '',
      filial: '',
      permissoes: [],
      funcoes: [],
      armazens: [],
    };

    // Só restaura sessão se o cookie de autenticação existir
    const token = getCookie('token_melo');
    if (session && token) {
      const parsedUser = JSON.parse(session);
      // Mesclar dados existentes com valores padrão para evitar undefined
      userData = {
        ...userData, // Garante que campos como permissoes, funcoes, armazens sejam [] por padrão
        ...parsedUser,
      };
    } else if (session && !token) {
      // Cookie expirou ou foi removido (logout) — limpa dados órfãos
      localStorage.removeItem('perfilUserMelo');
      sessionStorage.removeItem('paginaAtualMelo');
      sessionStorage.removeItem('telaAtualMelo');
      sessionStorage.removeItem('newPerfilMelo');
      sessionStorage.removeItem('centralV2_modalAberto');
      // Limpar drafts de nova venda de todos os usuários
      Object.keys(sessionStorage).forEach(k => { if (k.startsWith('novaVendaV2_draft')) sessionStorage.removeItem(k); });
    }

    if (pagina) {
      const parsedPagina = JSON.parse(pagina);
      const paginaStr =
        typeof parsedPagina === 'string' ? parsedPagina : parsedPagina.pagina;
      setUltimaPagina(paginaStr);
    }

    // Sempre recarrega permissões/funções/armazéns do banco ao montar (F5 / troca de página)
    if (userData.usuario) {
      setIsLoading(true);
      const perfilLegado = userData.perfilLegado || userData.perfil;
      Promise.all([
        carregarAcesso(userData.usuario, perfilLegado, userData.filial),
        userData.filial
          ? fetchArmazens(userData.usuario, perfilLegado, userData.filial) // ✅ só chama se tiver filial
          : Promise.resolve<ArmazemInfo[]>([]),
      ])
        .then(([acesso, armazens]) => {
          const updatedUser = {
            ...userData,
            ...acesso,
            armazens,
          };
          setUser(updatedUser);
          localStorage.setItem('perfilUserMelo', JSON.stringify(updatedUser));
          setIsLoading(false);
        })
        .catch((error) => {
          console.error('Erro na inicialização do AuthContext:', error);
          setIsLoading(false);
        });
    } else {
      // Sem usuário logado — seta vazio
      setUser(userData);
      setIsLoading(false);
    }
  }, []); // Dependências para executar apenas na montagem

  /** Redirecionamento para login */
  useEffect(() => {
    // Rotas que não precisam de autenticação (login próprio do módulo)
    const rotasPublicas = ['/separacao', '/separacao-estacao', '/separacao-estacao/[codigo]', '/conferencia', '/conferencia-estacao', '/conferencia-estacao/[codigo]', '/devolucao-estacao', '/devolucao-estacao/[codigo]', '/tv', '/tv/[codigo]', '/operacional/tv', '/entrada/recebimento', '/entrada/recebimento/[codigo]', '/alocacao', '/alocacao/[codigo]', '/externo', '/externo/[codigo]'];
    // /prototipo/*: telas de validação com dados simulados (não acessam API).
    const isRotaPublica =
      rotasPublicas.includes(router.pathname) ||
      router.pathname.startsWith('/prototipo/') ||
      // Portal do Cliente: login próprio (/api/portal). Não confundir com /portal-clientes (interno).
      router.pathname === '/portal' ||
      router.pathname.startsWith('/portal/');

    if (
      !isLoading &&
      !user.usuario &&
      !isRotaPublica &&
      router.pathname !== '/login' &&
      router.pathname !== '/logout'
    ) {
      deleteCookie('token_melo');
      router.push('/login');
    }
  }, [isLoading, user.usuario, router]);

  /** Atualização de filial e perfil */
  async function filialSet({ filial }: Filial) {
    const currentUser = user.usuario
      ? user
      : JSON.parse(localStorage.getItem('perfilUserMelo') || '{}');

    if (!currentUser.usuario) {
      console.error('Não há usuário logado para definir a filial.');
      return;
    }

    try {
      // Primeiro, busca o perfil associado à filial para o usuário
      const response = await fetch(
        `/api/perfilFilial/get?user_login_id=${currentUser.usuario}&nome_filial=${filial}`,
      );

      if (!response.ok) {
        console.error('Erro ao buscar perfil da filial:', response.statusText);
        throw new Error('Falha ao buscar perfil da filial.');
      }
      const { perfil_name, codvend, cod_conta } = await response.json();

      // Em seguida, busca permissões, funções e armazéns para o novo perfil
      const [acesso, armazens] = await Promise.all([
        carregarAcesso(currentUser.usuario, perfil_name, filial),
        fetchArmazens(currentUser.usuario, perfil_name, filial),
      ]);

      const updatedUser: User = {
        ...currentUser,
        filial,
        ...acesso,
        codusr: codvend || '', // ATRIBUIÇÃO DO codvend AQUI!
        cod_conta: cod_conta ?? null, // conta do operador de caixa (da filial)
        armazens,
      };

      setUser(updatedUser);
      localStorage.setItem('perfilUserMelo', JSON.stringify(updatedUser));
      setCookie('filial_melo', filial, { path: '/' });
    } catch (error) {
      console.error('Erro ao definir filial e perfil:', error);
      // Lidar com o erro, talvez mostrar uma mensagem para o usuário
    }
  }

  /** Atualiza a última página acessada */
  async function paginaAtual({ pagina }: Pagina) {
    if (pagina) {
      setUltimaPagina(pagina);
      sessionStorage.setItem('paginaAtualMelo', JSON.stringify(pagina));
    }
  }

  /** Recarrega permissões, funções e armazéns sem logout */
  async function refreshPermissoes() {
    const currentUser = user.usuario
      ? user
      : JSON.parse(localStorage.getItem('perfilUserMelo') || '{}');
    if (!currentUser.usuario || !currentUser.perfil) return;
    try {
      const perfilLegado = currentUser.perfilLegado || currentUser.perfil;
      const [acesso, armazens] = await Promise.all([
        carregarAcesso(currentUser.usuario, perfilLegado, currentUser.filial),
        currentUser.filial
          ? fetchArmazens(currentUser.usuario, perfilLegado, currentUser.filial)
          : Promise.resolve<ArmazemInfo[]>([]),
      ]);
      const updatedUser = { ...currentUser, ...acesso, armazens };
      setUser(updatedUser);
      localStorage.setItem('perfilUserMelo', JSON.stringify(updatedUser));
    } catch (error) {
      console.error('Erro ao recarregar permissões:', error);
    }
  }

  /** Autenticação do usuário */
  async function signIn({ usuario, perfil, obs, codusr, filial }: User) {
    setCookie('token_melo', `${usuario}-cookiesmelo`);
    setIsLoading(true); // Ativa o loading durante o signIn
    // Limpar drafts de venda de outros usuários
    sessionStorage.removeItem('centralV2_modalAberto');
    Object.keys(sessionStorage).forEach(k => { if (k.startsWith('novaVendaV2_draft')) sessionStorage.removeItem(k); });

    try {
      // Busca todas as informações necessárias em paralelo
      const [acesso, armazens] = await Promise.all([
        carregarAcesso(usuario, perfil, filial),
        filial
          ? fetchArmazens(usuario, perfil, filial) // ✅ só chama se tiver filial (parâmetro do signIn)
          : Promise.resolve<ArmazemInfo[]>([]),
      ]);

      const newUser = {
        usuario,
        obs,
        codusr, // codusr já deve vir preenchido do processo de login inicial, se aplicável
        filial,
        ...acesso,
        armazens,
      };

      setUser(newUser);
      localStorage.setItem('perfilUserMelo', JSON.stringify(newUser));
    } catch (error) {
      console.error('Erro no signIn:', error);
      deleteCookie('token_melo');
    } finally {
      setIsLoading(false); // Desativa o loading
    }
  }

  return (
    <AuthContext.Provider
      value={{ user, signIn, filialSet, paginaAtual, ultimaPagina, isLoading, refreshPermissoes }}
    >
      {children}
    </AuthContext.Provider>
  );
}
