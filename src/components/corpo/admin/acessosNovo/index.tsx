/**
 * Acessos › Perfis e Usuários (novo) — /admin/acessos.
 * Administração do modelo novo de acessos (acs_*): perfis com ações por tela, perfil por filial,
 * exceções por usuário, ligar/desligar o acesso novo, permissões (só consulta) e auditoria.
 * Acesso por tela em níveis (Sem acesso / Consulta / Uso / Completo / Personalizado): migration 131.
 * Plano: documentacao/PLANO_ACESSOS_NOVO.md (etapa 4). Separado das telas de acesso atuais.
 */
import React, { useCallback, useContext, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import api from '@/components/services/api';
import { AuthContext } from '@/contexts/authContexts';
import AbaPerfis, { PerfilResumo } from './AbaPerfis';
import AbaUsuarios from './AbaUsuarios';
import AbaAuditoria from './AbaAuditoria';
import AbaPermissoes from './AbaPermissoes';
import type { AcaoCatalogo } from './MatrizAcoes';

const TELA = '/admin/acessos';
type Aba = 'perfis' | 'usuarios' | 'permissoes' | 'auditoria';

export default function AcessosNovo() {
  const { user } = useContext(AuthContext);
  const [aba, setAba] = useState<Aba>('usuarios');
  const [catalogo, setCatalogo] = useState<AcaoCatalogo[]>([]);
  const [perfis, setPerfis] = useState<PerfilResumo[]>([]);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(true);

  // Quem está no acesso novo precisa da ação; no modelo atual, ver a tela já dá tudo
  // (as APIs conferem do mesmo jeito).
  const pode = (chave: string) => (user?.acessoNovo ? (user.acoes ?? []).includes(`${TELA}:${chave}`) : true);

  const recarregarCatalogo = useCallback(async () => {
    setCatalogo((await api.get('/api/acessos/catalogo', { params: { inativas: 1 } })).data.data);
  }, []);
  const recarregarPerfis = useCallback(async () => {
    setPerfis((await api.get('/api/acessos/perfis')).data.data);
  }, []);

  useEffect(() => {
    Promise.all([recarregarCatalogo(), recarregarPerfis()])
      .catch((e) => setErro(e?.response?.data?.error || e.message))
      .finally(() => setCarregando(false));
  }, [recarregarCatalogo, recarregarPerfis]);

  const ativas = catalogo.filter((a) => a.ativo !== false);
  const abas: { id: Aba; nome: string }[] = [
    { id: 'usuarios', nome: 'Usuários' },
    { id: 'perfis', nome: 'Perfis' },
    { id: 'permissoes', nome: 'Permissões' },
    { id: 'auditoria', nome: 'Auditoria' },
  ];

  return (
    <div className="flex flex-col h-full min-h-0 p-4 gap-3">
      <div className="flex items-center gap-4">
        <h2 className="text-xl font-semibold text-blue-700 dark:text-blue-300">Perfis e Usuários (novo)</h2>
        <span className="text-xs text-gray-500">
          Só vale para quem estiver com &quot;acesso novo&quot; ligado. Os demais continuam com o acesso de hoje.
        </span>
      </div>
      <div className="flex gap-1 border-b dark:border-zinc-700">
        {abas.map((a) => (
          <button key={a.id} onClick={() => setAba(a.id)}
            className={`px-4 py-2 text-sm -mb-px border-b-2 ${aba === a.id ? 'border-blue-600 text-blue-700 dark:text-blue-300 font-medium' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>
            {a.nome}
          </button>
        ))}
      </div>
      <div className="flex-1 min-h-0">
        {carregando ? <Loader2 className="w-6 h-6 animate-spin" />
          : erro ? <div className="text-red-600 text-sm">{erro}</div>
          : aba === 'perfis' ? <AbaPerfis catalogo={ativas} perfis={perfis} recarregarPerfis={recarregarPerfis} podeEditar={pode('editar-perfis')} />
          : aba === 'usuarios' ? <AbaUsuarios catalogo={ativas} perfis={perfis} podeEditar={pode('editar-usuarios')} podeAtivar={pode('ativar-acesso-novo')} loginAtual={user?.usuario || ''} />
          : aba === 'permissoes' ? <AbaPermissoes catalogo={ativas} perfis={perfis} />
          : <AbaAuditoria catalogo={catalogo} />}
      </div>
    </div>
  );
}
