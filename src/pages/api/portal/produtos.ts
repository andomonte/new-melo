import { exigirSessao } from '@/lib/portal/acesso';
import { poolFilial, rota } from '@/lib/portal/base';
import { buscarProdutos, listarPromocoes, listarReposicao } from '@/lib/portal/catalogo';

/** GET ?q=&marca= busca | ?lista=promocoes&limite= | ?lista=repor */
export default rota({
  GET: async (req, res) => {
    const s = await exigirSessao(req, 'compra');
    const db = await (await poolFilial(s.filial)).connect();
    try {
      if (req.query.lista === 'promocoes') {
        const limite = Math.min(60, Math.max(1, Number(req.query.limite) || 60));
        return res.json({ produtos: await listarPromocoes(db, s.codcli, limite) });
      }
      if (req.query.lista === 'repor') return res.json({ itens: await listarReposicao(db, s.codcli) });
      return res.json(await buscarProdutos(db, s.codcli, String(req.query.q ?? ''), String(req.query.marca ?? '')));
    } finally {
      db.release();
    }
  },
});
