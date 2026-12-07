/**
 * Níveis de acesso por tela (decisão de 07/12/2026, protótipo v3):
 *   Sem acesso · Consulta (ver, exportar, imprimir) · Uso (+ incluir, editar e o dia a dia)
 *   · Completo (tudo, inclusive excluir e as sensíveis) · Personalizado (ação por ação).
 * O nível vem de acs_acao.nivel (migration 131). Ação planejada (existe_na_tela = false) não entra
 * em nível nenhum: só no Personalizado.
 */
import type { AcaoCatalogo } from './MatrizAcoes';

export type Nivel = 0 | 1 | 2 | 3 | 'P';

export const NIVEIS: { v: Nivel; txt: string; dica: string }[] = [
  { v: 0, txt: 'Sem acesso', dica: 'A tela não aparece no menu.' },
  { v: 1, txt: 'Consulta', dica: 'Ver, exportar e imprimir.' },
  { v: 2, txt: 'Uso', dica: 'Consulta + incluir, editar e as ações do dia a dia. Sem excluir e sem ações sensíveis.' },
  { v: 3, txt: 'Completo', dica: 'Tudo da tela, inclusive excluir e as ações sensíveis.' },
  { v: 'P', txt: 'Personalizado', dica: 'Escolhe ação por ação.' },
];
export const nomeNivel = (v: Nivel) => NIVEIS.find((n) => n.v === v)?.txt ?? '';

export type TelaAcessos = { path: string; nome: string; modulo: string; acoes: AcaoCatalogo[]; ver?: AcaoCatalogo };
export type ModuloAcessos = { modulo: string; telas: TelaAcessos[] };

export function agruparTelas(catalogo: AcaoCatalogo[]): ModuloAcessos[] {
  const mods = new Map<string, Map<string, TelaAcessos>>();
  for (const a of catalogo) {
    if (!mods.has(a.modulo)) mods.set(a.modulo, new Map());
    const telas = mods.get(a.modulo)!;
    if (!telas.has(a.tela_path)) telas.set(a.tela_path, { path: a.tela_path, nome: a.tela_nome, modulo: a.modulo, acoes: [] });
    const t = telas.get(a.tela_path)!;
    t.acoes.push(a);
    if (a.tipo === 'PADRAO' && a.chave === 'ver') t.ver = a;
  }
  return [...mods.entries()]
    .map(([modulo, telas]) => ({ modulo, telas: [...telas.values()].sort((x, y) => x.nome.localeCompare(y.nome)) }))
    .sort((x, y) => x.modulo.localeCompare(y.modulo));
}

/** Ids que o nível dá na tela. */
export function doNivel(t: TelaAcessos, n: Nivel): number[] {
  if (n === 0 || n === 'P') return [];
  return t.acoes.filter((a) => a.existe_na_tela && (a.nivel ?? 2) <= n).map((a) => a.id);
}

const mesmo = (a: number[], b: number[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Nível que um conjunto forma na tela (0, 1, 2, 3 ou 'P'). */
export function nivelDe(t: TelaAcessos, conj: Set<number>): Nivel {
  const ks = t.acoes.filter((a) => conj.has(a.id)).map((a) => a.id);
  if (!ks.length) return 0;
  for (const n of [1, 2, 3] as const) if (mesmo(ks, doNivel(t, n))) return n;
  return 'P';
}

/** Níveis que fazem sentido na tela (some o que daria o mesmo conjunto: relatório só tem Consulta). */
export function niveisDaTela(t: TelaAcessos) {
  const vistos: string[] = [];
  return NIVEIS.filter((n) => {
    if (n.v === 0 || n.v === 'P') return true;
    const k = doNivel(t, n.v).join(',');
    if (!k || vistos.includes(k)) return false;
    vistos.push(k);
    return true;
  });
}

/** Troca na tela: o conjunto passa a ter exatamente `ids` daquela tela. */
export function trocarTela(conj: Set<number>, t: TelaAcessos, ids: number[]) {
  const n = new Set(conj);
  t.acoes.forEach((a) => n.delete(a.id));
  ids.forEach((id) => n.add(id));
  return n;
}

/** Liga/desliga uma ação: ligar qualquer uma liga o Ver; desligar o Ver tira a tela. */
export function alternarAcao(conj: Set<number>, t: TelaAcessos, a: AcaoCatalogo) {
  const n = new Set(conj);
  if (n.has(a.id)) {
    n.delete(a.id);
    if (a.id === t.ver?.id) t.acoes.forEach((x) => n.delete(x.id));
  } else {
    n.add(a.id);
    if (t.ver) n.add(t.ver.id);
  }
  return n;
}

export const plural = (n: number, s: string, p: string) => `${n} ${n === 1 ? s : p}`;

/** Uma linha por tela que muda: "Tela: Consulta → Uso (libera Incluir, Editar; retira Excluir)". */
export function linhasMudanca(grupos: ModuloAcessos[], antes: Set<number>, depois: Set<number>) {
  const linhas: string[] = [];
  for (const g of grupos) {
    for (const t of g.telas) {
      const lib = t.acoes.filter((a) => depois.has(a.id) && !antes.has(a.id)).map((a) => a.nome);
      const ret = t.acoes.filter((a) => antes.has(a.id) && !depois.has(a.id)).map((a) => a.nome);
      if (!lib.length && !ret.length) continue;
      const det = [lib.length ? `libera ${lib.join(', ')}` : '', ret.length ? `retira ${ret.join(', ')}` : ''].filter(Boolean).join('; ');
      linhas.push(`${t.nome}: ${nomeNivel(nivelDe(t, antes))} → ${nomeNivel(nivelDe(t, depois))} (${det})`);
    }
  }
  return linhas;
}
