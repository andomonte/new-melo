import { confirmarCodigo, reenviarCodigo, situacaoVerificacao } from '@/lib/portal/acesso';
import { rota } from '@/lib/portal/base';

/** GET situação | POST { codigo, confiar } entra | PUT reenvia o código */
export default rota({
  GET: async (req, res) => res.json(await situacaoVerificacao(req)),
  POST: async (req, res) => res.json(await confirmarCodigo(req, res)),
  PUT: async (req, res) => res.json(await reenviarCodigo(req)),
});
