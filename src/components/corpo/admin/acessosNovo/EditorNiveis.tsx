/**
 * Editor de acesso por tela, com nível (Sem acesso / Consulta / Uso / Completo / Personalizado).
 * - modo 'perfil': `base` = o perfil salvo; realça o que entra (nova) e o que sai.
 * - modo 'usuario': `base` = o que o perfil dá; o que difere vira exceção (extra / retirada) e a tela
 *   ganha "diferente do perfil" com "Voltar ao do perfil". O botão do nível do perfil fica tracejado.
 */
import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Plus, Search } from 'lucide-react';
import type { AcaoCatalogo } from './MatrizAcoes';
import {
  ModuloAcessos, Nivel, NIVEIS, TelaAcessos, alternarAcao, doNivel, nivelDe, niveisDaTela, nomeNivel, plural, trocarTela,
} from './niveis';

type Modo = 'perfil' | 'usuario';

const chip = 'text-[11px] px-1.5 py-0.5 rounded';
const CHIP = {
  sens: `${chip} bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200`,
  plan: `${chip} bg-gray-100 text-gray-700 dark:bg-zinc-700 dark:text-zinc-200`,
  dif: `${chip} bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200`,
  sigla: `${chip} bg-indigo-50 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200 font-mono`,
};

function estiloPill(on: boolean, naBase: boolean | null, plan: boolean) {
  let c: string;
  if (naBase === null || on === naBase) {
    c = on
      ? 'bg-blue-50 border-blue-300 text-blue-900 dark:bg-blue-900/30 dark:border-blue-700 dark:text-blue-100'
      : 'bg-white border-gray-300 text-gray-500 dark:bg-zinc-800 dark:border-zinc-600 dark:text-zinc-400';
  } else if (on) {
    c = 'bg-emerald-50 border-emerald-400 text-emerald-900 dark:bg-emerald-900/30 dark:border-emerald-600 dark:text-emerald-100';
  } else {
    c = 'bg-red-50 border-red-300 text-red-800 line-through dark:bg-red-900/30 dark:border-red-700 dark:text-red-200';
  }
  return `${c} ${plan ? 'border-dashed italic' : ''} inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-xs`;
}

