/**
 * Permissão por ação do modelo novo de acessos (acs_*), para esconder/bloquear botões.
 *
 *   const pode = usePode('/faturamento/consultaFatura');
 *   {pode('cancelar-nota-fiscal') && <button ...>}
 *   pode('editar', permissaoTela?.editar)   // 2º argumento = regra de hoje
 *
 * Quem está com "usar acesso novo" ligado: vale o catálogo (user.acoes). Os demais: vale o
 * 2º argumento (a regra que a tela já usa hoje); sem ele, true — nada muda para eles.
 */
import { useCallback, useContext } from 'react';
import { AuthContext } from '@/contexts/authContexts';

export function usePode(tela: string) {
  const { user } = useContext(AuthContext);
  return useCallback(
    (chave: string, regraAtual: boolean = true) =>
      user?.acessoNovo ? (user.acoes ?? []).includes(`${tela}:${chave}`) : regraAtual,
    [user, tela],
  );
}
