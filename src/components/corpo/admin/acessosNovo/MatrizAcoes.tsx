/**
 * Matriz de ações: módulo › tela × (Ver, Incluir, Editar, Excluir, Exportar, Imprimir) + ações
 * específicas da tela (expandir).
 * - Editável (perfil): marcar qualquer ação marca o "Ver" da tela; desmarcar "Ver" desmarca a tela.
 * - Só leitura com `origem` (acesso efetivo): verde = perfil, azul = exceção permitir,
 *   vermelho = o perfil dá e a exceção nega.
 */
import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';

export type AcaoCatalogo = {
  id: number; tela_path: string; tela_nome: string; modulo: string; chave: string; nome: string;
  tipo: 'PADRAO' | 'ESPECIFICA'; descricao: string | null; existe_na_tela: boolean; ativo?: boolean;
  /** 1 Consulta, 2 Uso, 3 Completo (migration 131). */
  nivel?: number; sensivel?: boolean; siglas?: string[];
};
export type Origem = 'PERFIL' | 'PERMITIR' | 'NEGADA';

const PADRAO = ['ver', 'incluir', 'editar', 'excluir', 'exportar', 'imprimir'] as const;
const ROTULO: Record<string, string> = { ver: 'Ver', incluir: 'Incluir', editar: 'Editar', excluir: 'Excluir', exportar: 'Exportar', imprimir: 'Imprimir' };

type Tela = { path: string; nome: string; padrao: Record<string, AcaoCatalogo>; especificas: AcaoCatalogo[]; todas: AcaoCatalogo[] };

export function agruparCatalogo(catalogo: AcaoCatalogo[]) {
  const modulos = new Map<string, Map<string, Tela>>();
  for (const a of catalogo) {
    if (!modulos.has(a.modulo)) modulos.set(a.modulo, new Map());
    const telas = modulos.get(a.modulo)!;
    if (!telas.has(a.tela_path)) telas.set(a.tela_path, { path: a.tela_path, nome: a.tela_nome, padrao: {}, especificas: [], todas: [] });
    const t = telas.get(a.tela_path)!;
    t.todas.push(a);
    if (a.tipo === 'PADRAO' && (PADRAO as readonly string[]).includes(a.chave)) t.padrao[a.chave] = a;
    else t.especificas.push(a);
  }
  return [...modulos.entries()].map(([modulo, telas]) => ({
    modulo,
    telas: [...telas.values()].sort((x, y) => x.nome.localeCompare(y.nome)),
  }));
}

const corOrigem: Record<Origem, string> = {
  PERFIL: 'bg-green-100 text-green-800 border-green-300 dark:bg-green-900/40 dark:text-green-200',
  PERMITIR: 'bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-900/40 dark:text-blue-200',
  NEGADA: 'bg-red-100 text-red-700 border-red-300 line-through dark:bg-red-900/40 dark:text-red-200',
};

export function LegendaOrigem() {
  return (
    <div className="flex flex-wrap gap-3 text-xs">
      <span className={`px-2 py-0.5 rounded border ${corOrigem.PERFIL}`}>do perfil</span>
      <span className={`px-2 py-0.5 rounded border ${corOrigem.PERMITIR}`}>exceção: permitida</span>
      <span className={`px-2 py-0.5 rounded border ${corOrigem.NEGADA}`}>exceção: negada</span>
    </div>
  );
}

