import { exigirSessao } from '@/lib/portal/acesso';
import { poolFilial, rota } from '@/lib/portal/base';

/** GET quem está no portal (cabeçalho e menu) */
export default rota({
  GET: async (req, res) => {
    const s = await exigirSessao(req);
    const r = await (await poolFilial(s.filial)).query(`SELECT btrim(nome) AS nome FROM dbclien WHERE codcli = $1`, [s.codcli]);
    res.json({ nome: s.nome, email: s.email, perfil: s.perfil, empresa: r.rows[0]?.nome ?? '' });
  },
});
