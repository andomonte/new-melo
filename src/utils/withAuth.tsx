import { useRouter } from 'next/router';
import { useContext, useEffect } from 'react';
import { AuthContext } from '@/contexts/authContexts';
import Carregamento from '@/utils/carregamento';

const withAuth = (WrappedComponent: React.FC, allowedRoles: string[]) => {
  const ComponentWithAuth = (props: any) => {
    const { user } = useContext(AuthContext);
    const router = useRouter();
    // Modelo novo de acessos: vale a tela (PATH_TELA) liberada, não o nome do perfil.
    const permitido = (u: typeof user) =>
      u?.acessoNovo
        ? (u.permissoes ?? []).some((p) => p.tb_telas?.PATH_TELA === router.pathname)
        : allowedRoles.includes(u?.perfil?.trim());

    useEffect(() => {
      if (user === undefined) return; // 🔹 Aguarda o contexto carregar
      if (!user) {
        router.push('/login'); // 🔹 Redireciona se não estiver autenticado
      } else if (user.perfil !== '' && !permitido(user)) {
        router.push('/naoAutorizado'); // 🔹 Redireciona se não tiver permissão
      }
    }, [user, router]);

    if (user === undefined || user.perfil === '') {
      return (
        <div className="w-screen h-screen">
          <Carregamento texto={'CARREGANDO DADOS DO USUÁRIO'} />
        </div>
      );
    }

    if (!user || !permitido(user)) {
      return (
        <div className="w-screen h-screen">
          <Carregamento texto={'VERIFICANDO PERMISSÕES'} />
        </div>
      );
    }

    return <WrappedComponent {...props} />;
  };

  ComponentWithAuth.displayName = `WithAuth(${
    WrappedComponent.displayName || WrappedComponent.name || 'Component'
  })`;

  return ComponentWithAuth;
};

export default withAuth;
