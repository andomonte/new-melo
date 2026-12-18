import { finalizarDevolucao } from '@/lib/estoque/devolucaoEstacao';
import { rotaEstacao } from '@/lib/estoque/estacaoRota';

/** Estação de Devolução: body.devolucaoId + body.itens [{ id, qtd, local }] → volta à prateleira. */
export default rotaEstacao((db, func, body) => finalizarDevolucao(db, func, body.devolucaoId, body.itens));
