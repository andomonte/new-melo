/**
 * Estoque › Inventário › Contar: a contagem, uma tarefa por vez.
 * Inventário aberto: grade com a quantidade na linha (Grade.tsx). Produto avulso ou "…" na grade:
 *   1. Escolher: um produto, por leitura ou busca.
 *   2. Contar: leitor e digitação ao mesmo tempo. Com mais de uma localização, uma quantidade para cada.
 *   3. Conferir: só aqui aparece o esperado pelo sistema. Finalizar ajusta o estoque.
 * API: /api/estoque/inventario-contagem/<ação>. Regras: src/lib/estoque/inventario.ts.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, ChevronRight, Lock, MapPin, Minus, Plus, ScanLine, SlidersHorizontal, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useConfirmarSalvar } from '@/hooks/useConfirmarSalvar';
import { useCampoQuantidade, useLeitorCodigo } from '@/hooks/useLeitorCodigo';
import { mostrarAlerta } from '@/components/common/AlertaCentralGlobal';
import Grade from './Grade';
import { azul, bipe, caixa, codigoDoProduto, inventarioInteiro, num, pecas, type Chamar, type Conferencia, type Lugar } from './comum';

interface Contagem {
  id: string; inventario_id: string | null; inventario: string | null; codprod: string; arm_id: number; armazem: string; bloqueado: boolean;
  parcial: number | null; ref: string; descr: string; marca: string | null; codbar: string; locais: { id: number; nome: string }[];
}
interface Achado {
  codprod: string; ref: string; descr: string; marca: string | null; locais: string[]; desativado: boolean;
  aberto: { situacao: string; nome: string | null } | null;
}
interface Painel {
  inventarios: { id: string; descricao: string; arm_id: number; bloquear_venda: boolean; total: number; contados: number; contando: number }[];
  hoje: { id: string; ref: string; codprod: string; arm_id: number; descr: string; contada: number; ajuste: number; fim: number }[]; totalHoje: number;
}
const guarda = (id: string) => `inventario_contagem_${id}`;

const Passos: React.FC<{ atual: 1 | 2 | 3 }> = ({ atual }) => (
  <ol className="flex items-center gap-2 text-sm" aria-label="Etapas">
    {['Escolher', 'Contar', 'Conferir'].map((nome, i) => (
      <li key={nome} aria-current={atual === i + 1 ? 'step' : undefined}
        className={`flex items-center gap-1.5 ${atual === i + 1 ? 'font-bold text-blue-700 dark:text-blue-300' : 'text-gray-500 dark:text-gray-400'}`}>
        <span className={`grid h-6 w-6 place-items-center rounded-full text-xs font-bold ${
          atual === i + 1 ? 'bg-blue-600 text-white' : atual > i + 1 ? 'bg-green-600 text-white' : 'bg-gray-200 text-gray-700 dark:bg-zinc-700 dark:text-gray-200'}`}>
          {atual > i + 1 ? <Check className="h-3.5 w-3.5" /> : i + 1}
        </span>
        {nome}{i < 2 && <ChevronRight className="h-4 w-4 text-gray-400" />}
      </li>
    ))}
  </ol>
);

/** Quantidade de uma localização: digitar, − e +, ou leitor (soma na localização marcada). */
const LinhaQtd: React.FC<{
  nome: string; valor: string; varias: boolean; ativa: boolean;
  mudar: (v: string) => void; aoLer: (t: string) => void; aoEnter: () => void; aoAtivar: () => void;
}> = ({ nome, valor, varias, ativa, mudar, aoLer, aoEnter, aoAtivar }) => {
  const campo = useCampoQuantidade({ valor, mudar, aoLer, aoEnter });
  const passo = (d: number) => { aoAtivar(); mudar(String(Math.max(0, (Number(valor) || 0) + d))); };
  return (
    <div className={varias ? `rounded-lg border-2 p-3 ${ativa ? 'border-blue-600' : 'border-gray-200 dark:border-zinc-700'}` : ''}>
      {varias && (
        <button type="button" onClick={aoAtivar} className="mb-2 flex w-full items-center gap-2 text-left text-lg font-bold">
          <MapPin className="h-5 w-5 flex-none text-blue-600" />{nome}
          {ativa && <span className="ml-auto text-xs font-semibold text-blue-700 dark:text-blue-300">leitor soma aqui</span>}
        </button>
      )}
      <div className="flex items-stretch gap-2">
        <Button type="button" variant="outline" className="h-16 w-16 flex-none" aria-label={`Tirar uma peça de ${nome}`} onClick={() => passo(-1)}><Minus className="h-6 w-6" /></Button>
        <input {...campo} onFocus={(e) => { aoAtivar(); campo.onFocus(e); }} aria-label={`Quantidade em ${nome}`} placeholder="0" autoComplete="off"
          className="h-16 w-full min-w-0 rounded-md border-2 bg-white text-center text-4xl font-bold tabular-nums outline-none focus:border-blue-600 dark:border-zinc-600 dark:bg-zinc-950" />
        <Button type="button" variant="outline" className="h-16 w-16 flex-none" aria-label={`Somar uma peça em ${nome}`} onClick={() => passo(1)}><Plus className="h-6 w-6" /></Button>
      </div>
    </div>
  );
};

