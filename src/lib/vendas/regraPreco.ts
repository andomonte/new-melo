/**
 * Regra de preço na venda (documento "Alteração Vendas", etapa 2). Função PURA: a mesma conta roda
 * na tela (Nova Venda V2, adicionar item) e no servidor (finalizarVenda).
 *
 *   Aumentar ............................................ sempre pode, nunca bloqueia.
 *   MPV (Mudar Preço da Venda) .......................... reduz sem limite; abaixo da margem fica registrado.
 *   BPV (Bloqueio Preço Venda) .......................... reduz até a margem mínima; não bloqueia.
 *   Sem permissão, tabela "Editar preço" = S ............ reduz até a margem mínima; a venda vai p/ LIBERAÇÃO.
 *   Sem permissão, tabela "Editar preço" = N ............ não reduz.
 *   Produto sem custo ................................... só aumenta (exceto MPV).
 *
 * Margem mínima = custo × (1 + margem da tabela / 100); margem nacional ou importado (dolar = 'S').
 * Preço de referência = preço da tabela do cliente, ou o preço da promoção quando ela está ativa.
 */

export type PermissaoPreco = 'MPV' | 'BPV' | null;

export interface RegraTabela {
  tipo: number;
  descricao?: string;
  editar_preco: 'S' | 'N';
  margem_nacional: number;
  margem_importado: number;
}

export interface ItemPreco {
  precoTabela: number; // preço da tabela do cliente
  preco: number; // preço unitário vendido
  custo: number; // custo em R$ (já convertido do dólar)
  importado: boolean;
  precoPromocao?: number | null; // preço com a promoção ativa
}

export type SituacaoPreco = 'ok' | 'liberacao' | 'recusado';

export interface AvaliacaoPreco {
  situacao: SituacaoPreco;
  /** Menor preço aceito para este vendedor (0 = sem limite). */
  precoMinimo: number;
  /** custo × (1 + margem%); null sem custo. */
  precoMargem: number | null;
  referencia: number;
  reduzido: boolean;
  /** MPV vendendo abaixo da margem (ou sem custo): registrar para conferência. */
  abaixoMargem: boolean;
  motivo?: string;
}

export const TOLERANCIA = 0.005;

const round2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;

/** Regra padrão quando o cadastro não existe (filial sem a migration 111). */
export function regraPadrao(tipo: number): RegraTabela {
  return { tipo, editar_preco: tipo === 0 ? 'N' : 'S', margem_nacional: 20, margem_importado: 40 };
}

export function permissaoDasFuncoes(funcoes: any[] | null | undefined): PermissaoPreco {
  const siglas = new Set((funcoes ?? []).map((f: any) => (typeof f === 'string' ? f : f?.sigla)));
  if (siglas.has('MPV')) return 'MPV';
  if (siglas.has('BPV')) return 'BPV';
  return null;
}

export function precoMargemMinima(regra: RegraTabela, custo: number, importado: boolean): number | null {
  if (!(custo > 0)) return null;
  const m = importado ? Number(regra.margem_importado) : Number(regra.margem_nacional);
  return round2(custo * (1 + (Number.isFinite(m) ? m : 0) / 100));
}

/** Menor preço que este vendedor pode praticar sem ser recusado. */
export function precoMinimoPermitido(perm: PermissaoPreco, regra: RegraTabela, item: Omit<ItemPreco, 'preco'>): number {
  const referencia = referenciaDoItem(item);
  if (perm === 'MPV') return 0;
  const margem = precoMargemMinima(regra, item.custo, item.importado);
  if (margem == null) return referencia; // sem custo: só aumenta
  if (perm !== 'BPV' && regra.editar_preco !== 'S') return referencia;
  return Math.min(referencia, margem);
}

function referenciaDoItem(item: Omit<ItemPreco, 'preco'>): number {
  const tab = Number(item.precoTabela) || 0;
  const promo = Number(item.precoPromocao) || 0;
  return promo > 0 && (tab <= 0 || promo < tab) ? round2(promo) : round2(tab);
}

export function avaliarPreco(perm: PermissaoPreco, regra: RegraTabela, item: ItemPreco): AvaliacaoPreco {
  const referencia = referenciaDoItem(item);
  const preco = round2(Number(item.preco) || 0);
  const precoMargem = precoMargemMinima(regra, item.custo, item.importado);
  const precoMinimo = precoMinimoPermitido(perm, regra, item);
  const base = { precoMinimo, precoMargem, referencia };

  if (!(referencia > 0)) {
    return { ...base, situacao: 'recusado', reduzido: false, abaixoMargem: false, motivo: 'Produto sem preço na tabela do cliente.' };
  }
  if (preco >= referencia - TOLERANCIA) return { ...base, situacao: 'ok', reduzido: false, abaixoMargem: false };

  if (perm === 'MPV') {
    const abaixo = precoMargem == null || preco < precoMargem - TOLERANCIA;
    return { ...base, situacao: 'ok', reduzido: true, abaixoMargem: abaixo, motivo: abaixo ? (precoMargem == null ? 'MPV: produto sem custo' : 'MPV: abaixo da margem mínima') : undefined };
  }
  if (precoMargem == null) {
    return { ...base, situacao: 'recusado', reduzido: true, abaixoMargem: false, motivo: 'Produto sem custo cadastrado: só é possível aumentar o preço.' };
  }
  if (perm !== 'BPV' && regra.editar_preco !== 'S') {
    return { ...base, situacao: 'recusado', reduzido: true, abaixoMargem: false, motivo: `A tabela ${regra.descricao || regra.tipo} não permite reduzir o preço.` };
  }
  if (preco < precoMinimo - TOLERANCIA) {
    return { ...base, situacao: 'recusado', reduzido: true, abaixoMargem: true, motivo: `Abaixo da margem mínima (mínimo ${precoMinimo.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}).` };
  }
  return { ...base, situacao: perm === 'BPV' ? 'ok' : 'liberacao', reduzido: true, abaixoMargem: false };
}

/** Preço com a promoção aplicada (mesma conta do togglePromo da Nova Venda V2). */
export function precoComPromocao(precoTabela: number, tipoDesconto: string | null | undefined, valor: number | null | undefined): number {
  const v = Number(valor) || 0;
  const t = String(tipoDesconto || '').toUpperCase();
  return round2(t.includes('PERC') ? precoTabela * (1 - v / 100) : Math.max(precoTabela - v, 0));
}
