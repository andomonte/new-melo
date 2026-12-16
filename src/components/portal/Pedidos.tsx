// Portal do Cliente — Meus pedidos: lista dos últimos 12 meses e detalhe com as etapas.
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useState } from 'react';
import { useSessao } from './Casca';
import s from './portal.module.css';
import { TagPedido } from './TagPedido';
import { api, brl, levarParaCompra, useDados, type PedidoResumo } from './util';

interface Detalhe extends Omit<PedidoResumo, 'itens'> {
  mensagem: string;
  etapas: { nome: string; feita: boolean; detalhe: string }[];
  itens: { codprod: string; nome: string; ref: string; pedido: number; atendido: number; valor: number }[];
  codfat: string | null; temDanfe: boolean; temXml: boolean; podeCancelar: boolean; cancelamentoPedido: boolean;
}

function DetalhePedido({ venda }: { venda: string }) {
  const ses = useSessao();
  const router = useRouter();
  const { dados: p, erro, recarregar } = useDados<Detalhe>(`pedidos?venda=${venda}`);
  const [confirmando, setConfirmando] = useState(false);
  const [falha, setFalha] = useState('');
  if (erro) return <div className={s.erro} role="alert">{erro}</div>;
  if (!p) return <div className={s.carregando}>Carregando…</div>;
  const compra = ses.perfil !== 'FINANCEIRO';
  const cancelar = async () => {
    try {
      await api('pedidos', { metodo: 'POST', corpo: { venda } });
      setConfirmando(false);
      recarregar();
    } catch (e: any) {
      setFalha(e.message);
    }
  };
  return (
    <>
      <div>
        <h2>{p.numero.startsWith('P-') ? `Pedido ${p.numero}` : p.numero}</h2>
        <span className={s.sub}>{[p.data.replace(' 00:00', ''), p.pagamento, brl(p.total)].filter(Boolean).join(' · ')}</span>
      </div>
      {p.etapa >= 0 && (
        <ol className={s.etapas}>
          {p.etapas.map((e) => <li key={e.nome} data-feita={e.feita}><b>{e.nome}</b><span>{e.detalhe.replace(' 00:00', '')}</span></li>)}
        </ol>
      )}
      <div className={p.etapa === 0 ? s.aviso : s.info}>{p.mensagem}</div>
      <div className={`${s.cartao} ${s.rolar}`}>
        <table className={s.tabela} style={{ minWidth: 460 }}>
          <thead><tr><th>Produto</th><th className={s.num}>Pedido</th><th className={s.num}>Atendido</th><th className={s.num}>Valor</th></tr></thead>
          <tbody>
            {p.itens.map((i) => (
              <tr key={i.codprod}>
                <td>{i.nome}<br /><span className={s.mini}>Cód. {i.codprod} · Ref. {i.ref}</span></td>
                <td className={s.num}>{i.pedido}</td><td className={s.num}>{i.atendido}</td><td className={s.num}>{brl(i.valor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {falha && <div className={s.erro} role="alert">{falha}</div>}
      {p.cancelamentoPedido && <div className={s.info}>Você pediu o cancelamento. O seu vendedor vai confirmar.</div>}
      {confirmando ? (
        <div className={s.aviso}>
          <p style={{ marginBottom: 10 }}>Pedir ao vendedor o cancelamento de {p.numero}? O pedido continua valendo até ele confirmar.</p>
          <div className={s.acoes}>
            <button type="button" className={`${s.botaoClaro} ${s.pequeno} ${s.perigo}`} onClick={cancelar}>Pedir cancelamento</button>
            <button type="button" className={`${s.botaoClaro} ${s.pequeno}`} onClick={() => setConfirmando(false)}>Manter o pedido</button>
          </div>
        </div>
      ) : (
        <div className={s.acoes}>
          {p.temDanfe && <a className={`${s.botao} ${s.pequeno}`} href={`/api/portal/nota?fatura=${p.codfat}&tipo=pdf`}>Baixar DANFE (PDF)</a>}
          {p.temXml && <a className={`${s.botaoClaro} ${s.pequeno}`} href={`/api/portal/nota?fatura=${p.codfat}&tipo=xml`}>Baixar XML</a>}
          {p.codfat && ses.perfil !== 'COMPRADOR' && <Link className={`${s.botaoClaro} ${s.pequeno}`} href={`/portal/financeiro?fatura=${p.codfat}`}>Boletos deste pedido</Link>}
          {compra && p.podeCancelar && p.numero.startsWith('P-') && <button type="button" className={`${s.botaoClaro} ${s.pequeno} ${s.perigo}`} onClick={() => setConfirmando(true)}>Pedir cancelamento ao vendedor</button>}
          {compra && <button type="button" className={`${s.botaoClaro} ${s.pequeno}`} onClick={() => levarParaCompra(p.itens.map((i) => ({ codprod: i.codprod, qtd: i.pedido })), router.push)}>Repetir esta compra</button>}
        </div>
      )}
    </>
  );
}

export default function Pedidos() {
  const router = useRouter();
  const { dados, erro } = useDados<{ pedidos: PedidoResumo[] }>('pedidos');
  const venda = typeof router.query.venda === 'string' ? router.query.venda : dados?.pedidos[0]?.codvenda ?? '';
  if (erro) return <div className={s.erro} role="alert">{erro}</div>;
  return (
    <>
      <h1>Meus pedidos</h1>
      {!dados ? <div className={s.carregando}>Carregando…</div> : !dados.pedidos.length ? (
        <div className={`${s.cartao} ${s.carregando}`}>Você ainda não tem pedidos nos últimos 12 meses.</div>
      ) : (
        <div className={s.pedidos}>
          <section className={s.listaPedidos} aria-label="Pedidos">
            {dados.pedidos.map((p) => (
              <button
                key={p.codvenda} type="button" className={s.itemPedido} aria-current={p.codvenda === venda}
                onClick={() => router.replace({ pathname: '/portal/pedidos', query: { venda: p.codvenda } }, undefined, { shallow: true })}
              >
                <span className={s.entre}><b>{p.numero}</b><span className={s.mini}>{p.data.slice(0, 10)}</span></span>
                <span className={s.entre}><TagPedido p={p} /><b>{brl(p.total)}</b></span>
              </button>
            ))}
          </section>
          <section className={`${s.cartao} ${s.detalhe}`}><DetalhePedido key={venda} venda={venda} /></section>
        </div>
      )}
    </>
  );
}
