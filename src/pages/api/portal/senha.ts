import { pedirNovaSenha, trocarSenha } from '@/lib/portal/acesso';
import { rota } from '@/lib/portal/base';

/** POST { usuario } manda o link | PUT { token, senha, senha2 } troca a senha */
export default rota({
  POST: async (req, res) => {
    await pedirNovaSenha(req);
    res.json({ ok: true });
  },
  PUT: async (req, res) => {
    await trocarSenha(req, req.body?.token);
    res.json({ ok: true });
  },
});
