import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Power, Save, Undo2, UserPlus, X } from 'lucide-react';
import api from '@/components/services/api';
import { useToast } from '@/hooks/use-toast';
import ConfirmationModal from '@/components/common/ConfirmationModal';
import { mostrarAlerta } from '@/components/common/AlertaCentralGlobal';
import { useConfirmarSalvar } from '@/hooks/useConfirmarSalvar';
import type { AcaoCatalogo } from './MatrizAcoes';
import PainelAcessos from './PainelAcessos';
import ModalSalvarAcesso from './ModalSalvarAcesso';
import { TelaAcessos, agruparTelas, linhasMudanca, plural } from './niveis';
import type { PerfilResumo } from './AbaPerfis';

type UsuarioLista = {
  login: string; nome: string; no_modelo_novo: boolean; usa_acesso_novo: boolean; codusr_delphi: string | null;
  perfis_novos: string | null; perfis_atuais: string | null; filiais: string | null; excecoes: number;
};
type Ficha = {
  login: string; nome: string; no_modelo_novo: boolean; usa_acesso_novo: boolean; codusr_delphi: string | null;
  ativado_em: string | null; ativado_por: string | null;
  filiais: {
    codigo_filial: number; nome_filial: string | null; perfil_id: number | null; perfil_atual: string | null; codusr_delphi: string | null;
    codvend: string | null; codcomprador: string | null; cod_conta: string | null;
  }[];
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

type Exc = { efeito: 'PERMITIR' | 'NEGAR'; motivo: string; valido_ate: string | null; vencida: boolean; criado_por: string | null; nova?: boolean };

/** Perfil mais usado nas filiais (o modelo é um perfil por usuário; o legado podia variar). */
function perfilPrincipal(f: Ficha): number | null {
  const c = new Map<number, number>();
  f.filiais.forEach((x) => { if (x.perfil_id) c.set(x.perfil_id, (c.get(x.perfil_id) || 0) + 1); });
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

function excecoesIniciais(f: Ficha) {
  const m = new Map<number, Exc>();
  for (const e of f.excecoes) {
    m.set(e.acao_id, {
      efeito: e.efeito, motivo: e.motivo, valido_ate: e.valido_ate ? String(e.valido_ate).slice(0, 10) : null,
      vencida: e.vencida, criado_por: e.criado_por,
    });
  }
  return m;
}

/** Acesso efetivo: perfil + exceções em vigor (vencida não conta). */
function efetivo(perfil: Set<number>, exc: Map<number, Exc>) {
  const s = new Set(perfil);
  exc.forEach((e, id) => {
    if (e.vencida) return;
    if (e.efeito === 'PERMITIR') s.add(id); else s.delete(id);
  });
  return s;
}

/** Exceção que não muda nada com este perfil (permitir o que ele já dá / negar o que ele não dá). */
const semEfeito = (perfil: Set<number>, id: number, e: Exc) => (e.efeito === 'PERMITIR') === perfil.has(id);

function FichaUsuario({
  login, catalogo, perfis, podeEditar, podeAtivar, loginAtual, onFechar, onAlterado,
}: {
  login: string; catalogo: AcaoCatalogo[]; perfis: PerfilResumo[]; podeEditar: boolean; podeAtivar: boolean;
  loginAtual: string; onFechar: () => void; onAlterado: () => void;
}) {
  const { toast } = useToast();
  const { pedirConfirmacao, ConfirmacaoSalvarModal } = useConfirmarSalvar();
  const grupos = useMemo(() => agruparTelas(catalogo), [catalogo]);
  const porId = useMemo(() => new Map(catalogo.map((a) => [a.id, a])), [catalogo]);
  const [f, setF] = useState<Ficha | null>(null);
  const [perfilId, setPerfilId] = useState<number | null>(null);
  const [filiaisSel, setFiliaisSel] = useState<number[]>([]);
  const [exc, setExc] = useState<Map<number, Exc>>(new Map());
  const [acoesPerfil, setAcoesPerfil] = useState<Record<number, Set<number>>>({});
  const [salvando, setSalvando] = useState(false);
  const [confirmarChave, setConfirmarChave] = useState(false);
  const [confirmarSalvar, setConfirmarSalvar] = useState(false);
  const [delphi, setDelphi] = useState<Record<number, string>>({});
  const [vinc, setVinc] = useState<Record<number, VinculoFicha>>({});

  const carregar = async () => {
    try {
      const d: Ficha = (await api.get('/api/acessos/usuarios', { params: { login } })).data.data;
      setF(d);
      setPerfilId(perfilPrincipal(d));
      setFiliaisSel(d.no_modelo_novo ? d.filiais.filter((x) => x.perfil_id).map((x) => x.codigo_filial) : d.filiais.map((x) => x.codigo_filial));
      setExc(excecoesIniciais(d));
      setDelphi(delphiDaFicha(d));
      setVinc(vinculosDaFicha(d));
    } catch (e) {
      toast({ title: 'Não foi possível abrir o usuário', description: erroMsg(e), variant: 'destructive' });
    }
  };
  useEffect(() => { carregar(); }, [login]); // eslint-disable-line react-hooks/exhaustive-deps

  // ações dos perfis usados (o salvo e o escolhido agora)
  const perfilSalvo = f ? perfilPrincipal(f) : null;
  useEffect(() => {
    [perfilSalvo, perfilId].forEach((id) => {
      if (!id || acoesPerfil[id]) return;
      api.get('/api/acessos/perfis', { params: { id } })
        .then((r) => setAcoesPerfil((m) => ({ ...m, [id]: new Set<number>(r.data.data.acoes) })))
        .catch((e) => toast({ title: 'Não foi possível ler o perfil', description: erroMsg(e), variant: 'destructive' }));
    });
  }, [perfilSalvo, perfilId]); // eslint-disable-line react-hooks/exhaustive-deps

  const base = perfilId ? acoesPerfil[perfilId] : undefined;
  const baseSalvo = useMemo(() => (perfilSalvo ? acoesPerfil[perfilSalvo] : new Set<number>()), [perfilSalvo, acoesPerfil]);
  const valor = useMemo(() => (base ? efetivo(base, exc) : new Set<number>()), [base, exc]);
  const excIniciais = useMemo(() => (f ? excecoesIniciais(f) : new Map<number, Exc>()), [f]);
  const valorSalvo = useMemo(() => (baseSalvo ? efetivo(baseSalvo, excIniciais) : new Set<number>()), [baseSalvo, excIniciais]);

  /** Muda o acesso de uma tela: as exceções dela passam a ser a diferença para o perfil. */
  const mudarTela = (novo: Set<number>, t: TelaAcessos | null) => {
    if (!base || !t) return;
    const n = new Map(exc);
    const sensNovas: AcaoCatalogo[] = [];
    for (const a of t.acoes) {
      const quer = novo.has(a.id);
      const noPerfil = base.has(a.id);
      const efeito = quer && !noPerfil ? 'PERMITIR' : !quer && noPerfil ? 'NEGAR' : null;
      const ja = exc.get(a.id);
      if (!efeito) { n.delete(a.id); continue; }
      if (ja && ja.efeito === efeito && !ja.vencida) continue;
      n.set(a.id, { efeito, motivo: '', valido_ate: null, vencida: false, criado_por: null, nova: true });
      if (efeito === 'PERMITIR' && a.sensivel) sensNovas.push(a);
    }
    if (!sensNovas.length) { setExc(n); return; }
    pedirConfirmacao(() => setExc(n), {
      title: sensNovas.length === 1 ? 'Liberar uma ação sensível?' : 'Liberar ações sensíveis?',
      message: `${sensNovas.map((a) => `${a.tela_nome} › ${a.nome}`).join('; ')}. Para ${f?.login}, em todas as filiais marcadas. `
        + 'Só libere se a pessoa realmente precisa; fica na auditoria com o motivo.',
      type: 'danger', confirmText: 'Liberar', cancelText: 'Cancelar',
    });
  };

  // exceções que ficam sem efeito com o perfil escolhido (saem ao salvar)
  const perdidas = useMemo(() => {
    if (!base) return [] as number[];
    return [...exc.entries()].filter(([id, e]) => semEfeito(base, id, e)).map(([id]) => id);
  }, [base, exc]);

  const resumo = useMemo(() => {
    if (!f || !base || (perfilSalvo && !acoesPerfil[perfilSalvo])) return null;
    const linhas: string[] = [];
    const nomeP = (id: number | null) => perfis.find((p) => p.id === id)?.nome || '—';
    if (!f.no_modelo_novo) linhas.push(`Entra no modelo novo (acesso novo continua desligado até ligar a chave).`);
    if (perfilSalvo !== perfilId) linhas.push(`Perfil: ${nomeP(perfilSalvo)} → ${nomeP(perfilId)}`);
    const antesF = f.filiais.filter((x) => x.perfil_id).map((x) => x.codigo_filial);
    f.filiais.forEach((x) => {
      const a = antesF.includes(x.codigo_filial), d = filiaisSel.includes(x.codigo_filial);
      if (a && !d) linhas.push(`Deixa de ter perfil na filial ${x.codigo_filial} ${x.nome_filial || ''}`);
      if (!a && d && f.no_modelo_novo) linhas.push(`Passa a ter o perfil na filial ${x.codigo_filial} ${x.nome_filial || ''}`);
    });
    linhas.push(...linhasMudanca(grupos, valorSalvo, valor));
    if (perdidas.length) {
      linhas.push(`${plural(perdidas.length, 'exceção fica', 'exceções ficam')} sem efeito com este perfil e ${perdidas.length === 1 ? 'será removida' : 'serão removidas'}: `
        + perdidas.map((id) => `${porId.get(id)?.tela_nome} › ${porId.get(id)?.nome}`).join(', '));
    }
    const novas = [...exc.entries()].filter(([id, e]) => e.nova && !perdidas.includes(id));
    const tiradas = [...excIniciais.keys()].filter((id) => !exc.has(id) || exc.get(id)?.nova);
    const sens = novas.filter(([id, e]) => e.efeito === 'PERMITIR' && porId.get(id)?.sensivel);
    return {
      linhas, novas: novas.length, mexeExc: novas.length > 0 || tiradas.length > 0 || perdidas.length > 0,
      aviso: sens.length ? `Inclui ${plural(sens.length, 'ação sensível', 'ações sensíveis')}: ${sens.map(([id]) => `${porId.get(id)?.tela_nome} › ${porId.get(id)?.nome}`).join(', ')}.` : '',
    };
  }, [f, base, perfis, perfilSalvo, perfilId, filiaisSel, grupos, valorSalvo, valor, perdidas, exc, excIniciais, porId, acoesPerfil]);

  const vincAlterado = !!f && f.filiais.some((x) => {
    const v = vinc[x.codigo_filial] || VINCULO_VAZIO;
    return v.codvend !== (x.codvend || '') || v.codcomprador !== (x.codcomprador || '') || v.cod_conta !== (x.cod_conta || '');
  });
  const alterado = !!resumo && (resumo.linhas.length > 0 || vincAlterado || (!!f && f.filiais.some((x) => (delphi[x.codigo_filial] || '') !== (x.codusr_delphi || ''))));

  const salvar = async (motivo: string, validoAte: string | null) => {
    if (!perfilId) return;
    const motivos: string[] = [motivo];
    const idx = (m: string) => { const i = motivos.indexOf(m); if (i >= 0) return i; motivos.push(m); return motivos.length - 1; };
    const excecoes: [number, 'P' | 'N', number, string | null][] = [];
    exc.forEach((e, id) => {
      if (perdidas.includes(id)) return;
      excecoes.push(e.nova
        ? [id, e.efeito === 'NEGAR' ? 'N' : 'P', 0, validoAte]
        : [id, e.efeito === 'NEGAR' ? 'N' : 'P', idx(e.motivo || motivo || 'sem motivo'), e.valido_ate]);
    });
    setSalvando(true);
    try {
      const r = await api.post('/api/acessos/usuarios', {
        acao: 'salvar', login, perfil_id: perfilId, filiais: filiaisSel, motivos, excecoes,
        delphi_filial: Object.fromEntries((f?.filiais || []).map((x) => [x.codigo_filial, delphi[x.codigo_filial] || null])),
        vinculos_filial: Object.fromEntries((f?.filiais || []).map((x) => [x.codigo_filial, vinc[x.codigo_filial] || VINCULO_VAZIO])),
      });
      setConfirmarSalvar(false);
      toast({ title: 'Acesso salvo', description: `${r.data.data.incluidas} exceção(ões) nova(s), ${r.data.data.removidas} removida(s).` });
      if (r.data.data.aviso) mostrarAlerta({ titulo: 'Usuário sem Código Delphi', mensagem: r.data.data.aviso, tipo: 'warning' });
      await carregar();
      onAlterado();
    } catch (e) {
      toast({ title: 'Não foi possível salvar', description: erroMsg(e), variant: 'destructive' });
    } finally {
      setSalvando(false);
    }
  };

  const ligarDesligar = async () => {
    if (!f) return;
    setConfirmarChave(false);
    setSalvando(true);
    try {
      await api.post('/api/acessos/usuarios', { login, acao: 'ativar', ligar: !f.usa_acesso_novo });
      toast({ title: f.usa_acesso_novo ? 'Acesso novo desligado' : 'Acesso novo ligado' });
      await carregar();
      onAlterado();
    } catch (e) {
      toast({ title: 'Não foi possível concluir', description: erroMsg(e), variant: 'destructive' });
    } finally {
      setSalvando(false);
    }
  };

  const descartar = () => {
    if (!f) return;
    setPerfilId(perfilPrincipal(f));
    setFiliaisSel(f.no_modelo_novo ? f.filiais.filter((x) => x.perfil_id).map((x) => x.codigo_filial) : f.filiais.map((x) => x.codigo_filial));
    setExc(excecoesIniciais(f));
    setDelphi(delphiDaFicha(f));
    setVinc(vinculosDaFicha(f));
  };

  const fechar = () => {
    if (!alterado) { onFechar(); return; }
    pedirConfirmacao(onFechar, {
      title: 'Descartar alterações?', message: `Há alterações não salvas no acesso de ${login}. Fechar mesmo assim?`,
      type: 'warning', confirmText: 'Descartar', cancelText: 'Continuar editando',
    });
  };

  if (!f) return <div className="flex-1"><Loader2 className="w-5 h-5 animate-spin m-4" /></div>;
  const perfisDiferentes = new Set(f.filiais.map((x) => x.perfil_id).filter(Boolean)).size > 1;
  const excAtivas = [...exc.entries()].filter(([id]) => !perdidas.includes(id));

  return (
    <div className="flex-1 min-w-0 flex flex-col gap-3 border rounded-lg p-4 dark:border-zinc-700 min-h-0">
      <div className="flex items-start gap-3">
        <div>
          <div className="text-lg font-semibold">{f.login} <span className="text-sm font-normal text-gray-500">{f.nome}</span></div>
          <div className="text-xs text-gray-500">
            {f.usa_acesso_novo && f.ativado_em ? `ligado em ${dataBR(f.ativado_em)} por ${f.ativado_por}` : (f.no_modelo_novo ? 'no modelo novo' : 'ainda fora do modelo novo')}
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {f.no_modelo_novo && (
            <span className={`text-xs px-2 py-1 rounded ${f.usa_acesso_novo ? 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200' : 'bg-gray-100 dark:bg-zinc-700'}`}>
              Acesso novo {f.usa_acesso_novo ? 'LIGADO' : 'desligado'}
            </span>
          )}
          {f.no_modelo_novo && podeAtivar && f.login !== loginAtual && (
            <button className={`flex items-center gap-1 px-3 py-1.5 rounded text-sm text-white disabled:opacity-40 ${f.usa_acesso_novo ? 'bg-gray-600' : 'bg-green-600'}`}
              onClick={() => setConfirmarChave(true)} disabled={salvando || alterado}
              title={alterado ? 'Salve ou descarte as alterações antes' : ''}>
              <Power className="w-4 h-4" /> {f.usa_acesso_novo ? 'Desligar' : 'Ligar'}
            </button>
          )}
          <button onClick={fechar} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <div>
          <label className="text-xs text-gray-500 block">Perfil</label>
          <select className={`${inp} min-w-[220px]`} disabled={!podeEditar} value={perfilId ?? ''}
            onChange={(e) => setPerfilId(e.target.value ? Number(e.target.value) : null)}>
            <option value="">—</option>
            {perfis.filter((p) => p.ativo || p.id === perfilSalvo).map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
          </select>
        </div>
        <div>
          <label className="text-xs text-gray-500 block">Filiais (o perfil e as exceções valem em todas as marcadas)</label>
          <div className="flex flex-wrap gap-2 mt-1">
            {f.filiais.map((x) => {
              const on = filiaisSel.includes(x.codigo_filial);
              return (
                <label key={x.codigo_filial} title={x.perfil_atual ? `Perfil hoje (modelo atual): ${x.perfil_atual}` : ''}
                  className={`flex items-center gap-1.5 text-sm px-2 py-1 rounded border cursor-pointer ${on ? 'bg-indigo-50 border-indigo-300 dark:bg-indigo-900/30 dark:border-indigo-700' : 'dark:border-zinc-600'}`}>
                  <input type="checkbox" disabled={!podeEditar} checked={on}
                    onChange={() => setFiliaisSel((s) => (on ? s.filter((c) => c !== x.codigo_filial) : [...s, x.codigo_filial]))} />
                  {x.codigo_filial} {x.nome_filial || ''}
                </label>
              );
            })}
          </div>
        </div>
        {f.filiais.filter((x) => filiaisSel.includes(x.codigo_filial) && x.nome_filial).map((x) => (
          <DelphiFilial key={x.codigo_filial} nomeFilial={x.nome_filial!} disabled={!podeEditar}
            rotulo={f.filiais.length > 1 ? `Código Delphi (${x.nome_filial})` : 'Código Delphi'}
            valor={delphi[x.codigo_filial] || ''}
            onChange={(v) => setDelphi((m) => ({ ...m, [x.codigo_filial]: v }))} />
        ))}
        {f.filiais.filter((x) => filiaisSel.includes(x.codigo_filial) && x.nome_filial).map((x) => (
          <VinculosFicha key={`v-${x.codigo_filial}`} nomeFilial={x.nome_filial!} disabled={!podeEditar}
            sufixo={f.filiais.length > 1 ? ` (${x.nome_filial})` : ''}
            valor={vinc[x.codigo_filial] || VINCULO_VAZIO}
            onChange={(v) => setVinc((m) => ({ ...m, [x.codigo_filial]: v }))} />
        ))}
      </div>
      {perfisDiferentes && (
        <div className="text-xs rounded px-2 py-1 bg-amber-50 text-amber-900 dark:bg-amber-900/30 dark:text-amber-200">
          Hoje este usuário tem perfis diferentes por filial. Ao salvar, o perfil escolhido passa a valer em todas as filiais marcadas.
        </div>
      )}

      <div className="flex-1 min-h-[320px] flex flex-col">
        {!perfilId ? <div className="text-sm text-gray-500 p-4">Escolha o perfil: as telas dele aparecem aqui já no nível certo.</div>
          : !base ? <Loader2 className="w-5 h-5 animate-spin m-4" />
          : (
            <>
              <div className="text-xs text-gray-500 mb-1">
                Clique num menu para ver e ajustar as telas. Cada tela vem no nível do perfil; mudar aqui vale só para esta pessoa e vira exceção.
              </div>
              <PainelAcessos key={`${login}-${perfilId}`} grupos={grupos} valor={valor} base={base} modo="usuario"
                titulo={`Acessos de ${f.login}${perfis.find((p) => p.id === perfilId) ? ` — perfil ${perfis.find((p) => p.id === perfilId)!.nome}` : ''}`}
                onChange={podeEditar ? mudarTela : undefined} />
            </>
          )}
      </div>

      <details className="text-sm">
        <summary className="cursor-pointer text-gray-600">Exceções ({excAtivas.length})</summary>
        {excAtivas.length > 0 && (
          <div className="max-h-48 overflow-auto border rounded mt-2 dark:border-zinc-700">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-gray-100 dark:bg-zinc-800"><tr>
                <th className="text-left px-2 py-1">Tela › ação</th><th className="px-2">Efeito</th>
                <th className="text-left px-2">Motivo</th><th className="px-2">Validade</th><th className="px-2">Por</th></tr></thead>
              <tbody>
                {excAtivas.map(([id, e]) => (
                  <tr key={id} className={`border-t dark:border-zinc-800 ${e.vencida ? 'opacity-50' : ''}`}>
                    <td className="px-2 py-1">{porId.get(id)?.tela_nome} › {porId.get(id)?.nome}</td>
                    <td className={`px-2 text-center ${e.efeito === 'NEGAR' ? 'text-red-600' : 'text-emerald-700'}`}>{e.efeito === 'NEGAR' ? 'retirada' : 'extra'}</td>
                    <td className="px-2">{e.nova ? <i className="text-gray-500">nova (motivo ao salvar)</i> : e.motivo}</td>
                    <td className="px-2 text-center">{e.valido_ate ? `${dataBR(e.valido_ate)}${e.vencida ? ' (vencida)' : ''}` : '—'}</td>
                    <td className="px-2 text-center">{e.criado_por || ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </details>

      {podeEditar && (
        <div className="flex items-center gap-2 border-t pt-3 dark:border-zinc-700">
          <span className="text-xs text-gray-500">
            {!perfilId ? 'Escolha o perfil.' : !filiaisSel.length ? 'Marque pelo menos uma filial.' : alterado ? `${plural(resumo?.linhas.length || 0, 'alteração', 'alterações')} não salva(s).` : 'Sem alterações.'}
          </span>
          <button className="ml-auto flex items-center gap-1 px-3 py-1.5 rounded border text-sm dark:border-zinc-600 disabled:opacity-40"
            disabled={!alterado || salvando} onClick={descartar}><Undo2 className="w-4 h-4" /> Descartar</button>
          <button className="flex items-center gap-1 px-4 py-1.5 rounded bg-blue-600 text-white text-sm disabled:opacity-40"
            disabled={!alterado || salvando || !perfilId || !filiaisSel.length || !base} onClick={() => setConfirmarSalvar(true)}>
            <Save className="w-4 h-4" /> Salvar…
          </button>
        </div>
      )}

      <ModalSalvarAcesso
        aberto={confirmarSalvar}
        titulo={`Salvar acesso de ${f.login}`}
        linhas={resumo?.linhas.length ? resumo.linhas : ['Código Delphi ou vínculos (vendedor, comprador, conta de caixa) alterados.']}
        aviso={resumo?.aviso}
        motivoObrigatorio={!!resumo?.mexeExc}
        pedeValidade={(resumo?.novas || 0) > 0}
        txtOk="Salvar"
        salvando={salvando}
        onCancelar={() => setConfirmarSalvar(false)}
        onConfirmar={salvar}
      />
      {ConfirmacaoSalvarModal}
      <ConfirmationModal
        isOpen={confirmarChave}
        onClose={() => setConfirmarChave(false)}
        onConfirm={ligarDesligar}
        title={f.usa_acesso_novo ? 'Desligar acesso novo' : 'Ligar acesso novo'}
        type="warning"
        loading={salvando}
        confirmText={f.usa_acesso_novo ? 'Desligar' : 'Ligar'}
        message={f.usa_acesso_novo
          ? `${f.login} volta ao acesso de hoje (${f.filiais.map((x) => x.perfil_atual).filter(Boolean).join(', ') || 'modelo atual'}) no próximo carregamento de página.`
          : `${f.login} passa a usar o perfil novo no próximo carregamento de página: o menu e as permissões mudam para o que aparece aqui.`}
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
  const [d, setD] = useState({ login: '', nome: '', perfil_id: '', ligar: podeAtivar });
  const [marcadas, setMarcadas] = useState<number[]>([]);
  const [vinculos, setVinculos] = useState<Record<number, Vinculo>>({});
  const [armazens, setArmazens] = useState<{ id_armazem: number; nome: string; filial: string; ativo: boolean }[]>([]);
  const [salvando, setSalvando] = useState(false);
  useEffect(() => {
    api.get('/api/armazensUsuario/buscarArmazens', { params: { login_user_login: '' } })
      .then((r) => setArmazens((r.data?.data || []).filter((a: any) => a.ativo !== false)))
      .catch(() => setArmazens([]));
  }, []);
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
        vinculos: Object.fromEntries(marcadas.map((f) => [f, vinculos[f] ?? {}])), ligar: podeAtivar && d.ligar,
      });
      const login = r.data.data.login;
      const cod = r.data.data.codusr_delphi;
      toast({
        title: `Usuário ${login} criado`,
        description: `Senha inicial: ${login} (em maiúsculas). Peça para trocar no primeiro acesso.${cod ? ` Código Delphi: ${cod}.` : ''}`,
      });
      if (r.data.data.aviso) mostrarAlerta({ titulo: 'Usuário sem Código Delphi', mensagem: r.data.data.aviso, tipo: 'warning' });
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
      <div className="bg-white dark:bg-zinc-800 rounded-lg p-4 w-[760px] max-h-[92vh] overflow-auto space-y-3">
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
          <div className="col-span-2"><label className="text-xs text-gray-500">Filiais (o mesmo perfil vale em todas)</label>
            <div className="flex flex-wrap gap-3 mt-1">
              {filiais.map((f) => (
                <label key={f.codigo_filial} className="flex items-center gap-1 text-sm">
                  <input type="checkbox" checked={marcadas.includes(f.codigo_filial)}
                    onChange={(e) => setMarcadas((m) => (e.target.checked ? [...m, f.codigo_filial] : m.filter((x) => x !== f.codigo_filial)))} />
                  {f.codigo_filial} {f.nome_filial}
                </label>
              ))}
            </div></div>
        </div>
        {filiais.filter((f) => marcadas.includes(f.codigo_filial)).map((f) => (
          <VinculosFilial
            key={f.codigo_filial}
            nomeFilial={f.nome_filial}
            valor={vinculos[f.codigo_filial] ?? {}}
            armazens={armazens.filter((a) => String(a.filial || '').trim().toUpperCase() === f.nome_filial.trim().toUpperCase())}
            onChange={(v) => setVinculos((m) => ({ ...m, [f.codigo_filial]: v }))}
          />
        ))}
        {podeAtivar && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={d.ligar} onChange={(e) => setD({ ...d, ligar: e.target.checked })} />
            Já ligar o acesso novo (recomendado: o usuário novo não tem acesso no modelo de hoje)
          </label>
        )}
        <div className="text-xs text-gray-500">
          A senha inicial é o próprio login, em maiúsculas. Vendedor, comprador, operador, código Delphi e armazéns são opcionais e valem por filial.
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

type Vinculo = { codvend?: string; codcomprador?: string; cod_conta?: string; codusr_delphi?: string; armazens?: number[] };
type Opcao = { value: string; label: string };

/** Lista de uma filial (as tabelas de vendedor, comprador, conta e usuário Delphi são por filial). */
function useOpcoes(url: string, nomeFilial: string, mapear: (x: any) => Opcao) {
  const [opcoes, setOpcoes] = useState<Opcao[]>([]);
  useEffect(() => {
    let vivo = true;
    api.get(url, { params: { filial: nomeFilial, page: 1, perPage: 9999, search: '' } })
      .then((r) => {
        const l = r.data?.data ?? r.data?.usuarios ?? [];
        if (vivo) setOpcoes(l.map(mapear));
      })
      .catch(() => vivo && setOpcoes([]));
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, nomeFilial]);
  return opcoes;
}

/** Campo com busca: digita parte do código ou do nome e escolhe na lista. */
function CampoBusca({ rotulo, opcoes, valor, onChange, id, disabled, largura }: {
  rotulo: string; opcoes: Opcao[]; valor?: string; onChange: (v: string) => void; id: string;
  disabled?: boolean; largura?: string;
}) {
  const atual = opcoes.find((o) => o.value === valor);
  const [texto, setTexto] = useState(atual?.label ?? valor ?? '');
  useEffect(() => { setTexto(atual?.label ?? valor ?? ''); }, [atual, valor]);
  return (
    <div className={largura}>
      <label className="text-xs text-gray-500 block">{rotulo}{largura ? '' : ' (opcional)'}</label>
      <input
        className={`${inp} w-full`}
        disabled={disabled}
        list={id}
        value={texto}
        placeholder={opcoes.length ? 'Digite para buscar' : 'Carregando...'}
        onChange={(e) => {
          const t = e.target.value;
          setTexto(t);
          const o = opcoes.find((x) => x.label === t);
          onChange(o ? o.value : '');
        }}
        onBlur={() => { if (!opcoes.some((x) => x.label === texto)) { setTexto(''); onChange(''); } }}
      />
      <datalist id={id}>
        {opcoes.map((o) => <option key={o.value} value={o.label} />)}
      </datalist>
    </div>
  );
}

function VinculosFilial({ nomeFilial, valor, armazens, onChange }: {
  nomeFilial: string; valor: Vinculo;
  armazens: { id_armazem: number; nome: string }[];
  onChange: (v: Vinculo) => void;
}) {
  const vendedores = useOpcoes('/api/vendedores/get', nomeFilial, (v) => ({ value: String(v.codvend), label: `${v.codvend} - ${v.nome}` }));
  const compradores = useOpcoes('/api/compradores/get', nomeFilial, (c) => ({ value: String(c.codcomprador), label: `${c.codcomprador} - ${c.nome}` }));
  const contas = useOpcoes('/api/contas-caixa/get', nomeFilial, (c) => ({ value: String(c.cod_conta), label: `${c.cod_conta} - ${c.nro_conta}` }));
  const marcados = valor.armazens ?? [];
  const chave = nomeFilial.replace(/\W/g, '');
  return (
    <div className="border rounded p-3 space-y-2 dark:border-zinc-600">
      <div className="text-sm font-semibold">Vínculos em {nomeFilial}</div>
      <div className="grid grid-cols-2 gap-2">
        <CampoBusca id={`vend-${chave}`} rotulo="Vendedor" opcoes={vendedores} valor={valor.codvend} onChange={(x) => onChange({ ...valor, codvend: x })} />
        <CampoBusca id={`comp-${chave}`} rotulo="Comprador" opcoes={compradores} valor={valor.codcomprador} onChange={(x) => onChange({ ...valor, codcomprador: x })} />
        <CampoBusca id={`conta-${chave}`} rotulo="Operador (conta de caixa)" opcoes={contas} valor={valor.cod_conta} onChange={(x) => onChange({ ...valor, cod_conta: x })} />
        <CampoDelphi id={`delphi-${chave}`} rotulo="Código Delphi" nomeFilial={nomeFilial} valor={valor.codusr_delphi ?? ''} onChange={(x) => onChange({ ...valor, codusr_delphi: x })} />
      </div>
      <div>
        <label className="text-xs text-gray-500">Armazéns (opcional)</label>
        <div className="flex flex-wrap gap-3 mt-1">
          {armazens.length === 0 && <span className="text-xs text-gray-400">Nenhum armazém ativo nesta filial.</span>}
          {armazens.map((a) => (
            <label key={a.id_armazem} className="flex items-center gap-1 text-sm">
              <input type="checkbox" checked={marcados.includes(a.id_armazem)}
                onChange={(e) => onChange({ ...valor, armazens: e.target.checked ? [...marcados, a.id_armazem] : marcados.filter((x) => x !== a.id_armazem) })} />
              {a.id_armazem} - {a.nome}
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Código Delphi da pessoa numa filial (tb_user_perfil.codusr_delphi — é o que o faturamento usa). */
function DelphiFilial({ nomeFilial, valor, onChange, disabled, rotulo }: {
  nomeFilial: string; valor: string; onChange: (v: string) => void; disabled?: boolean; rotulo: string;
}) {
  return (
    <CampoDelphi id={`delphi-ficha-${nomeFilial.replace(/\W/g, '')}`} rotulo={rotulo} nomeFilial={nomeFilial} valor={valor}
      onChange={onChange} disabled={disabled} largura="w-72" />
  );
}

/** Valor que pede ao servidor um código do sistema web (W001…) para quem não existe no Delphi. */
const CODIGO_NOVO = 'NOVO';

/**
 * Código Delphi: busca nos usuários do Delphi da filial ou "Gerar código novo" para quem não existe
 * no Delphi. O código novo (W001…) é criado ao salvar e fica só no cadastro do sistema web.
 */
function CampoDelphi({ id, rotulo, nomeFilial, valor, onChange, disabled, largura }: {
  id: string; rotulo: string; nomeFilial: string; valor: string; onChange: (v: string) => void;
  disabled?: boolean; largura?: string;
}) {
  const base = useOpcoes('/api/usuarios/codigos-delphi', nomeFilial, (u) => ({ value: String(u.value), label: String(u.label) }));
  const ehWeb = /^W\d{3}$/i.test(valor);
  const opcoes = useMemo(() => {
    const extra: Opcao[] = [];
    // o código gravado sempre aparece, mesmo que a cópia do Delphi no PG ainda não o tenha (usuário criado depois da carga)
    if (valor && valor !== CODIGO_NOVO && !base.some((o) => o.value === valor)) {
      extra.push({ value: valor, label: ehWeb ? `${valor} - código do sistema web` : `${valor} - (não está na cópia do Delphi)` });
    }
    extra.push({ value: CODIGO_NOVO, label: 'Gerar código novo (não existe no Delphi)' });
    return base.length ? [...extra, ...base] : (valor ? extra : []);
  }, [base, valor, ehWeb]);
  return (
    <div className={largura}>
      <CampoBusca id={id} rotulo={rotulo} opcoes={opcoes} valor={valor} onChange={onChange} disabled={disabled} largura="w-full" />
      {valor === CODIGO_NOVO ? (
        <div className="text-[11px] text-indigo-700 dark:text-indigo-300 mt-0.5">O código (W001, W002…) é criado ao salvar.</div>
      ) : !ehWeb && !disabled && (
        <button type="button" className="text-[11px] text-blue-600 hover:underline mt-0.5" onClick={() => onChange(CODIGO_NOVO)}>
          Não existe no Delphi? Gerar código novo
        </button>
      )}
    </div>
  );
}

type VinculoFicha = { codvend: string; codcomprador: string; cod_conta: string };
const VINCULO_VAZIO: VinculoFicha = { codvend: '', codcomprador: '', cod_conta: '' };

function vinculosDaFicha(f: Ficha): Record<number, VinculoFicha> {
  return Object.fromEntries(f.filiais.map((x) => [x.codigo_filial, {
    codvend: x.codvend || '', codcomprador: x.codcomprador || '', cod_conta: x.cod_conta || '',
  }]));
}

/**
 * Vendedor, comprador e conta de caixa da pessoa numa filial (tb_user_perfil). O vendedor é o código
 * que a Central de Vendas grava como usuário da venda/orçamento; o comprador é o da Reposição.
 */
function VinculosFicha({ nomeFilial, valor, onChange, disabled, sufixo }: {
  nomeFilial: string; valor: VinculoFicha; onChange: (v: VinculoFicha) => void; disabled?: boolean; sufixo: string;
}) {
  const vendedores = useOpcoes('/api/vendedores/get', nomeFilial, (v) => ({ value: String(v.codvend), label: `${v.codvend} - ${v.nome}` }));
  const compradores = useOpcoes('/api/compradores/get', nomeFilial, (c) => ({ value: String(c.codcomprador), label: `${c.codcomprador} - ${c.nome}` }));
  const contas = useOpcoes('/api/contas-caixa/get', nomeFilial, (c) => ({ value: String(c.cod_conta), label: `${c.cod_conta} - ${c.nro_conta}` }));
  const chave = nomeFilial.replace(/\W/g, '');
  return (
    <>
      <CampoBusca id={`fvend-${chave}`} rotulo={`Vendedor${sufixo}`} opcoes={vendedores} valor={valor.codvend} disabled={disabled}
        largura="w-64" onChange={(x) => onChange({ ...valor, codvend: x })} />
      <CampoBusca id={`fcomp-${chave}`} rotulo={`Comprador${sufixo}`} opcoes={compradores} valor={valor.codcomprador} disabled={disabled}
        largura="w-64" onChange={(x) => onChange({ ...valor, codcomprador: x })} />
      <CampoBusca id={`fconta-${chave}`} rotulo={`Operador (conta de caixa)${sufixo}`} opcoes={contas} valor={valor.cod_conta} disabled={disabled}
        largura="w-64" onChange={(x) => onChange({ ...valor, cod_conta: x })} />
    </>
  );
}

function delphiDaFicha(f: Ficha): Record<number, string> {
  return Object.fromEntries(f.filiais.map((x) => [x.codigo_filial, x.codusr_delphi || '']));
}
