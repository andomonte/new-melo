import { ativarConvite, verConvite } from '@/lib/portal/acesso';
import { rota } from '@/lib/portal/base';

/** POST { token } mostra o convite | PUT { token, nome, telefone, senha, senha2, termos } cria a senha */
export default rota({
  POST: async (req, res) => res.json(await verConvite(req.body?.token)),
  PUT: async (req, res) => res.json(await ativarConvite(req, req.body?.token)),
});
