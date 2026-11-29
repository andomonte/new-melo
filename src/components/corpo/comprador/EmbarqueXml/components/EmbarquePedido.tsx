/**
 * Aba "Pedido de compra" do embarque (Delphi: aba Pedido de Compra → Salvar / Gerar Pedido).
 * Fornecedor = cadastro da filial de origem; transportadora pelo CNPJ do embarque ou das notas;
 * comprador escolhido. Salvar confere os cadastros; Gerar cria a ordem EM já aprovada.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Save, ShoppingCart } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { DefaultButton } from '@/components/common/Buttons';
import ConfirmationModal from '@/components/common/ConfirmationModal';
import api from '@/components/services/api';
import { useToast } from '@/hooks/use-toast';
import { fmtData, fmtMoeda } from './EmbarqueMain';
import { usePode } from '@/hooks/usePode';

interface Cand { codigo: string; nome: string; doc: string; uf: string; fonte?: string; melo?: boolean }
interface DadosPedido {
  fornecedores: Cand[];
  transportadoras: Cand[];
  compradores: { codigo: string; nome: string }[];
  rascunho: { codcredor: string; codtransp: string; codcomprador: string } | null;
  sugestao: { codcredor: string | null; codtransp: string | null };
  codreq: string | null;
  ordem: { orc_id: string; orc_status: string; orc_data: string; orc_valor_total: string; req_id: string; req_id_composto: string } | null;
  itensSemAssociacao: number;
  itensTotal: number;
  transpNaoEncontrada: boolean;
  bloqueado: boolean;
}
type Problemas = { campo: string; itens: string[] }[];

const ROTULO: Record<string, string> = { fornecedor: 'Fornecedor', transportadora: 'Transportadora', comprador: 'Comprador' };

export const EmbarquePedido: React.FC<{ embId: string; melo: string; usuario: string; onMudou: () => void }> = ({
  embId, melo, usuario, onMudou,
}) => {
  const { toast } = useToast();
  // Modelo novo de acessos (os demais usuários: como hoje).
  const pode = usePode('/compras/entrada-xml/embarque');
  const [d, setD] = useState<DadosPedido | null>(null);
  const [loading, setLoading] = useState(true);
  const [executando, setExecutando] = useState(false);
  const [codcredor, setCodcredor] = useState('');
  const [codtransp, setCodtransp] = useState('');
  const [codcomprador, setCodcomprador] = useState('');
  const [problemas, setProblemas] = useState<Problemas>([]);
  const [salvo, setSalvo] = useState(false);
  const [confirmar, setConfirmar] = useState(false);

  const carregar = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.get('/api/embarque/pedido', { params: { embId, melo } });
      const x: DadosPedido = r.data.data;
      setD(x);
      setCodcredor(x.rascunho?.codcredor || x.sugestao.codcredor || '');
      setCodtransp(x.rascunho?.codtransp || x.sugestao.codtransp || '');
      setCodcomprador(x.rascunho?.codcomprador || '');
      setSalvo(!!x.rascunho);
      setProblemas([]);
    } catch (e: any) {
      toast({ title: 'Erro ao carregar o pedido', description: e?.response?.data?.message || e.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [embId, melo, toast]);

  useEffect(() => { carregar(); }, [carregar]);

  const alterou = (fn: (v: string) => void) => (v: string) => { fn(v); setSalvo(false); setProblemas([]); };

  const salvar = async () => {
    setExecutando(true);
    try {
      const r = await api.post('/api/embarque/pedido', { acao: 'salvar', embId, melo, codcredor, codtransp, codcomprador, username: usuario });
      if (r.data?.success) {
        toast({ title: r.data.message });
        setSalvo(true);
        setProblemas([]);
      } else {
        setProblemas(r.data?.problemas || []);
        setSalvo(false);
      }
    } catch (e: any) {
      toast({ title: 'Não foi possível salvar', description: e?.response?.data?.message || e.message, variant: 'destructive' });
    } finally {
      setExecutando(false);
    }
  };

  const gerar = async () => {
    setExecutando(true);
    try {
      const r = await api.post('/api/embarque/pedido', { acao: 'gerar', embId, melo, username: usuario });
      toast({ title: 'Pedido gerado', description: r.data?.message });
      setConfirmar(false);
      await carregar();
      onMudou();
    } catch (e: any) {
      toast({ title: 'Não foi possível gerar o pedido', description: e?.response?.data?.message || e.message, variant: 'destructive' });
    } finally {
      setExecutando(false);
    }
  };

  if (loading && !d) {
    return <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-blue-600" /></div>;
  }
  if (!d) return null;

  if (d.codreq) {
    return (
      <div className="rounded-md border border-green-300 bg-green-50 dark:bg-green-900/20 dark:border-green-700 p-4 text-sm">
        <div className="flex items-center gap-2 font-medium text-green-800 dark:text-green-200 mb-2">
          <CheckCircle2 className="w-5 h-5" /> Pedido de compra gerado
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-gray-800 dark:text-gray-200">
          <div><span className="text-xs text-gray-500">Ordem de compra</span><p className="font-medium">{d.codreq}</p></div>
          <div><span className="text-xs text-gray-500">Requisição</span><p className="font-medium">{d.ordem?.req_id || '-'}</p></div>
          <div><span className="text-xs text-gray-500">Data</span><p className="font-medium">{fmtData(d.ordem?.orc_data)}</p></div>
          <div><span className="text-xs text-gray-500">Valor</span><p className="font-medium">{d.ordem ? fmtMoeda(d.ordem.orc_valor_total) : '-'}</p></div>
        </div>
        {!d.ordem && (
          <p className="mt-2 text-amber-800 dark:text-amber-200">A ordem foi gerada no Delphi e não está no banco do web.</p>
        )}
        <p className="mt-3 text-gray-600 dark:text-gray-300">Próximo passo: gerar as entradas das notas deste embarque.</p>
      </div>
    );
  }
  if (d.bloqueado) return <p className="text-sm text-gray-500 py-6 text-center">As entradas deste embarque já foram geradas.</p>;

  const selClass = 'w-full px-2 py-1.5 border rounded text-sm dark:bg-zinc-700 dark:border-zinc-600';

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label className="text-xs text-gray-500 dark:text-gray-400">Fornecedor (filial de origem)</label>
          <select className={selClass} value={codcredor} onChange={(e) => alterou(setCodcredor)(e.target.value)}>
            <option value="">Selecione...</option>
            {d.fornecedores.map((f) => (
              <option key={f.codigo} value={f.codigo}>{f.codigo} · {f.nome}{f.melo ? '' : ' (outro cadastro com o mesmo CNPJ)'}</option>
            ))}
          </select>
          {!d.fornecedores.length && (
            <p className="text-xs text-red-600 mt-1">Nenhum fornecedor cadastrado com o CNPJ da filial de origem.</p>
          )}
        </div>
        <div>
          <label className="text-xs text-gray-500 dark:text-gray-400">Transportadora</label>
          <input
            list={`transp-${embId}`}
            className={selClass}
            value={codtransp}
            placeholder="Código da transportadora"
            onChange={(e) => alterou(setCodtransp)(e.target.value.trim())}
          />
          <datalist id={`transp-${embId}`}>
            {d.transportadoras.map((t) => (
              <option key={`${t.fonte}-${t.codigo}`} value={t.codigo}>
                {t.nome} ({t.fonte === 'E' ? 'transportador do embarque' : 'transportador das notas'})
              </option>
            ))}
          </datalist>
          <p className="text-xs text-gray-500 mt-1">
            {d.transportadoras.find((t) => t.codigo === codtransp)?.nome
              || (d.transpNaoEncontrada ? 'A empresa que transportou o embarque não foi encontrada nas transportadoras: informe o código.' : '')}
          </p>
        </div>
        <div>
          <label className="text-xs text-gray-500 dark:text-gray-400">Comprador</label>
          <select className={selClass} value={codcomprador} onChange={(e) => alterou(setCodcomprador)(e.target.value)}>
            <option value="">Selecione...</option>
            {d.compradores.map((c) => <option key={c.codigo} value={c.codigo}>{c.codigo} · {c.nome}</option>)}
          </select>
        </div>
      </div>

      {problemas.length > 0 && (
        <div className="rounded-md border border-red-300 bg-red-50 dark:bg-red-900/30 dark:border-red-700 p-3 text-sm text-red-900 dark:text-red-200">
          <div className="flex items-center gap-2 font-medium mb-1"><AlertTriangle className="w-4 h-4" /> Corrija antes de continuar</div>
          {problemas.map((p) => (
            <div key={p.campo} className="mt-1">
              <span className="font-medium">{ROTULO[p.campo] || p.campo}:</span> {p.itens.join(' ')}
              {p.campo !== 'comprador' && <span className="text-xs"> (atualize o cadastro e salve de novo)</span>}
            </div>
          ))}
        </div>
      )}

      {d.itensSemAssociacao > 0 && (
        <div className="rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-900/30 dark:border-amber-700 p-3 text-sm text-amber-900 dark:text-amber-200">
          {d.itensSemAssociacao} de {d.itensTotal} produto(s) ainda sem associação. Associe todos na aba Itens para gerar o pedido.
        </div>
      )}

      <div className="flex items-center gap-2">
        <DefaultButton text={executando ? 'Salvando...' : 'Salvar dados'} size="sm" variant="secondary" icon={<Save className="w-4 h-4" />}
          disabled={executando || !codcredor || !codtransp || !codcomprador} onClick={salvar} />
        <DefaultButton text="Gerar pedido" size="sm" icon={<ShoppingCart className="w-4 h-4" />}
          disabled={executando || !salvo || d.itensSemAssociacao > 0 || !pode('gerar-pedido')} onClick={() => setConfirmar(true)} />
        {salvo && <Badge variant="secondary">Dados salvos</Badge>}
      </div>

      <ConfirmationModal
        isOpen={confirmar}
        onClose={() => setConfirmar(false)}
        onConfirm={gerar}
        title="Gerar pedido de compra"
        type="info"
        loading={executando}
        confirmText="Gerar pedido"
        message={'Gerar agora a ordem de compra deste embarque?\n\nA ordem é do tipo EM (transferência), já aprovada e sem uso do orçamento, ' +
          'com um item por produto e as quantidades somadas de todas as notas. Depois de gerada, a associação dos itens não pode mais mudar.'}
      />
    </div>
  );
};
