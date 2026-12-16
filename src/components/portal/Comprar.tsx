// Portal do Cliente — Nova compra: busca, equivalentes e "Seu pedido".
// O preço, o total e as regras vêm sempre do servidor (POST /api/portal/compra).
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSessao } from './Casca';
import CartaoPromo from './CartaoPromo';
import s from './portal.module.css';
import Quantidade from './Quantidade';
import { api, brl, faixaPromo, gravarCarrinho, lerCarrinho, limiteDe, limparCarrinho, motivoLimite, useDados, type Carrinho, type Produto } from './util';

interface Linha { codprod: string; ref: string; nome: string; marca: string; qtd: number; preco: number; subtotal: number; promo: string | null; estoque: number; limite: number; problema: string | null }
interface Conferencia {
  linhas: Linha[]; total: number; formas: { id: string; nome: string }[]; forma: string | null;
  regras: { texto: string; tipo: 'ok' | 'aviso' | 'erro' }[]; podeEnviar: boolean;
}
interface Busca { produtos: Produto[]; marcas: string[]; total: number; aproximada: boolean }
interface Enviado { numero: string; codvenda: string; bloqueada: boolean }

const ICONE = { ok: '✓', aviso: '!', erro: '×' };

/** Identificação do envio: enviar duas vezes o mesmo pedido não duplica a venda. */
function novoUuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16)); // http sem certificado não tem randomUUID
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function LinhaProduto({ p, carrinho, mudar, filhos }: { p: Produto; carrinho: Carrinho; mudar: (c: string, q: number) => void; filhos?: React.ReactNode }) {
  return (
    <div className={s.produtoLinha}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {p.foto && <img src={p.foto} alt="" className={s.produtoFoto} loading="lazy" />}
      <div className={s.produtoNome}>
        <b>{p.nome}</b> {p.promo && <span className={s.promoTag}>PROMOÇÃO {p.promo.desconto}</span>}
        <div className={s.mini}>
          Cód. {p.codprod} · Ref. {p.ref} · {p.marca}
          {p.promo && faixaPromo(p.promo) && ` · promoção ${faixaPromo(p.promo)}`}
        </div>
        {filhos}
      </div>
      <span className={`${s.tag} ${p.disponivel ? s.tagVerde : s.tagAmbar}`}>{p.disponivel ? `${p.estoque.toLocaleString('pt-BR')} ${p.estoque === 1 ? 'disponível' : 'disponíveis'}` : 'Em falta'}</span>
      <div className={s.preco}>{p.promo ? <><s>{brl(p.preco)}</s>{brl(p.promo.preco)}</> : brl(p.preco)}</div>
      <Quantidade nome={p.nome} limite={limiteDe(p)} motivo={motivoLimite(p)} qtd={carrinho[p.codprod] || 0} mudar={(q) => mudar(p.codprod, q)} />
    </div>
  );
}

/** Item do "Seu pedido": uma linha; ao clicar abre os detalhes. Com problema, o aviso aparece mesmo fechado. */
function ItemPedido({ l, qtd, mudar }: { l: Linha; qtd: number; mudar: (q: number) => void }) {
  const [aberto, setAberto] = useState(false);
  return (
    <li>
      <button type="button" className={s.itemLinha} aria-expanded={aberto} onClick={() => setAberto(!aberto)} title={aberto ? undefined : l.nome}>
        <i aria-hidden="true">{aberto ? '▾' : '▸'}</i>
        <span className={s.itemQtd}>{qtd}×</span>
        <span className={s.itemNome}>{l.nome}</span>
        <b>{brl(l.subtotal)}</b>
      </button>
      {l.problema && <div className={`${s.itemAviso} ${s.ruim}`}>{l.problema}</div>}
      {aberto && (
        <div className={s.itemDetalhe}>
          <b>{l.nome}</b>
          <span className={s.mini}>Cód. {l.codprod} · Ref. {l.ref} · {l.marca}</span>
          <span className={s.mini}>{brl(l.preco)} cada · {l.estoque.toLocaleString('pt-BR')} em estoque</span>
          {l.promo && <span><span className={s.promoTag}>PROMOÇÃO {l.promo}</span></span>}
          <div className={s.entre}>
            <Quantidade nome={l.nome} qtd={qtd} limite={l.limite} motivo={l.limite < l.estoque ? `Promoção limitada a ${l.limite} un.` : `Temos ${l.estoque} un. agora`} mudar={mudar} />
            <button type="button" className={s.elo} onClick={() => mudar(0)} aria-label={`Remover ${l.nome}`}>Remover</button>
          </div>
        </div>
      )}
    </li>
  );
}

