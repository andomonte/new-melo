import React, { useEffect, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import api from '@/components/services/api';
import type { AcaoCatalogo } from './MatrizAcoes';

type Registro = {
  id: number; quando: string; usuario: string | null; entidade: string; entidade_id: string | null;
  operacao: string; antes: any; depois: any;
};
const inp = 'px-2 py-1.5 border rounded text-sm dark:bg-zinc-700 dark:border-zinc-600';
const ENTIDADES: Record<string, string> = {
  PERFIL: 'Perfil', USUARIO: 'Usuário', USUARIO_PERFIL: 'Perfil por filial', EXCECAO: 'Exceção', ACAO: 'Catálogo',
};

/** Resumo legível do que mudou. */
function resumo(r: Registro, nomeAcao: (id: number) => string) {
  const d = r.depois || {};
  const a = r.antes || {};
  switch (r.entidade) {
    case 'PERFIL':
      if (r.operacao === 'IMPORTAR') return `importado do Delphi (${d.acoes} ações)`;
      if (r.operacao === 'INCLUIR') return `criado${d.copiado_de ? ` como cópia (${d.acoes} ações)` : ''}`;
      return [
        a.nome !== d.nome ? `nome ${a.nome} → ${d.nome}` : '',
        a.ativo !== d.ativo ? (d.ativo ? 'reativado' : 'desativado') : '',
        d.acoes_incluidas?.length ? `+ ${d.acoes_incluidas.map(nomeAcao).join(', ')}` : '',
        d.acoes_retiradas?.length ? `− ${d.acoes_retiradas.map(nomeAcao).join(', ')}` : '',
      ].filter(Boolean).join(' · ') || 'dados alterados';
    case 'USUARIO':
      if (r.operacao === 'ATIVAR') return 'acesso novo LIGADO';
      if (r.operacao === 'DESATIVAR') return 'acesso novo desligado';
      if (r.operacao === 'IMPORTAR') return `importado do Delphi: ${d.perfil} (${d.excecoes} exceções)`;
      return 'incluído no modelo novo';
    case 'USUARIO_PERFIL':
      return `perfis por filial: ${(r.antes || []).map((x: any) => `${x.codigo_filial}=${x.perfil_id}`).join(', ') || '—'} → ${(r.depois || []).map((x: any) => `${x.codigo_filial}=${x.perfil_id}`).join(', ') || '—'}`;
    case 'EXCECAO': {
      const e = r.operacao === 'EXCLUIR' ? a : d;
      return `${r.operacao === 'EXCLUIR' ? 'removida' : 'incluída'}: ${e.login ?? ''} ${e.efeito === 'NEGAR' ? 'negar' : 'permitir'} ${nomeAcao(e.acao_id)} — ${e.motivo ?? ''}`;
    }
    case 'ACAO':
      return `${r.operacao === 'INCLUIR' ? 'nova ação' : 'ação alterada'}: ${d.tela_nome} › ${d.nome}`;
    default:
      return '';
  }
}

export default function AbaAuditoria({ catalogo }: { catalogo: AcaoCatalogo[] }) {
  const [f, setF] = useState({ usuario: '', entidade: '', alvo: '', de: '', ate: '' });
  const [linhas, setLinhas] = useState<Registro[]>([]);
  const [carregando, setCarregando] = useState(false);
  const porId = new Map(catalogo.map((a) => [a.id, `${a.tela_nome} › ${a.nome}`]));
  const nomeAcao = (id: number) => porId.get(Number(id)) || `#${id}`;

  const buscar = async () => {
    setCarregando(true);
    try {
      setLinhas((await api.get('/api/acessos/auditoria', { params: { ...f, limite: 500 } })).data.data);
    } finally {
      setCarregando(false);
    }
  };
  useEffect(() => { buscar(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex flex-col gap-2 h-full min-h-0">
      <div className="flex flex-wrap items-end gap-2">
        <input className={inp} placeholder="Quem fez" value={f.usuario} onChange={(e) => setF({ ...f, usuario: e.target.value })} />
        <select className={inp} value={f.entidade} onChange={(e) => setF({ ...f, entidade: e.target.value })}>
          <option value="">Tudo</option>
          {Object.entries(ENTIDADES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input className={inp} placeholder="Alvo (login, id)" value={f.alvo} onChange={(e) => setF({ ...f, alvo: e.target.value })} />
        <input type="date" className={inp} value={f.de} onChange={(e) => setF({ ...f, de: e.target.value })} />
        <input type="date" className={inp} value={f.ate} onChange={(e) => setF({ ...f, ate: e.target.value })} />
        <button className="flex items-center gap-1 px-3 py-1.5 rounded bg-blue-600 text-white text-sm" onClick={buscar}>
          {carregando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />} Buscar
        </button>
      </div>
      <div className="overflow-auto border rounded-lg flex-1 dark:border-zinc-700">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-gray-100 dark:bg-zinc-800"><tr>
            <th className="text-left px-2 py-1.5 w-36">Quando</th><th className="text-left px-2 w-32">Quem</th>
            <th className="text-left px-2 w-32">O quê</th><th className="text-left px-2 w-40">Alvo</th><th className="text-left px-2">Mudança</th></tr></thead>
          <tbody>
            {linhas.map((r) => (
              <tr key={r.id} className="border-t dark:border-zinc-800 align-top">
                <td className="px-2 py-1 text-xs">{new Date(r.quando).toLocaleString('pt-BR', { timeZone: 'America/Manaus' })}</td>
                <td className="px-2 py-1 text-xs">{r.usuario}</td>
                <td className="px-2 py-1 text-xs">{ENTIDADES[r.entidade] || r.entidade}</td>
                <td className="px-2 py-1 text-xs">{r.entidade_id}</td>
                <td className="px-2 py-1 text-xs">{resumo(r, nomeAcao)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
