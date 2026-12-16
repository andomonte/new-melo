// Portal do Cliente — Início: avisos, limite, boletos, promoções, hora de repor e últimos pedidos.
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';
import { useSessao } from './Casca';
import CartaoPromo from './CartaoPromo';
import s from './portal.module.css';
import { TagPedido } from './TagPedido';
import { brl, lerCarrinho, levarParaCompra, useDados, type Carrinho, type PedidoResumo, type Produto } from './util';

interface Dados {
  vendedor: string | null;
  vencidos: number;
  diasAtraso: number;
  credito: { limite: number; saldo: number; usado: number };
  boletos: { aberto: number; vencidos: number; valorVencido: number } | null;
  andamento: { total: number; aguardando: number; liberados: number; separacao: number };
  ultimos: PedidoResumo[];
}
interface Repor { codprod: string; nome: string; marca: string; aviso: string | null; ritmo: boolean; vezes: number; intervalo: number; diasDesde: number; faltam: number; qtd: number }

const pl = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export default function Inicio() {
  const ses = useSessao();
  const router = useRouter();
  const compra = ses.perfil !== 'FINANCEIRO';
  const { dados: d, erro, recarregar: rD } = useDados<Dados>('inicio');
  const { dados: pr, recarregar: rP } = useDados<{ produtos: Produto[] }>(compra ? 'produtos?lista=promocoes&limite=4' : null);
  const { dados: re, recarregar: rR } = useDados<{ itens: Repor[] }>(compra ? 'produtos?lista=repor' : null);
  // clicar de novo em Início ou voltar para a aba busca os dados atuais (promoção nova, pedido liberado)
  useEffect(() => {
    let ultima = Date.now();
    const atualizar = () => {
      if (document.hidden || Date.now() - ultima < 5000) return;
      ultima = Date.now();
      rD(); rP(); rR();
    };
    const clicou = (url: string) => { if (url.split(/[?#]/)[0] === '/portal') atualizar(); };
    window.addEventListener('focus', atualizar);
    document.addEventListener('visibilitychange', atualizar);
    router.events.on('routeChangeComplete', clicou);
    return () => {
      window.removeEventListener('focus', atualizar);
      document.removeEventListener('visibilitychange', atualizar);
      router.events.off('routeChangeComplete', clicou);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [noPedido, setNoPedido] = useState<Carrinho>({});
  useEffect(() => setNoPedido(lerCarrinho()), []);
  const temRitmo = !!re?.itens.some((i) => i.ritmo);
  const levar = (itens: { codprod: string; qtd: number }[]) => levarParaCompra(itens, router.push);

  if (erro && !d) return <div className={s.erro} role="alert">{erro}</div>;
  if (!d) return <div className={s.carregando}>Carregando…</div>;
  const and = [
    d.andamento.aguardando && `${d.andamento.aguardando} aguardando liberação`,
    d.andamento.liberados && pl(d.andamento.liberados, 'liberado', 'liberados'),
    d.andamento.separacao && `${d.andamento.separacao} em separação`,
  ].filter(Boolean);

  return (
    <>
      <div className={s.linhaTopo}>
        <div>
          <h1>Olá, {ses.nome.split(' ')[0]}</h1>
          <p className={s.sub}>{d.vendedor ? `Vendedor: ${d.vendedor} · ` : ''}Preços da sua tabela</p>
        </div>
        {compra && <Link href="/portal/comprar" className={s.botao}>+ Nova compra</Link>}
      </div>

      {d.vencidos > 0 && (
        <div className={s.aviso}>
          Há {pl(d.vencidos, 'boleto vencido', 'boletos vencidos')}, o mais antigo há {pl(d.diasAtraso, 'dia', 'dias')}.
          {compra && ' Você pode fazer pedidos a prazo, mas eles ficam aguardando liberação até o pagamento ou a liberação do Financeiro.'}
          {d.boletos && <> <Link href="/portal/financeiro">Ver {d.vencidos === 1 ? 'boleto' : 'boletos'}</Link></>}
        </div>
      )}

      <div className={s.tres}>
        <div className={`${s.cartao} ${s.numero}`}>
          <span>Limite disponível</span>
          <b>{brl(d.credito.saldo)}</b>
          <div className={s.barra}><div style={{ width: `${d.credito.limite > 0 ? Math.min(100, (d.credito.saldo / d.credito.limite) * 100) : 0}%` }} /></div>
          <span className={s.mini}>de {brl(d.credito.limite)} · {brl(d.credito.usado)} em uso</span>
        </div>
        {d.boletos && (
          <div className={`${s.cartao} ${s.numero}`}>
            <span>Boletos em aberto</span>
            <b>{brl(d.boletos.aberto)}</b>
            {d.boletos.vencidos > 0 && <span className={s.ruim} style={{ fontSize: 13, fontWeight: 600 }}>{pl(d.boletos.vencidos, 'vencido', 'vencidos')} · {brl(d.boletos.valorVencido)}</span>}
            <Link href="/portal/financeiro" style={{ fontSize: 13 }}>Ver boletos</Link>
          </div>
        )}
        <div className={`${s.cartao} ${s.numero}`}>
          <span>Pedidos em andamento</span>
          <b>{d.andamento.total}</b>
          {and.length > 0 && <span style={{ fontSize: 13 }}>{and.join(' · ')}</span>}
          <Link href="/portal/pedidos" style={{ fontSize: 13 }}>Acompanhar</Link>
        </div>
      </div>

      {compra && (!!pr?.produtos.length || !!re?.itens.length) && (
        <div className={s.duas}>
          {!!pr?.produtos.length && (
            <section className={`${s.cartao} ${s.promos}`}>
              <div>
                <h2>Em promoção</h2>
                <p className={s.mini}>Preço da promoção já na sua tabela, enquanto durar o estoque</p>
                <Link href="/portal/comprar?promocoes=1" style={{ fontSize: 12 }}>Ver todas as promoções</Link>
              </div>
              <div className={s.gradePromo}>
                {pr.produtos.map((p) => <CartaoPromo key={p.codprod} p={p} noPedido={noPedido[p.codprod] || 0} adicionar={(qtd) => levar([{ codprod: p.codprod, qtd }])} />)}
              </div>
            </section>
          )}
          {!!re?.itens.length && (
            <section className={`${s.cartao} ${s.repor} ${pr?.produtos.length ? '' : s.sozinho}`}>
              <div className={s.reporTopo}>
                <h2>{temRitmo ? 'Hora de repor?' : 'Peça novamente'}</h2>
                <p className={s.mini}>{temRitmo
                  ? 'Pelo seu histórico na Melo: primeiro os itens que, pelo seu ritmo, já devem estar acabando; depois, outros que você já comprou.'
                  : 'Itens que você já comprou na Melo nos últimos 12 meses e que temos para entrega.'}</p>
                <button type="button" className={s.elo} onClick={() => levar(re.itens)}>Adicionar todos ao pedido</button>
              </div>
              <ul className={s.reporLista}>
                {re.itens.map((r) => (
                  <li key={r.codprod} className={s.reporItem}>
                    <div>
                      <b>{r.nome}</b><br />
                      <span className={s.mini}>Cód. {r.codprod} · {r.marca}{r.aviso ? ` · ${r.aviso}` : ''}</span><br />
                      {r.ritmo
                        ? <>Compra habitual: {r.qtd} un. a cada {pl(r.intervalo, 'dia', 'dias')}<br /></>
                        : r.vezes > 1 && <>Você comprou {r.vezes} vezes, em média {r.qtd} un.<br /></>}
                      Última compra: {r.diasDesde > 0 ? `há ${pl(r.diasDesde, 'dia', 'dias')}` : 'hoje'}{!r.ritmo && r.vezes === 1 ? ` · ${r.qtd} un.` : ''}
                      {r.ritmo && <><br /><span className={`${s.tag} ${r.faltam <= 0 ? s.tagVermelho : s.tagAmbar}`}>{r.faltam <= 0 ? 'Já deve ter acabado' : `Acaba em ~${pl(r.faltam, 'dia', 'dias')}`}</span></>}
                    </div>
                    <button type="button" className={`${s.botao} ${s.pequeno}`} onClick={() => levar([r])} aria-label={`Adicionar ${r.qtd} unidades de ${r.nome}`}>+ {r.qtd} un.</button>
                  </li>
                ))}
              </ul>
              <div className={s.reporPe}>{temRitmo ? 'Como calculamos: intervalo médio entre as suas compras de cada item nos últimos 12 meses e a quantidade média por compra.' : 'A quantidade sugerida é a média das suas compras de cada item.'} Itens sem estoque na Melo aparecem com um equivalente.</div>
            </section>
          )}
        </div>
      )}

      <section className={s.cartao}>
        <div className={s.cabeca}><h2>Últimos pedidos</h2><Link href="/portal/pedidos">Ver todos</Link></div>
        {d.ultimos.length ? (
          <div className={s.rolar}>
            <table className={s.tabela} style={{ minWidth: 600 }}>
              <thead><tr><th>Pedido</th><th>Data</th><th className={s.num}>Itens</th><th className={s.num}>Total</th><th>Situação</th></tr></thead>
              <tbody>
                {d.ultimos.map((p) => (
                  <tr key={p.codvenda}>
                    <td><Link href={`/portal/pedidos?venda=${p.codvenda}`}><b>{p.numero}</b></Link></td>
                    <td>{p.data.slice(0, 10)}</td><td className={s.num}>{p.itens}</td><td className={s.num}>{brl(p.total)}</td>
                    <td><TagPedido p={p} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className={s.carregando}>Você ainda não tem pedidos nos últimos 12 meses.</div>}
      </section>
    </>
  );
}
