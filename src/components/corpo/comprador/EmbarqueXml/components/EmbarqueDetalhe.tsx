/**
 * Detalhe do embarque: notas do lote e itens agrupados pelo produto de origem, com a
 * associação ao produto local pelo código único (Delphi: aba Pedido de Compra, Criar/Limpar
 * associação). Associar mostra os avisos antes de gravar; Limpar devolve ao produto o código
 * único que ele tinha.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Link2, Loader2, Search, Trash2, Unlink, Wand2, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { DefaultButton } from '@/components/common/Buttons';
import ConfirmationModal from '@/components/common/ConfirmationModal';
import api from '@/components/services/api';
import { useToast } from '@/hooks/use-toast';
import { fmtData, fmtMoeda } from './EmbarqueMain';
import { EmbarquePedido } from './EmbarquePedido';
import { EmbarqueEntradas } from './EmbarqueEntradas';
import { usePode } from '@/hooks/usePode';

interface Item {
  codprod: string;
  ref: string | null;
  descr: string | null;
  marca: string | null;
  codunico: string;
  qtde: string;
  prunit: string | null;
  total: string | null;
  notas: number;
  codprod_destino: string | null;
  ref_destino: string | null;
  descr_destino: string | null;
  marca_destino: string | null;
  codunico_destino: string | null;
  associado_pela_tela: boolean;
}

interface Fatura {
  codfat: string;
  nroform: string | null;
  serie: string | null;
  data: string | null;
  totalnf: string | null;
  chave: string | null;
  itens: number;
  codent: string | null;
}

interface Detalhe {
  emb_id: string;
  melo: string;
  codemb: string;
  data: string | null;
  exec: string | null;
  origem: string;
  sigla: string | null;
  cnpj_origem: string | null;
  nome_transp: string | null;
  cnpj_transp: string | null;
  codreq: string | null;
  tem_entrada: boolean;
  faturas: Fatura[];
  itens: Item[];
}

interface Aviso { codigo: string; mensagem: string }

const fmtQtd = (v: any) => {
  const n = Number(v) || 0;
  return n % 1 === 0 ? String(n) : n.toFixed(2);
};

export const EmbarqueDetalhe: React.FC<{ embId: string; melo: string; usuario: string; onClose: () => void }> = ({
  embId, melo, usuario, onClose,
}) => {
  const { toast } = useToast();
  // Modelo novo de acessos (os demais usuários: como hoje).
  const pode = usePode('/compras/entrada-xml/embarque');
  const [data, setData] = useState<Detalhe | null>(null);
  const [loading, setLoading] = useState(true);
  const [executando, setExecutando] = useState(false);
  const [aba, setAba] = useState<'itens' | 'notas' | 'pedido' | 'entradas'>('itens');
  const [buscaItem, setBuscaItem] = useState<Item | null>(null);
  const [pendente, setPendente] = useState<{ item: Item; destino: string; avisos: Aviso[] } | null>(null);
  const [limpar, setLimpar] = useState<Item | null>(null);
  const [excluir, setExcluir] = useState(false);

  const carregar = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.get('/api/embarque/detalhe', { params: { embId, melo } });
      if (r.data?.success) setData(r.data.data);
    } catch (e: any) {
      toast({ title: 'Erro ao carregar o embarque', description: e?.response?.data?.message || e.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [embId, melo, toast]);

  useEffect(() => { carregar(); }, [carregar]);

  const acao = async (corpo: Record<string, any>) => {
    setExecutando(true);
    try {
      const r = await api.post('/api/embarque/acao', { embId, melo, username: usuario, ...corpo });
      return r.data;
    } catch (e: any) {
      toast({ title: 'Não foi possível concluir', description: e?.response?.data?.message || e.message, variant: 'destructive' });
      return null;
    } finally {
      setExecutando(false);
    }
  };

  const associar = async (item: Item, destino: string, confirmar = false) => {
    const r = await acao({ acao: 'associar', codprodOrigem: item.codprod, codprodDestino: destino, confirmar });
    if (!r) return;
    if (r.precisaConfirmar) {
      setBuscaItem(null);
      setPendente({ item, destino, avisos: r.avisos || [] });
      return;
    }
    toast({ title: r.message || 'Item associado' });
    setBuscaItem(null);
    setPendente(null);
    await carregar();
  };

  const executarSimples = async (corpo: Record<string, any>, depois?: () => void) => {
    const r = await acao(corpo);
    if (r) {
      toast({ title: r.message || 'Feito' });
      depois?.();
      await carregar();
    }
  };

  const editavel = !!data && data.exec !== 'S' && !data.tem_entrada && !data.codreq;
  const semAssoc = data?.itens.filter((i) => !i.codprod_destino).length ?? 0;
  const totalNotas = data?.faturas.reduce((s, f) => s + (Number(f.totalnf) || 0), 0) ?? 0;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex justify-center items-center px-2">
      <div className="bg-white dark:bg-zinc-800 rounded-lg shadow-xl w-full max-w-6xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-zinc-700">
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Embarque {data?.codemb || ''}</h2>
            {data && <Badge variant="outline">{data.sigla || data.origem}</Badge>}
            {data && (data.exec === 'S' || data.tem_entrada
              ? <Badge variant="outline">Entradas geradas</Badge>
              : data.codreq ? <Badge>Pedido {data.codreq}</Badge> : <Badge variant="secondary">Pendente</Badge>)}
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"><X className="w-6 h-6" /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {loading && !data ? (
            <div className="flex items-center justify-center h-40">
              <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
              <span className="ml-3 text-gray-600 dark:text-gray-400">Carregando...</span>
            </div>
          ) : data ? (
            <>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-4">
                <Info rotulo="Origem" valor={`${data.origem}${data.cnpj_origem ? ` · ${data.cnpj_origem}` : ''}`} />
                <Info rotulo="Recebido em" valor={fmtData(data.data)} />
                <Info rotulo="Transportadora" valor={`${data.nome_transp || '-'}${data.cnpj_transp ? ` · ${data.cnpj_transp}` : ''}`} />
                <Info rotulo="Notas / total" valor={`${data.faturas.length} · ${fmtMoeda(totalNotas)}`} />
                <Info rotulo="Itens associados" valor={`${data.itens.length - semAssoc} de ${data.itens.length}`} />
              </div>

              {editavel && semAssoc > 0 && (
                <div className="mb-3 rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-900/30 dark:border-amber-700 p-3 text-sm text-amber-900 dark:text-amber-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                  {semAssoc} produto(s) sem associação. Associe cada um ao produto de Manaus correspondente; o código único
                  dele passa a reconhecer o produto nos próximos embarques.
                </div>
              )}

              <div className="flex gap-2 mb-2 border-b border-gray-200 dark:border-zinc-700">
                {(['itens', 'notas', 'pedido', 'entradas'] as const).map((a) => (
                  <button
                    key={a}
                    onClick={() => setAba(a)}
                    className={`px-3 py-1.5 text-sm -mb-px border-b-2 ${aba === a ? 'border-blue-600 text-blue-700 dark:text-blue-300 font-medium' : 'border-transparent text-gray-500'}`}
                  >
                    {a === 'itens' ? `Itens (${data.itens.length})` : a === 'notas' ? `Notas fiscais (${data.faturas.length})` : a === 'pedido' ? 'Pedido de compra' : 'Entradas'}
                  </button>
                ))}
              </div>

              {aba === 'entradas' ? (
                <EmbarqueEntradas embId={embId} melo={melo} usuario={usuario} faturas={data.faturas} onMudou={carregar} />
              ) : aba === 'pedido' ? (
                <EmbarquePedido embId={embId} melo={melo} usuario={usuario} onMudou={carregar} />
              ) : aba === 'itens' ? (
                <div className="border border-gray-200 dark:border-zinc-700 rounded-lg overflow-auto max-h-[52vh]">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0">
                      <tr className="bg-gray-100 dark:bg-zinc-700">
                        <th className="px-3 py-2 text-left">Produto na origem</th>
                        <th className="px-3 py-2 text-left">Marca</th>
                        <th className="px-3 py-2 text-center">Cód. único</th>
                        <th className="px-3 py-2 text-center">Qtd</th>
                        <th className="px-3 py-2 text-right">Preço transf.</th>
                        <th className="px-3 py-2 text-left">Produto em Manaus</th>
                        {editavel && <th className="px-3 py-2 text-center w-[120px]">Ações</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {data.itens.map((i) => (
                        <tr key={i.codprod} className="border-t border-gray-200 dark:border-zinc-700 align-top">
                          <td className="px-3 py-2">
                            <div className="font-medium text-gray-900 dark:text-gray-100">{i.ref || '-'} <span className="text-xs text-gray-500">({i.codprod})</span></div>
                            <div className="text-xs text-gray-500 dark:text-gray-400 truncate max-w-[280px]">{i.descr}</div>
                          </td>
                          <td className="px-3 py-2 text-xs">{i.marca || '-'}</td>
                          <td className="px-3 py-2 text-center text-xs">{i.codunico}</td>
                          <td className="px-3 py-2 text-center">{fmtQtd(i.qtde)}</td>
                          <td className="px-3 py-2 text-right">{i.prunit != null ? fmtMoeda(i.prunit) : '-'}</td>
                          <td className="px-3 py-2">
                            {i.codprod_destino ? (
                              <>
                                <div className="font-medium text-gray-900 dark:text-gray-100">
                                  {i.ref_destino || '-'} <span className="text-xs text-gray-500">({i.codprod_destino})</span>
                                  {i.associado_pela_tela && <Badge variant="secondary" className="ml-2">pela tela</Badge>}
                                </div>
                                <div className="text-xs text-gray-500 dark:text-gray-400 truncate max-w-[280px]">
                                  {i.descr_destino}{i.marca_destino ? ` · ${i.marca_destino}` : ''}
                                </div>
                              </>
                            ) : (
                              <span className="text-red-600 dark:text-red-400 text-xs font-medium">Sem associação</span>
                            )}
                          </td>
                          {editavel && (
                            <td className="px-3 py-2 text-center whitespace-nowrap">
                              {i.codprod_destino ? (
                                <button
                                  title="Limpar associação"
                                  disabled={executando || !pode('editar')}
                                  onClick={() => setLimpar(i)}
                                  className="p-1 text-gray-500 hover:text-red-600 disabled:opacity-40"
                                >
                                  <Unlink className="w-4 h-4" />
                                </button>
                              ) : (
                                <button
                                  title="Associar produto"
                                  disabled={executando || !pode('editar')}
                                  onClick={() => setBuscaItem(i)}
                                  className="p-1 text-gray-500 hover:text-blue-600 disabled:opacity-40"
                                >
                                  <Link2 className="w-4 h-4" />
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="border border-gray-200 dark:border-zinc-700 rounded-lg overflow-auto max-h-[52vh]">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0">
                      <tr className="bg-gray-100 dark:bg-zinc-700">
                        <th className="px-3 py-2 text-left">NF</th>
                        <th className="px-3 py-2 text-left">Fatura origem</th>
                        <th className="px-3 py-2 text-center">Emissão</th>
                        <th className="px-3 py-2 text-center">Itens</th>
                        <th className="px-3 py-2 text-right">Total NF</th>
                        <th className="px-3 py-2 text-left">Chave</th>
                        <th className="px-3 py-2 text-center">Entrada</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.faturas.map((f) => (
                        <tr key={f.codfat} className="border-t border-gray-200 dark:border-zinc-700">
                          <td className="px-3 py-2 font-medium">{f.nroform ? Number(f.nroform) : '-'}{f.serie ? `/${f.serie}` : ''}</td>
                          <td className="px-3 py-2">{f.codfat}</td>
                          <td className="px-3 py-2 text-center">{fmtData(f.data)}</td>
                          <td className="px-3 py-2 text-center">{f.itens}</td>
                          <td className="px-3 py-2 text-right">{fmtMoeda(f.totalnf)}</td>
                          <td className="px-3 py-2 text-xs font-mono">{f.chave || '-'}</td>
                          <td className="px-3 py-2 text-center">{f.codent || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : (
            <div className="text-center py-10 text-gray-500">Embarque não encontrado.</div>
          )}
        </div>

        <div className="p-4 border-t border-gray-200 dark:border-zinc-700 flex justify-between gap-2">
          <div>
            {editavel && (
              <DefaultButton text="Excluir embarque" size="sm" variant="destructive" icon={<Trash2 className="w-4 h-4" />}
                disabled={executando || !pode('excluir-embarque')} onClick={() => setExcluir(true)} />
            )}
          </div>
          <div className="flex gap-2">
            {editavel && semAssoc > 0 && (
              <DefaultButton text="Associar pelo código único" size="sm" variant="secondary" icon={<Wand2 className="w-4 h-4" />}
                disabled={executando || !pode('editar')} onClick={() => executarSimples({ acao: 'automatico' })} />
            )}
            <DefaultButton text="Fechar" size="sm" variant="secondary" onClick={onClose} />
          </div>
        </div>
      </div>

      {buscaItem && (
        <ModalBuscaProduto
          item={buscaItem}
          executando={executando}
          onClose={() => setBuscaItem(null)}
          onEscolher={(codprod) => associar(buscaItem, codprod)}
        />
      )}

      <ConfirmationModal
        isOpen={!!pendente}
        onClose={() => setPendente(null)}
        onConfirm={() => pendente && associar(pendente.item, pendente.destino, true)}
        title="Confirmar associação"
        type="warning"
        loading={executando}
        confirmText="Associar mesmo assim"
        message={pendente
          ? `${pendente.avisos.map((a) => '• ' + a.mensagem).join('\n')}\n\nSe associar, dá para desfazer pelo Limpar: os códigos únicos voltam como estão hoje.`
          : ''}
      />
      <ConfirmationModal
        isOpen={!!limpar}
        onClose={() => setLimpar(null)}
        onConfirm={() => limpar && executarSimples({ acao: 'limpar', codprodOrigem: limpar.codprod }, () => setLimpar(null))}
        title="Limpar associação"
        type="warning"
        loading={executando}
        confirmText="Limpar"
        message={limpar
          ? `Desfazer a associação de ${limpar.ref || limpar.codprod} com o produto ${limpar.codprod_destino} neste embarque? ` +
            (limpar.associado_pela_tela
              ? 'O código único dos produtos volta ao que era antes desta associação.'
              : 'A associação veio do código único que o produto já tinha: o cadastro do produto não muda.')
          : ''}
      />
      <ConfirmationModal
        isOpen={excluir}
        onClose={() => setExcluir(false)}
        onConfirm={() => executarSimples({ acao: 'excluir' }, () => { setExcluir(false); onClose(); })}
        title="Excluir embarque"
        type="danger"
        loading={executando}
        confirmText="Excluir"
        message="Excluir este embarque importado? As notas e itens saem da tela e o XML pode ser importado de novo."
      />
    </div>
  );
};

const ModalBuscaProduto: React.FC<{
  item: Item;
  executando: boolean;
  onClose: () => void;
  onEscolher: (codprod: string) => void;
}> = ({ item, executando, onClose, onEscolher }) => {
  const [termo, setTermo] = useState(item.ref || '');
  const [lista, setLista] = useState<any[]>([]);
  const [buscando, setBuscando] = useState(false);

  const buscar = useCallback(async (t: string) => {
    if (!t.trim()) return;
    setBuscando(true);
    try {
      const r = await api.get('/api/entrada-xml/produtos/search', { params: { search: t.trim() } });
      setLista(r.data?.data || []);
    } catch {
      setLista([]);
    } finally {
      setBuscando(false);
    }
  }, []);

  useEffect(() => { if (item.ref) buscar(item.ref); }, [item.ref, buscar]);

  return (
    <div className="fixed inset-0 z-[60] bg-black/50 flex justify-center items-center px-2">
      <div className="bg-white dark:bg-zinc-800 rounded-lg shadow-xl w-full max-w-3xl max-h-[80vh] flex flex-col">
        <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-zinc-700">
          <div>
            <h3 className="font-semibold text-gray-900 dark:text-gray-100">Associar produto</h3>
            <p className="text-xs text-gray-500">
              Origem: {item.ref || '-'} ({item.codprod}) · {item.descr} · {item.marca || 'sem marca'} · código único {item.codunico}
            </p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-4 flex gap-2">
          <input
            autoFocus
            value={termo}
            onChange={(e) => setTermo(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') buscar(termo); }}
            placeholder="Referência, código ou descrição"
            className="flex-1 px-3 py-1.5 border rounded dark:bg-zinc-700 dark:border-zinc-600 text-sm"
          />
          <DefaultButton text="Buscar" size="sm" icon={<Search className="w-4 h-4" />} onClick={() => buscar(termo)} />
        </div>
        <div className="flex-1 overflow-auto px-4 pb-4">
          {buscando ? (
            <div className="flex justify-center py-8"><Loader2 className="w-6 h-6 animate-spin text-blue-600" /></div>
          ) : lista.length === 0 ? (
            <p className="text-center text-sm text-gray-500 py-8">Nenhum produto encontrado.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-100 dark:bg-zinc-700">
                  <th className="px-2 py-1.5 text-left">Código</th>
                  <th className="px-2 py-1.5 text-left">Referência</th>
                  <th className="px-2 py-1.5 text-left">Descrição</th>
                  <th className="px-2 py-1.5 text-left">Marca</th>
                  <th className="px-2 py-1.5" />
                </tr>
              </thead>
              <tbody>
                {lista.map((p) => {
                  const marcaDif = item.marca && String(p.marca || '').toUpperCase() !== item.marca.toUpperCase();
                  return (
                    <tr key={p.id} className="border-t border-gray-200 dark:border-zinc-700">
                      <td className="px-2 py-1.5">{p.id}</td>
                      <td className="px-2 py-1.5 font-medium">{p.ref || '-'}</td>
                      <td className="px-2 py-1.5 truncate max-w-[260px]">{p.descricao}</td>
                      <td className={`px-2 py-1.5 ${marcaDif ? 'text-amber-700 dark:text-amber-300' : ''}`}>{p.marca}</td>
                      <td className="px-2 py-1.5 text-right">
                        <DefaultButton text="Associar" size="sm" disabled={executando} onClick={() => onEscolher(String(p.id))} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};

const Info: React.FC<{ rotulo: string; valor: string | null | undefined }> = ({ rotulo, valor }) => (
  <div>
    <span className="text-xs text-gray-500 dark:text-gray-400">{rotulo}</span>
    <p className="text-sm font-medium text-gray-900 dark:text-gray-100 break-words">{valor || '-'}</p>
  </div>
);
