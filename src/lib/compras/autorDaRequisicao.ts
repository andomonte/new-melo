import type { NextApiRequest } from 'next';
import { getUserFromRequest } from '@/lib/authHelper';

/**
 * Quem assina a mudança no histórico da requisição de compra. Vale o usuário da sessão: o corpo da
 * chamada só é usado para completar o código (codusr) quando é do mesmo usuário, ou quando a
 * chamada não tem sessão.
 */
export function autorDaRequisicao(req: NextApiRequest, userId?: string, userName?: string) {
  const login = getUserFromRequest(req)?.login_user_login?.trim() || '';
  const mesmo = !login || (userName || '').trim().toUpperCase() === login.toUpperCase();
  return {
    userId: (mesmo && userId) || login || 'SYSTEM',
    userName: login || userName || 'Usuário do Sistema',
  };
}
