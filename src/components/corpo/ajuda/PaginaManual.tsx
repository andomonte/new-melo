/**
 * Página de um manual do menu Ajuda: sumário à esquerda (botão no celular), texto corrido no
 * centro, busca e PDF no alto. O texto vem de /api/ajuda/manual, a mesma fonte do Word e do PDF.
 */
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, BookOpen, Download, Lightbulb, List, Search, X } from 'lucide-react';
import { AuthContext } from '@/contexts/authContexts';
import type { Bloco, Manual } from '@/lib/ajuda/manuais';

const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const limpo = (s: string) => s.replace(/\*\*/g, '');
const textoDe = (b: Bloco): string => {
  if (b.t === 'ul' || b.t === 'ol') return limpo(b.itens.join(' '));
  if (b.t === 'tab') return limpo([...b.cab, ...b.linhas.flat()].join(' '));
  if (b.t === 'img') return b.legenda;
  return limpo(b.texto);
};

// O layout monta a tela duas vezes (computador e celular): uma leitura só por módulo.
const lidos = new Map<string, Promise<Manual>>();
const buscarManual = (slug: string) => {
  let p = lidos.get(slug);
  if (!p) {
    p = fetch(`/api/ajuda/manual?m=${slug}`).then(async (r) => {
      const d = await r.json().catch(() => null);
      if (!r.ok || !d) throw new Error(d?.error || 'Não foi possível abrir o manual.');
      return d as Manual;
    });
    p.catch(() => lidos.delete(slug));
    lidos.set(slug, p);
  }
  return p;
};

/** **negrito** e "capítulo 8" como link para o capítulo. */
const Texto = ({ s, ir }: { s: string; ir: (id: string) => void }) => (
  <>
    {s.split(/(\*\*[^*]+\*\*|capítulo \d+)/).map((x, i) => {
      if (x.startsWith('**')) return <strong key={i}>{x.slice(2, -2)}</strong>;
      const c = /^capítulo (\d+)$/.exec(x);
      return c ? (
        <button key={i} type="button" onClick={() => ir(`c${c[1]}`)} className="text-blue-700 underline underline-offset-2 dark:text-blue-400">{x}</button>
      ) : <React.Fragment key={i}>{x}</React.Fragment>;
    })}
  </>
);

