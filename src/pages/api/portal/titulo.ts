import { exigirSessao } from '@/lib/portal/acesso';
import { rota } from '@/lib/portal/base';
import { boletoPdf, comprovantePdf, linhaDigitavel } from '@/lib/portal/financeiro';

export const config = { api: { responseLimit: false } };

/** GET ?id=&tipo=linha|boleto|comprovante */
export default rota({
  GET: async (req, res) => {
    const s = await exigirSessao(req, 'financeiro');
    const id = String(req.query.id ?? '');
    if (req.query.tipo === 'linha') return res.json({ linha: await linhaDigitavel(s, id) });
    const comprovante = req.query.tipo === 'comprovante';
    const pdf = comprovante ? await comprovantePdf(s, id) : await boletoPdf(s, id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${comprovante ? 'comprovante' : 'boleto'}-${id.replace(/\W/g, '')}.pdf"`);
    return res.send(pdf);
  },
});