export default function Comprar() {
  const ses = useSessao();
  const router = useRouter();
  const soPromocoes = router.query.promocoes === '1';
  const [texto, setTexto] = useState('');
  const [marca, setMarca] = useState('');
  const [marcas, setMarcas] = useState<string[]>([]);
  const [busca, setBusca] = useState<Busca | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [erroBusca, setErroBusca] = useState('');
  const [abertos, setAbertos] = useState<Record<string, boolean>>({});
  const { dados: promos, recarregar: recarregarPromos } = useDados<{ produtos: Produto[] }>(`produtos?lista=promocoes&limite=${soPromocoes ? 60 : 8}`);

  const [carrinho, setCarrinho] = useState<Carrinho>({});
  const [conf, setConf] = useState<Conferencia | null>(null);
  const [conferindo, setConferindo] = useState(false);
  const [pagamento, setPagamento] = useState<string | null>(null);
  const [entrega, setEntrega] = useState('MELO');
  const [obs, setObs] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState<Enviado | null>(null);
  const uuid = useRef('');
  const [vez, setVez] = useState(0);

  useEffect(() => setCarrinho(lerCarrinho()), []);

  const mudar = useCallback((codprod: string, q: number) => {
    setEnviado(null);
    setErro('');
    uuid.current = ''; // pedido diferente = envio novo
    setCarrinho((c) => {
      const n = { ...c };
      if (q > 0) n[codprod] = Math.min(99999, q);
      else delete n[codprod];
      gravarCarrinho(n);
      return n;
    });
  }, []);

  // busca enquanto digita; a resposta atrasada de um texto antigo é ignorada
  useEffect(() => {
    const t = texto.trim();
    if (t.length < 2) {
      setBusca(null);
      setMarcas([]);
      setBuscando(false);
      return;
    }
    let vivo = true;
    setBuscando(true);
    const espera = setTimeout(() => {
      api<Busca>(`produtos?q=${encodeURIComponent(t)}&marca=${encodeURIComponent(marca)}`)
        .then((b) => {
          if (!vivo) return;
          setBusca(b);
          setErroBusca('');
          if (!marca) setMarcas(b.marcas);
        })
        .catch((e) => vivo && setErroBusca(e.message))
        .finally(() => vivo && setBuscando(false));
    }, 350);
    return () => {
      vivo = false;
      clearTimeout(espera);
    };
  }, [texto, marca]);

  const vazio = Object.keys(carrinho).length === 0;
  useEffect(() => {
    if (vazio) {
      setConf(null);
      setConferindo(false);
      return;
    }
    let vivo = true;
    setConferindo(true);
    const espera = setTimeout(() => {
      api<Conferencia>('compra', { metodo: 'POST', corpo: { itens: Object.entries(carrinho).map(([codprod, qtd]) => ({ codprod, qtd })), pagamento } })
        .then((c) => {
          if (!vivo) return;
          setConf(c);
          setConferindo(false);
        })
        .catch((e) => {
          if (!vivo) return;
          setErro(e.message);
          setConferindo(false);
        });
    }, 300);
    return () => {
      vivo = false;
      clearTimeout(espera);
    };
  }, [carrinho, pagamento, vazio, vez]);

  const enviar = async () => {
    if (!conf?.podeEnviar || conferindo || enviando) return;
    uuid.current ||= novoUuid();
    setEnviando(true);
    setErro('');
    try {
      const r = await api<Enviado>('compra', {
        metodo: 'PUT',
        corpo: { uuid: uuid.current, itens: conf.linhas.map(({ codprod, qtd }) => ({ codprod, qtd })), pagamento: conf.forma, entrega, observacao: obs, total: conf.total },
      });
      uuid.current = '';
      limparCarrinho();
      setCarrinho({});
      setObs('');
      setEnviado(r);
      recarregarPromos(); // o limite da promoção mudou
    } catch (e: any) {
      setErro(e.message);
      if (e.dados?.conferir) setVez((v) => v + 1);
    }
    setEnviando(false);
  };

  const pode = !!conf?.podeEnviar && !conferindo && !enviando;
  return (
    <div className={s.comprar}>
      <section>
        <h1>Nova compra</h1>
        <div className={s.busca}>
          <label className={s.campo}>Buscar produto
            <input type="search" placeholder="Código, referência, descrição ou aplicação" value={texto} onChange={(e) => { setTexto(e.target.value.toUpperCase()); setMarca(''); }} maxLength={80} />
          </label>
          <label className={s.campo}>Marca
            <select value={marca} onChange={(e) => setMarca(e.target.value)} disabled={!marcas.length}>
              <option value="">Todas</option>
              {marcas.map((m) => <option key={m}>{m}</option>)}
            </select>
          </label>
        </div>
        <p className={s.sub}>Preços da sua tabela. A busca traz também os equivalentes de outras marcas; item em falta já abre com eles.</p>

        {erroBusca && <div className={s.erro} role="alert">{erroBusca}</div>}
        {texto.trim().length < 2 ? (
          promos?.produtos.length ? (
            <section className={`${s.cartao} ${s.promos}`}>
              <h2 style={{ fontSize: 17 }}>Em promoção</h2>
              <div className={`${s.gradePromo} ${s.gradeLarga}`}>
                {promos.produtos.map((p) => <CartaoPromo key={p.codprod} p={p} noPedido={carrinho[p.codprod] || 0} adicionar={(q) => mudar(p.codprod, (carrinho[p.codprod] || 0) + q)} />)}
              </div>
            </section>
          ) : <div className={`${s.cartao} ${s.carregando}`}>{soPromocoes && promos ? 'Não há promoções para a sua tabela agora. ' : ''}Digite o código, a referência ou a aplicação para buscar.</div>
        ) : !busca ? (
          <div className={`${s.cartao} ${s.carregando}`}>{buscando ? 'Buscando…' : ''}</div>
        ) : !busca.produtos.length ? (
          <div className={`${s.cartao} ${s.carregando}`}>Nada encontrado para “{texto.trim()}”. Confira a referência ou tente só uma parte do nome.</div>
        ) : (
          <>
            {busca.aproximada && <div className={s.aviso}>Não achamos exatamente “{texto.trim()}”. Estes são os mais parecidos.</div>}
            <div className={s.cartao} aria-busy={buscando} style={{ opacity: buscando ? 0.6 : 1 }}>
              {busca.produtos.map((p) => {
                const n = p.equivalentes.length;
                const aberto = n > 0 && (abertos[p.codprod] ?? !p.disponivel);
                return (
                  <div key={p.codprod} className={s.produto}>
                    <LinhaProduto
                      p={p} carrinho={carrinho} mudar={mudar}
                      filhos={n > 0 && (
                        <button type="button" className={s.elo} aria-expanded={aberto} onClick={() => setAbertos({ ...abertos, [p.codprod]: !aberto })}>
                          {aberto ? 'Ocultar equivalentes' : `Ver ${n} equivalente${n > 1 ? 's' : ''}`}
                        </button>
                      )}
                    />
                    {aberto && (
                      <div className={s.equivalentes}>
                        <strong>Equivalentes (mesma aplicação, outras marcas)</strong>
                        {p.equivalentes.map((e) => <LinhaProduto key={e.codprod} p={e} carrinho={carrinho} mudar={mudar} />)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {busca.total > busca.produtos.length && <p className={s.mini}>Mostrando os {busca.produtos.length} primeiros. Escreva mais detalhes para achar o item certo.</p>}
          </>
        )}
        {!vazio && <a href="#seu-pedido" className={`${s.botao} ${s.irPedido}`}><span>Ver seu pedido</span><b>{conferindo ? '…' : brl(conf?.total ?? 0)}</b></a>}
      </section>

      <aside id="seu-pedido">
        {enviado && (
          <div className={s.sucesso} role="status">
            <b style={{ fontSize: 18, display: 'block' }}>Pedido {enviado.numero} enviado</b>
            Virou a venda {Number(enviado.codvenda)}, com os itens reservados para você.{' '}
            {enviado.bloqueada ? 'Está aguardando a liberação do Financeiro por causa de boleto vencido.' : 'Segue para separação e faturamento.'}{' '}
            <Link href={`/portal/pedidos?venda=${enviado.codvenda}`}>Acompanhar pedido</Link>
          </div>
        )}
        <div className={`${s.cartao} ${s.pedido}`}>
          <h2>Seu pedido{!vazio && <span className={s.sub} style={{ fontWeight: 400, letterSpacing: 0 }}> · {Object.keys(carrinho).length} {Object.keys(carrinho).length === 1 ? 'item' : 'itens'}</span>}</h2>
          {vazio ? <span className={s.sub}>Nenhum item ainda. Use + para adicionar.</span> : !conf ? <span className={s.sub}>Conferindo preços…</span> : (
            <ul className={s.itens}>
              {conf.linhas.filter((l) => carrinho[l.codprod]).map((l) => (
                <ItemPedido key={l.codprod} l={l} qtd={carrinho[l.codprod]} mudar={(q) => mudar(l.codprod, q)} />
              ))}
            </ul>
          )}
          <label className={s.campo}>Forma de pagamento (as liberadas para você)
            <select value={conf?.forma ?? ''} onChange={(e) => { uuid.current = ''; setPagamento(e.target.value); }} disabled={!conf?.formas.length}>
              {!conf?.formas.length && <option value="">{vazio ? 'Adicione itens para ver' : 'Nenhuma para este valor'}</option>}
              {conf?.formas.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
            </select>
          </label>
          <label className={s.campo}>Entrega
            <select value={entrega} onChange={(e) => setEntrega(e.target.value)}>
              <option value="MELO">Entrega da Melo (endereço do cadastro)</option>
              <option value="BALCAO">Retirar no balcão</option>
              <option value="TRANSPORTADORA">Transportadora</option>
            </select>
          </label>
          <label className={s.campo}>Observação para o vendedor
            <textarea rows={2} maxLength={300} value={obs} onChange={(e) => setObs(e.target.value)} />
          </label>
          <div className={s.total}><span>Total</span><b aria-live="polite">{conferindo ? '…' : brl(conf?.total ?? 0)}</b></div>
          {conf && (
            <ul className={s.regras}>
              {conf.regras.map((r) => <li key={r.texto} className={r.tipo === 'ok' ? s.ok : r.tipo === 'aviso' ? s.atencao : s.ruim}><b>{ICONE[r.tipo]}</b><span>{r.texto}</span></li>)}
            </ul>
          )}
          {erro && <div className={s.erro} role="alert">{erro}</div>}
          <button type="button" className={s.botao} disabled={!pode} onClick={enviar}>
            {enviando ? 'Enviando…' : conferindo ? 'Conferindo…' : pode || vazio ? 'Enviar pedido' : 'Ajuste o pedido para enviar'}
          </button>
          {ses.perfil === 'COMPRADOR' && <p className={s.mini}>Boletos e notas deste pedido ficam com quem cuida do financeiro na sua empresa.</p>}
        </div>
      </aside>
    </div>
  );
}
