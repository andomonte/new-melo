/**
 * Painel Estoque › Inventário.
 *   GET                        → inventários, bloqueados para venda, em contagem e contados
 *   GET ?opcoes=marcas|grupos|funcoes&texto= → opções do filtro avançado
 *   GET ?logins=texto          → usuários do sistema para marcar
 *   POST { acao, ... }         → listar (filtro avançado) | abrir | encerrar | bloquear | bloquear-item | liberar-contagem | usuario
 * Regras em src/lib/estoque/inventarioPainel.ts.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import type { PoolClient } from 'pg';
import { getPgPoolFilial } from '@/lib/pg';
import { getUserFromRequest } from '@/lib/authHelper';
import { semAcao } from '@/lib/acessos/exigirAcao';
import { acessoNovoPossuiAcao } from '@/lib/acessos/acessoNovo';
import { ErroEstacao } from '@/lib/estoque/estacaoRota';
import { definirBloqueio } from '@/lib/estoque/bloqueioInventario';
import { armazensAtivos, idValido } from '@/lib/estoque/inventario';
import {
  abrirInventario, bloquearInventario, buscarOpcoes, encerrarInventario, liberarContagem, listarProdutos, painelInventario,
} from '@/lib/estoque/inventarioPainel';
import { buscarLogins, contadorLogado, marcarUsuario, TELA_INVENTARIO as TELA, usuariosInventario } from '@/lib/estoque/inventarioUsuarios';

type Pode = { abrir: boolean; bloquear: boolean; usuarios: boolean };

async function consultar(db: PoolClient, req: NextApiRequest, pode: Pode) {
  if (req.query.logins !== undefined) return { logins: pode.usuarios ? await buscarLogins(db, req.query.logins) : [] };
  if (req.query.opcoes !== undefined) return { opcoes: await buscarOpcoes(db, req.query.opcoes, req.query.texto) };
  return {
    ...(await painelInventario(db)),
    armazens: await armazensAtivos(db),
    usuarios: pode.usuarios ? await usuariosInventario(db) : [],
    pode: { ...pode, contar: !!(await contadorLogado(db, req)) },
  };
}

async function executar(db: PoolClient, acao: string, b: any, usuario: string): Promise<unknown> {
  switch (acao) {
    case 'listar': return listarProdutos(db, b);
    case 'abrir': return abrirInventario(db, b, usuario);
    case 'encerrar': return encerrarInventario(db, b.id, usuario);
    case 'bloquear': return bloquearInventario(db, b.id, b.bloquear === true);
    case 'bloquear-item': return { itens: await definirBloqueio(db, [idValido(b.id)], b.bloquear === true) };
    case 'usuario': return marcarUsuario(db, b, usuario);
    case 'liberar-contagem': return liberarContagem(db, b.id);
    default: throw new ErroEstacao(400, 'ACAO_INVALIDA', 'Ação inválida.');
  }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ message: 'Método não permitido' });
  // semAcao deixa passar quem não tem login; aqui não, porque o bloqueio para a venda.
  const usuario = getUserFromRequest(req)?.login_user_login?.trim();
  if (!usuario) return res.status(401).json({ message: 'Entre no sistema para usar o inventário.' });
  if (await semAcao(req, res, TELA, 'ver')) return;
  const b = req.body || {};
  const acao = req.method === 'POST' ? String(b.acao || '') : '';
  // abrir, bloquear e marcar quem conta: exige a ação mesmo de quem ainda está no acesso antigo
  const tem = (chave: string) => acessoNovoPossuiAcao(usuario, TELA, chave);
  const pode: Pode = { abrir: await tem('abrir'), bloquear: await tem('bloquear'), usuarios: await tem('usuarios') };
  const bloqueia = acao === 'bloquear' || acao === 'bloquear-item' || (acao === 'abrir' && b.bloquear === true);
  if ((['abrir', 'encerrar', 'liberar-contagem'].includes(acao) && !pode.abrir) || (bloqueia && !pode.bloquear)
    || (acao === 'usuario' && !pode.usuarios)) {
    return res.status(403).json({ message: 'Sem permissão para esta ação.' });
  }

  let db: PoolClient | null = null;
  try {
    db = await (await getPgPoolFilial(req)).connect();
    if (req.method === 'GET') return res.status(200).json(await consultar(db, req, pode));
    await db.query('BEGIN');
    const data = await executar(db, acao, b, usuario);
    await db.query('COMMIT');
    return res.status(200).json(data);
  } catch (e: any) {
    if (db) await db.query('ROLLBACK').catch(() => {});
    if (e instanceof ErroEstacao) return res.status(e.status).json({ message: e.message, code: e.code });
    console.error('Erro no inventário:', e);
    return res.status(500).json({ message: 'Erro ao processar o inventário.' });
  } finally {
    if (db) db.release();
  }
}
