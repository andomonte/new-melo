import { rota } from '@/lib/portal/base';
import { exigirInterno, pedidosDoPortal, reimprimir, TELA_PEDIDOS } from '@/lib/portal/interno';

/** Portal Clientes › Pedidos do portal (uso interno). GET lista | POST { id } reimprime o pré-pedido */
export default rota({
  GET: async (req, res) => res.json({ pedidos: await pedidosDoPortal(await exigirInterno(req, TELA_PEDIDOS)) }),
  POST: async (req, res) => {
    await reimprimir(req, await exigirInterno(req, TELA_PEDIDOS), Number(req.body?.id) || 0);
    res.json({ ok: true });
  },
});
