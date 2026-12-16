import { exigirSessao } from '@/lib/portal/acesso';
import { auditar, ipDe, rota } from '@/lib/portal/base';
import { detalharPedido, listarPedidos, pedirCancelamento } from '@/lib/portal/pedidos';

/** GET lista | GET ?venda= detalhe | POST { venda } pede o cancelamento ao vendedor */
export default rota({
  GET: async (req, res) => {
    const s = await exigirSessao(req);
    const venda = String(req.query.venda ?? '');
    res.json(venda ? await detalharPedido(s, venda) : { pedidos: await listarPedidos(s) });
  },
  POST: async (req, res) => {
    const s = await exigirSessao(req, 'compra');
    const numero = await pedirCancelamento(s, String(req.body?.venda ?? ''));
    await auditar({ evento: 'PEDIU_CANCELAMENTO', filial: s.filial, codcli: s.codcli, usuarioId: s.usuarioId, autor: s.email, ip: ipDe(req), detalhe: numero });
    res.json({ ok: true });
  },
});
