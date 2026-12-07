import React, { useEffect, useMemo, useState } from 'react';
import { Copy, Loader2, Plus, Save, Undo2 } from 'lucide-react';
import api from '@/components/services/api';
import { useToast } from '@/hooks/use-toast';
import ConfirmationModal from '@/components/common/ConfirmationModal';
import { useConfirmarSalvar } from '@/hooks/useConfirmarSalvar';
import type { AcaoCatalogo } from './MatrizAcoes';
import EditorNiveis from './EditorNiveis';
import ModalSalvarAcesso from './ModalSalvarAcesso';
import { agruparTelas, linhasMudanca, nivelDe, nomeNivel, plural } from './niveis';

export type PerfilResumo = {
  id: number; nome: string; setor: string | null; cod_perfil_delphi: string | null; ativo: boolean;
  acoes: number; usuarios: number; usuarios_ativos: number;
};
type PerfilDetalhe = {
  id: number; nome: string; setor: string | null; cod_perfil_delphi: string | null; ativo: boolean;
  acoes: number[];
  usuarios: { login: string; nome: string; codigo_filial: number; usa_acesso_novo: boolean }[];
};

const inp = 'px-2 py-1.5 border rounded text-sm dark:bg-zinc-700 dark:border-zinc-600';
const erroMsg = (e: any) => e?.response?.data?.error || e?.message || 'Erro';

