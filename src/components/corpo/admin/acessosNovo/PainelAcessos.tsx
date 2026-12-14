/**
 * Acesso por menus: na ficha, um cartão por menu (quantas telas tem, o nível, o que difere do perfil);
 * clicar abre o editor num modal grande, com os menus na lateral para trocar sem fechar.
 * O editor de cada menu é o mesmo EditorNiveis; as mudanças ficam na ficha até o "Salvar…" dela.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, LayoutGrid, Search, X } from 'lucide-react';
import EditorNiveis from './EditorNiveis';
import { ModuloAcessos, Nivel, TelaAcessos, nivelDe, nomeNivel, plural } from './niveis';

type Modo = 'perfil' | 'usuario';
const TODOS = '__todos__';

type ResumoModulo = {
  modulo: string; total: number; comAcesso: number; difere: number; sensiveis: number;
  niveis: Partial<Record<string, number>>;
};

function resumir(g: ModuloAcessos, valor: Set<number>, base: Set<number> | null): ResumoModulo {
  const r: ResumoModulo = { modulo: g.modulo, total: g.telas.length, comAcesso: 0, difere: 0, sensiveis: 0, niveis: {} };
  for (const t of g.telas) {
    const nv: Nivel = nivelDe(t, valor);
    if (nv !== 0) { r.comAcesso += 1; r.niveis[String(nv)] = (r.niveis[String(nv)] || 0) + 1; }
    if (base && t.acoes.some((a) => valor.has(a.id) !== base.has(a.id))) r.difere += 1;
    r.sensiveis += t.acoes.filter((a) => a.sensivel && valor.has(a.id)).length;
  }
  return r;
}

const COR_NIVEL: Record<string, string> = {
  '3': 'bg-blue-600', '2': 'bg-blue-400', '1': 'bg-sky-200 dark:bg-sky-700', P: 'bg-violet-400',
};
const ORDEM_NIVEL = ['3', '2', '1', 'P'];

/** Barra com a proporção de telas em cada nível. */
function BarraNiveis({ r }: { r: ResumoModulo }) {
  if (!r.total) return null;
  return (
    <div className="flex h-1.5 rounded overflow-hidden bg-gray-200 dark:bg-zinc-700" title={ORDEM_NIVEL.filter((n) => r.niveis[n]).map((n) => `${nomeNivel(n === 'P' ? 'P' : (Number(n) as Nivel))}: ${r.niveis[n]}`).join(' · ')}>
      {ORDEM_NIVEL.map((n) => (r.niveis[n] ? <div key={n} className={COR_NIVEL[n]} style={{ width: `${(100 * (r.niveis[n] || 0)) / r.total}%` }} /> : null))}
    </div>
  );
}

function textoNiveis(r: ResumoModulo) {
  return ORDEM_NIVEL.filter((n) => r.niveis[n]).map((n) => `${r.niveis[n]} ${nomeNivel(n === 'P' ? 'P' : (Number(n) as Nivel)).toLowerCase()}`).join(' · ');
}