export default function MatrizAcoes({
  catalogo, marcadas, onChange, origem, destaque, onClicarAcao,
}: {
  catalogo: AcaoCatalogo[];
  marcadas: Set<number>;
  onChange?: (novo: Set<number>) => void;
  origem?: Map<number, Origem>;
  /** Comparação: ids que só este lado tem (realçados). */
  destaque?: Set<number>;
  /** Acesso efetivo: clicar numa ação (para montar uma exceção). */
  onClicarAcao?: (a: AcaoCatalogo) => void;
}) {
  const [busca, setBusca] = useState('');
  const [soMarcadas, setSoMarcadas] = useState(!onChange);
  const [abertas, setAbertas] = useState<Set<string>>(new Set());
  const [modulosFechados, setModulosFechados] = useState<Set<string>>(new Set());
  const grupos = useMemo(() => agruparCatalogo(catalogo), [catalogo]);
  const editavel = !!onChange;

  const filtro = busca.trim().toUpperCase();
  const visivel = (t: Tela) => {
    if (soMarcadas && !t.todas.some((a) => marcadas.has(a.id) || origem?.has(a.id))) return false;
    if (!filtro) return true;
    return t.nome.toUpperCase().includes(filtro) || t.path.toUpperCase().includes(filtro)
      || t.todas.some((a) => a.nome.toUpperCase().includes(filtro));
  };

  const alternar = (t: Tela, a: AcaoCatalogo) => {
    if (!onChange) return;
    const n = new Set(marcadas);
    if (n.has(a.id)) {
      n.delete(a.id);
      if (a.chave === 'ver') t.todas.forEach((x) => n.delete(x.id));
    } else {
      n.add(a.id);
      if (t.padrao.ver) n.add(t.padrao.ver.id);
    }
    onChange(n);
  };
  const marcarModulo = (telas: Tela[], modo: 'tudo' | 'ver' | 'nada') => {
    if (!onChange) return;
    const n = new Set(marcadas);
    for (const t of telas) {
      t.todas.forEach((x) => n.delete(x.id));
      if (modo === 'tudo') t.todas.forEach((x) => n.add(x.id));
      if (modo === 'ver' && t.padrao.ver) n.add(t.padrao.ver.id);
    }
    onChange(n);
  };

  const celula = (t: Tela, a?: AcaoCatalogo) => {
    if (!a) return <span className="text-gray-300 dark:text-zinc-600">—</span>;
    const o = origem?.get(a.id);
    if (origem) {
      const marca = o
        ? <span className={`inline-block px-1.5 rounded border text-[11px] ${corOrigem[o]}`}>{o === 'NEGADA' ? '✕' : '✓'}</span>
        : <span className="text-gray-300 dark:text-zinc-600">·</span>;
      if (!onClicarAcao) return <span title={a.descricao || a.nome}>{marca}</span>;
      const dica = o === 'PERFIL' || o === 'PERMITIR' ? 'clique para NEGAR só para este usuário' : 'clique para PERMITIR só para este usuário';
      return (
        <button type="button" className="hover:ring-2 hover:ring-blue-400 rounded px-1" title={`${a.nome}: ${dica}`} onClick={() => onClicarAcao(a)}>
          {marca}
        </button>
      );
    }
    return (
      <input
        type="checkbox"
        className={`h-4 w-4 ${destaque?.has(a.id) ? 'ring-2 ring-amber-400' : ''}`}
        checked={marcadas.has(a.id)}
        disabled={!editavel}
        onChange={() => alternar(t, a)}
        title={(a.descricao || a.nome) + (a.existe_na_tela ? '' : ' (planejada: a tela ainda não tem)')}
      />
    );
  };

  return (
    <div className="flex flex-col gap-2 min-h-0">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 absolute left-2 top-1/2 -translate-y-1/2 text-gray-400" />
          <input className="w-full pl-8 pr-2 py-1.5 border rounded text-sm dark:bg-zinc-700 dark:border-zinc-600"
            placeholder="Buscar tela ou ação" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        <label className="flex items-center gap-1 text-sm">
          <input type="checkbox" checked={soMarcadas} onChange={(e) => setSoMarcadas(e.target.checked)} />
          só telas com acesso
        </label>
        <button className="text-xs text-blue-600 hover:underline" onClick={() => setModulosFechados(new Set())}>abrir todos</button>
        <button className="text-xs text-blue-600 hover:underline" onClick={() => setModulosFechados(new Set(grupos.map((g) => g.modulo)))}>fechar todos</button>
      </div>

      <div className="overflow-auto border rounded-lg dark:border-zinc-700">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10 bg-gray-100 dark:bg-zinc-800">
            <tr>
              <th className="text-left px-3 py-2">Tela</th>
              {PADRAO.map((p) => <th key={p} className="px-2 py-2 w-16 text-center">{ROTULO[p]}</th>)}
              <th className="px-2 py-2 w-32 text-center">Específicas</th>
            </tr>
          </thead>
          <tbody>
            {grupos.map((g) => {
              const telas = g.telas.filter(visivel);
              if (!telas.length) return null;
              const fechado = modulosFechados.has(g.modulo);
              const total = g.telas.reduce((s, t) => s + t.todas.length, 0);
              const comAcesso = g.telas.reduce((s, t) => s + t.todas.filter((a) => marcadas.has(a.id) || origem?.get(a.id) === 'PERFIL' || origem?.get(a.id) === 'PERMITIR').length, 0);
              return (
                <React.Fragment key={g.modulo}>
                  <tr className="bg-blue-50 dark:bg-blue-950/30 border-t dark:border-zinc-700">
                    <td colSpan={8} className="px-3 py-1.5">
                      <div className="flex items-center gap-3">
                        <button className="flex items-center gap-1 font-semibold"
                          onClick={() => setModulosFechados((s) => { const n = new Set(s); if (n.has(g.modulo)) n.delete(g.modulo); else n.add(g.modulo); return n; })}>
                          {fechado ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                          {g.modulo}
                        </button>
                        <span className="text-xs text-gray-500">{comAcesso} de {total} ações</span>
                        {editavel && (
                          <span className="ml-auto flex gap-2 text-xs">
                            <button className="text-blue-600 hover:underline" onClick={() => marcarModulo(telas, 'tudo')}>marcar tudo</button>
                            <button className="text-blue-600 hover:underline" onClick={() => marcarModulo(telas, 'ver')}>só ver</button>
                            <button className="text-red-600 hover:underline" onClick={() => marcarModulo(telas, 'nada')}>nada</button>
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                  {!fechado && telas.map((t) => {
                    const aberta = abertas.has(t.path);
                    const espMarcadas = t.especificas.filter((a) => marcadas.has(a.id) || origem?.get(a.id) === 'PERFIL' || origem?.get(a.id) === 'PERMITIR').length;
                    return (
                      <React.Fragment key={t.path}>
                        <tr className="border-t dark:border-zinc-800 hover:bg-gray-50 dark:hover:bg-zinc-800/50">
                          <td className="px-3 py-1.5 pl-8" title={t.path}>{t.nome}</td>
                          {PADRAO.map((p) => <td key={p} className="text-center">{celula(t, t.padrao[p])}</td>)}
                          <td className="text-center">
                            {t.especificas.length > 0 ? (
                              <button className="text-xs text-blue-600 hover:underline"
                                onClick={() => setAbertas((s) => { const n = new Set(s); if (n.has(t.path)) n.delete(t.path); else n.add(t.path); return n; })}>
                                {espMarcadas}/{t.especificas.length} {aberta ? '▲' : '▼'}
                              </button>
                            ) : <span className="text-gray-300 dark:text-zinc-600">—</span>}
                          </td>
                        </tr>
                        {aberta && (
                          <tr className="bg-gray-50 dark:bg-zinc-900/60">
                            <td colSpan={8} className="px-3 py-2 pl-12">
                              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-x-6 gap-y-1">
                                {t.especificas.map((a) => (
                                  <label key={a.id} className="flex items-start gap-2 text-sm" title={a.descricao || ''}>
                                    <span className="pt-0.5">{celula(t, a)}</span>
                                    <span className={a.existe_na_tela ? '' : 'italic text-gray-500'}>
                                      {a.nome}{a.existe_na_tela ? '' : ' (planejada)'}
                                    </span>
                                  </label>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
