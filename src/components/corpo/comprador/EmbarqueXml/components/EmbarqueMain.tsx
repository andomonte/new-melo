/**
 * Entrada por XML de Embarque — transferência entre filiais da Melo.
 * Delphi: Operação de compra › Entrada por XML › Entrada por XML de Embarque (TFrmPedidoEmbarque).
 *
 * Aqui: importar o XML enviado pela filial de origem, listar os embarques e associar os itens
 * aos produtos locais pelo código único. Gerar Pedido e Gerar Entradas vêm na próxima etapa.
 */
import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2, Upload } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { DefaultButton } from '@/components/common/Buttons';
import Carregamento from '@/utils/carregamento';
import SearchInput from '@/components/common/SearchInput2';
import SelectInput from '@/components/common/SelectPadrao';
import api from '@/components/services/api';
import { useToast } from '@/hooks/use-toast';
import { AuthContext } from '@/contexts/authContexts';
import { EmbarqueDetalhe } from './EmbarqueDetalhe';
import { usePode } from '@/hooks/usePode';

interface EmbarqueRow {
  emb_id: string;
  melo: string;
  codemb: string;
  data: string | null;
  exec: string | null;
  origem: string;
  sigla: string | null;
  nome_transp: string | null;
  codreq: string | null;
  faturas: number;
  total_nf: string;
  produtos: number;
  associados: number;
  entradas: number;
}

const STATUS_OPTIONS = [
  { value: 'PENDENTE', label: 'Pendentes' },
  { value: 'GERADO', label: 'Entradas geradas' },
  { value: 'ALL', label: 'Todos' },
];
const PER_PAGE_OPTIONS = ['10', '25', '50', '100'].map((v) => ({ value: v, label: v }));

export const fmtData = (d: string | null | undefined) => {
  if (!d) return '-';
  const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(d);
};
export const fmtMoeda = (v: any) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Compacta o arquivo no navegador (o XML de um embarque grande passa de 1 MB). */
async function compactar(arquivo: File): Promise<{ corpo: Blob; gzip: boolean }> {
  const CS = (globalThis as any).CompressionStream;
  if (!CS) return { corpo: arquivo, gzip: false };
  const stream = arquivo.stream().pipeThrough(new CS('gzip'));
  return { corpo: await new Response(stream).blob(), gzip: true };
}

