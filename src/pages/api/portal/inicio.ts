import { exigirSessao } from '@/lib/portal/acesso';
import { rota } from '@/lib/portal/base';
import { dadosInicio } from '@/lib/portal/inicio';

export default rota({ GET: async (req, res) => res.json(await dadosInicio(await exigirSessao(req))) });
