/** Portal do Cliente — chamadas, formatos e carrinho (lado do navegador). */
import { useCallback, useEffect, useState } from 'react';

export const brl = (v: number) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export class ErroApi extends Error {
  constructor(
    message: string,
    public status: number,
    public dados: any = {},
  ) {
    super(message);
  }
}

/** Chama /api/portal/… Sessão vencida volta para a tela de entrar. */
export async function api<T = any>(caminho: string, opts: { metodo?: 'POST' | 'PUT'; corpo?: unknown; publica?: boolean } = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`/api/portal/${caminho}`, {
      method: opts.metodo ?? 'GET',
      headers: opts.corpo !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.corpo !== undefined ? JSON.stringify(opts.corpo) : undefined,
    });
  } catch {
    throw new ErroApi('Sem conexão com a Melo. Confira a sua internet e tente de novo.', 0);
  }
  const d = await r.json().catch(() => ({}));
  if (r.ok) return d as T;
  if (r.status === 401 && !opts.publica) {
    window.location.href = `/portal/entrar?volta=${encodeURIComponent(window.location.pathname + window.location.search)}`;
    await new Promise(() => undefined); // a página está saindo
  }
  throw new ErroApi(d?.error || 'Não foi possível concluir agora. Tente de novo.', r.status, d);
}

/** Busca com estado de carregando/erro; `recarregar` repete. Caminho null = não busca. */
export function useDados<T>(caminho: string | null) {
  const [dados, setDados] = useState<T | null>(null);
  const [erro, setErro] = useState('');
  const [vez, setVez] = useState(0);
  useEffect(() => {
    if (!caminho) return;
    let vivo = true;
    setErro('');
    api<T>(caminho)
      .then((d) => vivo && setDados(d))
      .catch((e) => vivo && setErro(e.message));
    return () => {
      vivo = false;
    };
  }, [caminho, vez]);
  return { dados, erro, recarregar: useCallback(() => setVez((v) => v + 1), []) };
}

// ───────────────────────────── carrinho (só código e quantidade; preço vem sempre do servidor)

const CHAVE = 'portal_carrinho';
export type Carrinho = Record<string, number>;

export function lerCarrinho(): Carrinho {
  try {
    const c = JSON.parse(localStorage.getItem(CHAVE) || '{}');
    return c && typeof c === 'object' && !Array.isArray(c) ? c : {};
  } catch {
    return {};
  }
}
export function gravarCarrinho(c: Carrinho) {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(c));
  } catch {
    /* navegador sem armazenamento: o pedido vale só nesta tela */
  }
}
export const limparCarrinho = () => gravarCarrinho({});

/** Soma itens ao pedido e abre a Nova compra. */
export function levarParaCompra(itens: { codprod: string; qtd: number }[], ir: (url: string) => void) {
  const c = lerCarrinho();
  for (const i of itens) if (i.qtd > 0) c[i.codprod] = Math.min(99999, (c[i.codprod] || 0) + Math.floor(i.qtd));
  gravarCarrinho(c);
  ir('/portal/comprar');
}

export interface Promo { preco: number; desconto: string; ate: string; minimo: number; maximo: number | null }
export interface Produto {
  codprod: string; ref: string; nome: string; marca: string; preco: number; disponivel: boolean; estoque: number;
  promo: Promo | null; foto: string | null; equivalentes: Produto[];
}
/** Máximo que dá para pedir deste produto agora: estoque e limite da promoção. */
export const limiteDe = (p: Produto) => Math.min(p.estoque, p.promo?.maximo ?? Infinity);
export const motivoLimite = (p: Produto) =>
  p.promo?.maximo != null && p.promo.maximo < p.estoque ? `Promoção limitada a ${p.promo.maximo} un.` : `Temos ${p.estoque} un. agora`;
/** "de 3 a 10 un." | "a partir de 3 un." | "até 10 un." */
export const faixaPromo = ({ minimo, maximo }: Promo) =>
  maximo !== null ? (minimo > 1 ? `de ${minimo} a ${maximo} un.` : `até ${maximo} un.`) : minimo > 1 ? `a partir de ${minimo} un.` : '';
export interface PedidoResumo {
  codvenda: string; numero: string; data: string; total: number; itens: number; pagamento: string; etapa: number; situacao: string;
}
