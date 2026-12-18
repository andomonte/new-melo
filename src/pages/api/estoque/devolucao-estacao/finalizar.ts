import { finalizarDevolucao, rotaEstacao } from '@/lib/estoque/devolucaoEstacao';

/** Estação de Devolução: body.devolucaoId + body.itens [{ id, qtd, local }] → volta à prateleira. */
export default rotaEstacao((db, func, body) => finalizarDevolucao(db, func, body.devolucaoId, body.itens));
