/** Portal do Cliente — dados do Início. Cada perfil recebe só o que pode ver. Só servidor. */
import { podeArea, type SessaoPortal } from './acesso';
import { poolFilial } from './base';
import { creditoDoCliente } from './compra';
import { listarPedidos, pedidosAndamento } from './pedidos';

export async function dadosInicio(s: SessaoPortal) {
  const db = await (await poolFilial(s.filial)).connect();
  try {
    const c = await creditoDoCliente(db, s.codcli);
    const x = (
      await db.query(
        `SELECT (SELECT nome FROM dbvend WHERE codvend = $2 LIMIT 1) AS vendedor,
                (SELECT COALESCE(SUM(valor_pgto - COALESCE(valor_rec, 0)), 0)::float FROM dbreceb
                  WHERE codcli = $1 AND COALESCE(cancel, 'N') <> 'S' AND COALESCE(rec, 'N') <> 'S') AS aberto`,
        [s.codcli, c.cli.codvend],
      )
    ).rows[0];
    const financeiro = podeArea(s.perfil, 'financeiro');
    return {
      vendedor: String(x.vendedor || '').trim() || null,
      vencidos: c.vencidos,
      diasAtraso: c.diasAtraso,
      credito: { limite: c.limite, saldo: Math.max(c.saldo, 0), usado: c.debito },
      boletos: financeiro ? { aberto: x.aberto as number, vencidos: c.vencidos, valorVencido: c.valorVencido } : null,
      andamento: await pedidosAndamento(s, db),
      ultimos: await listarPedidos(s, 5),
    };
  } finally {
    db.release();
  }
}
