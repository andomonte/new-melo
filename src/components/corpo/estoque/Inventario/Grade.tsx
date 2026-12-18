/**
 * Estoque › Inventário › Contar, dentro de um inventário: várias linhas, quantidade na própria linha.
 *   - Enter ou sair da linha (Tab, setas, clique) confere: a linha mostra o esperado (só depois
 *     de digitar, a contagem é cega) e pede a confirmação. As que bateram podem ser confirmadas juntas.
 *   - Busca: lê o código de barras (cada leitura soma 1 no produto) ou filtra por referência, descrição, marca
 *     ou localização.
 *   - O que foi digitado e não gravado fica guardado na aba do navegador.
 *   - Corrigir: na linha recém-gravada ou em "Já contados". Conta de novo sobre o estoque de agora.
 *     Desfazer: devolve o ajuste e o produto volta à lista a contar.
 * API: /api/estoque/inventario-contagem/ (fila, localizar, linha, corrigir, desfazer). Regras: src/lib/estoque/inventario.ts.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Loader2, MoreHorizontal, ScanLine, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCampoQuantidade, useLeitorCodigo } from '@/hooks/useLeitorCodigo';
import { azul, bipe, caixa, codigoDoProduto, num, pecas, type Chamar, type Conferencia, type Lugar } from './comum';

interface Item {
  id: string; codprod: string; arm_id: number; locacao: string | null; ref: string; descr: string; marca: string | null; codbar: string; locais: string[];
  /** só em "Já contados" */
  contada?: number; ajuste?: number; usuario?: string;
}
interface Grupo { nome: string; faltam: number }
interface Fila { setores: Grupo[]; ruas: Grupo[]; faltam: number; itens: Item[] }
interface Localizado {
  barras: boolean; itens: Item[];
  outros: { codprod: string; ref: string; situacao: string | null; nome: string | null; contada: number | null }[];
}
interface Retorno extends Conferencia { feito: boolean; ajuste?: number; faltaReserva?: number; inventarioConcluido?: boolean }
interface Estado {
  item: Item; qtd: string; leitor?: boolean;
  /** gravando; conferir: espera confirmar; recontar: já contado há pouco; erro; feito */
  st?: 'gravando' | 'conferir' | 'recontar' | 'erro' | 'feito';
  msg?: string; ajuste?: number; conf?: Conferencia; recontar?: boolean;
  /** correção de um item já contado; antes: como a linha estava, para o Cancelar */
  corrigir?: boolean; antes?: Estado;
}
type Estados = Record<string, Estado>;

const LOTE = 100;
const COLUNAS = 'lg:grid-cols-[8.5rem_11rem_minmax(0,1fr)_9rem_7rem_minmax(15rem,20rem)_2.5rem]';
const textoAjuste = (v?: number) => (v ? `Ajuste de ${v > 0 ? '+' : ''}${num(v)}` : 'Bateu');
const selecao = 'h-11 w-full rounded-md border bg-white px-2 text-sm dark:border-zinc-700 dark:bg-zinc-900';

