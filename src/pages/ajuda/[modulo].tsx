import React, { useContext, useEffect, useMemo } from 'react';
import { useRouter } from 'next/router';
import { AuthContext } from '@/contexts/authContexts';
import MenuPadrao from '@/components/menus/padrao';
import { ajudasLiberadas } from '@/lib/ajuda/catalogo';

/** /ajuda/<módulo>: não é tela de tb_telas; abre para quem tem alguma tela do módulo. */
const Page = () => {
  const router = useRouter();
  const { user, isLoading } = useContext(AuthContext);
  const telas = useMemo(
    () => (user?.permissoes ?? []).map((p) => p.tb_telas?.PATH_TELA).filter((p): p is string => !!p),
    [user],
  );
  const tela = `/ajuda/${String(router.query.modulo ?? '')}`;
  const liberada = ajudasLiberadas(telas).includes(tela);

  useEffect(() => {
    if (!router.isReady || isLoading) return;
    if (!user) router.replace('/login');
    else if (!liberada) router.replace('/naoAutorizado');
  }, [router, isLoading, user, liberada]);

  if (isLoading || !router.isReady || !user || !liberada) return <div className="h-screen bg-white dark:bg-zinc-900" />;
  return <MenuPadrao tela={tela} permissoes={telas} />;
};

export default Page;
