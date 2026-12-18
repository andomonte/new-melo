import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPool } from '@/lib/pg';
import { RELATORIOS_GERENCIAIS_SERVIDOR } from '@/lib/relatorios/gerenciais/registro';
import { atenderRelatorio } from '@/lib/relatorios/servidor';

/**
 * Relatórios › Gerenciais. GET → definição; POST { filtros } → executa.
 * Os módulos ficam em src/lib/relatorios/gerenciais/<slug>.ts.
 */
export const config = { api: { responseLimit: false } };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const rel = RELATORIOS_GERENCIAIS_SERVIDOR[String(req.query.slug || '')];
  if (!rel) return res.status(404).json({ erro: 'Relatório não encontrado.' });
  return atenderRelatorio(req, res, rel, getPgPool());
}