const Linha: React.FC<{
  item: Item; e?: Estado; marcada: boolean;
  mudar: (i: Item, v: string) => void; aoLer: (t: string) => void; gravar: (i: Item, o?: { confirmar?: boolean; recontar?: boolean }) => void;
  mover: (id: string, d: 1 | -1) => void; detalhar: (i: Item) => void; corrigir: (i: Item) => void; desistir: (i: Item) => void;
  desfazer: (i: Item, e: Estado) => void;
}> = ({ item, e: estado, marcada, mudar, aoLer, gravar, mover, detalhar, corrigir, desistir, desfazer }) => {
  const e: Estado | undefined = estado ?? (item.contada === undefined ? undefined
    : { item, qtd: String(item.contada), st: 'feito', ajuste: item.ajuste, msg: `${textoAjuste(item.ajuste)} · ${item.usuario}` });
  const qtd = e?.qtd ?? '';
  const parada = e?.st === 'feito' || e?.st === 'gravando';
  const campo = useCampoQuantidade({
    valor: qtd, mudar: (v) => { if (!parada) mudar(item, v); }, aoLer,
    // já conferida, só o botão confirma: Enter repetido não grava sem querer
    aoEnter: () => { if (qtd && !parada && e?.st !== 'conferir' && e?.st !== 'recontar') gravar(item); mover(item.id, 1); },
  });
  const c = e?.conf;
  const dif = c ? c.contada - c.esperado : 0;
  const bateu = e?.st === 'conferir' && dif === 0;
  return (
    <div data-linha={item.id} className={`grid grid-cols-[minmax(0,1fr)_6rem_2.5rem] items-center gap-x-3 gap-y-1 border-b px-3 py-1.5 text-sm dark:border-zinc-700 ${COLUNAS} ${
      e?.st === 'feito' ? 'bg-green-50 dark:bg-green-900/20' : bateu ? 'bg-blue-50 dark:bg-blue-900/20' : e?.st === 'conferir' || e?.st === 'recontar' ? 'bg-amber-50 dark:bg-amber-900/20'
        : e?.st === 'erro' ? 'bg-red-50 dark:bg-red-900/20' : marcada ? 'bg-blue-50 dark:bg-blue-900/20' : ''}`}>
      <div className="min-w-0 lg:contents">
        <div className="font-bold text-blue-700 dark:text-blue-300">
          {item.locacao || 'Sem local'}
          {item.locais.length > 1 && <div className="text-xs font-normal text-gray-700 dark:text-gray-300">some com {item.locais.filter((l) => l.toUpperCase() !== item.locacao).join(', ')}</div>}
        </div>
        <div className="min-w-0 break-words"><b>{item.ref || item.codprod}</b><span className="ml-2 text-xs text-gray-500 lg:ml-0 lg:block">{item.codprod}</span></div>
        <div className="min-w-0 lg:truncate" title={item.descr}>{item.descr}</div>
        <div className="truncate text-gray-600 dark:text-gray-300">{item.marca}</div>
      </div>
      <input {...campo} data-qtd={item.id} readOnly={parada} autoComplete="off" placeholder={e?.corrigir ? e.antes?.qtd : undefined} aria-label={`Quantidade de ${item.ref || item.codprod}`}
        onBlur={(ev) => {
          // trocar de janela não é sair da linha; "…" abre o produto, sem gravar antes
          if (document.activeElement === ev.currentTarget) return;
          if ((ev.relatedTarget as HTMLElement | null)?.closest('[data-linha]')?.getAttribute('data-linha') === item.id) return;
          if (qtd && !e?.st) gravar(item);
        }}
        onKeyDown={(ev) => {
          if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); mover(item.id, ev.key === 'ArrowDown' ? 1 : -1); return; }
          campo.onKeyDown(ev);
          // Tab com quantidade nova vale como Enter; com diferença na tela, segue para o "Confirmar"
          if (ev.key === 'Tab' && !ev.shiftKey && !ev.defaultPrevented && qtd && !e?.st) { ev.preventDefault(); gravar(item); mover(item.id, 1); }
        }}
        className="h-10 w-full rounded-md border-2 bg-white text-center text-lg font-bold tabular-nums outline-none read-only:border-transparent read-only:bg-transparent focus:border-blue-600 dark:border-zinc-600 dark:bg-zinc-950" />
      <div className="order-last col-span-3 min-w-0 text-sm lg:order-none lg:col-span-1" aria-live="polite">
        {e?.st === 'gravando' && <span className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />Gravando…</span>}
        {e?.st === 'feito' && <span className="flex flex-wrap items-center gap-1.5 font-semibold text-green-800 dark:text-green-200"><Check className="h-4 w-4 flex-none" /><span className="min-w-[6rem] flex-1">{e.msg}</span>
          <Button size="sm" variant="outline" className="h-8 flex-none" onClick={() => corrigir(item)}>Corrigir</Button>
          <Button size="sm" variant="outline" className="h-8 flex-none" onClick={() => desfazer(item, e)}>Desfazer</Button></span>}
        {e?.corrigir && (!e.st || e.st === 'erro') && (
          <div className="flex flex-wrap items-center gap-2">
            {!e.st && <span>Digite o total que há agora na prateleira.</span>}
            <Button size="sm" variant="outline" className="h-8" onClick={() => desistir(item)}>Cancelar</Button>
          </div>
        )}
        {e?.st === 'erro' && <span className="font-semibold text-red-700 dark:text-red-200">{e.msg}</span>}
        {e?.st === 'recontar' && (
          <div>{e.msg}<Button size="sm" variant="outline" className="mt-1" onClick={() => gravar(item, { recontar: true })}>Contar de novo</Button></div>
        )}
        {e?.st === 'conferir' && c && (
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span><b className={bateu ? 'text-green-800 dark:text-green-200' : 'text-amber-800 dark:text-amber-200'}>{bateu ? 'Bateu' : `${dif < 0 ? 'Falta' : 'Sobra'} ${num(Math.abs(dif))}`}</b> (sistema: {num(c.esperado)})</span>
              <Button size="sm" className={`h-8 ${azul}`} onClick={() => gravar(item, { confirmar: true })}>Confirmar</Button>
              {e.corrigir && <Button size="sm" variant="outline" className="h-8" onClick={() => desistir(item)}>Cancelar</Button>}
            </div>
            {!bateu && (c.reservaVenda > 0 || c.entrada > 0 || c.antigas.length > 0) && (
              <div className="mt-1 text-xs text-gray-700 dark:text-gray-300">
                {c.reservaVenda > 0 && <div>{pecas(c.reservaVenda)} de pedidos não separados: conte junto.</div>}
                {c.entrada > 0 && <div>{pecas(c.entrada)} de entrada não guardada: não conte.</div>}
                {c.antigas.length > 0 && <div>Vendas antigas já baixadas ({c.antigas.map((a) => `${a.pedido}: ${num(a.qtd)}`).join(', ')}): não conte.</div>}
              </div>
            )}
          </div>
        )}
      </div>
      <Button type="button" variant="ghost" size="sm" className="h-10 w-10 p-0" disabled={parada || e?.corrigir} title="Contar por localização, código de barras, corrigir local"
        aria-label={`Detalhes de ${item.ref || item.codprod}`} onClick={() => detalhar(item)}><MoreHorizontal className="h-5 w-5" /></Button>
    </div>
  );
};

