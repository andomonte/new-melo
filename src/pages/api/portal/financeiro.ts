import { exigirSessao } from '@/lib/portal/acesso';
import { rota } from '@/lib/portal/base';
import { listarTitulos } from '@/lib/portal/financeiro';

/** GET ?fatura= (só os títulos daquela nota) */
export default rota({
  GET: async (req, res) => res.json(await listarTitulos(await exigirSessao(req, 'financeiro'), String(req.query.fatura ?? ''))),
});