export default function PainelAcessos({
  grupos, valor, base, modo, onChange, titulo,
}: {
  grupos: ModuloAcessos[];
  valor: Set<number>;
  base: Set<number> | null;
  modo: Modo;
  onChange?: (novo: Set<number>, tela: TelaAcessos | null) => void;
  titulo: string;
}) {
  const [aberto, setAberto] = useState<string | null>(null);
  const [buscaModal, setBuscaModal] = useState('');
  const [busca, setBusca] = useState('');
  const [mostrarSem, setMostrarSem] = useState(false);

  const resumos = useMemo(() => grupos.map((g) => resumir(g, valor, base)), [grupos, valor, base]);
  const totais = useMemo(() => resumos.reduce((a, r) => ({
    telas: a.telas + r.comAcesso, menus: a.menus + (r.comAcesso ? 1 : 0), difere: a.difere + r.difere, sens: a.sens + r.sensiveis,
  }), { telas: 0, menus: 0, difere: 0, sens: 0 }), [resumos]);

  const filtro = busca.trim().toUpperCase();
  // a busca da ficha procura nas telas também: mostra o menu que tem a tela
  const casaBusca = (g: ModuloAcessos) => !filtro || g.modulo.toUpperCase().includes(filtro)
    || g.telas.some((t) => t.nome.toUpperCase().includes(filtro));
  const comAcesso = resumos.filter((r, i) => (r.comAcesso > 0 || r.difere > 0) && casaBusca(grupos[i]));
  const semAcesso = resumos.filter((r, i) => r.comAcesso === 0 && r.difere === 0 && casaBusca(grupos[i]));

  const abrir = (modulo: string, comBusca = '') => { setBuscaModal(comBusca); setAberto(modulo); };

  const Cartao = ({ r }: { r: ResumoModulo }) => (
    <button type="button" onClick={() => abrir(r.modulo, filtro && !r.modulo.toUpperCase().includes(filtro) ? busca.trim() : '')}
      className={`text-left rounded-lg border p-3 flex flex-col gap-1.5 hover:shadow-md hover:border-blue-400 transition
        ${r.difere ? 'border-amber-300 bg-amber-50/50 dark:bg-amber-900/10 dark:border-amber-700' : 'bg-white dark:bg-zinc-800 dark:border-zinc-700'}`}>
      <div className="flex items-center gap-1">
        <span className="font-semibold text-sm flex-1 truncate" title={r.modulo}>{r.modulo}</span>
        <ChevronRight className="w-4 h-4 text-gray-400" />
      </div>
      <div className="text-xs text-gray-600 dark:text-zinc-300">
        {r.comAcesso ? `${r.comAcesso} de ${plural(r.total, 'tela', 'telas')}` : `nenhuma de ${plural(r.total, 'tela', 'telas')}`}
      </div>
      <BarraNiveis r={r} />
      <div className="text-[11px] text-gray-500 truncate">{textoNiveis(r) || 'sem acesso'}</div>
      {(r.difere > 0 || r.sensiveis > 0) && (
        <div className="flex flex-wrap gap-1">
          {r.difere > 0 && <span className="text-[11px] px-1.5 rounded bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">{plural(r.difere, 'diferente do perfil', 'diferentes do perfil')}</span>}
          {r.sensiveis > 0 && <span className="text-[11px] px-1.5 rounded bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200">{plural(r.sensiveis, 'sensível', 'sensíveis')}</span>}
        </div>
      )}
    </button>
  );

  return (
    <div className="flex flex-col gap-2 min-h-0 h-full">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 absolute left-2 top-1/2 -translate-y-1/2 text-gray-400" />
          <input className="w-full pl-8 pr-2 py-1.5 border rounded text-sm dark:bg-zinc-700 dark:border-zinc-600"
            placeholder="Buscar menu ou tela (Enter abre o editor com a busca)" value={busca}
            onChange={(e) => setBusca(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && busca.trim()) abrir(TODOS, busca.trim()); }} />
        </div>
        <span className="text-xs text-gray-600 dark:text-zinc-300">
          {plural(totais.telas, 'tela', 'telas')} em {plural(totais.menus, 'menu', 'menus')}
          {modo === 'usuario' && totais.difere > 0 && <> · <b className="text-amber-700 dark:text-amber-300">{plural(totais.difere, 'diferente do perfil', 'diferentes do perfil')}</b></>}
          {totais.sens > 0 && <> · <span className="text-red-700 dark:text-red-300">{plural(totais.sens, 'ação sensível', 'ações sensíveis')}</span></>}
        </span>
        <button type="button" className="flex items-center gap-1 px-3 py-1.5 rounded border text-sm text-blue-700 border-blue-300 dark:text-blue-300 dark:border-blue-700"
          onClick={() => abrir(TODOS)}>
          <LayoutGrid className="w-4 h-4" /> Abrir editor
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-auto">
        {!comAcesso.length && <div className="text-sm text-gray-500 p-4">Nenhum menu com acesso{filtro ? ' para a busca' : ''}.</div>}
        <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
          {comAcesso.map((r) => <Cartao key={r.modulo} r={r} />)}
        </div>
        {semAcesso.length > 0 && (
          <div className="mt-3">
            <button type="button" className="text-xs text-blue-600 hover:underline" onClick={() => setMostrarSem((v) => !v)}>
              {mostrarSem ? 'Ocultar' : 'Mostrar'} {plural(semAcesso.length, 'menu sem acesso', 'menus sem acesso')}
            </button>
            {mostrarSem && (
              <div className="grid gap-2 mt-2 opacity-80" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
                {semAcesso.map((r) => <Cartao key={r.modulo} r={r} />)}
              </div>
            )}
          </div>
        )}
      </div>

      {aberto && (
        <ModalMenus grupos={grupos} resumos={resumos} valor={valor} base={base} modo={modo} onChange={onChange}
          titulo={titulo} inicial={aberto} buscaInicial={buscaModal} onFechar={() => setAberto(null)} />
      )}
    </div>
  );
}

