// Campo de quantidade com − e + (cartão da promoção, busca e "Seu pedido").
import s from './portal.module.css';

interface Props {
  nome: string;
  qtd: number;
  limite: number; // o + para aqui
  motivo?: string; // por que parou
  minimo?: number; // o − para aqui
  mudar: (q: number) => void;
}

export default function Quantidade({ nome, qtd, limite, motivo, minimo = 0, mudar }: Props) {
  return (
    <div className={s.qtd}>
      <button type="button" aria-label={`Diminuir ${nome}`} onClick={() => mudar(qtd - 1)} disabled={qtd <= minimo}>−</button>
      <input
        type="text" inputMode="numeric" aria-label={`Quantidade de ${nome}`} value={qtd}
        onFocus={(e) => e.target.select()} onChange={(e) => mudar(Number(e.target.value.replace(/\D/g, '').slice(0, 5)) || 0)}
      />
      <button type="button" aria-label={`Aumentar ${nome}`} onClick={() => mudar(qtd + 1)} disabled={qtd >= limite} title={qtd >= limite ? motivo : undefined}>+</button>
    </div>
  );
}
