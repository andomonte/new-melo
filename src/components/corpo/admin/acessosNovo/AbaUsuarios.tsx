import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Power, Save, Trash2, UserPlus, X } from 'lucide-react';
import api from '@/components/services/api';
import { useToast } from '@/hooks/use-toast';
import ConfirmationModal from '@/components/common/ConfirmationModal';
import MatrizAcoes, { AcaoCatalogo, LegendaOrigem, Origem } from './MatrizAcoes';
import type { PerfilResumo } from './AbaPerfis';

type UsuarioLista = {
  login: string; nome: string; no_modelo_novo: boolean; usa_acesso_novo: boolean; codusr_delphi: string | null;
  perfis_novos: string | null; perfis_atuais: string | null; filiais: string | null; excecoes: number;
};
type Ficha = {
  login: string; nome: string; no_modelo_novo: boolean; usa_acesso_novo: boolean; codusr_delphi: string | null;
  ativado_em: string | null; ativado_por: string | null;
  filiais: { codigo_filial: number; nome_filial: string | null; perfil_id: number | null; perfil_atual: string | null }[];
  excecoes: {
    id: number; acao_id: number; codigo_filial: number | null; efeito: 'PERMITIR' | 'NEGAR'; motivo: string;
    valido_ate: string | null; criado_por: string | null; modulo: string; tela_nome: string; acao_nome: string; vencida: boolean;
  }[];
};

const inp = 'px-2 py-1.5 border rounded text-sm dark:bg-zinc-700 dark:border-zinc-600';
const erroMsg = (e: any) => e?.response?.data?.error || e?.message || 'Erro';
// DATE do PG chega como 'YYYY-MM-DD...': formatar sem new Date() (evita voltar um dia pelo fuso).
const dataBR = (s: string | null) => (s ? String(s).slice(0, 10).split('-').reverse().join('/') : '');

