/**
 * Estoque › Inventário › Relatórios. GET → definição; POST { filtros } → executa (só leitura).
 * Regras em src/lib/estoque/inventarioRelatorios.ts.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPoolFilial } from '@/lib/pg';
import { getUserFromRequest } from '@/lib/authHelper';
import { semAcao } from '@/lib/acessos/exigirAcao';
import { TELA_INVENTARIO } from '@/lib/estoque/inventarioUsuarios';
import { RELATORIOS_INVENTARIO } from '@/lib/estoque/inventarioRelatorios';
import { atenderRelatorio } from '@/lib/relatorios/servidor';

export const config = { api: { responseLimit: false } };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (!getUserFromRequest(req)?.login_user_login?.trim()) return res.status(401).json({ erro: 'Entre no sistema para ver os relatórios.' });
  if (await semAcao(req, res, TELA_INVENTARIO, 'ver')) return;
  const slug = String(req.query.slug || '');
  if (!Object.hasOwn(RELATORIOS_INVENTARIO, slug)) return res.status(404).json({ erro: 'Relatório não encontrado.' });
  try {
    return await atenderRelatorio(req, res, RELATORIOS_INVENTARIO[slug], await getPgPoolFilial(req));
  } catch (e) {
    console.error(`Erro no relatório ${slug}:`, e);
    return res.status(500).json({ erro: 'Erro ao abrir o relatório.' });
  }
}
