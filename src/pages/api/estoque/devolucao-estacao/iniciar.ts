import { iniciarDevolucao } from '@/lib/estoque/devolucaoEstacao';
import { rotaEstacao } from '@/lib/estoque/estacaoRota';

/** Estação de Devolução: inicia a devolução das peças livres de um pedido (body.nroPedido). */
export default rotaEstacao((db, func, body) => iniciarDevolucao(db, func, body.nroPedido));
