// /api/acessos/perfis — perfis do modelo novo (tela /admin/acessos).
//   GET                         lista (ver)
//   GET ?id=                    perfil + ações + usuários (ver)
//   GET ?mapa=1                 { acao_id: [perfil_id…] } dos perfis ativos (ver; aba Permissões)
//   POST {nome, setor, copiarDe} cria / duplica (editar-perfis)
//   PUT  {id, nome?, setor?, ativo?, acoes?}  altera; acoes = conjunto completo (editar-perfis)
import type { NextApiRequest, NextApiResponse } from 'next';
import {
  atualizarPerfil, criarPerfil, detalhePerfil, exigirAdmin, listarPerfis, mapaPerfilAcoes, responderErro,
} from '@/lib/acessos/admin';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    if (req.method === 'GET') {
      await exigirAdmin(req, 'ver');
      if (req.query.mapa) return res.status(200).json({ data: await mapaPerfilAcoes() });
      if (req.query.id) return res.status(200).json({ data: await detalhePerfil(Number(req.query.id)) });
      return res.status(200).json({ data: await listarPerfis() });
    }
    if (req.method === 'POST') {
      const quem = await exigirAdmin(req, 'editar-perfis');
      const b = req.body || {};
      return res.status(200).json({ data: await criarPerfil(quem, b.nome, b.setor ?? null, b.copiarDe ? Number(b.copiarDe) : null) });
    }
    if (req.method === 'PUT') {
      const quem = await exigirAdmin(req, 'editar-perfis');
      const b = req.body || {};
      if (!b.id) return res.status(400).json({ error: 'Informe o perfil.' });
      return res.status(200).json({ data: await atualizarPerfil(quem, Number(b.id), b) });
    }
    return res.status(405).json({ error: 'Método não permitido' });
  } catch (e) {
    return responderErro(res, e);
  }
}