export default function AbaPerfis({
  catalogo, perfis, recarregarPerfis, podeEditar,
}: {
  catalogo: AcaoCatalogo[]; perfis: PerfilResumo[]; recarregarPerfis: () => Promise<void>; podeEditar: boolean;
}) {
  const { toast } = useToast();
  const { pedirConfirmacao, ConfirmacaoSalvarModal } = useConfirmarSalvar();
  const grupos = useMemo(() => agruparTelas(catalogo), [catalogo]);
  const [confirmarSalvar, setConfirmarSalvar] = useState(false);
  const [busca, setBusca] = useState('');
  const [selId, setSelId] = useState<number | null>(null);
  const [det, setDet] = useState<PerfilDetalhe | null>(null);
  const [marcadas, setMarcadas] = useState<Set<number>>(new Set());
  const [nome, setNome] = useState('');
  const [setor, setSetor] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [novo, setNovo] = useState<{ nome: string; setor: string; copiarDe: number | null } | null>(null);
  const [desativar, setDesativar] = useState(false);
  const [compararId, setCompararId] = useState<number | null>(null);
  const [outro, setOutro] = useState<Set<number> | null>(null);

  const carregar = async (id: number) => {
    setCarregando(true);
    try {
      const r = await api.get('/api/acessos/perfis', { params: { id } });
      const d: PerfilDetalhe = r.data.data;
      setDet(d);
      setMarcadas(new Set(d.acoes));
      setNome(d.nome);
      setSetor(d.setor || '');
    } catch (e) {
      toast({ title: 'Não foi possível abrir o perfil', description: erroMsg(e), variant: 'destructive' });
    } finally {
      setCarregando(false);
    }
  };
  useEffect(() => { if (selId) carregar(selId); }, [selId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!compararId) { setOutro(null); return; }
    api.get('/api/acessos/perfis', { params: { id: compararId } })
      .then((r) => setOutro(new Set(r.data.data.acoes as number[])))
      .catch(() => setOutro(null));
  }, [compararId]);

  const alterado = useMemo(() => {
    if (!det) return false;
    const orig = new Set(det.acoes);
    return nome.trim().toUpperCase() !== det.nome || (setor || '') !== (det.setor || '')
      || orig.size !== marcadas.size || [...marcadas].some((x) => !orig.has(x));
  }, [det, marcadas, nome, setor]);

  const trocar = (id: number) => {
    const ir = () => { setCompararId(null); setSelId(id); };
    if (!alterado) { ir(); return; }
    pedirConfirmacao(ir, {
      title: 'Descartar alterações?', message: 'Há alterações não salvas neste perfil. Descartar e abrir o outro perfil?',
      type: 'warning', confirmText: 'Descartar', cancelText: 'Continuar editando',
    });
  };

  const original = useMemo(() => new Set(det?.acoes ?? []), [det]);
  const pessoas = det ? new Set(det.usuarios.map((u) => u.login)).size : 0;
  const resumoSalvar = useMemo(() => {
    if (!det) return { linhas: [] as string[], aviso: '', mexeAcoes: false };
    const linhas: string[] = [];
    if (nome.trim().toUpperCase() !== det.nome) linhas.push(`Nome: ${det.nome} → ${nome.trim().toUpperCase()}`);
    if ((setor || '') !== (det.setor || '')) linhas.push(`Setor: ${det.setor || '—'} → ${setor || '—'}`);
    const telas = linhasMudanca(grupos, original, marcadas);
    linhas.push(...telas);
    if (telas.length) linhas.push(`Vale para ${plural(pessoas, 'pessoa', 'pessoas')} com este perfil, em todas as filiais.`);
    const sens = catalogo.filter((a) => a.sensivel && marcadas.has(a.id) && !original.has(a.id));
    return {
      linhas, mexeAcoes: telas.length > 0,
      aviso: sens.length ? `Libera ${plural(sens.length, 'ação sensível', 'ações sensíveis')} para todos do perfil: ${sens.map((a) => `${a.tela_nome} › ${a.nome}`).join(', ')}.` : '',
    };
  }, [det, nome, setor, grupos, original, marcadas, catalogo, pessoas]);

  const salvar = async (motivo: string) => {
    if (!det) return;
    setSalvando(true);
    try {
      const r = await api.put('/api/acessos/perfis', { id: det.id, nome, setor, acoes: [...marcadas], motivo });
      const d = r.data.data;
      setConfirmarSalvar(false);
      toast({ title: 'Perfil salvo', description: `${d.incluidas ?? 0} ação(ões) incluída(s), ${d.retiradas ?? 0} retirada(s).` });
      await Promise.all([carregar(det.id), recarregarPerfis()]);
    } catch (e) {
      toast({ title: 'Não foi possível salvar', description: erroMsg(e), variant: 'destructive' });
    } finally {
      setSalvando(false);
    }
  };

  const criar = async () => {
    if (!novo) return;
    setSalvando(true);
    try {
      const r = await api.post('/api/acessos/perfis', novo);
      toast({ title: 'Perfil criado', description: novo.copiarDe ? `${r.data.data.acoes} ação(ões) copiada(s).` : undefined });
      setNovo(null);
      await recarregarPerfis();
      setSelId(r.data.data.id);
    } catch (e) {
      toast({ title: 'Não foi possível criar', description: erroMsg(e), variant: 'destructive' });
    } finally {
      setSalvando(false);
    }
  };

  const alternarAtivo = async () => {
    if (!det) return;
    setSalvando(true);
    try {
      await api.put('/api/acessos/perfis', { id: det.id, ativo: !det.ativo });
      toast({ title: det.ativo ? 'Perfil desativado' : 'Perfil reativado' });
      setDesativar(false);
      await Promise.all([carregar(det.id), recarregarPerfis()]);
    } catch (e) {
      toast({ title: 'Não foi possível alterar', description: erroMsg(e), variant: 'destructive' });
    } finally {
      setSalvando(false);
    }
  };

  const lista = perfis.filter((p) => !busca.trim() || p.nome.includes(busca.trim().toUpperCase()) || (p.setor || '').includes(busca.trim().toUpperCase()));
  /** Comparação: telas em nível diferente entre este perfil (rascunho) e o outro. */
  const diff = useMemo(() => {
    if (!outro) return null;
    const l: string[] = [];
    for (const g of grupos) for (const t of g.telas) {
      const a = nivelDe(t, marcadas), b = nivelDe(t, outro);
      if (a !== b || t.acoes.some((x) => marcadas.has(x.id) !== outro.has(x.id))) l.push(`${t.nome}: ${nomeNivel(a)} × ${nomeNivel(b)}`);
    }
    return l;
  }, [outro, marcadas, grupos]);
  const contaNiveis = useMemo(() => {
    const c: Record<string, number> = {};
    for (const g of grupos) for (const t of g.telas) {
      const n = nivelDe(t, marcadas);
      if (n !== 0) c[nomeNivel(n)] = (c[nomeNivel(n)] || 0) + 1;
    }
    return Object.entries(c).map(([k, v]) => `${v} em ${k}`).join(' · ');
  }, [grupos, marcadas]);

  return (
    <div className="flex gap-4 min-h-0 h-full">
      <div className="w-72 flex-shrink-0 flex flex-col gap-2 min-h-0">
        <div className="flex gap-2">
          <input className={`${inp} flex-1`} placeholder="Buscar perfil" value={busca} onChange={(e) => setBusca(e.target.value)} />
          {podeEditar && (
            <button className="px-2 rounded bg-blue-600 text-white" title="Novo perfil"
              onClick={() => setNovo({ nome: '', setor: '', copiarDe: null })}><Plus className="w-4 h-4" /></button>
          )}
        </div>
        <div className="overflow-auto border rounded-lg dark:border-zinc-700 flex-1">
          {lista.map((p) => (
            <button key={p.id} onClick={() => trocar(p.id)}
              className={`w-full text-left px-3 py-2 border-b dark:border-zinc-800 text-sm ${selId === p.id ? 'bg-blue-100 dark:bg-blue-900/40' : 'hover:bg-gray-50 dark:hover:bg-zinc-800'} ${p.ativo ? '' : 'opacity-50'}`}>
              <div className="font-medium">{p.nome}{p.ativo ? '' : ' (desativado)'}</div>
              <div className="text-xs text-gray-500">
                {p.setor || 'sem setor'} · {p.acoes} ações · {p.usuarios} usuário(s){p.usuarios_ativos ? ` · ${p.usuarios_ativos} no acesso novo` : ''}
              </div>
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 min-w-0 flex flex-col gap-3 min-h-0">
        {!det && <div className="text-sm text-gray-500 p-6">Escolha um perfil na lista.</div>}
        {carregando && <Loader2 className="w-5 h-5 animate-spin" />}
        {det && !carregando && (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <div><label className="text-xs text-gray-500">Nome</label>
                <input className={`${inp} w-64`} value={nome} disabled={!podeEditar} onChange={(e) => setNome(e.target.value.toUpperCase())} /></div>
              <div><label className="text-xs text-gray-500">Setor</label>
                <input className={`${inp} w-44`} value={setor} disabled={!podeEditar} onChange={(e) => setSetor(e.target.value.toUpperCase())} /></div>
              <div className="text-xs text-gray-500 pb-2">
                {contaNiveis || 'nenhuma tela'}{det.cod_perfil_delphi ? ` · Delphi ${det.cod_perfil_delphi}` : ''}
              </div>
              <div className="ml-auto flex gap-2">
                {podeEditar && (
                  <>
                    <button className="flex items-center gap-1 px-3 py-1.5 rounded border text-sm dark:border-zinc-600"
                      onClick={() => setNovo({ nome: `${det.nome} (CÓPIA)`, setor: det.setor || '', copiarDe: det.id })}>
                      <Copy className="w-4 h-4" /> Duplicar
                    </button>
                    <button className="px-3 py-1.5 rounded border text-sm dark:border-zinc-600" onClick={() => setDesativar(true)}>
                      {det.ativo ? 'Desativar' : 'Reativar'}
                    </button>
                    <button className="flex items-center gap-1 px-3 py-1.5 rounded border text-sm dark:border-zinc-600 disabled:opacity-40"
                      disabled={!alterado || salvando} onClick={() => carregar(det.id)}>
                      <Undo2 className="w-4 h-4" /> Descartar
                    </button>
                    <button className="flex items-center gap-1 px-3 py-1.5 rounded bg-blue-600 text-white text-sm disabled:opacity-40"
                      disabled={!alterado || salvando} onClick={() => setConfirmarSalvar(true)}>
                      {salvando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Salvar
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-gray-500">Comparar com</span>
              <select className={inp} value={compararId ?? ''} onChange={(e) => setCompararId(e.target.value ? Number(e.target.value) : null)}>
                <option value="">—</option>
                {perfis.filter((p) => p.id !== det.id).map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
              </select>
              {diff && <span className="text-xs text-gray-500">{diff.length ? `${plural(diff.length, 'tela diferente', 'telas diferentes')} (este × outro)` : 'mesmo acesso'}</span>}
            </div>
            {diff && diff.length > 0 && (
              <div className="text-xs border rounded p-2 max-h-24 overflow-auto dark:border-zinc-700">{diff.join(' · ')}</div>
            )}

            <div className="flex-1 min-h-[300px] overflow-hidden flex flex-col">
              <EditorNiveis key={det.id} grupos={grupos} valor={marcadas} base={original} modo="perfil"
                onChange={podeEditar ? (n) => setMarcadas(n) : undefined} />
            </div>

            <details className="text-sm">
              <summary className="cursor-pointer text-gray-600">Usuários com este perfil ({new Set(det.usuarios.map((u) => u.login)).size})</summary>
              <div className="flex flex-wrap gap-1 mt-2">
                {det.usuarios.map((u) => (
                  <span key={`${u.login}-${u.codigo_filial}`} className={`text-xs px-2 py-0.5 rounded ${u.usa_acesso_novo ? 'bg-green-100 dark:bg-green-900/40' : 'bg-gray-100 dark:bg-zinc-700'}`}>
                    {u.login} (filial {u.codigo_filial}){u.usa_acesso_novo ? ' · ligado' : ''}
                  </span>
                ))}
              </div>
            </details>
          </>
        )}
      </div>

      {novo && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center">
          <div className="bg-white dark:bg-zinc-800 rounded-lg p-4 w-96 space-y-3">
            <h3 className="font-semibold">{novo.copiarDe ? 'Duplicar perfil' : 'Novo perfil'}</h3>
            <div><label className="text-xs text-gray-500">Nome</label>
              <input className={`${inp} w-full`} value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value.toUpperCase() })} /></div>
            <div><label className="text-xs text-gray-500">Setor</label>
              <input className={`${inp} w-full`} value={novo.setor} onChange={(e) => setNovo({ ...novo, setor: e.target.value.toUpperCase() })} /></div>
            <div><label className="text-xs text-gray-500">Copiar as ações de</label>
              <select className={`${inp} w-full`} value={novo.copiarDe ?? ''} onChange={(e) => setNovo({ ...novo, copiarDe: e.target.value ? Number(e.target.value) : null })}>
                <option value="">(começar vazio)</option>
                {perfis.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
              </select></div>
            <div className="flex justify-end gap-2">
              <button className="px-3 py-1.5 rounded border text-sm dark:border-zinc-600" onClick={() => setNovo(null)}>Cancelar</button>
              <button className="px-3 py-1.5 rounded bg-blue-600 text-white text-sm disabled:opacity-40" disabled={salvando} onClick={criar}>Criar</button>
            </div>
          </div>
        </div>
      )}
      <ModalSalvarAcesso
        aberto={confirmarSalvar}
        titulo={`Salvar perfil ${det?.nome ?? ''}`}
        linhas={resumoSalvar.linhas}
        aviso={resumoSalvar.aviso}
        motivoObrigatorio={resumoSalvar.mexeAcoes && pessoas > 0}
        pedeValidade={false}
        txtOk={pessoas ? `Salvar para ${plural(pessoas, 'pessoa', 'pessoas')}` : 'Salvar'}
        salvando={salvando}
        onCancelar={() => setConfirmarSalvar(false)}
        onConfirmar={(m) => salvar(m)}
      />
      {ConfirmacaoSalvarModal}
      <ConfirmationModal
        isOpen={desativar}
        onClose={() => setDesativar(false)}
        onConfirm={alternarAtivo}
        title={det?.ativo ? 'Desativar perfil' : 'Reativar perfil'}
        type="warning"
        loading={salvando}
        confirmText={det?.ativo ? 'Desativar' : 'Reativar'}
        message={det?.ativo
          ? `Desativar ${det?.nome}? Quem tem este perfil deixa de receber as ações dele. Não é permitido se houver usuário com o acesso novo ligado neste perfil.`
          : `Reativar ${det?.nome}?`}
      />
    </div>
  );
}
