import React, { useMemo, useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import api from '@/components/services/api';
import { useToast } from '@/hooks/use-toast';
import type { AcaoCatalogo } from './MatrizAcoes';

const inp = 'px-2 py-1.5 border rounded text-sm dark:bg-zinc-700 dark:border-zinc-600';
type Edicao = {
  id?: number; tela_path: string; tela_nome: string; modulo: string; chave: string; nome: string;
  tipo: 'PADRAO' | 'ESPECIFICA'; descricao: string; existe_na_tela: boolean; ativo: boolean;
};
const vazio: Edicao = { tela_path: '', tela_nome: '', modulo: '', chave: '', nome: '', tipo: 'ESPECIFICA', descricao: '', existe_na_tela: true, ativo: true };

/** Catálogo de ações (só TI): cada tela nova precisa das ações dela aqui para entrar nos perfis. */
export default function AbaCatalogo({
  catalogo, recarregar, podeEditar,
}: { catalogo: AcaoCatalogo[]; recarregar: () => Promise<void>; podeEditar: boolean }) {
  const { toast } = useToast();
  const [busca, setBusca] = useState('');
  const [edit, setEdit] = useState<Edicao | null>(null);
  const [salvando, setSalvando] = useState(false);
  const lista = useMemo(() => {
    const b = busca.trim().toUpperCase();
    return catalogo.filter((a) => !b || `${a.modulo} ${a.tela_nome} ${a.tela_path} ${a.nome} ${a.chave}`.toUpperCase().includes(b));
  }, [busca, catalogo]);

  const salvar = async () => {
    if (!edit) return;
    setSalvando(true);
    try {
      await api.post('/api/acessos/catalogo', { acao: edit });
      toast({ title: 'Ação salva' });
      setEdit(null);
      await recarregar();
    } catch (e: any) {
      toast({ title: 'Não foi possível salvar', description: e?.response?.data?.error || e.message, variant: 'destructive' });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="flex flex-col gap-2 h-full min-h-0">
      <div className="flex gap-2">
        <input className={`${inp} flex-1`} placeholder="Buscar" value={busca} onChange={(e) => setBusca(e.target.value)} />
        {podeEditar && (
          <button className="flex items-center gap-1 px-3 rounded bg-blue-600 text-white text-sm" onClick={() => setEdit({ ...vazio })}>
            <Plus className="w-4 h-4" /> Nova ação
          </button>
        )}
      </div>
      <div className="text-xs text-gray-500">{lista.length} ação(ões). Nova tela: cadastre a ação ver (padrão) e as demais; depois marque nos perfis.</div>
      <div className="overflow-auto border rounded-lg flex-1 dark:border-zinc-700">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-gray-100 dark:bg-zinc-800"><tr>
            <th className="text-left px-2 py-1.5">Módulo</th><th className="text-left px-2">Tela</th><th className="text-left px-2">Caminho</th>
            <th className="text-left px-2">Chave</th><th className="text-left px-2">Ação</th><th className="px-2">Tipo</th><th className="px-2">Situação</th><th /></tr></thead>
          <tbody>
            {lista.map((a) => (
              <tr key={a.id} className={`border-t dark:border-zinc-800 ${a.ativo === false ? 'opacity-50' : ''}`}>
                <td className="px-2 py-1 text-xs">{a.modulo}</td>
                <td className="px-2 py-1 text-xs">{a.tela_nome}</td>
                <td className="px-2 py-1 text-xs text-gray-500">{a.tela_path}</td>
                <td className="px-2 py-1 text-xs font-mono">{a.chave}</td>
                <td className="px-2 py-1 text-xs" title={a.descricao || ''}>{a.nome}</td>
                <td className="px-2 py-1 text-xs text-center">{a.tipo === 'PADRAO' ? 'padrão' : 'específica'}</td>
                <td className="px-2 py-1 text-xs text-center">{a.ativo === false ? 'desativada' : a.existe_na_tela ? 'na tela' : 'planejada'}</td>
                <td className="px-2">{podeEditar && (
                  <button className="text-gray-400 hover:text-blue-600" onClick={() => setEdit({ ...vazio, ...a, descricao: a.descricao || '', ativo: a.ativo !== false })}>
                    <Pencil className="w-4 h-4" />
                  </button>)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {edit && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center">
          <div className="bg-white dark:bg-zinc-800 rounded-lg p-4 w-[520px] space-y-2">
            <h3 className="font-semibold">{edit.id ? 'Alterar ação' : 'Nova ação'}</h3>
            <div className="grid grid-cols-2 gap-2">
              <div className="col-span-2"><label className="text-xs text-gray-500">Caminho da tela (PATH_TELA)</label>
                <input className={`${inp} w-full`} disabled={!!edit.id} value={edit.tela_path} onChange={(e) => setEdit({ ...edit, tela_path: e.target.value.trim() })} placeholder="/modulo/tela" /></div>
              <div><label className="text-xs text-gray-500">Nome da tela</label>
                <input className={`${inp} w-full`} value={edit.tela_nome} onChange={(e) => setEdit({ ...edit, tela_nome: e.target.value })} /></div>
              <div><label className="text-xs text-gray-500">Módulo</label>
                <input className={`${inp} w-full`} value={edit.modulo} onChange={(e) => setEdit({ ...edit, modulo: e.target.value })} /></div>
              <div><label className="text-xs text-gray-500">Chave (a-z, 0-9, -)</label>
                <input className={`${inp} w-full font-mono`} disabled={!!edit.id} value={edit.chave} onChange={(e) => setEdit({ ...edit, chave: e.target.value.toLowerCase() })} /></div>
              <div><label className="text-xs text-gray-500">Nome da ação</label>
                <input className={`${inp} w-full`} value={edit.nome} onChange={(e) => setEdit({ ...edit, nome: e.target.value })} /></div>
              <div><label className="text-xs text-gray-500">Tipo</label>
                <select className={`${inp} w-full`} value={edit.tipo} onChange={(e) => setEdit({ ...edit, tipo: e.target.value as Edicao['tipo'] })}>
                  <option value="PADRAO">Padrão (ver, incluir, editar, excluir, exportar, imprimir)</option>
                  <option value="ESPECIFICA">Específica</option>
                </select></div>
              <div className="flex items-end gap-3 text-sm">
                <label className="flex items-center gap-1"><input type="checkbox" checked={edit.existe_na_tela} onChange={(e) => setEdit({ ...edit, existe_na_tela: e.target.checked })} /> já existe na tela</label>
                {edit.id && <label className="flex items-center gap-1"><input type="checkbox" checked={edit.ativo} onChange={(e) => setEdit({ ...edit, ativo: e.target.checked })} /> ativa</label>}
              </div>
              <div className="col-span-2"><label className="text-xs text-gray-500">O que faz</label>
                <input className={`${inp} w-full`} value={edit.descricao} onChange={(e) => setEdit({ ...edit, descricao: e.target.value })} /></div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button className="px-3 py-1.5 rounded border text-sm dark:border-zinc-600" onClick={() => setEdit(null)}>Cancelar</button>
              <button className="px-3 py-1.5 rounded bg-blue-600 text-white text-sm disabled:opacity-40" disabled={salvando} onClick={salvar}>Salvar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
