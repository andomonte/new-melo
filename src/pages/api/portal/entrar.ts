import { entrar } from '@/lib/portal/acesso';
import { rota } from '@/lib/portal/base';

/** POST { usuario, senha, manter } → { entrou } | { verificar, email, reenviarEm } */
export default rota({ POST: async (req, res) => res.json(await entrar(req, res)) });
