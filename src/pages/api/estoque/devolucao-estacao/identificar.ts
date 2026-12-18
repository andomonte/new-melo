import { devolucaoAberta } from '@/lib/estoque/devolucaoEstacao';
import { rotaEstacao } from '@/lib/estoque/estacaoRota';

/** Estação de Devolução: matrícula + código → devolução em andamento do funcionário (ou null). */
export default rotaEstacao((db, func) => devolucaoAberta(db, func.matricula));
