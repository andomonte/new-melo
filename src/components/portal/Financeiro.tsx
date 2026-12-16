// Portal do Cliente — Financeiro: títulos, 2ª via do boleto, linha digitável e comprovante.
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useState } from 'react';
import s from './portal.module.css';
import { api, brl, useDados } from './util';

interface Titulo { id: string; documento: string; nf: string; vencimento: string; valor: number; situacao: string; tipo: 'pago' | 'vencido' | 'aberto'; boleto: boolean }
interface Dados { aberto: number; vencido: number; limite: number; titulos: Titulo[] }
const COR = { pago: s.tagVerde, vencido: s.tagVermelho, aberto: s.tagAzul };

async function copiar(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    return false; // http sem certificado: o navegador não deixa copiar; a linha aparece para copiar à mão
  }
}

export default function Financeiro() {
  const router = useRouter();
  const fatura = typeof router.query.fatura === 'string' ? router.query.fatura : '';
  const { dados: d, erro } = useDados<Dados>(router.isReady ? `financeiro${fatura ? `?fatura=${encodeURIComponent(fatura)}` : ''}` : null);
  const [aba, setAba] = useState(0);
  const [linha, setLinha] = useState<{ id: string; texto: string; copiada: boolean } | null>(null);
  const [falha, setFalha] = useState('');

  const pegarLinha = async (id: string) => {
    setFalha('');
    try {
      const r = await api<{ linha: string }>(`titulo?tipo=linha&id=${encodeURIComponent(id)}`);
      setLinha({ id, texto: r.linha, copiada: await copiar(r.linha) });
    } catch (e: any) {
      setFalha(e.message);
    }
  };

  if (erro) return <div className={s.erro} role="alert">{erro}</div>;
  if (!d) return <div className={s.carregando}>Carregando…</div>;
  const abertos = d.titulos.filter((t) => t.tipo !== 'pago');
  const lista = fatura || aba === 2 ? d.titulos : aba === 0 ? abertos : d.titulos.filter((t) => t.tipo === 'pago');

  return (
    <>
      <h1>Financeiro</h1>
      <div className={s.tres}>
        <div className={`${s.cartao} ${s.numero}`}><span>Em aberto</span><b>{brl(d.aberto)}</b></div>
        <div className={`${s.cartao} ${s.numero}`}><span>Vencido</span><b className={d.vencido > 0 ? s.ruim : undefined}>{brl(d.vencido)}</b></div>
        <div className={`${s.cartao} ${s.numero}`}><span>Limite disponível</span><b>{brl(d.limite)}</b></div>
      </div>
      {fatura ? (
        <div className={s.info}>Mostrando só os boletos do pedido escolhido. <Link href="/portal/financeiro">Ver todos</Link></div>
      ) : (
        <div className={s.abas} role="tablist" aria-label="Títulos">
          {[`Em aberto (${abertos.length})`, 'Pagos', 'Todos'].map((n, i) => <button key={i} type="button" role="tab" aria-selected={aba === i} onClick={() => setAba(i)}>{n}</button>)}
        </div>
      )}
      {falha && <div className={s.erro} role="alert">{falha}</div>}
      <section className={`${s.cartao} ${s.rolar}`}>
        {lista.length ? (
          <table className={s.tabela} style={{ minWidth: 820 }}>
            <thead><tr><th>Documento</th><th>Nota fiscal</th><th>Vencimento</th><th className={s.num}>Valor</th><th>Situação</th><th>Ações</th></tr></thead>
            <tbody>
              {lista.map((t) => (
                <tr key={t.id}>
                  <td><b>{t.documento}</b></td><td>{t.nf}</td><td>{t.vencimento}</td><td className={s.num}>{brl(t.valor)}</td>
                  <td><span className={`${s.tag} ${COR[t.tipo]}`}>{t.situacao}</span></td>
                  <td>
                    {t.tipo === 'pago' ? (
                      <a href={`/api/portal/titulo?tipo=comprovante&id=${t.id}`} target="_blank" rel="noreferrer">Comprovante</a>
                    ) : t.boleto ? (
                      <div className={s.acoes}>
                        <a href={`/api/portal/titulo?tipo=boleto&id=${t.id}`} target="_blank" rel="noreferrer">2ª via do boleto</a>
                        <button type="button" className={s.elo} onClick={() => pegarLinha(t.id)}>Copiar linha digitável</button>
                      </div>
                    ) : <span className={s.mini}>Fale com a Melo para pagar</span>}
                    {linha?.id === t.id && (
                      <div className={s.mini} role="status">{linha.copiada ? 'Copiada: ' : 'Selecione e copie: '}<span style={{ userSelect: 'all', color: '#192c3b' }}>{linha.texto}</span></div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <div className={s.carregando}>{aba === 0 && !fatura ? 'Nenhum título em aberto.' : 'Nenhum título aqui.'}</div>}
      </section>
      <div className={s.tres}>
        <div className={s.info}><b>Boleto vencido</b><br />A 2ª via sai com o valor original; juros e multa são calculados pelo banco na hora do pagamento. A liberação de novas compras a prazo volta quando o banco confirmar o pagamento à Melo.</div>
        <div className={s.info}><b>Notas fiscais</b><br />DANFE e XML de cada nota ficam em Meus pedidos. Também enviamos para o e-mail cadastrado no faturamento.</div>
      </div>
    </>
  );
}
