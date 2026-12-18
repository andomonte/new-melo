import type { PoolClient } from 'pg';
import { ErroEstacao, rotaComPessoa } from '@/lib/estoque/estacaoRota';
import { contadorDaRequisicao, podeBloquear, type Contador } from '@/lib/estoque/inventarioUsuarios';
import * as inv from '@/lib/estoque/inventario';

/**
 * Contagem do inventário (Estoque › Inventário › Contar). POST /<ação>, com o usuário logado no
 * sistema, que precisa estar marcado em "Quem pode contar". Regras em src/lib/estoque/inventario.ts.
 */
const ACOES: Record<string, (db: PoolClient, func: Contador, b: any) => Promise<unknown>> = {
  entrar: async (db, f) => ({ ...(await inv.entrarContagem(db, f)), podeBloquear: await podeBloquear(f.login) }),
  painel: (db, f) => inv.painelContagem(db, f),
  buscar: (db, _f, b) => inv.buscarProduto(db, b.termo, b.armId),
  fila: (db, _f, b) => inv.filaInventario(db, b.inventarioId, b),
  localizar: (db, _f, b) => inv.localizarNoInventario(db, b.inventarioId, b.termo),
  linha: (db, f, b) => inv.contarLinha(db, f, b),
  corrigir: (db, f, b) => inv.corrigirLinha(db, f, b),
  desfazer: (db, f, b) => inv.desfazerContagem(db, f, b.itemId),
  iniciar: async (db, f, b) => {
    if (b.bloquear === true && !(await podeBloquear(f.login))) {
      throw new ErroEstacao(403, 'SEM_PERMISSAO', 'Você não tem permissão para bloquear produtos para venda.');
    }
    return inv.iniciarContagem(db, f, b);
  },
  parcial: (db, f, b) => inv.guardarParcial(db, f, b.itemId, b.qtd),
  'codigo-barras': (db, f, b) => inv.cadastrarCodigoBarras(db, f, b.itemId, b.codbar, b.trocar === true),
  localizacao: (db, f, b) => inv.mudarLocalizacao(db, f, b.itemId, b),
  conferir: (db, f, b) => inv.conferirContagem(db, f, b.itemId, b.qtd),
  finalizar: (db, f, b) => inv.finalizarContagem(db, f, b.itemId, b),
  cancelar: (db, f, b) => inv.cancelarContagem(db, f, b.itemId),
};

export default rotaComPessoa(async (db, _b, req) => ({ pessoa: await contadorDaRequisicao(db, req) }), (db, func, body, req) => {
  const nome = String(req.query.acao);
  if (!Object.hasOwn(ACOES, nome)) throw new ErroEstacao(404, 'ACAO_INVALIDA', 'Ação inválida.');
  return ACOES[nome](db, func, body);
});