export const EmbarqueMain: React.FC = () => {
  const { user } = useContext(AuthContext);
  const { toast } = useToast();
  // Modelo novo de acessos (os demais usuários: como hoje).
  const pode = usePode('/compras/entrada-xml/embarque');
  const [data, setData] = useState<EmbarqueRow[]>([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 0, total: 0 });
  const [loading, setLoading] = useState(false);
  const [perPage, setPerPage] = useState(25);
  const [busca, setBusca] = useState('');
  const [status, setStatus] = useState('PENDENTE');
  const [importando, setImportando] = useState(false);
  const [aberto, setAberto] = useState<{ embId: string; melo: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const usuarioLogado = (): string => {
    if (user?.usuario) return String(user.usuario);
    try {
      const perfil = JSON.parse(localStorage.getItem('perfilUserMelo') || 'null');
      if (perfil?.usuario) return String(perfil.usuario);
    } catch { /* ignora */ }
    return 'Sistema';
  };

  const carregar = useCallback(async (page = 1) => {
    setLoading(true);
    try {
      const r = await api.get('/api/embarque/list', { params: { page, limit: perPage, status, busca: busca || undefined } });
      if (r.data?.success) {
        setData(r.data.data || []);
        setPagination(r.data.pagination);
      }
    } catch (e: any) {
      toast({ title: 'Erro ao carregar embarques', description: e?.response?.data?.message || e.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [perPage, status, busca, toast]);

  useEffect(() => { carregar(1); }, [perPage, status]); // eslint-disable-line react-hooks/exhaustive-deps

  const importar = async (arquivo: File) => {
    setImportando(true);
    try {
      const { corpo, gzip } = await compactar(arquivo);
      const r = await api.post('/api/embarque/importar', corpo, {
        headers: { 'Content-Type': 'application/octet-stream', ...(gzip ? { 'X-Compressao': 'gzip' } : {}) },
        transformRequest: [(d: any) => d],
      });
      toast({ title: 'XML importado', description: r.data?.message });
      setStatus('PENDENTE');
      await carregar(1);
      if (r.data?.data) setAberto({ embId: String(r.data.data.embId), melo: String(r.data.data.melo) });
    } catch (e: any) {
      const msg = e?.response?.data?.message
        || (e?.response?.status === 413 || e?.response?.status === 500
          ? `O servidor recusou o arquivo (HTTP ${e.response.status}). Se o embarque for muito grande, tente pelo endereço da Vercel ou local.`
          : e.message);
      toast({ title: 'Não foi possível importar', description: msg, variant: 'destructive' });
    } finally {
      setImportando(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const situacao = (r: EmbarqueRow) => {
    if (r.exec === 'S' || r.entradas > 0) return <Badge variant="outline">Entradas geradas</Badge>;
    if (r.codreq) return <Badge variant="default">Pedido gerado</Badge>;
    if (r.produtos > 0 && r.associados >= r.produtos) return <Badge variant="secondary">Itens associados</Badge>;
    return <Badge variant="destructive">Associar itens</Badge>;
  };

  return (
    <div className="h-full flex flex-col bg-white dark:bg-slate-900">
      <div className="px-10 pt-4 pb-1 flex-shrink-0">
        <div className="flex justify-between items-center mb-2">
          <div className="text-lg font-bold text-[#347AB6] dark:text-gray-200">Entrada por XML de Embarque</div>
          <div className="flex items-center gap-2">
            <input
              ref={inputRef}
              type="file"
              accept=".xml,text/xml,application/xml"
              className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) importar(f); }}
            />
            <DefaultButton
              text={importando ? 'Importando...' : 'Importar XML'}
              size="sm"
              disabled={importando || !pode('importar-xml')}
              icon={importando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              onClick={() => inputRef.current?.click()}
            />
          </div>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-hidden">
        <div className="h-full pb-6 overflow-hidden">
          <main className="px-4 w-full h-full">
            <div
              className="border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 rounded-lg flex flex-col w-full overflow-hidden"
              style={{ height: 'calc(100vh - 200px)' }}
            >
              <div className="border-b border-gray-200 dark:border-zinc-700 p-2 flex justify-between items-center gap-2">
                <SearchInput
                  placeholder="Pesquisar por embarque, origem, transportadora, NF ou chave..."
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setBusca(e.target.value)}
                  onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') carregar(1); }}
                  onBlur={() => carregar(1)}
                />
                <div className="w-[180px] flex-shrink-0">
                  <SelectInput name="status" label="" value={status} options={STATUS_OPTIONS} onValueChange={setStatus} />
                </div>
              </div>

              <div className="flex-1 overflow-auto">
                <table className="table-auto w-full border-collapse text-sm text-center">
                  <thead className="sticky top-0 z-10">
                    <tr>
                      {['Embarque', 'Origem', 'Data', 'Transportadora', 'Notas', 'Total NFs', 'Itens associados', 'Ordem de compra', 'Situação'].map((h) => (
                        <th key={h} className="px-2 py-2 bg-gray-200 dark:bg-zinc-800 whitespace-nowrap">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {loading ? (
                      <tr><td colSpan={9}><div className="flex justify-center py-20"><Carregamento texto="BUSCANDO DADOS" /></div></td></tr>
                    ) : data.length === 0 ? (
                      <tr><td colSpan={9} className="py-20">Nenhum embarque neste filtro.</td></tr>
                    ) : (
                      data.map((r) => (
                        <tr
                          key={`${r.emb_id}-${r.melo}`}
                          className="hover:bg-gray-100 dark:hover:bg-zinc-800 cursor-pointer"
                          onClick={() => setAberto({ embId: r.emb_id, melo: r.melo })}
                        >
                          <td className="border-t border-gray-300 dark:border-zinc-600 px-3 py-2 font-medium">{r.codemb}</td>
                          <td className="border-t border-gray-300 dark:border-zinc-600 px-3 py-2">{r.sigla || r.origem}</td>
                          <td className="border-t border-gray-300 dark:border-zinc-600 px-3 py-2">{fmtData(r.data)}</td>
                          <td className="border-t border-gray-300 dark:border-zinc-600 px-3 py-2 truncate max-w-[260px]">{r.nome_transp || '-'}</td>
                          <td className="border-t border-gray-300 dark:border-zinc-600 px-3 py-2">{r.faturas}</td>
                          <td className="border-t border-gray-300 dark:border-zinc-600 px-3 py-2">{fmtMoeda(r.total_nf)}</td>
                          <td className="border-t border-gray-300 dark:border-zinc-600 px-3 py-2">{r.associados}/{r.produtos}</td>
                          <td className="border-t border-gray-300 dark:border-zinc-600 px-3 py-2">{r.codreq || '-'}</td>
                          <td className="border-t border-gray-300 dark:border-zinc-600 px-3 py-2">{situacao(r)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="flex-shrink-0 border-t border-gray-300 dark:border-zinc-500 bg-gray-200 dark:bg-zinc-800 px-2 py-2 flex justify-between items-center">
                <div className="flex items-center gap-1 text-gray-600 dark:text-gray-300">
                  <span className="text-sm">Qtd. Itens:</span>
                  <SelectInput name="perPage" label="" value={String(perPage)} options={PER_PAGE_OPTIONS} onValueChange={(v) => setPerPage(parseInt(v))} />
                  <span className="text-sm ml-3">{pagination.total} embarque(s)</span>
                </div>
                <div className="flex gap-2 items-center text-sm">
                  <button
                    onClick={() => pagination.page > 1 && carregar(pagination.page - 1)}
                    disabled={pagination.page <= 1}
                    className="p-1 hover:text-blue-600 disabled:opacity-40"
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <span>Página {pagination.page} de {pagination.totalPages || 1}</span>
                  <button
                    onClick={() => pagination.page < pagination.totalPages && carregar(pagination.page + 1)}
                    disabled={pagination.page >= pagination.totalPages}
                    className="p-1 hover:text-blue-600 disabled:opacity-40"
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>
              </div>
            </div>
          </main>
        </div>
      </div>

      {aberto && (
        <EmbarqueDetalhe
          embId={aberto.embId}
          melo={aberto.melo}
          usuario={usuarioLogado()}
          onClose={() => { setAberto(null); carregar(pagination.page); }}
        />
      )}
    </div>
  );
};