export default function EditorNiveis({
  grupos, valor, base, modo, onChange, filtroInicialSoComAcesso = true, buscaInicial = '', semAbrirFechar = false,
}: {
  grupos: ModuloAcessos[];
  valor: Set<number>;
  base: Set<number> | null;
  modo: Modo;
  /** Sem onChange = só leitura. */
  onChange?: (novo: Set<number>, tela: TelaAcessos | null) => void;
  filtroInicialSoComAcesso?: boolean;
  buscaInicial?: string;
  /** Esconde "abrir todos / fechar todos" (ex.: um menu só, no modal). */
  semAbrirFechar?: boolean;
}) {
  const editavel = !!onChange;
  const [busca, setBusca] = useState(buscaInicial);
  const [soComAcesso, setSoComAcesso] = useState(filtroInicialSoComAcesso);
  const [abertas, setAbertas] = useState<Set<string>>(new Set()); // telas com ações à mostra
  const [extras, setExtras] = useState<Set<string>>(new Set()); // telas trazidas pelo "+ Liberar outra tela"
  const [fechados, setFechados] = useState<Set<string>>(new Set());
  const [picker, setPicker] = useState('');
  const [pickerAberto, setPickerAberto] = useState(false);

  const temAcesso = (t: TelaAcessos) => t.acoes.some((a) => valor.has(a.id) || base?.has(a.id));
  const filtro = busca.trim().toUpperCase();
  const visivel = (t: TelaAcessos) => {
    if (soComAcesso && !temAcesso(t) && !extras.has(t.path)) return false;
    if (!filtro) return true;
    return t.nome.toUpperCase().includes(filtro) || t.modulo.toUpperCase().includes(filtro)
      || t.acoes.some((a) => a.nome.toUpperCase().includes(filtro) || (a.siglas || []).some((s) => s.includes(filtro)));
  };

  const opcoesPicker = useMemo(() => {
    const b = picker.trim().toUpperCase();
    const todas = grupos.flatMap((g) => g.telas).filter((t) => !temAcesso(t) && !extras.has(t.path));
    return (b ? todas.filter((t) => `${t.modulo} ${t.nome}`.toUpperCase().includes(b)) : todas).slice(0, 30);
  }, [picker, grupos, valor, base, extras]); // eslint-disable-line react-hooks/exhaustive-deps

  const alternarSet = (s: Set<string>, k: string) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; };

  const definirNivel = (t: TelaAcessos, n: Nivel) => {
    if (!onChange) return;
    if (n === 'P') { setAbertas((s) => new Set(s).add(t.path)); return; }
    onChange(trocarTela(valor, t, doNivel(t, n)), t);
  };

  const definirModulo = (g: ModuloAcessos, n: 0 | 1 | 2 | 3) => {
    if (!onChange) return;
    let novo = valor;
    for (const t of g.telas) novo = trocarTela(novo, t, doNivel(t, n));
    onChange(novo, null);
  };

  const liberarTela = (t: TelaAcessos) => {
    setExtras((s) => new Set(s).add(t.path));
    setPicker('');
    setPickerAberto(false);
    if (onChange) onChange(trocarTela(valor, t, doNivel(t, 1)), t);
  };

  const linhas = grupos
    .map((g) => ({ g, telas: g.telas.filter(visivel) }))
    .filter((x) => x.telas.length > 0);

  return (
    <div className="flex flex-col gap-2 min-h-0 h-full">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 absolute left-2 top-1/2 -translate-y-1/2 text-gray-400" />
          <input className="w-full pl-8 pr-2 py-1.5 border rounded text-sm dark:bg-zinc-700 dark:border-zinc-600"
            placeholder="Buscar tela, ação ou sigla" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        <label className="flex items-center gap-1 text-sm">
          <input type="checkbox" checked={soComAcesso} onChange={(e) => setSoComAcesso(e.target.checked)} />
          só telas com acesso
        </label>
        {editavel && modo === 'usuario' && (
          <div className="relative">
            <button type="button" className="flex items-center gap-1 px-3 py-1.5 rounded border text-sm text-blue-700 border-blue-300 dark:text-blue-300 dark:border-blue-700"
              onClick={() => setPickerAberto((v) => !v)}>
              <Plus className="w-4 h-4" /> Liberar outra tela
            </button>
            {pickerAberto && (
              <div className="absolute right-0 z-30 mt-1 w-96 bg-white dark:bg-zinc-800 border rounded shadow-lg p-2 dark:border-zinc-600">
                <input autoFocus className="w-full px-2 py-1.5 border rounded text-sm dark:bg-zinc-700 dark:border-zinc-600"
                  placeholder="Buscar tela que ele ainda não tem" value={picker} onChange={(e) => setPicker(e.target.value)} />
                <div className="max-h-72 overflow-auto mt-1">
                  {opcoesPicker.map((t) => (
                    <button key={t.path} type="button" className="block w-full text-left px-2 py-1 text-sm hover:bg-gray-100 dark:hover:bg-zinc-700"
                      onClick={() => liberarTela(t)}>
                      <span className="text-gray-500">{t.modulo} ›</span> {t.nome}
                    </button>
                  ))}
                  {!opcoesPicker.length && <div className="text-xs text-gray-500 p-2">Nenhuma tela.</div>}
                </div>
                <div className="text-[11px] text-gray-500 mt-1">A tela entra em Consulta; depois ajuste o nível.</div>
              </div>
            )}
          </div>
        )}
        {!semAbrirFechar && <>
          <button className="text-xs text-blue-600 hover:underline" onClick={() => setFechados(new Set())}>abrir todos</button>
          <button className="text-xs text-blue-600 hover:underline" onClick={() => setFechados(new Set(grupos.map((g) => g.modulo)))}>fechar todos</button>
        </>}
      </div>

      <div className="flex-1 min-h-0 overflow-auto border rounded-lg dark:border-zinc-700">
        {!linhas.length && <div className="p-6 text-sm text-gray-500">Nenhuma tela {soComAcesso ? 'com acesso' : ''} {filtro ? 'para a busca' : ''}.</div>}
        {linhas.map(({ g, telas }) => {
          const fechado = fechados.has(g.modulo);
          const comAcesso = g.telas.filter((t) => t.acoes.some((a) => valor.has(a.id))).length;
          return (
            <div key={g.modulo} className="border-b last:border-b-0 dark:border-zinc-700">
              <div className="flex flex-wrap items-center gap-3 px-3 py-1.5 bg-blue-50 dark:bg-blue-950/30 sticky top-0 z-10">
                <button className="flex items-center gap-1 font-semibold text-sm" onClick={() => setFechados((s) => alternarSet(s, g.modulo))}>
                  {fechado ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  {g.modulo}
                </button>
                <span className="text-xs text-gray-500">{comAcesso} de {plural(g.telas.length, 'tela', 'telas')} com acesso</span>
                {editavel && modo === 'perfil' && (
                  <span className="ml-auto flex items-center gap-1 text-xs">
                    <span className="text-gray-500 mr-1">Todas as telas:</span>
                    {([0, 1, 2, 3] as const).map((n) => (
                      <button key={n} className="px-2 py-0.5 rounded border border-blue-200 text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:text-blue-300 dark:hover:bg-blue-900/40"
                        onClick={() => definirModulo(g, n)}>{nomeNivel(n)}</button>
                    ))}
                  </span>
                )}
              </div>
              {!fechado && telas.map((t) => {
                const nv = nivelDe(t, valor);
                const nb = base ? nivelDe(t, base) : null;
                const difere = base ? t.acoes.some((a) => valor.has(a.id) !== base.has(a.id)) : false;
                const mostraAcoes = nv === 'P' || abertas.has(t.path);
                const nSens = t.acoes.filter((a) => a.sensivel && valor.has(a.id)).length;
                return (
                  <div key={t.path} className={`px-3 py-2 pl-8 border-t dark:border-zinc-800 ${difere && modo === 'usuario' ? 'bg-amber-50/60 dark:bg-amber-900/10' : ''}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="min-w-[220px] flex-1">
                        <div className="text-sm font-medium" title={t.path}>{t.nome}</div>
                        <div className="flex flex-wrap items-center gap-1 mt-0.5">
                          {difere && modo === 'usuario' && <span className={CHIP.dif}>diferente do perfil{nb !== null ? ` (perfil: ${nomeNivel(nb)})` : ''}</span>}
                          {difere && modo === 'perfil' && <span className={CHIP.dif}>alterada (era {nomeNivel(nb ?? 0)})</span>}
                          {nSens > 0 && <span className={CHIP.sens}>{plural(nSens, 'sensível', 'sensíveis')}</span>}
                          {difere && modo === 'usuario' && editavel && base && (
                            <button className="text-xs text-blue-600 hover:underline"
                              onClick={() => onChange!(trocarTela(valor, t, t.acoes.filter((a) => base.has(a.id)).map((a) => a.id)), t)}>
                              Voltar ao do perfil
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap rounded-lg border dark:border-zinc-600 overflow-hidden">
                        {niveisDaTela(t).map((n) => {
                          const ativo = n.v === nv;
                          const doBase = nb !== null && n.v === nb && nb !== nv;
                          return (
                            <button key={String(n.v)} type="button" title={n.dica} disabled={!editavel && !ativo}
                              onClick={() => definirNivel(t, n.v)}
                              className={`px-2.5 py-1 text-xs border-r last:border-r-0 dark:border-zinc-600 ${ativo
                                ? (n.v === 0 ? 'bg-gray-600 text-white' : 'bg-blue-600 text-white')
                                : 'bg-white text-gray-700 hover:bg-gray-100 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700'}
                                ${doBase ? 'outline outline-2 outline-dashed outline-amber-500 -outline-offset-2' : ''} ${!editavel ? 'cursor-default' : ''}`}>
                              {n.txt}
                            </button>
                          );
                        })}
                      </div>
                      <button className="text-xs text-blue-600 hover:underline w-20 text-right" onClick={() => setAbertas((s) => alternarSet(s, t.path))}>
                        {mostraAcoes ? 'ocultar ações' : `ações (${t.acoes.filter((a) => valor.has(a.id)).length}/${t.acoes.length})`}
                      </button>
                    </div>
                    {mostraAcoes && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {t.acoes.map((a) => {
                          const on = valor.has(a.id);
                          const naBase = base ? base.has(a.id) : null;
                          const marca = naBase === null || on === naBase ? ''
                            : on ? (modo === 'usuario' ? 'extra' : 'nova') : (modo === 'usuario' ? 'retirada' : 'sai');
                          return (
                            <button key={a.id} type="button" disabled={!editavel}
                              title={`${a.descricao || a.nome}${a.existe_na_tela ? '' : ' (planejada: a tela ainda não tem)'}${a.chave === 'ver' ? ' — desmarcar tira a tela inteira' : ''}`}
                              className={estiloPill(on, naBase, !a.existe_na_tela)}
                              onClick={() => onChange?.(alternarAcao(valor, t, a), t)}>
                              <input type="checkbox" readOnly checked={on} className="h-3.5 w-3.5 pointer-events-none" tabIndex={-1} />
                              <span className={a.sensivel ? 'font-semibold' : ''}>{a.nome}</span>
                              {marca && <span className="text-[10px] uppercase opacity-80">{marca}</span>}
                              {a.sensivel && <span className={CHIP.sens}>sensível</span>}
                              {!a.existe_na_tela && <span className={CHIP.plan}>planejada</span>}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-3 text-[11px] text-gray-500">
        {NIVEIS.map((n) => <span key={String(n.v)}><b>{n.txt}</b>: {n.dica}</span>)}
      </div>
    </div>
  );
}

export type { AcaoCatalogo };