const PaginaManual = ({ slug }: { slug: string }) => {
  const { user } = useContext(AuthContext);
  const [manual, setManual] = useState<Manual | null>(null);
  const [erro, setErro] = useState('');
  const [atual, setAtual] = useState('c1');
  const [busca, setBusca] = useState('');
  const [sumario, setSumario] = useState(false); // celular
  const [zoom, setZoom] = useState<{ src: string; legenda: string } | null>(null);
  const [destaque, setDestaque] = useState<number | null>(null);
  const rolagem = useRef<HTMLDivElement>(null);

  const carregar = useCallback(() => {
    setErro('');
    buscarManual(slug).then(setManual).catch((e) => setErro(e.message));
  }, [slug]);
  useEffect(carregar, [carregar]);

  // Códigos de permissão: só para quem cuida dos acessos.
  const cuidaDosAcessos = (user?.permissoes ?? []).some((p) => /^\/admin\/(acessos|controleAcesso\/)/.test(p.tb_telas?.PATH_TELA || ''));
  const blocos = useMemo(
    () => (manual?.blocos ?? []).filter((b) => b.so !== 'acessos' || cuidaDosAcessos),
    [manual, cuidaDosAcessos],
  );
  const capitulos = useMemo(() => {
    const r: { id: string; texto: string; secoes: { id: string; texto: string }[] }[] = [];
    for (const b of blocos) {
      if (b.t === 'h1') r.push({ id: b.id, texto: b.texto, secoes: [] });
      else if (b.t === 'h2') r[r.length - 1]?.secoes.push({ id: b.id, texto: b.texto });
    }
    return r;
  }, [blocos]);

  const irPara = useCallback((el: Element | null | undefined) => {
    const r = rolagem.current;
    if (!el || !r) return;
    r.scrollTo({ top: r.scrollTop + el.getBoundingClientRect().top - r.getBoundingClientRect().top - 12 });
  }, []);
  const ir = useCallback((id: string) => {
    setSumario(false);
    irPara(rolagem.current?.querySelector(`[data-id="${id}"]`));
    window.history.replaceState(window.history.state, '', `#${id}`);
  }, [irPara]);

  // /ajuda/vendas#c6 abre direto no capítulo
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (manual && /^c\d+(-\d+)?$/.test(id)) irPara(rolagem.current?.querySelector(`[data-id="${id}"]`));
  }, [manual, irPara]);

  const aoRolar = () => {
    const r = rolagem.current;
    if (!r) return;
    const topo = r.getBoundingClientRect().top + 60;
    const fim = r.scrollTop + r.clientHeight >= r.scrollHeight - 4;
    let id = 'c1';
    r.querySelectorAll<HTMLElement>('[data-id]').forEach((t) => {
      if (fim || t.getBoundingClientRect().top <= topo) id = t.dataset.id || id;
    });
    setAtual(id);
  };

  const achados = useMemo(() => {
    const palavras = semAcento(busca.trim()).split(/\s+/).filter(Boolean);
    if (busca.trim().length < 3) return null;
    const r: { i: number; titulo: string; trecho: string }[] = [];
    let titulo = '';
    blocos.forEach((b, i) => {
      if (b.t === 'h1' || b.t === 'h2') titulo = b.texto;
      const txt = textoDe(b);
      const base = semAcento(txt);
      if (!palavras.every((p) => base.includes(p))) return;
      const em = Math.max(base.indexOf(palavras[0]) - 40, 0);
      const ini = em > 0 ? txt.indexOf(' ', em) + 1 : 0;
      r.push({ i, titulo, trecho: `${ini ? '… ' : ''}${txt.slice(ini, ini + 110)}${txt.length > ini + 110 ? ' …' : ''}` });
    });
    return r;
  }, [busca, blocos]);
  const abrirAchado = (i: number) => {
    setSumario(false);
    setDestaque(i);
    irPara(rolagem.current?.querySelector(`[data-b="${i}"]`));
  };
  useEffect(() => {
    if (destaque === null) return undefined;
    const t = setTimeout(() => setDestaque(null), 2500);
    return () => clearTimeout(t);
  }, [destaque]);
  useEffect(() => {
    if (!zoom) return undefined;
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') setZoom(null); };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [zoom]);

  const capAtual = atual.split('-')[0];
  const indice = achados ? (
    <div className="space-y-1">
      <p className="px-2 py-1 text-xs text-gray-500 dark:text-gray-400">
        {achados.length ? `${achados.length} ${achados.length === 1 ? 'trecho encontrado' : 'trechos encontrados'}` : 'Nada encontrado. Tente outra palavra.'}
      </p>
      {achados.map((a) => (
        <button key={a.i} type="button" onClick={() => abrirAchado(a.i)} className="block w-full rounded px-2 py-1.5 text-left hover:bg-gray-100 dark:hover:bg-zinc-800">
          <span className="block text-xs font-semibold text-blue-700 dark:text-blue-400">{a.titulo}</span>
          <span className="block text-xs text-gray-600 dark:text-gray-300">{a.trecho}</span>
        </button>
      ))}
    </div>
  ) : (
    <ul className="space-y-0.5">
      {capitulos.map((c) => (
        <li key={c.id}>
          <button type="button" onClick={() => ir(c.id)} aria-current={capAtual === c.id || undefined}
            className={`block w-full rounded px-2 py-1.5 text-left text-sm ${capAtual === c.id ? 'bg-blue-50 font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-300' : 'text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-zinc-800'}`}>
            {c.texto}
          </button>
          {capAtual === c.id && c.secoes.length > 0 ? (
            <ul className="mb-1 ml-3 border-l border-gray-200 dark:border-zinc-700">
              {c.secoes.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => ir(s.id)}
                    className={`block w-full px-3 py-1 text-left text-xs ${atual === s.id ? 'font-semibold text-blue-700 dark:text-blue-400' : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100'}`}>
                    {s.texto}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </li>
      ))}
    </ul>
  );

  const bloco = (b: Bloco, i: number) => {
    const marca = destaque === i ? 'bg-yellow-100 dark:bg-yellow-900/40' : '';
    switch (b.t) {
      case 'h1':
        return <h2 key={i} data-id={b.id} data-b={i} className={`border-b-2 border-blue-600/30 pb-2 text-2xl font-bold text-blue-800 dark:text-blue-300 ${i ? 'mt-14' : ''} ${marca}`}>{b.texto}</h2>;
      case 'h2':
        return <h3 key={i} data-id={b.id} data-b={i} className={`mt-8 text-lg font-bold text-blue-700 dark:text-blue-400 ${marca}`}>{b.texto}</h3>;
      case 'h3':
        return <h4 key={i} data-id={b.id} data-b={i} className={`mt-5 font-bold ${marca}`}>{b.texto}</h4>;
      case 'p':
        return <p key={i} data-b={i} className={`mt-3 ${marca}`}><Texto s={b.texto} ir={ir} /></p>;
      case 'ul':
      case 'ol': {
        const Lista = b.t;
        return (
          <Lista key={i} data-b={i} className={`mt-3 space-y-1.5 pl-6 ${b.t === 'ul' ? 'list-disc' : 'list-decimal'} ${marca}`}>
            {b.itens.map((x, k) => <li key={k}><Texto s={x} ir={ir} /></li>)}
          </Lista>
        );
      }
      case 'dica':
      case 'aten': {
        const aten = b.t === 'aten';
        const Icone = aten ? AlertTriangle : Lightbulb;
        return (
          <div key={i} data-b={i} className={`mt-4 flex gap-2 rounded border-l-4 p-3 ${aten ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40' : 'border-green-600 bg-green-50 dark:bg-green-950/40'} ${marca}`}>
            <Icone size={18} className={`mt-0.5 shrink-0 ${aten ? 'text-amber-600' : 'text-green-700 dark:text-green-400'}`} />
            <div><strong>{aten ? 'Atenção. ' : 'Dica. '}</strong><Texto s={b.texto} ir={ir} /></div>
          </div>
        );
      }
      case 'img': {
        const src = `/api/ajuda/manual?m=${slug}&img=${b.nome}`;
        return (
          <figure key={i} data-b={i} className={`mt-5 text-center ${marca}`}>
            <button type="button" onClick={() => setZoom({ src, legenda: b.legenda })} title="Ampliar imagem" className="inline-block max-w-full cursor-zoom-in">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt={b.legenda} width={b.w} height={b.h} loading="lazy" style={{ width: Math.round(b.largura * 1.35) }}
                className="h-auto max-w-full rounded border border-gray-300 dark:border-zinc-600" />
            </button>
            <figcaption className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">Figura {b.fig}. {b.legenda}</figcaption>
          </figure>
        );
      }
      default: {
        const soma = b.larguras.reduce((a, x) => a + x, 0);
        return (
          <div key={i} data-b={i} className={`mt-4 overflow-x-auto rounded border border-gray-200 dark:border-zinc-700 ${marca}`}>
            <table className="w-full min-w-[480px] text-left text-sm">
              <thead><tr className="bg-blue-700 text-white">{b.cab.map((c, k) => <th key={k} style={{ width: `${(b.larguras[k] / soma) * 100}%` }} className="px-3 py-2 font-semibold">{c}</th>)}</tr></thead>
              <tbody>
                {b.linhas.map((l, k) => (
                  <tr key={k} className="border-t border-gray-200 even:bg-gray-50 dark:border-zinc-700 dark:even:bg-zinc-800/50">
                    {l.map((c, j) => <td key={j} className="px-3 py-2 align-top"><Texto s={c} ir={ir} /></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-white text-gray-800 dark:bg-zinc-900 dark:text-gray-200">
      <header className="flex flex-wrap items-center gap-2 border-b border-gray-200 px-4 py-3 dark:border-zinc-700">
        <BookOpen size={20} className="shrink-0 text-blue-700 dark:text-blue-400" />
        <div className="mr-auto min-w-0">
          <h1 className="truncate text-lg font-bold text-blue-800 dark:text-blue-300">{manual?.titulo || 'Ajuda'}</h1>
          {manual ? <p className="text-xs text-gray-500 dark:text-gray-400">{manual.versao}</p> : null}
        </div>
        <a href={`/api/ajuda/manual?m=${slug}&pdf=1`} className="order-2 flex items-center gap-1.5 rounded-md border border-gray-300 px-3 py-2 text-sm font-medium hover:bg-gray-50 dark:border-zinc-600 dark:hover:bg-zinc-800 md:order-3">
          <Download size={16} /> Baixar PDF
        </a>
        <button type="button" onClick={() => setSumario((v) => !v)} aria-expanded={sumario}
          className="order-3 flex items-center gap-1.5 rounded-md border border-gray-300 px-3 py-2 text-sm font-medium dark:border-zinc-600 md:hidden">
          {sumario ? <X size={16} /> : <List size={16} />} Sumário
        </button>
        <div className="relative order-4 w-full md:order-2 md:w-72">
          <Search size={16} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={busca} placeholder="Buscar no manual" aria-label="Buscar no manual"
            onChange={(e) => { setBusca(e.target.value); if (e.target.value.trim().length >= 3) setSumario(true); }}
            onKeyDown={(e) => { if (e.key === 'Escape') setBusca(''); if (e.key === 'Enter' && achados?.length) abrirAchado(achados[0].i); }}
            className="w-full rounded-md border border-gray-300 bg-white py-2 pl-8 pr-8 text-sm outline-none focus:border-blue-500 dark:border-zinc-600 dark:bg-zinc-800" />
          {busca ? <button type="button" onClick={() => setBusca('')} aria-label="Limpar busca" className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700"><X size={16} /></button> : null}
        </div>
      </header>

      {erro ? (
        <div className="m-auto p-6 text-center">
          <p>{erro}</p>
          <button type="button" onClick={carregar} className="mt-3 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800">Tentar de novo</button>
        </div>
      ) : !manual ? (
        <p className="m-auto text-sm text-gray-500">Abrindo o manual...</p>
      ) : (
        <div className="relative flex min-h-0 flex-1">
          <nav aria-label="Sumário" className={`${sumario ? 'absolute inset-0 z-10 block' : 'hidden'} w-full shrink-0 overflow-y-auto bg-white p-3 dark:bg-zinc-900 md:static md:block md:w-72 md:border-r md:border-gray-200 md:dark:border-zinc-700`}>
            {indice}
          </nav>
          <div ref={rolagem} onScroll={aoRolar} className="min-w-0 flex-1 overflow-y-auto">
            <article className="mx-auto max-w-4xl select-text px-4 py-6 text-[15px] leading-relaxed md:px-8">
              {blocos.map(bloco)}
            </article>
          </div>
        </div>
      )}

      {zoom ? (
        <div role="dialog" aria-modal="true" aria-label={zoom.legenda} onClick={() => setZoom(null)} className="fixed inset-0 z-50 flex cursor-zoom-out flex-col items-center justify-center gap-2 bg-black/80 p-4">
          {/* No celular abre grande, com rolagem para os lados. */}
          <div className="max-w-full overflow-auto rounded">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={zoom.src} alt={zoom.legenda} className="max-h-[65vh] max-w-none rounded bg-white md:max-h-[88vh] md:max-w-full" />
          </div>
          <p className="text-sm text-white">{zoom.legenda}</p>
          <button type="button" aria-label="Fechar" className="absolute right-4 top-4 rounded-full bg-black/60 p-2 text-white"><X size={20} /></button>
        </div>
      ) : null}
    </div>
  );
};

export default PaginaManual;
