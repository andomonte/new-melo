import { exigirSessao } from '@/lib/portal/acesso';
import { rota } from '@/lib/portal/base';
import { arquivoDaNota } from '@/lib/portal/pedidos';

export const config = { api: { responseLimit: false } };

/** GET ?fatura=&tipo=pdf|xml — DANFE ou XML de uma nota do próprio cliente */
export default rota({
  GET: async (req, res) => {
    const s = await exigirSessao(req);
    const a = await arquivoDaNota(s, String(req.query.fatura ?? ''), req.query.tipo === 'xml' ? 'xml' : 'pdf');
    res.setHeader('Content-Type', a.tipo);
    res.setHeader('Content-Disposition', `attachment; filename="${a.nome}"`);
    res.send(a.conteudo);
  },
});
