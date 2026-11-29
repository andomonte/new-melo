// /api/acessos/auditoria — histórico de alterações do modelo novo (tela /admin/acessos).
//   GET ?usuario=&entidade=&alvo=&de=&ate=&limite=   (ver)
import type { NextApiRequest, NextApiResponse } from 'next';
import { exigirAdmin, listarAuditoria, responderErro } from '@/lib/acessos/admin';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    if (req.method !== 'GET') return res.status(405).json({ error: 'Método não permitido' });
    await exigirAdmin(req, 'ver');
    const q = req.query;
    const s = (v: unknown) => (v ? String(v) : undefined);
    return res.status(200).json({
      data: await listarAuditoria({
        usuario: s(q.usuario), entidade: s(q.entidade), alvo: s(q.alvo), de: s(q.de), ate: s(q.ate),
        limite: q.limite ? Number(q.limite) : undefined,
      }),
    });
  } catch (e) {
    return responderErro(res, e);
  }
}
