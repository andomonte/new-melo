// /api/acessos/usuarios — usuários no modelo novo (tela /admin/acessos).
//   GET                          lista (ver)
//   GET ?login=                  ficha: filiais, perfil por filial, exceções (ver)
//   GET ?login=&filial=          acesso efetivo na filial, com a origem de cada ação (ver)
//   GET ?filiais=1               filiais cadastradas (ver)
//   POST {acao, login, ...}:
//     novo            {nome, perfil_id, filiais[], codusr_delphi?, codvend?, ligar?}  login novo
//                     (editar-usuarios; ligar também exige ativar-acesso-novo)
//     incluir         {perfil_id, codusr_delphi?}           (editar-usuarios)
//     perfis          {itens:[{codigo_filial, perfil_id}]}   (editar-usuarios)
//     excecao         {acao_id, efeito, codigo_filial?, motivo, valido_ate?} (editar-usuarios)
//     remover-excecao {id}                                   (editar-usuarios)
//     ativar          {ligar: boolean}                       (ativar-acesso-novo)
//     salvar          {perfil_id, filiais[], motivos[], excecoes:[[acao_id,'P'|'N',motivo,valido_ate]]}
//                     perfil único + exceções (conjunto completo, todas as filiais) (editar-usuarios)
import type { NextApiRequest, NextApiResponse } from 'next';
import {
  ativarAcessoNovo, criarUsuario, detalheUsuario, listarFiliais, efetivoDetalhado, exigirAdmin, incluirExcecao, incluirNoModeloNovo,
  listarUsuarios, removerExcecao, responderErro, salvarAcessoUsuario, salvarPerfisFilial,
} from '@/lib/acessos/admin';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    if (req.method === 'GET') {
      await exigirAdmin(req, 'ver');
      if (req.query.filiais) return res.status(200).json({ data: await listarFiliais() });
      const login = req.query.login ? String(req.query.login) : '';
      if (login && req.query.filial) {
        return res.status(200).json({ data: await efetivoDetalhado(login, Number(req.query.filial)) });
      }
      if (login) return res.status(200).json({ data: await detalheUsuario(login) });
      return res.status(200).json({ data: await listarUsuarios() });
    }
    if (req.method === 'POST') {
      const b = req.body || {};
      const login = String(b.login || '').trim();
      if (!login) return res.status(400).json({ error: 'Informe o usuário.' });
      switch (b.acao) {
        case 'novo': {
          const quem = await exigirAdmin(req, 'editar-usuarios');
          if (b.ligar !== false) await exigirAdmin(req, 'ativar-acesso-novo');
          return res.status(200).json({ data: await criarUsuario(quem, { ...b, login }) });
        }
        case 'incluir': {
          const quem = await exigirAdmin(req, 'editar-usuarios');
          if (!b.perfil_id) return res.status(400).json({ error: 'Escolha o perfil.' });
          return res.status(200).json({ data: await incluirNoModeloNovo(quem, login, Number(b.perfil_id), b.codusr_delphi) });
        }
        case 'perfis': {
          const quem = await exigirAdmin(req, 'editar-usuarios');
          return res.status(200).json({ data: await salvarPerfisFilial(quem, login, Array.isArray(b.itens) ? b.itens : []) });
        }
        case 'excecao': {
          const quem = await exigirAdmin(req, 'editar-usuarios');
          return res.status(200).json({
            data: await incluirExcecao(quem, login, {
              acao_id: Number(b.acao_id), efeito: b.efeito, codigo_filial: b.codigo_filial ? Number(b.codigo_filial) : null,
              motivo: b.motivo, valido_ate: b.valido_ate || null,
            }),
          });
        }
        case 'remover-excecao': {
          const quem = await exigirAdmin(req, 'editar-usuarios');
          return res.status(200).json({ data: await removerExcecao(quem, login, Number(b.id)) });
        }
        case 'salvar': {
          const quem = await exigirAdmin(req, 'editar-usuarios');
          return res.status(200).json({
            data: await salvarAcessoUsuario(quem, login, {
              perfil_id: Number(b.perfil_id), filiais: Array.isArray(b.filiais) ? b.filiais : [],
              motivos: Array.isArray(b.motivos) ? b.motivos : [], excecoes: Array.isArray(b.excecoes) ? b.excecoes : [],
              codusr_delphi: b.codusr_delphi,
              delphi_filial: b.delphi_filial && typeof b.delphi_filial === 'object' ? b.delphi_filial : undefined,
              vinculos_filial: b.vinculos_filial && typeof b.vinculos_filial === 'object' ? b.vinculos_filial : undefined,
            }),
          });
        }
        case 'ativar': {
          const quem = await exigirAdmin(req, 'ativar-acesso-novo');
          return res.status(200).json({ data: await ativarAcessoNovo(quem, login, b.ligar === true) });
        }
        default:
          return res.status(400).json({ error: 'Ação inválida.' });
      }
    }
    return res.status(405).json({ error: 'Método não permitido' });
  } catch (e) {
    return responderErro(res, e);
  }
}