const Grade: React.FC<{
  titulo: string; contados: number; total: number; lugar: Lugar; mudarLugar: (l: Lugar) => void; chamar: Chamar; ativo: boolean;
  aoDetalhar: (codprod: string, arm: number) => void; aoAvulso: (codprod: string, ref: string) => void; aoVoltar: () => void; aoConcluir: () => void;
  desfazer: (c: { id: string; nome: string; contada: number; ajuste: number }, depois: () => void) => void;
}> = ({ titulo, contados, total, lugar, mudarLugar, chamar, ativo, aoDetalhar, aoAvulso, aoVoltar, aoConcluir, desfazer }) => {
  const guarda = `inventario_grade_${lugar.id}`;
  const [fila, setFila] = useState<Fila | null>(null);
  const [limite, setLimite] = useState(LOTE);
  const [carregando, setCarregando] = useState(false);
  const [estados, setEstados] = useState<Estados>(() => {
    try { return JSON.parse(sessionStorage.getItem(guarda) || '{}'); } catch { return {}; }
  });
  const [termo, setTermo] = useState('');
  const [marcada, setMarcada] = useState('');
  const [aviso, setAviso] = useState<{ texto: string; avulso?: { codprod: string; ref: string }; corrigir?: string } | null>(null);
  const corpo = useRef<HTMLDivElement>(null);
  const atual = useRef(estados);
  atual.current = estados;

  useEffect(() => {
    const abertas = Object.entries(estados).filter(([, e]) => e.st !== 'feito')
      .filter(([, e]) => !e.corrigir)
      .map(([id, { item, qtd, leitor }]) => [id, { item, qtd, leitor }]);
    try { sessionStorage.setItem(guarda, JSON.stringify(Object.fromEntries(abertas))); } catch { /* sem espaço */ }
  }, [estados, guarda]);

  const pedido = useRef(0);
  const carregar = useCallback(async () => {
    const meu = ++pedido.current;
    setCarregando(true);
    const d: Fila | null = await chamar('fila', { inventarioId: lugar.id, setor: lugar.setor, rua: lugar.rua, texto: lugar.texto, contados: lugar.contados, limite });
    if (meu !== pedido.current) return;
    setCarregando(false);
    if (!d) return;
    setFila(d);
    // o que já foi gravado sai da tela
    setEstados((a) => Object.fromEntries(Object.entries(a).filter(([, e]) => e.st !== 'feito')));
  }, [chamar, lugar.id, lugar.setor, lugar.rua, lugar.texto, lugar.contados, limite]);
  useEffect(() => { carregar(); }, [carregar]);

  /** Primeiro o que foi digitado ou lido e não está na lista atual, para não se perder de vista. */
  const linhas = useMemo(() => {
    const itens = fila?.itens ?? [];
    const naLista = new Set(itens.map((i) => i.id));
    return [...Object.values(estados).filter((e) => !lugar.contados || e.corrigir).map((e) => e.item).filter((i) => !naLista.has(i.id)), ...itens];
  }, [fila, estados, lugar.contados]);

  const trocar = (id: string, novo: Partial<Estado>) => setEstados((a) => (a[id] ? { ...a, [id]: { ...a[id], ...novo } } : a));
  const mudar = (item: Item, v: string) => setEstados((a) => {
    if (a[item.id]?.corrigir) return { ...a, [item.id]: { item, qtd: v, leitor: a[item.id].leitor, corrigir: true, antes: a[item.id].antes } };
    if (v === '') { const { [item.id]: _fora, ...resto } = a; return resto; }
    return { ...a, [item.id]: { item, qtd: v, leitor: a[item.id]?.leitor } };
  });

  const corrigir = (item: Item) => {
    const e = atual.current[item.id];
    const antes: Estado = e ?? { item, qtd: String(item.contada ?? ''), st: 'feito', ajuste: item.ajuste, msg: `${textoAjuste(item.ajuste)} · ${item.usuario}` };
    setEstados((a) => ({ ...a, [item.id]: { item, qtd: '', corrigir: true, antes } }));
    mostrar(item.id, true);
  };
  const desistir = (item: Item) => setEstados((a) => {
    const { [item.id]: e, ...resto } = a;
    return e?.antes && item.contada === undefined ? { ...resto, [item.id]: e.antes } : resto;
  });

  const desfazerLinha = (item: Item, e: Estado) => desfazer({ id: item.id, nome: item.ref || item.codprod, contada: Number(e.qtd), ajuste: e.ajuste ?? 0 }, () => {
    setGravadas((x) => x - 1);
    if (lugar.contados) {
      setEstados((a) => { const { [item.id]: _fora, ...resto } = a; return resto; });
      carregar();
      return;
    }
    // volta a contar, na mesma linha
    setEstados((a) => ({ ...a, [item.id]: { item, qtd: '' } }));
    mostrar(item.id, true);
  });

  const campoDe = (id: string) => corpo.current?.querySelector<HTMLInputElement>(`input[data-qtd="${id}"]`);
  const mover = (id: string, d: 1 | -1) => {
    const campos = [...(corpo.current?.querySelectorAll<HTMLInputElement>('input[data-qtd]') ?? [])];
    let i = campos.findIndex((c) => c.dataset.qtd === id) + d;
    while (campos[i]?.readOnly) i += d;
    campos[i]?.focus();
  };
  const mostrar = (id: string, focar: boolean) => {
    setMarcada(id);
    setTimeout(() => {
      corpo.current?.querySelector(`[data-linha="${id}"]`)?.scrollIntoView({ block: 'nearest' });
      if (focar) campoDe(id)?.focus();
    }, 60);
  };

  /* ---------- gravar: uma linha por vez, na ordem em que foram digitadas ---------- */
  const envio = useRef<Promise<void>>(Promise.resolve());
  /** já na fila: Enter grava e, ao descer, a saída da linha chamaria de novo */
  const enviando = useRef(new Set<string>());
  /** gravadas aqui desde a última atualização de `contados` (a cada 15 s) */
  const [gravadas, setGravadas] = useState(0);
  useEffect(() => setGravadas(0), [contados]);
  const gravar = (item: Item, o: { confirmar?: boolean; recontar?: boolean } = {}) => {
    const e = atual.current[item.id];
    if (!e?.qtd || enviando.current.has(item.id) || e.st === 'feito') return;
    enviando.current.add(item.id);
    const recontar = o.recontar || e.recontar;
    trocar(item.id, { st: 'gravando', recontar });
    envio.current = envio.current.then(async () => {
      const falha = (msg: string) => { bipe(false); trocar(item.id, { st: 'erro', msg }); };
      const r: Retorno | null = await chamar(e.corrigir ? 'corrigir' : 'linha', {
        itemId: item.id, qtd: e.qtd, metodo: e.leitor ? 'LEITOR' : 'MANUAL', recontar, esperadoVisto: o.confirmar ? e.conf?.esperado : undefined,
      }, { JA_CONTADO: (msg) => { bipe(false); trocar(item.id, { st: 'recontar', msg }); }, '*': falha });
      enviando.current.delete(item.id);
      if (!r) return;
      if (!r.feito) { bipe(r.contada === r.esperado); trocar(item.id, { st: 'conferir', conf: r }); return; }
      trocar(item.id, {
        st: 'feito',
        // o ajuste da linha é a soma dos que ela já fez
        ajuste: (r.ajuste ?? 0) + (e.corrigir ? e.antes?.ajuste ?? 0 : 0),
        msg: (e.corrigir ? 'Corrigido. ' : '') + textoAjuste(r.ajuste)
          + (r.faltaReserva ? `. Atenção: faltam ${pecas(r.faltaReserva)} para pedidos já salvos` : ''),
      });
      if (e.corrigir) return;
      setGravadas((n) => n + 1);
      // se a pessoa já saiu da grade, o rascunho desta linha também sai
      try {
        const { [item.id]: _gravada, ...resto } = JSON.parse(sessionStorage.getItem(guarda) || '{}');
        sessionStorage.setItem(guarda, JSON.stringify(resto));
      } catch { /* sem rascunho */ }
      if (r.inventarioConcluido) { sessionStorage.removeItem(guarda); aoConcluir(); }
    });
  };
  const preenchidas = linhas.filter((i) => { const e = estados[i.id]; return e?.qtd && (!e.st || e.st === 'erro'); });
  const bateram = linhas.filter((i) => { const e = estados[i.id]; return e?.st === 'conferir' && e.conf?.contada === e.conf?.esperado; });
  const diferencas = linhas.filter((i) => ['conferir', 'recontar'].includes(estados[i.id]?.st ?? '') && !bateram.includes(i));

  // terminou tudo o que estava na tela: traz os próximos
  const prontas = !lugar.contados && linhas.length > 0 && linhas.every((i) => estados[i.id]?.st === 'feito');
  useEffect(() => {
    if (!prontas) return;
    const t = setTimeout(async () => { await carregar(); corpo.current?.querySelector<HTMLInputElement>('input[data-qtd]')?.focus(); }, 4000);
    return () => clearTimeout(t);
  }, [prontas, carregar]);

  /* ---------- buscar ou ler ---------- */
  const somar = (item: Item) => {
    const e = atual.current[item.id];
    if (e?.st === 'feito' || e?.st === 'gravando') { bipe(false); setAviso({ texto: `${item.ref} já foi gravado. Se a quantidade mudou, use Corrigir na linha.` }); mostrar(item.id, false); return; }
    setEstados((a) => ({
      ...a,
      [item.id]: { item, leitor: true, qtd: String((Number(a[item.id]?.qtd) || 0) + 1), corrigir: a[item.id]?.corrigir, antes: a[item.id]?.antes },
    }));
    bipe(true);
    mostrar(item.id, false);
  };
  async function ler(texto: string) {
    const t = texto.trim().toUpperCase();
    setTermo('');
    setAviso(null);
    if (!t) return;
    const aqui = linhas.filter((i) => codigoDoProduto(t, { ...i, codprod: '', ref: '' }));
    if (aqui.length === 1) {
      if (lugar.contados && !atual.current[aqui[0].id]) mostrar(aqui[0].id, false);
      else somar(aqui[0]);
      return;
    }
    if (t.length < 2) { setAviso({ texto: 'Digite ao menos 2 letras.' }); return; }
    const d: Localizado | null = await chamar('localizar', { inventarioId: lugar.id, termo: t });
    if (!d) return;
    if (d.itens.length === 1 && !lugar.contados) {
      const [item] = d.itens;
      if (d.barras) { somar(item); return; }
      // achou pela referência ou código: a linha aparece e o cursor já fica na quantidade
      setEstados((a) => (a[item.id] ? a : { ...a, [item.id]: { item, qtd: '' } }));
      mostrar(item.id, true);
      return;
    }
    const [o] = d.outros;
    if (!d.itens.length && o && !(lugar.contados && o.situacao === 'CONTADO')) {
      bipe(false);
      const nome = o.ref || o.codprod;
      if (o.situacao === 'CONTADO') setAviso({ texto: `${nome} já foi contado por ${o.nome}: ${pecas(o.contada ?? 0)}.`, corrigir: nome });
      else if (o.situacao === 'CONTANDO') setAviso({ texto: `${nome} está sendo contado por ${o.nome}.` });
      else setAviso({ texto: `${nome} não está neste inventário (pode estar com estoque zero no sistema).`, avulso: { codprod: o.codprod, ref: nome } });
      return;
    }
    const achou: Fila | null = await chamar('fila', { inventarioId: lugar.id, setor: lugar.setor, rua: lugar.rua, texto: t, contados: lugar.contados, limite: 1 });
    if (!achou) return;
    if (!achou.faltam) {
      bipe(false);
      setAviso({ texto: `Nada encontrado para "${t}"${lugar.setor !== null ? ' neste setor' : ''}. Se for um código de barras novo, busque pela referência e grave o código em "…", no fim da linha.` });
      return;
    }
    setLimite(LOTE);
    mudarLugar({ ...lugar, texto: t });
  }
  const campoBusca = useLeitorCodigo({ valor: termo, mudar: setTermo, aoLer: ler, ativo });

  const feitos = contados + gravadas;
  return (
    <section className={`${caixa} flex min-h-0 flex-1 flex-col`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b p-3 dark:border-zinc-700">
        <div className="w-full min-w-0 sm:w-auto">
          <h2 className="truncate text-base font-bold">{titulo}</h2>
          <p className="text-xs text-gray-600 dark:text-gray-300">{num(feitos)} de {num(total)} contados</p>
        </div>
        <span className="relative w-full min-w-0 sm:w-auto sm:min-w-[260px] sm:max-w-md sm:flex-1">
          <ScanLine className="pointer-events-none absolute left-3 top-3 h-5 w-5 text-gray-500" />
          <Input {...campoBusca} aria-label="Ler código de barras ou buscar por referência, descrição, marca ou localização" placeholder="Leia o código, ou referência, marca…"
            className="h-11 pl-10 text-base" autoComplete="off" maxLength={40} />
        </span>
        <Button className={`h-11 ${azul}`} onClick={() => ler(termo)}>Buscar</Button>
        {lugar.texto && (
          <button type="button" aria-label={`Tirar o filtro ${lugar.texto}`} onClick={() => mudarLugar({ ...lugar, texto: '' })}
            className="flex h-9 items-center gap-1.5 rounded-full bg-blue-100 px-3 text-sm font-semibold text-blue-900 dark:bg-blue-900/40 dark:text-blue-100">{lugar.texto}<X className="h-4 w-4" /></button>
        )}
        <select aria-label="Setor" className={`${selecao} sm:w-52`} value={lugar.setor ?? '*'}
          onChange={(e) => { setLimite(LOTE); mudarLugar({ ...lugar, setor: e.target.value === '*' ? null : e.target.value, rua: null }); }}>
          <option value="*">{lugar.texto ? `Setores com ${lugar.texto}` : 'Todos os setores'}</option>
          {lugar.setor !== null && !fila?.setores.some((s) => s.nome === lugar.setor) && <option value={lugar.setor}>{lugar.setor || 'Sem localização'} (0)</option>}
          {fila?.setores.map((s) => <option key={s.nome} value={s.nome}>{s.nome || 'Sem localização'} ({num(s.faltam)})</option>)}
        </select>
        {lugar.setor !== null && fila && (fila.ruas.length > 1 || lugar.rua !== null) && (
          <select aria-label="Rua" className={`${selecao} sm:w-40`} value={lugar.rua ?? '*'}
            onChange={(e) => { setLimite(LOTE); mudarLugar({ ...lugar, rua: e.target.value === '*' ? null : e.target.value }); }}>
            <option value="*">Todas as ruas</option>
            {lugar.rua !== null && !fila.ruas.some((r) => r.nome === lugar.rua) && <option value={lugar.rua}>{lugar.rua ? `Rua ${lugar.rua}` : 'Sem rua'} (0)</option>}
            {fila.ruas.map((r) => <option key={r.nome} value={r.nome}>{r.nome ? `Rua ${r.nome}` : 'Sem rua'} ({num(r.faltam)})</option>)}
          </select>
        )}
        <div role="group" aria-label="O que mostrar" className="flex h-11 overflow-hidden rounded-md border dark:border-zinc-700 sm:ml-auto">
          {([[false, 'A contar'], [true, 'Já contados']] as const).map(([v, nome]) => (
            <button key={nome} type="button" aria-pressed={!!lugar.contados === v} className={`px-3 text-sm font-semibold ${!!lugar.contados === v ? azul : ''}`}
              onClick={() => { setAviso(null); setLimite(LOTE); mudarLugar({ ...lugar, contados: v, texto: '', setor: null, rua: null }); }}>{nome}</button>
          ))}
        </div>
        <Button variant="outline" className="h-11" onClick={aoVoltar}>Voltar</Button>
      </div>

      {aviso && (
        <div role="alert" className="flex items-center gap-3 border-b border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-900/30 dark:text-amber-100">
          <AlertTriangle className="h-4 w-4 flex-none" /><span className="min-w-0 flex-1">{aviso.texto}</span>
          {aviso.avulso && <Button size="sm" variant="outline" onClick={() => aoAvulso(aviso.avulso!.codprod, aviso.avulso!.ref)}>Contar avulso</Button>}
          {aviso.corrigir && <Button size="sm" variant="outline" onClick={() => { const texto = aviso.corrigir!; setAviso(null); mudarLugar({ ...lugar, contados: true, texto, setor: null, rua: null }); }}>Ver e corrigir</Button>}
          <button type="button" aria-label="Fechar aviso" className="p-1" onClick={() => setAviso(null)}><X className="h-4 w-4" /></button>
        </div>
      )}

      <div ref={corpo} className={`min-h-[320px] flex-1 overflow-auto ${carregando ? 'opacity-60' : ''}`}>
        <div className={`sticky top-0 z-10 hidden items-center gap-x-3 bg-blue-600 px-3 py-2 text-xs font-bold text-white lg:grid ${COLUNAS}`}>
          <span>Localização</span><span>Referência</span><span>Descrição</span><span>Marca</span><span className="text-center">Quantidade</span><span>Resultado</span><span />
        </div>
        {linhas.map((i) => (
          <Linha key={i.id} item={i} e={estados[i.id]} marcada={marcada === i.id} mudar={mudar} aoLer={ler} gravar={gravar} mover={mover}
            detalhar={(x) => aoDetalhar(x.codprod, x.arm_id)} corrigir={corrigir} desistir={desistir} desfazer={desfazerLinha} />
        ))}
        {!fila && <p className="p-6 text-center text-sm">Carregando…</p>}
        {fila && !linhas.length && <p className="p-6 text-center text-sm font-semibold">{lugar.contados ? 'Nada contado ainda.' : 'Nada a contar aqui.'}</p>}
        {fila && fila.itens.length < fila.faltam && (
          <div className="flex flex-wrap items-center justify-center gap-3 p-3 text-sm">
            Mostrando {num(fila.itens.length)} de {num(fila.faltam)} {lugar.contados ? 'já contados' : 'que faltam'}.
            {limite < 500 ? <Button size="sm" variant="outline" disabled={carregando} onClick={() => setLimite(limite + LOTE)}>Mostrar mais</Button> : 'Escolha um setor ou use a busca.'}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t p-3 text-sm dark:border-zinc-700">
        <span className="min-w-0 flex-1">
          {diferencas.length > 0 && (
            <button type="button" className="mr-4 font-semibold text-amber-800 underline dark:text-amber-200" onClick={() => mostrar(diferencas[0].id, false)}>{num(diferencas.length)} com diferença</button>
          )}
          <span className="text-gray-600 dark:text-gray-300">Digite e aperte Enter ou vá para outra linha: o sistema confere na hora. Se não houver peça, digite 0.</span>
        </span>
        {bateram.length > 0 && (
          <Button className="h-11 w-full bg-green-700 text-white hover:bg-green-800 sm:w-auto" onClick={() => bateram.forEach((i) => gravar(i, { confirmar: true }))}>
            Confirmar os que bateram ({num(bateram.length)})
          </Button>
        )}
        {/* lidas pelo leitor (somam sem passar pelo campo), restauradas ou com erro */}
        {preenchidas.length > 0 && (
          <Button className={`h-11 w-full sm:w-auto ${azul}`} onClick={() => preenchidas.forEach((i) => gravar(i))}>
            Conferir preenchidas ({num(preenchidas.length)})
          </Button>
        )}
      </div>
    </section>
  );
};

export default Grade;