function ModalMenus({
  grupos, resumos, valor, base, modo, onChange, titulo, inicial, buscaInicial, onFechar,
}: {
  grupos: ModuloAcessos[]; resumos: ResumoModulo[]; valor: Set<number>; base: Set<number> | null; modo: Modo;
  onChange?: (novo: Set<number>, tela: TelaAcessos | null) => void; titulo: string;
  inicial: string; buscaInicial: string; onFechar: () => void;
}) {
  const [sel, setSel] = useState(inicial);
  const [filtroMenu, setFiltroMenu] = useState('');
  const [soComAcesso, setSoComAcesso] = useState(true);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      // não fecha se houver uma confirmação aberta por cima (ela trata o Esc)
      if (e.key === 'Escape' && !document.querySelector('.z-\\[60\\]')) onFechar();
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onFechar]);

  const f = filtroMenu.trim().toUpperCase();
  const menus = resumos.filter((r) => (!soComAcesso || r.comAcesso > 0 || r.difere > 0 || r.modulo === sel) && (!f || r.modulo.toUpperCase().includes(f)));
  const gruposSel = sel === TODOS ? grupos : grupos.filter((g) => g.modulo === sel);
  const idx = sel === TODOS ? -1 : menus.findIndex((r) => r.modulo === sel);
  const ir = (d: number) => { const r = menus[idx + d]; if (r) setSel(r.modulo); };
  const totalDif = resumos.reduce((a, r) => a + r.difere, 0);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3" onMouseDown={(e) => { if (e.target === e.currentTarget) onFechar(); }}>
      <div className="bg-white dark:bg-zinc-900 rounded-lg shadow-2xl w-[96vw] h-[92vh] flex flex-col">
        <div className="flex items-center gap-3 px-4 py-2.5 border-b dark:border-zinc-700">
          <h3 className="font-semibold">{titulo}</h3>
          {modo === 'usuario' && totalDif > 0 && (
            <span className="text-xs px-2 py-0.5 rounded bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
              {plural(totalDif, 'tela diferente do perfil', 'telas diferentes do perfil')}
            </span>
          )}
          <span className="text-xs text-gray-500 hidden md:inline">As mudanças ficam na ficha; grave com “Salvar…” ao voltar.</span>
          <button onClick={onFechar} className="ml-auto text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex flex-1 min-h-0">
          <aside className="w-64 flex-shrink-0 border-r dark:border-zinc-700 flex flex-col min-h-0">
            <div className="p-2 space-y-1.5 border-b dark:border-zinc-700">
              <input className="w-full px-2 py-1.5 border rounded text-sm dark:bg-zinc-800 dark:border-zinc-600" placeholder="Filtrar menus"
                value={filtroMenu} onChange={(e) => setFiltroMenu(e.target.value)} />
              <label className="flex items-center gap-1 text-xs text-gray-600 dark:text-zinc-300">
                <input type="checkbox" checked={soComAcesso} onChange={(e) => setSoComAcesso(e.target.checked)} /> só menus com acesso
              </label>
            </div>
            <div className="flex-1 overflow-auto py-1">
              <button type="button" onClick={() => setSel(TODOS)}
                className={`w-full text-left px-3 py-1.5 text-sm ${sel === TODOS ? 'bg-blue-600 text-white' : 'hover:bg-gray-100 dark:hover:bg-zinc-800'}`}>
                Todos os menus
              </button>
              {menus.map((r) => (
                <button key={r.modulo} type="button" onClick={() => setSel(r.modulo)}
                  className={`w-full text-left px-3 py-1.5 text-sm flex items-center gap-2 ${sel === r.modulo ? 'bg-blue-600 text-white' : 'hover:bg-gray-100 dark:hover:bg-zinc-800'}`}>
                  <span className="flex-1 truncate" title={r.modulo}>{r.modulo}</span>
                  {r.difere > 0 && <span className="w-2 h-2 rounded-full bg-amber-500" title="diferente do perfil" />}
                  <span className={`text-[11px] ${sel === r.modulo ? 'text-blue-100' : 'text-gray-500'}`}>{r.comAcesso}/{r.total}</span>
                </button>
              ))}
            </div>
          </aside>
          <section className="flex-1 min-w-0 flex flex-col p-3 gap-2 min-h-0">
            {sel !== TODOS && (
              <div className="flex items-center gap-2 text-sm">
                <button className="text-blue-600 disabled:text-gray-300 hover:underline" disabled={idx <= 0} onClick={() => ir(-1)}>‹ anterior</button>
                <span className="font-semibold">{sel}</span>
                <button className="text-blue-600 disabled:text-gray-300 hover:underline" disabled={idx < 0 || idx >= menus.length - 1} onClick={() => ir(1)}>próximo ›</button>
              </div>
            )}
            <div className="flex-1 min-h-0">
              <EditorNiveis key={sel} grupos={gruposSel} valor={valor} base={base} modo={modo} onChange={onChange}
                buscaInicial={sel === inicial ? buscaInicial : ''} semAbrirFechar={sel !== TODOS}
                filtroInicialSoComAcesso={!(sel !== TODOS && !resumos.find((r) => r.modulo === sel)?.comAcesso)} />
            </div>
          </section>
        </div>
        <div className="flex items-center justify-end gap-2 px-4 py-2.5 border-t dark:border-zinc-700">
          <button className="px-4 py-1.5 rounded bg-blue-600 text-white text-sm" onClick={onFechar}>Concluir</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
