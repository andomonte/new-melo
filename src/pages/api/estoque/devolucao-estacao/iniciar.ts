import { iniciarDevolucao, rotaEstacao } from '@/lib/estoque/devolucaoEstacao';

/** Estação de Devolução: inicia a devolução das peças livres de um pedido (body.nroPedido). */
export default rotaEstacao((db, func, body) => iniciarDevolucao(db, func, body.nroPedido));
