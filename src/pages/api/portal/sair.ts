import { sair } from '@/lib/portal/acesso';
import { rota } from '@/lib/portal/base';

export default rota({
  POST: async (req, res) => {
    await sair(req, res);
    res.json({ ok: true });
  },
});