/** inicial: inventário recém-aberto, para já começar nele. aoMontar: filtro avançado (só quem pode abrir). */
const Contar: React.FC<{ inicial?: string | null; aoMontar?: () => void }> = ({ inicial, aoMontar }) => {
  const { pedirConfirmacao, ConfirmacaoSalvarModal, aberto } = useConfirmarSalvar();
  const [pronto, setPronto] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ texto: string; atencao?: boolean } | null>(null);
  const [painel, setPainel] = useState<Painel>({ inventarios: [], hoje: [], totalHoje: 0 });

  // 1. escolher
  const [armazens, setArmazens] = useState<{ id: number; nome: string }[]>([]);
  const [podeBloquear, setPodeBloquear] = useState(false);
  const [armId, setArmId] = useState(1001);
  const [bloquear, setBloquear] = useState(false);
  const [termo, setTermo] = useState('');
  const [achados, setAchados] = useState<Achado[] | null>(null);
  const [lugar, setLugar] = useState<Lugar | null>(null);

  // 2. contar
  const [contagem, setContagem] = useState<Contagem | null>(null);
  const [qtds, setQtds] = useState<Record<number, string>>({});
  const [ativa, setAtiva] = useState(0);
  const [leitura, setLeitura] = useState('');
  const [lidas, setLidas] = useState(0);
  const [estranho, setEstranho] = useState('');
  const [novoLocal, setNovoLocal] = useState('');

  // 3. conferir
  const [conf, setConf] = useState<Conferencia | null>(null);
  const [movimento, setMovimento] = useState<'' | 'ANTES' | 'DEPOIS'>('');

  // a confirmação aceita Enter, e o leitor manda Enter: aqui ela só confirma com clique ou toque
  useEffect(() => {
    if (!aberto) return;
    const barrar = (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); } };
    window.addEventListener('keydown', barrar, true);
    return () => window.removeEventListener('keydown', barrar, true);
  }, [aberto]);

  // cada produto e cada etapa começam do alto da tela
  const topo = useRef<HTMLDivElement>(null);
  const etapa = `${contagem?.id ?? ''}${conf ? 'c' : ''}`;
  useEffect(() => { topo.current?.scrollTo({ top: 0 }); }, [etapa]);

  const erro = (mensagem: string) => { bipe(false); mostrarAlerta({ titulo: 'Inventário', mensagem }); };

  /** Devolve os dados, ou null depois de mostrar o erro. tratar: códigos de erro que a tela resolve. */
  const chamar: Chamar = useCallback(async (acao, dados = {}, tratar) => {
    try {
      const r = await fetch(`/api/estoque/inventario-contagem/${acao}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dados),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok) return d.data;
      (tratar?.[d.code] ?? tratar?.['*'] ?? erro)(d.error || 'Não foi possível concluir.');
    } catch { (tratar?.['*'] ?? erro)('Falha de conexão. Confira a rede e tente de novo.'); }
    return null;
  }, []);
  const carregarPainel = useCallback(async () => {
    const d = await chamar('painel');
    if (d) setPainel(d);
  }, [chamar]);

  /* ---------- iniciar ---------- */
  const linhas = contagem && contagem.locais.length > 1 ? contagem.locais
    : [{ id: 0, nome: contagem?.locais[0]?.nome ?? 'Sem localização' }];
  const total = linhas.reduce((s, l) => s + (Number(qtds[l.id]) || 0), 0);
  const vazias = linhas.filter((l) => !qtds[l.id]);

  const abrir = useCallback((c: Contagem) => {
    const primeira = c.locais.length > 1 ? c.locais[0].id : 0;
    let guardado: Record<number, string> = {};
    try { guardado = JSON.parse(sessionStorage.getItem(guarda(c.id)) || '{}'); } catch { /* começa vazio */ }
    if (!Object.keys(guardado).length && c.parcial !== null) guardado = { [primeira]: String(c.parcial) };
    setContagem(c);
    setQtds(guardado);
    setAtiva(primeira);
    setLeitura(''); setLidas(0); setEstranho(''); setNovoLocal(''); setConf(null); setMovimento(''); setAchados(null); setTermo('');
  }, []);

  useEffect(() => {
    (async () => {
      const d = await chamar('entrar');
      if (d) {
        setArmazens(d.armazens);
        setPodeBloquear(d.podeBloquear);
        setArmId((a) => (d.armazens.some((x: { id: number }) => x.id === a) ? a : d.armazens[0]?.id ?? 1001));
        const doInventario: string | null = d.contagem?.inventario_id ?? null;
        if (doInventario) setLugar(inventarioInteiro(doInventario));
        if (doInventario && d.contagem.parcial === null && !sessionStorage.getItem(guarda(d.contagem.id))) {
          // aberta e sem nada contado: solta e segue na grade
          await chamar('cancelar', { itemId: d.contagem.id });
        } else if (d.contagem) {
          abrir(d.contagem);
          setAviso({ texto: `Você estava contando ${d.contagem.ref}. Continue de onde parou.` });
        } else if (inicial) setLugar(inventarioInteiro(inicial));
      }
      await carregarPainel();
      setPronto(true);
    })();
    // só ao entrar na aba
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (contagem) return;
    const t = setInterval(carregarPainel, 15_000);
    return () => clearInterval(t);
  }, [contagem, carregarPainel]);

  async function iniciar(codprod: string, arm: number, recontar = false) {
    setOcupado(true);
    const d = await chamar('iniciar', { codprod, armId: arm, bloquear: bloquear && podeBloquear, recontar }, {
      JA_CONTADO: (msg) => pedirConfirmacao(() => iniciar(codprod, arm, true),
        { title: 'Produto já contado', message: msg, confirmText: 'Contar de novo', type: 'warning' }),
    });
    setOcupado(false);
    if (d) abrir(d);
  }
  async function buscar(texto: string) {
    const t = texto.trim();
    if (!t || ocupado) return;
    setOcupado(true);
    setAviso(null);
    const d: { exato: boolean; produtos: Achado[] } | null = await chamar('buscar', { termo: t, armId });
    setOcupado(false);
    setTermo('');
    if (!d) return;
    const [p] = d.produtos;
    if (d.exato && d.produtos.length === 1 && !p.desativado && p.aberto?.situacao !== 'CONTANDO') { bipe(true); await iniciar(p.codprod, armId); return; }
    if (!p) { bipe(false); setAviso({ texto: `Nada encontrado para "${t}".`, atencao: true }); }
    setAchados(d.produtos);
  }

  /** Confirma e desfaz uma contagem finalizada. depois: só se desfez. */
  function desfazer(c: { id: string; nome: string; contada: number; ajuste: number }, depois: () => void) {
    pedirConfirmacao(async () => {
      setOcupado(true);
      const r = await chamar('desfazer', { itemId: c.id });
      setOcupado(false);
      if (!r) return;
      setAviso({
        texto: `Contagem de ${c.nome} desfeita.` + (r.inventario ? ` O produto voltou para a lista a contar de "${r.inventario}"${r.reaberto ? ', que foi reaberto' : ''}.` : ''),
      });
      depois();
      carregarPainel();
    }, {
      title: 'Desfazer contagem', type: 'warning', confirmText: 'Sim, desfazer', cancelText: 'Não',
      message: `${c.nome}, ${pecas(c.contada)}. ${c.ajuste ? `O ajuste de ${c.ajuste > 0 ? '+' : ''}${num(c.ajuste)} sai do estoque.` : 'O estoque não muda.'} Desfazer?`,
    });
  }

  /* ---------- contar ---------- */
  const guardado = useRef('');
  useEffect(() => {
    if (!contagem || conf) return;
    const chave = `${contagem.id}:${JSON.stringify(qtds)}`;
    if (guardado.current === chave || !Object.values(qtds).some(Boolean)) return;
    try { sessionStorage.setItem(guarda(contagem.id), JSON.stringify(qtds)); } catch { /* sem espaço */ }
    const t = setTimeout(() => {
      guardado.current = chave;
      chamar('parcial', { itemId: contagem.id, qtd: total }, { STATUS_INVALIDO: () => undefined, QTD_INVALIDA: () => undefined });
    }, 1200);
    return () => clearTimeout(t);
  }, [qtds, total, contagem, conf, chamar]);

  const mudarQtd = (id: number, v: string) => setQtds((a) => ({ ...a, [id]: v }));
  const somar = () => {
    setQtds((a) => ({ ...a, [ativa]: String((Number(a[ativa]) || 0) + 1) }));
    setLidas((n) => n + 1);
    setEstranho('');
    bipe(true);
  };
  function lerPeca(texto: string) {
    setLeitura('');
    const t = texto.trim();
    if (!t || !contagem) return;
    if (codigoDoProduto(t, contagem)) { somar(); return; }
    bipe(false);
    setEstranho(t.toUpperCase());
  }
  async function gravarCodigo(codbar: string, trocar = false) {
    if (!contagem) return;
    const d = await chamar('codigo-barras', { itemId: contagem.id, codbar, trocar }, {
      JA_TEM_CODIGO: (msg) => pedirConfirmacao(() => gravarCodigo(codbar, true),
        { title: 'Código de barras', message: msg, confirmText: 'Trocar o código', type: 'warning' }),
    });
    if (d) { setContagem(d); somar(); }
  }
  async function mudarLocal(dados: { incluir?: string; remover?: number }) {
    if (!contagem) return;
    const d: Contagem | null = await chamar('localizacao', { itemId: contagem.id, ...dados });
    if (!d) return;
    // o que já foi contado não se perde quando a lista de localizações muda
    const ids = d.locais.length > 1 ? d.locais.map((l) => l.id) : [0];
    setQtds((a) => {
      const nova: Record<number, string> = {};
      for (const id of ids) if (a[id]) nova[id] = a[id];
      const solto = Object.entries(a).filter(([id]) => !ids.includes(Number(id))).reduce((s, [, v]) => s + (Number(v) || 0), 0);
      if (solto) nova[ids[0]] = String((Number(nova[ids[0]]) || 0) + solto);
      return nova;
    });
    setAtiva((a) => (ids.includes(a) ? a : ids[0]));
    setContagem(d);
    setNovoLocal('');
  }
  async function conferir(qtd = total, faltando = vazias) {
    if (!contagem) return;
    if (faltando.length) {
      erro(linhas.length > 1
        ? `Falta contar em ${faltando.map((l) => l.nome).join(', ')}. Se não houver peça lá, digite 0.`
        : 'Digite a quantidade contada, ou toque em "Não há nenhuma peça".');
      return;
    }
    setOcupado(true);
    const d = await chamar('conferir', { itemId: contagem.id, qtd });
    setOcupado(false);
    if (d) { setConf(d); setMovimento(''); setEstranho(''); setAviso(null); }
  }
  function sair() {
    if (!contagem) return;
    const c = contagem;
    const fazer = async () => {
      setOcupado(true);
      const d = await chamar('cancelar', { itemId: c.id });
      setOcupado(false);
      if (!d) return;
      sessionStorage.removeItem(guarda(c.id));
      setContagem(null); setConf(null); setAviso(null);
    };
    if (!total) { fazer(); return; }
    pedirConfirmacao(fazer, {
      title: 'Parar contagem', type: 'warning', confirmText: 'Sim, descartar',
      message: `Descartar ${pecas(total)} já contadas de ${c.ref || c.codprod}? O estoque não muda.`,
    });
  }

  /* ---------- conferir ---------- */
  async function finalizar() {
    if (!contagem || !conf) return;
    if (conf.mudou !== 0 && !movimento) { erro('Diga se contou antes ou depois da movimentação.'); return; }
    setOcupado(true);
    const r = await chamar('finalizar', {
      itemId: contagem.id, qtd: conf.contada, metodo: lidas ? 'LEITOR' : 'MANUAL', esperadoVisto: conf.esperado, movimento: movimento || undefined,
    }, { CONFERIR_DE_NOVO: (msg) => { erro(msg); conferir(conf.contada, []); } });
    setOcupado(false);
    if (!r) return;
    bipe(true);
    sessionStorage.removeItem(guarda(contagem.id));
    setAviso({
      texto: `${contagem.ref || contagem.codprod}: ${pecas(r.contada)}${r.ajuste ? `, ajuste de ${r.ajuste > 0 ? '+' : ''}${num(r.ajuste)}` : ', sem diferença'}.`
        + (r.faltaReserva ? ` Atenção: faltam ${pecas(r.faltaReserva)} para pedidos já salvos.` : '')
        + (r.inventarioConcluido ? ' Inventário concluído!' : ''),
      atencao: r.faltaReserva > 0,
    });
    setContagem(null); setConf(null);
    carregarPainel();
    if (r.inventarioConcluido) setLugar(null);
  }

  const campoBusca = useLeitorCodigo({ valor: termo, mudar: setTermo, aoLer: buscar, ativo: pronto && !contagem && !lugar && !aberto });
  const campoLeitura = useLeitorCodigo({ valor: leitura, mudar: setLeitura, aoLer: lerPeca, ativo: !!contagem && !conf && !aberto, semTecladoVirtual: true });

  if (!pronto) return <div className="p-8 text-center text-sm text-gray-600 dark:text-gray-300">Carregando…</div>;

  const inventario = painel.inventarios.find((i) => i.id === lugar?.id);
  const naGrade = !contagem && !!lugar;
  const dif = conf ? conf.contada - conf.esperado : 0;

  return (
    <div ref={topo} className={`min-h-0 flex-1 overflow-auto ${naGrade ? 'p-2 sm:p-3' : 'p-3 sm:p-5'}`}>
      <div className={`flex flex-col gap-4 ${naGrade ? 'lg:h-full' : ''}`}>
        {!naGrade && <div className="flex flex-wrap items-center justify-between gap-2">
          <Passos atual={conf ? 3 : contagem ? 2 : 1} />
          {painel.totalHoje > 0 && !contagem && <span className="text-sm text-gray-600 dark:text-gray-300">Você contou {num(painel.totalHoje)} hoje</span>}
        </div>}

        {aviso && (
          <div role="status" className={`flex items-start gap-2 rounded-md border p-3 text-sm ${aviso.atencao
            ? 'border-amber-300 bg-amber-50 text-amber-900 dark:bg-amber-900/30 dark:text-amber-100' : 'border-green-300 bg-green-50 text-green-900 dark:bg-green-900/30 dark:text-green-100'}`}>
            <span className="flex-1">{aviso.texto}</span>
            <button type="button" aria-label="Fechar aviso" className="-m-1 p-1" onClick={() => setAviso(null)}><X className="h-4 w-4" /></button>
          </div>
        )}

        {/* 1. ESCOLHER */}
        {!contagem && !lugar && (
          <>
          <section className={`${caixa} flex flex-wrap items-center gap-3 p-3`}>
            {armazens.length > 1 && (
              <select aria-label="Armazém" title="Armazém" className="h-11 w-full rounded-md border bg-white px-2 text-sm dark:border-zinc-700 dark:bg-zinc-900 sm:w-40"
                value={armId} onChange={(e) => { setArmId(Number(e.target.value)); setAchados(null); }}>
                {armazens.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
              </select>
            )}
            <span className="flex w-full min-w-0 gap-2 sm:w-auto sm:min-w-[320px] sm:max-w-xl sm:flex-1">
              <span className="relative min-w-0 flex-1">
                <ScanLine className="pointer-events-none absolute left-3 top-3 h-5 w-5 text-gray-500" />
                <Input {...campoBusca} aria-label="Produto: código de barras, código, referência ou descrição" placeholder="Leia ou digite o produto"
                  title="Código de barras, código, referência ou descrição" className="h-11 pl-10 text-base" autoComplete="off" maxLength={40} />
              </span>
              <Button className={`h-11 px-5 ${azul}`} disabled={ocupado} onClick={() => buscar(termo)}>Buscar</Button>
            </span>
            {podeBloquear && (
              <label className="flex min-h-[40px] items-center gap-2 text-sm">
                <input type="checkbox" className="h-5 w-5" checked={bloquear} onChange={(e) => setBloquear(e.target.checked)} />
                Bloquear para venda enquanto conto
              </label>
            )}
            {aoMontar && (
              <Button type="button" variant="outline" className="h-11 w-full sm:ml-auto sm:w-auto" onClick={aoMontar}>
                <SlidersHorizontal className="mr-2 h-5 w-5" />Filtro avançado
              </Button>
            )}
          </section>
              {achados && achados.length > 0 && (
                <div className="grid gap-2 lg:grid-cols-2 2xl:grid-cols-3">
                  {achados.map((p) => {
                    const com = p.aberto?.situacao === 'CONTANDO';
                    return (
                      <button key={p.codprod} type="button" disabled={ocupado || com || p.desativado} onClick={() => iniciar(p.codprod, armId)}
                        className="flex min-h-[56px] w-full items-center gap-3 rounded-md border p-3 text-left hover:border-blue-600 disabled:opacity-60 dark:border-zinc-700">
                        <span className="min-w-0 flex-1 text-sm">
                          <b className="text-base">{p.ref || p.codprod}</b> <span className="text-gray-600 dark:text-gray-300">{p.codprod} · {p.marca}</span>
                          <span className="block">{p.descr}</span>
                          <span className="text-gray-600 dark:text-gray-300">{p.locais.join(' / ') || 'Sem localização'}</span>
                        </span>
                        <span className="flex-none text-sm font-semibold text-blue-700 dark:text-blue-300">
                          {p.desativado ? 'Desativado' : com ? `Com ${p.aberto?.nome}` : 'Contar'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            {painel.inventarios.length > 0 && (
              <section>
                <h2 className="mb-2 text-lg font-bold">Inventários abertos</h2>
                <div className="grid gap-2 lg:grid-cols-2 2xl:grid-cols-3">
                {painel.inventarios.map((i) => (
                  <button key={i.id} type="button" onClick={() => { setAviso(null); setAchados(null); setLugar(inventarioInteiro(i.id)); }}
                    className={`${caixa} flex w-full items-center gap-3 p-4 text-left hover:border-blue-600`}>
                    <span className="min-w-0 flex-1">
                      <span className="block text-lg font-bold">{i.descricao}</span>
                      <span className="my-1.5 block h-2 overflow-hidden rounded-full bg-gray-200 dark:bg-zinc-700">
                        <span className="block h-full bg-green-600" style={{ width: `${i.total ? (100 * i.contados) / i.total : 0}%` }} />
                      </span>
                      <span className="text-sm text-gray-600 dark:text-gray-300">
                        Faltam {num(i.total - i.contados)} de {num(i.total)}{i.contando > 0 && ` · ${num(i.contando)} em contagem agora`}
                      </span>
                    </span>
                    <ChevronRight className="h-6 w-6 flex-none text-blue-600" />
                  </button>
                ))}
                </div>
              </section>
            )}
            {painel.hoje.length > 0 && (
              <details className={`${caixa} p-4 text-sm`}>
                <summary className="cursor-pointer font-semibold">Suas contagens de hoje ({num(painel.totalHoje)})</summary>
                <ul className="mt-2 divide-y dark:divide-zinc-700">
                  {painel.hoje.map((h) => (
                    <li key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 sm:flex-nowrap">
                      <span className="w-full min-w-0 truncate sm:w-auto sm:flex-1"><b>{h.ref || h.codprod}</b> {h.descr}</span>
                      <span className="order-last flex flex-none flex-wrap justify-end gap-1">
                        <Button size="sm" variant="outline" disabled={ocupado} onClick={() => iniciar(h.codprod, h.arm_id, true)}>Corrigir</Button>
                        <Button size="sm" variant="outline" disabled={ocupado}
                          onClick={() => desfazer({ id: h.id, nome: h.ref || h.codprod, contada: h.contada, ajuste: h.ajuste }, () => undefined)}>Desfazer</Button>
                      </span>
                      <span className="flex-none tabular-nums">{pecas(h.contada)}</span>
                      <span className={`w-24 flex-none text-right tabular-nums ${h.ajuste ? 'font-semibold text-amber-700 dark:text-amber-300' : 'text-gray-500'}`}>
                        {h.ajuste ? `${h.ajuste > 0 ? '+' : ''}${num(h.ajuste)}` : 'bateu'}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}

        {/* INVENTÁRIO ABERTO: a grade */}
        {!contagem && lugar && (
          <Grade key={lugar.id} titulo={inventario?.descricao ?? 'Inventário'} contados={inventario?.contados ?? 0} total={inventario?.total ?? 0}
            lugar={lugar} mudarLugar={setLugar} chamar={chamar} ativo={!aberto} aoDetalhar={(cod, arm) => iniciar(cod, arm)} desfazer={desfazer}
            aoAvulso={(cod) => iniciar(cod, inventario?.arm_id ?? armId)}
            aoVoltar={() => { setLugar(null); carregarPainel(); }}
            aoConcluir={() => { setLugar(null); setAviso({ texto: 'Inventário concluído! Para corrigir alguma contagem, use "Suas contagens de hoje".' }); carregarPainel(); }} />
        )}

        {/* PRODUTO e, ao lado no computador, a etapa */}
        {contagem && (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <section className={`${caixa} p-4`}>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xl font-bold text-blue-700 dark:text-blue-300">
              {contagem.locais.length ? contagem.locais.map((l) => <span key={l.id} className="flex items-center gap-1.5"><MapPin className="h-5 w-5" />{l.nome}</span>)
                : <span className="text-base">Sem localização cadastrada</span>}
            </div>
            <div className="mt-2 text-3xl font-bold leading-tight">{contagem.ref || contagem.codprod}</div>
            <div className="text-base">{contagem.descr}</div>
            <div className="text-sm text-gray-600 dark:text-gray-300">
              {contagem.marca} · código {contagem.codprod}{armazens.length > 1 && ` · armazém ${contagem.armazem}`}{!contagem.codbar && ' · sem código de barras'}
            </div>
            {contagem.bloqueado && (
              <div className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-amber-700 dark:text-amber-300"><Lock className="h-4 w-4" />Bloqueado para venda até finalizar</div>
            )}
            {!conf && (
              <details className="mt-2 text-sm">
                <summary className="cursor-pointer text-gray-700 dark:text-gray-300">Corrigir a localização</summary>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {contagem.locais.map((l) => (
                    <span key={l.id} className="flex items-center rounded-md bg-blue-100 pl-2 font-semibold text-blue-900 dark:bg-blue-900/40 dark:text-blue-100">{l.nome}
                      <button type="button" aria-label={`Remover ${l.nome}`} className="p-2"
                        onClick={() => pedirConfirmacao(() => mudarLocal({ remover: l.id }),
                          { title: 'Remover localização', message: `Remover ${l.nome} de ${contagem.ref}?`, confirmText: 'Sim, remover', type: 'warning' })}><X className="h-4 w-4" /></button>
                    </span>
                  ))}
                  <Input className="h-9 w-36" maxLength={15} autoComplete="off" placeholder="Nova localização" value={novoLocal} onChange={(e) => setNovoLocal(e.target.value.toUpperCase())}
                    onKeyDown={(e) => { if (e.key === 'Enter' && novoLocal.trim()) mudarLocal({ incluir: novoLocal }); }} />
                  <Button size="sm" variant="outline" className="h-9" disabled={!novoLocal.trim()} onClick={() => mudarLocal({ incluir: novoLocal })}>Incluir</Button>
                </div>
              </details>
            )}
          </section>

        {/* 2. CONTAR */}
        {!conf && (
          <section className={`${caixa} space-y-3 p-4`}>
            <h2 className="text-lg font-bold">Quantas peças há na prateleira?</h2>
            {linhas.map((l) => (
              <LinhaQtd key={l.id} nome={l.nome} valor={qtds[l.id] ?? ''} varias={linhas.length > 1} ativa={ativa === l.id}
                mudar={(v) => mudarQtd(l.id, v)} aoLer={lerPeca} aoEnter={() => conferir()} aoAtivar={() => setAtiva(l.id)} />
            ))}
            {linhas.length > 1 && <div className="text-right text-lg" aria-live="polite">Total: <b className="tabular-nums">{pecas(total)}</b></div>}

            <label className="flex items-center gap-2 rounded-md bg-gray-100 px-3 dark:bg-zinc-800">
              <ScanLine className="h-5 w-5 flex-none text-blue-600" />
              <span className="flex-none text-sm">Leitor: cada leitura soma 1</span>
              <input {...campoLeitura} aria-label="Leitura do código de barras" autoComplete="off" maxLength={40}
                className="h-11 w-full min-w-0 bg-transparent text-sm outline-none" />
            </label>

            {estranho && (
              <div role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:bg-red-900/30 dark:text-red-100">
                O código <b>{estranho}</b> não é deste produto e não foi somado.
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => setEstranho('')}>É outra peça, ignorar</Button>
                  <Button size="sm" variant="outline" onClick={() => gravarCodigo(estranho)}>É deste produto, gravar o código</Button>
                </div>
              </div>
            )}

            <Button className={`h-14 w-full text-lg ${azul}`} disabled={ocupado} onClick={() => conferir()}>Conferir</Button>
            <div className="flex flex-wrap justify-between gap-2">
              <Button variant="outline" className="h-11" disabled={ocupado || total > 0}
                onClick={() => { setQtds(Object.fromEntries(linhas.map((l) => [l.id, '0']))); conferir(0, []); }}>Não há nenhuma peça</Button>
              <span className="flex gap-2">
                <Button variant="outline" className="h-11" disabled={ocupado} onClick={sair}>{lugar ? 'Voltar à lista' : 'Parar'}</Button>
              </span>
            </div>
          </section>
        )}

        {/* 3. CONFERIR */}
        {conf && (
          <section className={`${caixa} space-y-4 p-4`}>
            <div role="status" className={`flex items-center gap-3 rounded-lg p-4 text-xl font-bold ${dif === 0
              ? 'bg-green-50 text-green-800 dark:bg-green-900/30 dark:text-green-100' : 'bg-amber-50 text-amber-900 dark:bg-amber-900/30 dark:text-amber-100'}`}>
              {dif === 0 ? <Check className="h-7 w-7 flex-none" /> : <AlertTriangle className="h-7 w-7 flex-none" />}
              {dif === 0 ? 'Bateu com o sistema' : `${dif < 0 ? (dif === -1 ? 'Falta' : 'Faltam') : dif === 1 ? 'Sobra' : 'Sobram'} ${pecas(Math.abs(dif))}`}
            </div>
            <dl className="grid grid-cols-2 gap-3 text-center">
              {([['Você contou', conf.contada], ['O sistema esperava', conf.esperado]] as const).map(([nome, v]) => (
                <div key={nome} className="rounded-lg border p-3 dark:border-zinc-700"><dt className="text-sm text-gray-600 dark:text-gray-300">{nome}</dt><dd className="text-4xl font-bold tabular-nums">{num(v)}</dd></div>
              ))}
            </dl>
            {conf.mudou !== 0 && (
              <div className="space-y-2 rounded-lg border border-amber-300 p-3 text-sm">
                <p>Enquanto você contava, {pecas(Math.abs(conf.mudou))} {Math.abs(conf.mudou) === 1 ? (conf.mudou < 0 ? 'saiu da' : 'entrou na') : conf.mudou < 0 ? 'saíram da' : 'entraram na'} prateleira. <b>Você contou antes ou depois disso?</b></p>
                <div className="grid grid-cols-2 gap-2">
                  {(['ANTES', 'DEPOIS'] as const).map((m) => (
                    <Button key={m} variant="outline" aria-pressed={movimento === m} className={`h-12 ${movimento === m ? azul : ''}`} onClick={() => setMovimento(m)}>{m === 'ANTES' ? 'Antes' : 'Depois'}</Button>
                  ))}
                </div>
                {movimento === 'ANTES' && <p>O estoque vai ficar com {pecas(Math.max(0, conf.contada + conf.mudou))}.</p>}
              </div>
            )}
            {(conf.reservaVenda > 0 || conf.entrada > 0 || conf.antigas.length > 0) && (
              <details className="text-sm" open={dif !== 0}>
                <summary className="cursor-pointer font-semibold">{dif === 0 ? 'Detalhes' : 'O que pode explicar a diferença'}</summary>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {conf.reservaVenda > 0 && (
                    <li>{pecas(conf.reservaVenda)} de pedidos ainda não separados devem estar na prateleira e ser contadas
                      {conf.reservas.length > 0 && `: ${conf.reservas.map((r) => `${r.pedido} (${num(r.qtd)})`).join(', ')}`}.</li>
                  )}
                  {conf.entrada > 0 && <li>{pecas(conf.entrada)} de entrada ainda não foram guardadas. Não conte essas.</li>}
                  {conf.antigas.length > 0 && (
                    <li>Vendas antigas não faturadas, já baixadas do estoque. Se a peça ainda estiver na prateleira, não conte:{' '}
                      {conf.antigas.map((a) => `${a.tipo} ${a.pedido} de ${a.dia} (${num(a.qtd)})`).join(', ')}.</li>
                  )}
                </ul>
              </details>
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              <Button variant="outline" className="h-14 text-base" disabled={ocupado} onClick={() => setConf(null)}>Contar de novo</Button>
              <Button className="order-first h-14 bg-green-700 text-base text-white hover:bg-green-800 sm:order-none" disabled={ocupado} onClick={finalizar}>
                {dif === 0 ? 'Finalizar' : 'Finalizar e ajustar o estoque'}
              </Button>
            </div>
          </section>
        )}
        </div>
        )}
      </div>
      {ConfirmacaoSalvarModal}
    </div>
  );
};

export default Contar;
