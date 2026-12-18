// O que a contagem de um produto (Contar.tsx) e a grade do inventário (Grade.tsx) têm em comum.

export interface Conferencia {
  contada: number; esperado: number; entrada: number; mudou: number; reservaVenda: number;
  reservas: { pedido: string; qtd: number }[]; antigas: { pedido: string; qtd: number; tipo: string; dia: string }[];
}
/** Onde a pessoa está contando; null = todos. */
export interface Lugar {
  id: string; setor: string | null; rua: string | null; texto: string;
  /** mostra o que já foi contado, para conferir ou corrigir */
  contados?: boolean;
}
export const inventarioInteiro = (id: string): Lugar => ({ id, setor: null, rua: null, texto: '' });

/** tratar: códigos de erro que a tela resolve ('*' = qualquer erro); os outros abrem o alerta. */
export type Chamar = (acao: string, dados?: object, tratar?: Record<string, (msg: string) => void>) => Promise<any>;

export const num = (v: unknown) => (Number(v) || 0).toLocaleString('pt-BR');
export const pecas = (v: number) => `${num(v)} ${Math.abs(v) === 1 ? 'peça' : 'peças'}`;
export const caixa = 'rounded-lg border bg-white dark:border-zinc-700 dark:bg-zinc-900';
export const azul = 'bg-blue-600 text-white hover:bg-blue-700';

/** O código lido é deste produto? Barras (UPC/EAN com ou sem zero à frente), código ou referência. */
export function codigoDoProduto(lido: string, c: { codbar: string; codprod: string; ref: string }) {
  const semZero = (s: string) => s.replace(/^0+/, '');
  const limpo = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const l = lido.trim().toUpperCase();
  return (!!c.codbar && semZero(l) === semZero(c.codbar.toUpperCase())) || l === c.codprod || (!!c.ref && limpo(l) === limpo(c.ref));
}

/** Aviso sonoro: quem conta com o leitor olha para a prateleira, não para a tela. */
let audio: AudioContext | null = null;
export function bipe(ok: boolean) {
  try {
    audio ??= new AudioContext();
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.frequency.value = ok ? 1200 : 240;
    g.gain.value = 0.15;
    o.connect(g);
    g.connect(audio.destination);
    o.start();
    o.stop(audio.currentTime + (ok ? 0.07 : 0.4));
    if (!ok) navigator.vibrate?.(250);
  } catch { /* sem som */ }
}
