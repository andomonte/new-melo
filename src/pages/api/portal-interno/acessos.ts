import { rota } from '@/lib/portal/base';
import {
  buscarClientes, cancelarConvite, convidar, decidir, detalharAcesso, exigirInterno, listarAcessos, TELA_ACESSOS,
} from '@/lib/portal/interno';

/**
 * Portal Clientes › Acessos e convites (uso interno).
 * GET lista | ?id= detalhe | ?cliente= busca para convidar
 * POST { codcli, email, perfil } convida | DELETE ?convite= cancela o convite
 * PUT { id, acao: aprovar|permissoes|informacoes|recusar|bloquear|desbloquear|reiniciar, … }
 */
export default rota({
  GET: async (req, res) => {
    const u = await exigirInterno(req, TELA_ACESSOS);
    if (req.query.cliente !== undefined) return res.json({ clientes: await buscarClientes(u, String(req.query.cliente)) });
    if (req.query.id) return res.json(await detalharAcesso(u, Number(req.query.id) || 0));
    return res.json({ itens: await listarAcessos(u) });
  },
  POST: async (req, res) => res.json(await convidar(req, await exigirInterno(req, TELA_ACESSOS, 'convidar'), req.body)),
  PUT: async (req, res) => res.json(await decidir(req, await exigirInterno(req, TELA_ACESSOS, 'aprovar'), req.body)),
  DELETE: async (req, res) => {
    await cancelarConvite(await exigirInterno(req, TELA_ACESSOS, 'convidar'), Number(req.query.convite) || 0);
    return res.json({ ok: true });
  },
});
