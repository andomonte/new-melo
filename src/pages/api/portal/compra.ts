import { exigirSessao } from '@/lib/portal/acesso';
import { rota } from '@/lib/portal/base';
import { conferirPedido, enviarPedido } from '@/lib/portal/compra';

/** POST { itens, pagamento } confere preço e regras | PUT { uuid, itens, pagamento, entrega, observacao, total } envia */
export default rota({
  POST: async (req, res) => res.json(await conferirPedido(await exigirSessao(req, 'compra'), req.body?.itens, req.body?.pagamento)),
  PUT: async (req, res) => res.json(await enviarPedido(req, await exigirSessao(req, 'compra'))),
});
