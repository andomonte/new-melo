// Cartão de promoção (Início e Nova compra), com a quantidade para digitar.
import { useState } from 'react';
import s from './portal.module.css';
import Quantidade from './Quantidade';
import { brl, faixaPromo, limiteDe, motivoLimite, type Produto } from './util';

/** `noPedido` = quanto deste item já está no pedido (a promoção limita o total). */
export default function CartaoPromo({ p, noPedido = 0, adicionar }: { p: Produto; noPedido?: number; adicionar: (qtd: number) => void }) {
  const limite = Math.max(0, limiteDe(p) - noPedido);
  // com a promoção já garantida no pedido, dá para somar de 1 em 1
  const minimo = Math.max(1, Math.min(limite, (p.promo?.minimo ?? 1) - noPedido));
  const [digitado, setDigitado] = useState<number | null>(null);
  if (!p.promo) return null;
  const qtd = digitado ?? minimo;
  const fora = qtd > limite ? `Você pode adicionar até ${limite} un.` : qtd < minimo ? `A promoção vale a partir de ${p.promo.minimo} un.` : '';
  return (
    <div className={s.promo}>
      <div className={s.entre}><span className={s.promoTag}>{p.promo.desconto}</span><span className={s.mini}>até {p.promo.ate}</span></div>
      {p.foto ? (
        // eslint-disable-next-line @next/next/no-img-element
        <div className={s.foto}><img src={p.foto} alt="" loading="lazy" /></div>
      ) : (
        <div className={`${s.foto} ${s.semFoto}`}>sem foto</div>
      )}
      <b title={p.nome}>{p.nome}</b>
      <span className={s.mini}>Cód. {p.codprod} · {p.marca}{faixaPromo(p.promo) && ` · ${faixaPromo(p.promo)}`}</span>
      <div className={s.precos}><s>{brl(p.preco)}</s><b>{brl(p.promo.preco)}</b></div>
      {limite === 0 ? (
        <span className={`${s.mini} ${s.promoPe}`}>Você já colocou no pedido o máximo deste item.</span>
      ) : (
        <form className={s.promoPe} onSubmit={(e) => { e.preventDefault(); if (fora) return; adicionar(qtd); setDigitado(null); }}>
          {fora && <span className={`${s.mini} ${s.ruim}`} role="alert">{fora}</span>}
          <div className={s.promoAcao}>
            <Quantidade nome={p.nome} qtd={qtd} limite={limite} motivo={motivoLimite(p)} minimo={minimo} mudar={setDigitado} />
            <button type="submit" className={s.botaoClaro} disabled={!!fora} aria-label={`Adicionar ${qtd} de ${p.nome} ao pedido`}>Adicionar</button>
          </div>
        </form>
      )}
    </div>
  );
}
