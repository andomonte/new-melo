import { devolucaoAberta, rotaEstacao } from '@/lib/estoque/devolucaoEstacao';

/** Estação de Devolução: matrícula + código → devolução em andamento do funcionário (ou null). */
export default rotaEstacao((db, func) => devolucaoAberta(db, func.matricula));