export default function AbaUsuarios({
  catalogo, perfis, podeEditar, podeAtivar, loginAtual,
}: {
  catalogo: AcaoCatalogo[]; perfis: PerfilResumo[]; podeEditar: boolean; podeAtivar: boolean; loginAtual: string;
}) {
  const { toast } = useToast();
  const [lista, setLista] = useState<UsuarioLista[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [busca, setBusca] = useState('');
  const [situacao, setSituacao] = useState('');
  const [perfilFiltro, setPerfilFiltro] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const [novoAberto, setNovoAberto] = useState(false);

  const carregarLista = async () => {
    setCarregando(true);
    try {
      setLista((await api.get('/api/acessos/usuarios')).data.data);
    } catch (e) {
      toast({ title: 'Não foi possível listar os usuários', description: erroMsg(e), variant: 'destructive' });
    } finally {
      setCarregando(false);
    }
  };
  useEffect(() => { carregarLista(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const filtrada = lista.filter((u) => {
    const b = busca.trim().toUpperCase();
    if (b && !u.login.toUpperCase().includes(b) && !(u.nome || '').toUpperCase().includes(b) && !(u.codusr_delphi || '').includes(b)) return false;
    if (situacao === 'ligado' && !u.usa_acesso_novo) return false;
    if (situacao === 'novo' && (!u.no_modelo_novo || u.usa_acesso_novo)) return false;
    if (situacao === 'fora' && u.no_modelo_novo) return false;
    if (perfilFiltro && !(u.perfis_novos || '').split(', ').includes(perfilFiltro)) return false;
    return true;
  });

  return (
    <div className="flex gap-4 min-h-0 h-full">
      <div className={`${sel ? 'w-[420px]' : 'flex-1'} flex-shrink-0 flex flex-col gap-2 min-h-0`}>
        <div className="flex flex-wrap gap-2">
          <input className={`${inp} flex-1 min-w-[140px]`} placeholder="Login, nome ou código Delphi" value={busca} onChange={(e) => setBusca(e.target.value)} />
          <select className={inp} value={situacao} onChange={(e) => setSituacao(e.target.value)}>
            <option value="">Todos</option>
            <option value="ligado">Acesso novo ligado</option>
            <option value="novo">No modelo novo, desligado</option>
            <option value="fora">Fora do modelo novo</option>
          </select>
          <select className={inp} value={perfilFiltro} onChange={(e) => setPerfilFiltro(e.target.value)}>
            <option value="">Qualquer perfil</option>
            {perfis.map((p) => <option key={p.id} value={p.nome}>{p.nome}</option>)}
          </select>
          {podeEditar && (
            <button className="flex items-center gap-1 px-3 py-1.5 rounded bg-blue-600 text-white text-sm" onClick={() => setNovoAberto(true)}>
              <UserPlus className="w-4 h-4" /> Novo usuário
            </button>
          )}
        </div>
        <div className="text-xs text-gray-500">{filtrada.length} usuário(s)</div>
        <div className="overflow-auto border rounded-lg dark:border-zinc-700 flex-1">
          {carregando ? <Loader2 className="w-5 h-5 animate-spin m-4" /> : (
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-gray-100 dark:bg-zinc-800">
                <tr>
                  <th className="text-left px-2 py-1.5">Usuário</th>
                  <th className="text-left px-2 py-1.5">Perfil novo</th>
                  {!sel && <th className="text-left px-2 py-1.5">Perfil hoje</th>}
                  {!sel && <th className="text-left px-2 py-1.5">Filiais</th>}
                  <th className="text-center px-2 py-1.5">Acesso novo</th>
                </tr>
              </thead>
              <tbody>
                {filtrada.map((u) => (
                  <tr key={u.login} onClick={() => setSel(u.login)}
                    className={`border-t dark:border-zinc-800 cursor-pointer ${sel === u.login ? 'bg-blue-100 dark:bg-blue-900/40' : 'hover:bg-gray-50 dark:hover:bg-zinc-800'}`}>
                    <td className="px-2 py-1.5"><div className="font-medium">{u.login}</div>
                      <div className="text-xs text-gray-500">{u.nome}{u.codusr_delphi ? ` · Delphi ${u.codusr_delphi}` : ''}</div></td>
                    <td className="px-2 py-1.5 text-xs">{u.perfis_novos || <span className="text-gray-400">fora do modelo novo</span>}
                      {u.excecoes ? <span className="ml-1 text-amber-600">({u.excecoes} exc.)</span> : null}</td>
                    {!sel && <td className="px-2 py-1.5 text-xs">{u.perfis_atuais}</td>}
                    {!sel && <td className="px-2 py-1.5 text-xs">{u.filiais}</td>}
                    <td className="px-2 py-1.5 text-center">
                      {u.usa_acesso_novo
                        ? <span className="text-xs px-2 py-0.5 rounded bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200">ligado</span>
                        : <span className="text-xs text-gray-400">desligado</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
      {novoAberto && (
        <NovoUsuario perfis={perfis} podeAtivar={podeAtivar} onFechar={() => setNovoAberto(false)}
          onCriado={async (login) => { setNovoAberto(false); await carregarLista(); setSel(login); }} />
      )}
      {sel && (
        <FichaUsuario key={sel} login={sel} catalogo={catalogo} perfis={perfis} podeEditar={podeEditar} podeAtivar={podeAtivar}
          loginAtual={loginAtual} onFechar={() => setSel(null)} onAlterado={carregarLista} />
      )}
    </div>
  );
}

function FichaUsuario({
  login, catalogo, perfis, podeEditar, podeAtivar, loginAtual, onFechar, onAlterado,
}: {
  login: string; catalogo: AcaoCatalogo[]; perfis: PerfilResumo[]; podeEditar: boolean; podeAtivar: boolean;
  loginAtual: string; onFechar: () => void; onAlterado: () => void;
}) {
  const { toast } = useToast();
  const [f, setF] = useState<Ficha | null>(null);
  const [perfisFilial, setPerfisFilial] = useState<Record<number, number | null>>({});
  const [salvando, setSalvando] = useState(false);
  const [confirmarChave, setConfirmarChave] = useState(false);
  const [inclusao, setInclusao] = useState<{ perfil_id: string; codusr: string }>({ perfil_id: '', codusr: '' });
  const [filialEfetivo, setFilialEfetivo] = useState<number | null>(null);
  const [origem, setOrigem] = useState<Map<number, Origem> | null>(null);
  const [exc, setExc] = useState({ busca: '', acao_id: 0, efeito: 'PERMITIR', codigo_filial: '', motivo: '', valido_ate: '' });
  const motivoRef = useRef<HTMLInputElement>(null);
  const novaExcecaoRef = useRef<HTMLDivElement>(null);

  const carregar = async () => {
    try {
      const d: Ficha = (await api.get('/api/acessos/usuarios', { params: { login } })).data.data;
      setF(d);
      setPerfisFilial(Object.fromEntries(d.filiais.map((x) => [x.codigo_filial, x.perfil_id])));
      setFilialEfetivo((v) => v ?? d.filiais.find((x) => x.perfil_id)?.codigo_filial ?? d.filiais[0]?.codigo_filial ?? null);
      setInclusao({ perfil_id: '', codusr: d.codusr_delphi || '' });
    } catch (e) {
      toast({ title: 'Não foi possível abrir o usuário', description: erroMsg(e), variant: 'destructive' });
    }
  };
  useEffect(() => { carregar(); }, [login]); // eslint-disable-line react-hooks/exhaustive-deps

  const carregarEfetivo = async () => {
    if (!filialEfetivo || !f?.no_modelo_novo) { setOrigem(null); return; }
    try {
      const rows: { acao_id: number; origem: Origem }[] = (await api.get('/api/acessos/usuarios', { params: { login, filial: filialEfetivo } })).data.data;
      setOrigem(new Map(rows.map((r) => [r.acao_id, r.origem])));
    } catch {
      setOrigem(null);
    }
  };
  useEffect(() => { carregarEfetivo(); }, [filialEfetivo, f]); // eslint-disable-line react-hooks/exhaustive-deps

  const postar = async (corpo: Record<string, unknown>, ok: string) => {
    setSalvando(true);
    try {
      await api.post('/api/acessos/usuarios', { login, ...corpo });
      toast({ title: ok });
      await carregar();
      onAlterado();
      return true;
    } catch (e) {
      toast({ title: 'Não foi possível concluir', description: erroMsg(e), variant: 'destructive' });
      return false;
    } finally {
      setSalvando(false);
    }
  };

  /** Escolhe a ação da exceção: o efeito já vem certo (tem a ação → Negar; não tem → Permitir). */
  const escolherAcao = (a: AcaoCatalogo) => {
    const o = origem?.get(a.id);
    const tem = o === 'PERFIL' || o === 'PERMITIR';
    setExc((x) => ({ ...x, acao_id: a.id, busca: `${a.modulo} › ${a.tela_nome} › ${a.nome}`, efeito: tem ? 'NEGAR' : 'PERMITIR' }));
    setTimeout(() => {
      novaExcecaoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      motivoRef.current?.focus();
    }, 50);
  };
  const acaoEscolhida = exc.acao_id ? catalogo.find((a) => a.id === exc.acao_id) : undefined;
  const origemEscolhida = acaoEscolhida ? origem?.get(acaoEscolhida.id) : undefined;

  const perfisAlterados = !!f && f.filiais.some((x) => (perfisFilial[x.codigo_filial] ?? null) !== x.perfil_id);
  const acoesOpcoes = useMemo(() => {
    const b = exc.busca.trim().toUpperCase();
    if (b.length < 2) return [];
    return catalogo.filter((a) => `${a.modulo} ${a.tela_nome} ${a.nome}`.toUpperCase().includes(b)).slice(0, 40);
  }, [exc.busca, catalogo]);
  const telasVisiveis = useMemo(() => {
    if (!origem) return [];
    return catalogo.filter((a) => a.chave === 'ver' && (origem.get(a.id) === 'PERFIL' || origem.get(a.id) === 'PERMITIR'))
      .map((a) => `${a.modulo} › ${a.tela_nome}`);
  }, [origem, catalogo]);

  if (!f) return <div className="flex-1"><Loader2 className="w-5 h-5 animate-spin m-4" /></div>;

  return (
    <div className="flex-1 min-w-0 overflow-auto border rounded-lg p-4 space-y-4 dark:border-zinc-700">
      <div className="flex items-start gap-3">
        <div>
          <div className="text-lg font-semibold">{f.login} <span className="text-sm font-normal text-gray-500">{f.nome}</span></div>
          <div className="text-xs text-gray-500">
            {f.codusr_delphi ? `Código Delphi ${f.codusr_delphi}` : 'sem código Delphi'}
            {f.usa_acesso_novo && f.ativado_em ? ` · ligado em ${dataBR(f.ativado_em)} por ${f.ativado_por}` : ''}
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {f.no_modelo_novo && (
            <span className={`text-xs px-2 py-1 rounded ${f.usa_acesso_novo ? 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200' : 'bg-gray-100 dark:bg-zinc-700'}`}>
              Acesso novo {f.usa_acesso_novo ? 'LIGADO' : 'desligado'}
            </span>
          )}
          {f.no_modelo_novo && podeAtivar && f.login !== loginAtual && (
            <button className={`flex items-center gap-1 px-3 py-1.5 rounded text-sm text-white ${f.usa_acesso_novo ? 'bg-gray-600' : 'bg-green-600'}`}
              onClick={() => setConfirmarChave(true)} disabled={salvando}>
              <Power className="w-4 h-4" /> {f.usa_acesso_novo ? 'Desligar' : 'Ligar'}
            </button>
          )}
          <button onClick={onFechar} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
        </div>
      </div>

      {!f.no_modelo_novo ? (
        <div className="border rounded p-3 space-y-2 dark:border-zinc-700">
          <div className="text-sm">Este usuário ainda não está no modelo novo. Ao incluir, ele recebe o perfil escolhido em todas as suas filiais. O acesso dele só muda quando a chave for ligada.</div>
          {podeEditar && (
            <div className="flex flex-wrap items-end gap-2">
              <div><label className="text-xs text-gray-500">Perfil</label>
                <select className={inp} value={inclusao.perfil_id} onChange={(e) => setInclusao({ ...inclusao, perfil_id: e.target.value })}>
                  <option value="">—</option>
                  {perfis.filter((p) => p.ativo).map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
                </select></div>
              <div><label className="text-xs text-gray-500">Código Delphi (opcional)</label>
                <input className={`${inp} w-28`} value={inclusao.codusr} maxLength={10} onChange={(e) => setInclusao({ ...inclusao, codusr: e.target.value })} /></div>
              <button className="px-3 py-1.5 rounded bg-blue-600 text-white text-sm disabled:opacity-40" disabled={!inclusao.perfil_id || salvando}
                onClick={() => postar({ acao: 'incluir', perfil_id: Number(inclusao.perfil_id), codusr_delphi: inclusao.codusr }, 'Usuário incluído no modelo novo')}>
                Incluir no modelo novo
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          <section className="space-y-2">
            <h4 className="font-semibold text-sm">Perfil por filial</h4>
            <table className="text-sm">
              <thead><tr className="text-xs text-gray-500"><th className="text-left pr-4">Filial</th><th className="text-left pr-4">Perfil hoje (modelo atual)</th><th className="text-left">Perfil novo</th></tr></thead>
              <tbody>
                {f.filiais.map((x) => (
                  <tr key={x.codigo_filial}>
                    <td className="pr-4 py-1">{x.codigo_filial} {x.nome_filial || ''}</td>
                    <td className="pr-4 py-1 text-gray-500">{x.perfil_atual || '—'}</td>
                    <td className="py-1">
                      <select className={inp} disabled={!podeEditar} value={perfisFilial[x.codigo_filial] ?? ''}
                        onChange={(e) => setPerfisFilial({ ...perfisFilial, [x.codigo_filial]: e.target.value ? Number(e.target.value) : null })}>
                        <option value="">(sem perfil nesta filial)</option>
                        {perfis.filter((p) => p.ativo || p.id === x.perfil_id).map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {podeEditar && (
              <div className="flex gap-2">
                {f.filiais.length > 1 && (
                  <button className="px-3 py-1.5 rounded border text-sm dark:border-zinc-600"
                    onClick={() => {
                      const primeiro = perfisFilial[f.filiais[0].codigo_filial] ?? null;
                      setPerfisFilial(Object.fromEntries(f.filiais.map((x) => [x.codigo_filial, primeiro])));
                    }}>Aplicar o da 1ª filial a todas</button>
                )}
                <button className="flex items-center gap-1 px-3 py-1.5 rounded bg-blue-600 text-white text-sm disabled:opacity-40"
                  disabled={!perfisAlterados || salvando}
                  onClick={() => postar({ acao: 'perfis', itens: f.filiais.map((x) => ({ codigo_filial: x.codigo_filial, perfil_id: perfisFilial[x.codigo_filial] ?? null })) }, 'Perfis salvos')}>
                  <Save className="w-4 h-4" /> Salvar perfis
                </button>
              </div>
            )}
          </section>

          <section className="space-y-2">
            <h4 className="font-semibold text-sm">Exceções ({f.excecoes.length})</h4>
            {f.excecoes.length > 0 && (
              <div className="max-h-56 overflow-auto border rounded dark:border-zinc-700">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-gray-100 dark:bg-zinc-800"><tr>
                    <th className="text-left px-2 py-1">Ação</th><th className="px-2">Efeito</th><th className="px-2">Filial</th>
                    <th className="text-left px-2">Motivo</th><th className="px-2">Validade</th><th /></tr></thead>
                  <tbody>
                    {f.excecoes.map((e) => (
                      <tr key={e.id} className={`border-t dark:border-zinc-800 ${e.vencida ? 'opacity-50' : ''}`}>
                        <td className="px-2 py-1">{e.tela_nome} › {e.acao_nome}</td>
                        <td className={`px-2 text-center ${e.efeito === 'NEGAR' ? 'text-red-600' : 'text-blue-600'}`}>{e.efeito === 'NEGAR' ? 'negar' : 'permitir'}</td>
                        <td className="px-2 text-center">{e.codigo_filial ?? 'todas'}</td>
                        <td className="px-2" title={`criado por ${e.criado_por || '?'}`}>{e.motivo}</td>
                        <td className="px-2 text-center">{e.valido_ate ? `${dataBR(e.valido_ate)}${e.vencida ? ' (vencida)' : ''}` : '—'}</td>
                        <td className="px-2">{podeEditar && (
                          <button title="Remover" className="text-gray-400 hover:text-red-600" disabled={salvando}
                            onClick={() => window.confirm('Remover esta exceção?') && postar({ acao: 'remover-excecao', id: e.id }, 'Exceção removida')}>
                            <Trash2 className="w-4 h-4" />
                          </button>)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {podeEditar && (
              <div ref={novaExcecaoRef} className="border rounded p-2 space-y-2 dark:border-zinc-700">
                <div className="text-xs font-medium">Nova exceção <span className="font-normal text-gray-500">— escolha a ação aqui ou clique numa ação em &quot;Acesso efetivo&quot;, abaixo</span></div>
                <div className="relative">
                  <input className={`${inp} w-full`} placeholder="Buscar ação (tela ou nome da ação)" value={exc.busca}
                    onChange={(e) => setExc({ ...exc, busca: e.target.value, acao_id: 0 })} />
                  {acoesOpcoes.length > 0 && !exc.acao_id && (
                    <div className="absolute z-20 bg-white dark:bg-zinc-800 border rounded shadow max-h-52 overflow-auto w-full dark:border-zinc-600">
                      {acoesOpcoes.map((a) => (
                        <button key={a.id} className="block w-full text-left px-2 py-1 text-xs hover:bg-gray-100 dark:hover:bg-zinc-700"
                          onClick={() => escolherAcao(a)}>
                          {a.modulo} › {a.tela_nome} › <b>{a.nome}</b>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {acaoEscolhida && (
                  <div className="text-xs rounded px-2 py-1 bg-gray-50 dark:bg-zinc-900">
                    Hoje o usuário {origemEscolhida === 'PERFIL' ? <b className="text-green-700">TEM esta ação pelo perfil</b>
                      : origemEscolhida === 'PERMITIR' ? <b className="text-blue-700">TEM esta ação por exceção</b>
                      : origemEscolhida === 'NEGADA' ? <b className="text-red-700">já tem esta ação NEGADA</b>
                      : <b className="text-gray-700">NÃO tem esta ação</b>}
                    {' '}nesta filial. {exc.efeito === 'NEGAR' ? 'Negar tira a ação só dele; o perfil não muda.' : 'Permitir dá a ação só para ele; o perfil não muda.'}
                    {acaoEscolhida.chave === 'ver' && exc.efeito === 'NEGAR' ? ' Atenção: negar o Ver tira a tela inteira do menu dele.' : ''}
                  </div>
                )}
                <div className="grid grid-cols-1 md:grid-cols-[auto_auto_1fr] gap-2 items-end">
                  <select className={`${inp} font-medium ${exc.efeito === 'NEGAR' ? 'text-red-700' : 'text-blue-700'}`} value={exc.efeito} onChange={(e) => setExc({ ...exc, efeito: e.target.value })}>
                    <option value="PERMITIR">Permitir</option><option value="NEGAR">Negar</option>
                  </select>
                  <select className={inp} value={exc.codigo_filial} onChange={(e) => setExc({ ...exc, codigo_filial: e.target.value })}>
                    <option value="">Todas as filiais</option>
                    {f.filiais.map((x) => <option key={x.codigo_filial} value={x.codigo_filial}>{x.codigo_filial} {x.nome_filial || ''}</option>)}
                  </select>
                  <input ref={motivoRef} className={`${inp} w-full`} placeholder="Motivo (obrigatório)" value={exc.motivo} onChange={(e) => setExc({ ...exc, motivo: e.target.value })} />
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <div><label className="text-[10px] text-gray-500 block">Válida até (opcional)</label>
                    <input type="date" className={inp} value={exc.valido_ate} onChange={(e) => setExc({ ...exc, valido_ate: e.target.value })} /></div>
                  <button className="px-4 py-1.5 rounded bg-blue-600 text-white text-sm disabled:opacity-40"
                    disabled={!exc.acao_id || !exc.motivo.trim() || salvando}
                    onClick={async () => {
                      const ok = await postar({ acao: 'excecao', acao_id: exc.acao_id, efeito: exc.efeito, codigo_filial: exc.codigo_filial || null, motivo: exc.motivo, valido_ate: exc.valido_ate || null }, 'Exceção incluída');
                      if (ok) setExc({ busca: '', acao_id: 0, efeito: 'PERMITIR', codigo_filial: '', motivo: '', valido_ate: '' });
                    }}>{exc.efeito === 'NEGAR' ? 'Incluir exceção: negar' : 'Incluir exceção: permitir'}</button>
                  {exc.acao_id > 0 && !exc.motivo.trim() && <span className="text-xs text-amber-600 pb-2">Falta o motivo.</span>}
                </div>
              </div>
            )}
          </section>

          <section className="space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <h4 className="font-semibold text-sm">Acesso efetivo</h4>
              <select className={inp} value={filialEfetivo ?? ''} onChange={(e) => setFilialEfetivo(Number(e.target.value))}>
                {f.filiais.map((x) => <option key={x.codigo_filial} value={x.codigo_filial}>filial {x.codigo_filial} {x.nome_filial || ''}</option>)}
              </select>
              <LegendaOrigem />
            </div>
            <details>
              <summary className="cursor-pointer text-sm text-gray-600">Ver como o usuário: {telasVisiveis.length} tela(s) no menu</summary>
              <div className="flex flex-wrap gap-1 mt-2">
                {telasVisiveis.map((t) => <span key={t} className="text-xs px-2 py-0.5 rounded bg-gray-100 dark:bg-zinc-700">{t}</span>)}
              </div>
            </details>
            {origem && <MatrizAcoes catalogo={catalogo} marcadas={new Set()} origem={origem}
              onClicarAcao={podeEditar ? escolherAcao : undefined} />}
          </section>
        </>
      )}

      <ConfirmationModal
        isOpen={confirmarChave}
        onClose={() => setConfirmarChave(false)}
        onConfirm={async () => { setConfirmarChave(false); await postar({ acao: 'ativar', ligar: !f.usa_acesso_novo }, f.usa_acesso_novo ? 'Acesso novo desligado' : 'Acesso novo ligado'); }}
        title={f.usa_acesso_novo ? 'Desligar acesso novo' : 'Ligar acesso novo'}
        type="warning"
        loading={salvando}
        confirmText={f.usa_acesso_novo ? 'Desligar' : 'Ligar'}
        message={f.usa_acesso_novo
          ? `${f.login} volta ao acesso de hoje (${f.filiais.map((x) => x.perfil_atual).filter(Boolean).join(', ') || 'modelo atual'}) no próximo carregamento de página.`
          : `${f.login} passa a usar o perfil novo no próximo carregamento de página: o menu e as permissões mudam para o que aparece em "Acesso efetivo".`}
      />
    </div>
  );
}

/** Novo usuário direto no modelo novo (login, senha inicial = login, filiais, perfil). */
function NovoUsuario({
  perfis, podeAtivar, onFechar, onCriado,
}: {
  perfis: PerfilResumo[]; podeAtivar: boolean; onFechar: () => void; onCriado: (login: string) => void;
}) {
  const { toast } = useToast();
  const [filiais, setFiliais] = useState<{ codigo_filial: number; nome_filial: string }[]>([]);
  const [d, setD] = useState({ login: '', nome: '', perfil_id: '', codusr_delphi: '', codvend: '', ligar: podeAtivar });
  const [marcadas, setMarcadas] = useState<number[]>([]);
  const [salvando, setSalvando] = useState(false);
  useEffect(() => {
    api.get('/api/acessos/usuarios', { params: { filiais: 1 } })
      .then((r) => {
        const l = r.data.data || [];
        setFiliais(l);
        if (l.length === 1) setMarcadas([l[0].codigo_filial]);
      })
      .catch(() => setFiliais([]));
  }, []);
  const criar = async () => {
    setSalvando(true);
    try {
      const r = await api.post('/api/acessos/usuarios', {
        acao: 'novo', login: d.login, nome: d.nome, perfil_id: Number(d.perfil_id), filiais: marcadas,
        codusr_delphi: d.codusr_delphi, codvend: d.codvend, ligar: podeAtivar && d.ligar,
      });
      const login = r.data.data.login;
      toast({ title: `Usuário ${login} criado`, description: `Senha inicial: ${login} (em maiúsculas). Peça para trocar no primeiro acesso.` });
      onCriado(login);
    } catch (e) {
      toast({ title: 'Não foi possível criar o usuário', description: erroMsg(e), variant: 'destructive' });
    } finally {
      setSalvando(false);
    }
  };
  const ok = d.login.trim().length >= 3 && d.nome.trim().length >= 3 && d.perfil_id && marcadas.length > 0;
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center">
      <div className="bg-white dark:bg-zinc-800 rounded-lg p-4 w-[520px] space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">Novo usuário</h3>
          <button onClick={onFechar} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className="text-xs text-gray-500">Login</label>
            <input className={`${inp} w-full uppercase`} value={d.login} maxLength={30}
              onChange={(e) => setD({ ...d, login: e.target.value.toUpperCase().replace(/\s/g, '') })} /></div>
          <div><label className="text-xs text-gray-500">Nome</label>
            <input className={`${inp} w-full`} value={d.nome} onChange={(e) => setD({ ...d, nome: e.target.value.toUpperCase() })} /></div>
          <div className="col-span-2"><label className="text-xs text-gray-500">Perfil</label>
            <select className={`${inp} w-full`} value={d.perfil_id} onChange={(e) => setD({ ...d, perfil_id: e.target.value })}>
              <option value="">—</option>
              {perfis.filter((p) => p.ativo).map((p) => <option key={p.id} value={p.id}>{p.nome}{p.setor ? ` (${p.setor})` : ''}</option>)}
            </select></div>
          <div className="col-span-2"><label className="text-xs text-gray-500">Filiais (o mesmo perfil em todas; dá para trocar por filial depois)</label>
            <div className="flex flex-wrap gap-3 mt-1">
              {filiais.map((f) => (
                <label key={f.codigo_filial} className="flex items-center gap-1 text-sm">
                  <input type="checkbox" checked={marcadas.includes(f.codigo_filial)}
                    onChange={(e) => setMarcadas((m) => (e.target.checked ? [...m, f.codigo_filial] : m.filter((x) => x !== f.codigo_filial)))} />
                  {f.codigo_filial} {f.nome_filial}
                </label>
              ))}
            </div></div>
          <div><label className="text-xs text-gray-500">Código Delphi (opcional)</label>
            <input className={`${inp} w-full`} value={d.codusr_delphi} maxLength={10} onChange={(e) => setD({ ...d, codusr_delphi: e.target.value.trim() })} /></div>
          <div><label className="text-xs text-gray-500">Código de vendedor (opcional)</label>
            <input className={`${inp} w-full`} value={d.codvend} maxLength={10} onChange={(e) => setD({ ...d, codvend: e.target.value.trim() })} /></div>
        </div>
        {podeAtivar && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={d.ligar} onChange={(e) => setD({ ...d, ligar: e.target.checked })} />
            Já ligar o acesso novo (recomendado: o usuário novo não tem acesso no modelo de hoje)
          </label>
        )}
        <div className="text-xs text-gray-500">
          A senha inicial é o próprio login, em maiúsculas. Armazéns e vínculos de comprador e operador de caixa continuam na tela Acessos › Usuários.
        </div>
        <div className="flex justify-end gap-2">
          <button className="px-3 py-1.5 rounded border text-sm dark:border-zinc-600" onClick={onFechar}>Cancelar</button>
          <button className="px-3 py-1.5 rounded bg-blue-600 text-white text-sm disabled:opacity-40" disabled={!ok || salvando} onClick={criar}>
            {salvando ? 'Criando...' : 'Criar usuário'}
          </button>
        </div>
      </div>
    </div>
  );
}
