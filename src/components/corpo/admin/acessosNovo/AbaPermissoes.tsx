/**
 * Permissões (só consulta): o catálogo de ações por tela, com o código, a sigla antiga do Delphi,
 * o que faz, o nível em que entra e os perfis que têm. Criar ou mudar permissão é no código
 * (migrations do catálogo), não aqui.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import api from '@/components/services/api';
import type { AcaoCatalogo } from './MatrizAcoes';
import type { PerfilResumo } from './AbaPerfis';
import { agruparTelas, nivelDe, nomeNivel, plural } from './niveis';

const inp = 'px-2 py-1.5 border rounded text-sm dark:bg-zinc-700 dark:border-zinc-600';
const chip = 'text-[11px] px-1.5 py-0.5 rounded';
const NIVEL_TXT: Record<number, string> = { 1: 'Consulta', 2: 'Uso', 3: 'Completo' };

export default function AbaPermissoes({ catalogo, perfis }: { catalogo: AcaoCatalogo[]; perfis: PerfilResumo[] }) {
  const [mapa, setMapa] = useState<Record<number, number[]> | null>(null);
  const [erro, setErro] = useState('');
  const [perfilId, setPerfilId] = useState<number | null>(null);
  const [modulo, setModulo] = useState('');
  const [busca, setBusca] = useState('');
  const [soSens, setSoSens] = useState(false);
  const [todas, setTodas] = useState(false);

  useEffect(() => {
    api.get('/api/acessos/perfis', { params: { mapa: 1 } })
      .then((r) => setMapa(r.data.data || {}))
      .catch((e) => setErro(e?.response?.data?.error || e.message));
  }, []);

  const grupos = useMemo(() => agruparTelas(catalogo), [catalogo]);
  const nomePerfil = useMemo(() => new Map(perfis.map((p) => [p.id, p.nome])), [perfis]);
  const doPerfil = useMemo(() => {
    if (!perfilId || !mapa) return null;
    return new Set(Object.entries(mapa).filter(([, ps]) => ps.includes(perfilId)).map(([id]) => Number(id)));
  }, [perfilId, mapa]);

  const b = busca.trim().toUpperCase();
  const resultado = useMemo(() => {
    let nTot = 0, nSens = 0, nSigla = 0;
    const telas = grupos
      .filter((g) => !modulo || g.modulo === modulo)
      .flatMap((g) => g.telas)
      .map((t) => {
        const acoes = t.acoes.filter((a) => {
          if (soSens && !a.sensivel) return false;
          if (doPerfil && !todas && !doPerfil.has(a.id)) return false;
          if (!b) return true;
          return `${t.modulo} ${t.nome} ${a.nome} ${a.chave} ${a.descricao || ''} ${(a.siglas || []).join(' ')}`.toUpperCase().includes(b);
        });
        acoes.forEach((a) => { nTot++; if (a.sensivel) nSens++; if (a.siglas?.length) nSigla++; });
        return { t, acoes, nivelPerfil: doPerfil ? nivelDe(t, doPerfil) : null };
      })
      .filter((x) => x.acoes.length > 0);
    return { telas, nTot, nSens, nSigla };
  }, [grupos, modulo, soSens, doPerfil, todas, b]);

  if (erro) return <div className="text-red-600 text-sm">{erro}</div>;
  if (!mapa) return <Loader2 className="w-5 h-5 animate-spin" />;

  return (
    <div className="flex flex-col gap-2 h-full min-h-0">
      <div className="flex flex-wrap items-center gap-2">
        <select className={inp} value={perfilId ?? ''} onChange={(e) => setPerfilId(e.target.value ? Number(e.target.value) : null)}>
          <option value="">Todos os perfis</option>
          {perfis.filter((p) => p.ativo).map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
        </select>
        <select className={inp} value={modulo} onChange={(e) => setModulo(e.target.value)}>
          <option value="">Todos os módulos</option>
          {grupos.map((g) => <option key={g.modulo} value={g.modulo}>{g.modulo}</option>)}
        </select>
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 absolute left-2 top-1/2 -translate-y-1/2 text-gray-400" />
          <input className={`${inp} w-full pl-8`} placeholder="Buscar tela, ação, código ou sigla" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={soSens} onChange={(e) => setSoSens(e.target.checked)} /> só sensíveis</label>
        {perfilId && (
          <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={todas} onChange={(e) => setTodas(e.target.checked)} /> mostrar também as que ele não tem</label>
        )}
      </div>
      <div className="text-xs text-gray-500">
        {plural(resultado.nTot, 'permissão', 'permissões')} em {plural(resultado.telas.length, 'tela', 'telas')} · {plural(resultado.nSens, 'sensível', 'sensíveis')} · {resultado.nSigla} com sigla antiga do Delphi.
        {' '}Só consulta: permissão nova ou alterada entra pelo código.
      </div>
      <div className="flex-1 min-h-0 overflow-auto border rounded-lg dark:border-zinc-700">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10 bg-gray-100 dark:bg-zinc-800">
            <tr>
              <th className="text-left px-3 py-2">Ação</th>
              <th className="text-left px-2 py-2">Código</th>
              <th className="text-left px-2 py-2">Sigla antiga</th>
              <th className="text-left px-2 py-2">O que faz</th>
              <th className="text-left px-2 py-2">Entra no nível</th>
              <th className="text-left px-2 py-2">{perfilId ? 'Este perfil' : 'Perfis que têm'}</th>
            </tr>
          </thead>
          <tbody>
            {resultado.telas.map(({ t, acoes, nivelPerfil }) => (
              <React.Fragment key={t.path}>
                <tr className="bg-blue-50 dark:bg-blue-950/30 border-t dark:border-zinc-700">
                  <td colSpan={6} className="px-3 py-1.5">
                    <span className="text-gray-500 text-xs">{t.modulo} › </span>
                    <span className="font-semibold">{t.nome}</span>
                    <span className="text-xs text-gray-400 ml-2">{t.path}</span>
                    {nivelPerfil !== null && <span className="ml-3 text-xs px-2 py-0.5 rounded bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-200">nível no perfil: {nomeNivel(nivelPerfil)}</span>}
                  </td>
                </tr>
                {acoes.map((a) => {
                  const ps = mapa[a.id] || [];
                  const tem = perfilId ? ps.includes(perfilId) : null;
                  return (
                    <tr key={a.id} className={`border-t dark:border-zinc-800 ${tem === false ? 'opacity-50' : ''}`}>
                      <td className="px-3 py-1.5 pl-6">
                        <span className={`${a.sensivel ? 'font-semibold' : ''} ${a.existe_na_tela ? '' : 'italic'}`}>{a.nome}</span>
                        {a.sensivel && <span className={`${chip} ml-1 bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200`}>sensível</span>}
                        {!a.existe_na_tela && <span className={`${chip} ml-1 bg-gray-100 text-gray-700 dark:bg-zinc-700 dark:text-zinc-200`}>planejada</span>}
                      </td>
                      <td className="px-2 font-mono text-xs">{a.chave}</td>
                      <td className="px-2 font-mono text-xs">{a.siglas?.length ? a.siglas.join(', ') : '—'}</td>
                      <td className="px-2 text-xs text-gray-600 dark:text-zinc-300">{a.descricao || '—'}</td>
                      <td className="px-2 text-xs">{a.existe_na_tela ? NIVEL_TXT[a.nivel ?? 2] : 'só Personalizado'}</td>
                      <td className="px-2 text-xs">
                        {tem !== null ? (tem ? 'tem' : 'não tem')
                          : ps.length ? ps.map((id) => nomePerfil.get(id)).filter(Boolean).join(', ') : <span className="text-gray-400">nenhum</span>}
                      </td>
                    </tr>
                  );
                })}
              </React.Fragment>
            ))}
          </tbody>
        </table>
        {!resultado.telas.length && <div className="p-6 text-sm text-gray-500">Nenhuma permissão para os filtros.</div>}
      </div>
    </div>
  );
}
