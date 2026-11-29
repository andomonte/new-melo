/**
 * Embarque (lado da origem) — Delphi: Operação de compra › Embarque (TFrmEmbarque).
 * Abas: Embarques (consulta, Novo/Editar, Enviar, Excluir), Criar/Editar (juntar NFs de
 * transferência da filial de destino no embarque) e Relatórios.
 */
import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Barcode, Download, FileText, Loader2, Mail, Pencil, Plus, Search, Send, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { DefaultButton } from '@/components/common/Buttons';
import ConfirmationModal from '@/components/common/ConfirmationModal';
import api from '@/components/services/api';
import { useToast } from '@/hooks/use-toast';
import { AuthContext } from '@/contexts/authContexts';
import { ModalEnviarEmbarque } from './ModalEnviarEmbarque';
import { usePode } from '@/hooks/usePode';

interface Filial { codcli: string; id: string; nome: string; sigla: string; cnpj: string; ativo: string }
interface Embarque { codemb: string; data: string; codcli: string; melo: string; faturas: number; situacao: string | null; envios: number }
interface Fatura { codfat: string; nroform: string; data: string; serie: string | null; vendedor: string | null; transp: string | null; tipo: string; totalnf: string | null; chave: string | null }

export const fmtData = (d: any) => {
  if (!d) return '-';
  const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(d);
};
export const fmtMoeda = (v: any) => (v == null ? '-' : (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const hoje = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Manaus' })).toISOString().slice(0, 10);
const diasAtras = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };

const SITUACAO: Record<string, { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline' }> = {
  '0': { label: 'Enviando', variant: 'secondary' },
  '1': { label: 'Tentativa', variant: 'secondary' },
  '2': { label: 'Não enviado', variant: 'destructive' },
  '3': { label: 'Enviado', variant: 'outline' },
};

const inp = 'px-2 py-1.5 border rounded text-sm dark:bg-zinc-700 dark:border-zinc-600';
const th = 'px-2 py-1.5 bg-gray-200 dark:bg-zinc-800 text-left whitespace-nowrap sticky top-0';
const td = 'px-2 py-1.5 border-t border-gray-200 dark:border-zinc-700 whitespace-nowrap';

export const EmbarqueOrigemMain: React.FC = () => {
  const { user } = useContext(AuthContext);
  const { toast } = useToast();
  // Modelo novo de acessos (os demais usuários: como hoje).
  const podeAcao = usePode('/compras/embarque');
  const [aba, setAba] = useState<'embarques' | 'editar' | 'relatorios'>('embarques');
  const [filiais, setFiliais] = useState<Filial[]>([]);
  const [codcli, setCodcli] = useState('');
  const [usaPeriodo, setUsaPeriodo] = useState(false);
  const [dtIni, setDtIni] = useState(diasAtras(30));
  const [dtFim, setDtFim] = useState(hoje());
  const [embarques, setEmbarques] = useState<Embarque[]>([]);
  const [sel, setSel] = useState<Embarque | null>(null);
  const [faturasSel, setFaturasSel] = useState<Fatura[]>([]);
  const [loading, setLoading] = useState(false);
  const [executando, setExecutando] = useState(false);
  const [confirmarExcluir, setConfirmarExcluir] = useState(false);
  const [enviarAberto, setEnviarAberto] = useState(false);
  const [editando, setEditando] = useState<{ codemb: number | null; confirmarEnviado: boolean }>({ codemb: null, confirmarEnviado: false });
  const [confirmarEditarEnviado, setConfirmarEditarEnviado] = useState(false);

  const usuario = (): string => {
    if (user?.usuario) return String(user.usuario);
    try { return JSON.parse(localStorage.getItem('perfilUserMelo') || 'null')?.usuario || 'Sistema'; } catch { return 'Sistema'; }
  };
  const erro = (titulo: string, e: any) => toast({ title: titulo, description: e?.response?.data?.message || e.message, variant: 'destructive' });

  useEffect(() => {
    api.get('/api/embarque-origem', { params: { acao: 'filiais' } })
      .then((r) => {
        setFiliais(r.data.data || []);
        const ativa = (r.data.data || []).find((f: Filial) => f.ativo === 'S');
        if (ativa) setCodcli(ativa.codcli);
      })
      .catch((e) => erro('Erro ao carregar as unidades', e));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const consultar = useCallback(async () => {
    if (!codcli && !usaPeriodo) { toast({ title: 'Selecione uma unidade Melo para a consulta.' }); return; }
    setLoading(true);
    try {
      const r = await api.get('/api/embarque-origem', {
        params: { acao: 'embarques', codcli: codcli || undefined, dtIni: usaPeriodo ? dtIni : undefined, dtFim: usaPeriodo ? dtFim : undefined },
      });
      setEmbarques(r.data.data || []);
      setSel(null);
      setFaturasSel([]);
    } catch (e) { erro('Erro na consulta', e); } finally { setLoading(false); }
  }, [codcli, usaPeriodo, dtIni, dtFim]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (codcli) consultar(); }, [codcli]); // eslint-disable-line react-hooks/exhaustive-deps

  const selecionar = async (e: Embarque) => {
    setSel(e);
    try {
      const r = await api.get('/api/embarque-origem', { params: { acao: 'faturas', codemb: e.codemb } });
      setFaturasSel(r.data.data || []);
    } catch (err) { erro('Erro ao carregar as faturas', err); }
  };

  const novo = () => {
    if (!codcli) { toast({ title: 'Para criar um novo embarque, uma unidade Melo deve estar selecionada no filtro de pesquisa.' }); return; }
    setEditando({ codemb: null, confirmarEnviado: false });
    setAba('editar');
  };
  const editar = () => {
    if (!sel) return;
    if (sel.envios > 0) { setConfirmarEditarEnviado(true); return; }
    setCodcli(sel.codcli);
    setEditando({ codemb: Number(sel.codemb), confirmarEnviado: false });
    setAba('editar');
  };

  const excluir = async () => {
    if (!sel) return;
    setExecutando(true);
    try {
      const r = await api.post('/api/embarque-origem', { acao: 'excluir', codemb: sel.codemb, username: usuario() });
      toast({ title: r.data.message });
      setConfirmarExcluir(false);
      await consultar();
    } catch (e) { erro('Erro ao excluir', e); } finally { setExecutando(false); }
  };

  const reenviar = async () => {
    if (!sel) return;
    setExecutando(true);
    try {
      const r = await api.post('/api/embarque-origem', { acao: 'reenviar', codemb: sel.codemb });
      toast({ title: r.data.message, variant: r.data.enviado ? 'default' : 'destructive' });
      await consultar();
    } catch (e) { erro('Erro ao reenviar', e); } finally { setExecutando(false); }
  };

  const filialSel = filiais.find((f) => f.codcli === codcli);

  return (
    <div className="h-full flex flex-col bg-white dark:bg-slate-900">
      <div className="px-10 pt-4 pb-1 flex-shrink-0 flex items-center justify-between">
        <div className="text-lg font-bold text-[#347AB6] dark:text-gray-200">Embarques</div>
        <div className="flex gap-1 border-b border-gray-200 dark:border-zinc-700">
          {([['embarques', 'Embarques'], ['editar', 'Criar/Editar'], ['relatorios', 'Relatórios']] as const).map(([k, l]) => (
            <button key={k} onClick={() => (k === 'editar' && aba !== 'editar' ? novo() : setAba(k))}
              className={`px-3 py-1.5 text-sm -mb-px border-b-2 ${aba === k ? 'border-blue-600 text-blue-700 dark:text-blue-300 font-medium' : 'border-transparent text-gray-500'}`}>
              {l}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-auto px-4 pb-4">
        {aba === 'embarques' && (
          <>
            <div className="flex flex-wrap items-end gap-3 border border-gray-200 dark:border-zinc-700 rounded-lg p-3 mb-3">
              <div>
                <label className="text-xs text-gray-500 block">Unidade Melo (destino)</label>
                <select className={inp} value={codcli} onChange={(e) => setCodcli(e.target.value)}>
                  <option value="">Todas</option>
                  {filiais.map((f) => <option key={f.codcli} value={f.codcli}>{f.sigla} · {f.nome}{f.ativo === 'S' ? '' : ' (inativa)'}</option>)}
                </select>
              </div>
              <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={usaPeriodo} onChange={(e) => setUsaPeriodo(e.target.checked)} /> Período</label>
              <input type="date" className={inp} disabled={!usaPeriodo} value={dtIni} onChange={(e) => setDtIni(e.target.value)} />
              <span className="text-sm">a</span>
              <input type="date" className={inp} disabled={!usaPeriodo} value={dtFim} onChange={(e) => setDtFim(e.target.value)} />
              <div className="flex gap-2 ml-auto">
                <DefaultButton text="Consultar" size="sm" variant="secondary" icon={<Search className="w-4 h-4" />} onClick={consultar} />
                <DefaultButton text="Novo" size="sm" icon={<Plus className="w-4 h-4" />} onClick={novo} />
                <DefaultButton text="Editar" size="sm" variant="secondary" icon={<Pencil className="w-4 h-4" />} disabled={!sel} onClick={editar} />
                <DefaultButton text="Enviar" size="sm" icon={<Send className="w-4 h-4" />} disabled={!sel || executando || !podeAcao('enviar')} onClick={() => setEnviarAberto(true)} />
                <DefaultButton text="Excluir" size="sm" variant="destructive" icon={<Trash2 className="w-4 h-4" />} disabled={!sel || executando || !podeAcao('excluir')} onClick={() => setConfirmarExcluir(true)} />
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-5 gap-3" style={{ height: 'calc(100vh - 270px)' }}>
              <div className="lg:col-span-2 border border-gray-200 dark:border-zinc-700 rounded-lg overflow-auto">
                <table className="w-full text-sm">
                  <thead><tr><th className={th}>Nº Emb</th><th className={th}>Melo</th><th className={th}>Data</th><th className={th}>NFs</th><th className={th}>Envio</th></tr></thead>
                  <tbody>
                    {loading ? (
                      <tr><td colSpan={5} className="py-10 text-center"><Loader2 className="w-5 h-5 animate-spin inline" /></td></tr>
                    ) : embarques.length === 0 ? (
                      <tr><td colSpan={5} className="py-10 text-center text-gray-500">Nenhum embarque.</td></tr>
                    ) : embarques.map((e) => {
                      const s = e.situacao != null ? SITUACAO[String(e.situacao)] : null;
                      return (
                        <tr key={e.codemb} onClick={() => selecionar(e)}
                          className={`cursor-pointer ${sel?.codemb === e.codemb ? 'bg-blue-50 dark:bg-blue-900/30' : 'hover:bg-gray-50 dark:hover:bg-zinc-800'}`}>
                          <td className={`${td} font-medium`}>{e.codemb}</td>
                          <td className={td}>{e.melo}</td>
                          <td className={td}>{fmtData(e.data)}</td>
                          <td className={td}>{e.faturas}</td>
                          <td className={td}>{s ? <Badge variant={s.variant}>{s.label}</Badge> : <span className="text-gray-400">Não enviado</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="lg:col-span-3 border border-gray-200 dark:border-zinc-700 rounded-lg overflow-auto flex flex-col">
                <div className="px-3 py-2 text-sm font-medium bg-[#347AB6] text-white flex items-center justify-between">
                  <span>FATURAS EMB: {sel?.codemb || '___'}</span>
                  {sel && sel.envios > 0 && (
                    <span className="flex gap-2">
                      <a className="underline flex items-center gap-1" href={`/api/embarque-origem?acao=xml&codemb=${sel.codemb}`}><Download className="w-3.5 h-3.5" /> XML</a>
                      <a className="underline flex items-center gap-1" target="_blank" rel="noreferrer" href={`/api/embarque-origem?acao=pdf&codemb=${sel.codemb}`}><FileText className="w-3.5 h-3.5" /> PDF</a>
                      <button className="underline flex items-center gap-1" disabled={executando || !podeAcao('enviar')} onClick={reenviar}><Mail className="w-3.5 h-3.5" /> Reenviar</button>
                    </span>
                  )}
                </div>
                <table className="w-full text-sm">
                  <thead><tr><th className={th}>Nº da fatura</th><th className={th}>Data</th><th className={th}>Vendedor</th><th className={th}>Transportadora</th><th className={th}>Total da NF</th><th className={th}>NF-e</th></tr></thead>
                  <tbody>
                    {faturasSel.map((f) => (
                      <tr key={f.codfat}>
                        <td className={td}>{f.nroform}</td><td className={td}>{fmtData(f.data)}</td><td className={td}>{f.vendedor || '-'}</td>
                        <td className={`${td} max-w-[220px] truncate`}>{f.transp || '-'}</td><td className={td}>{fmtMoeda(f.totalnf)}</td>
                        <td className={td}>{f.tipo === 'SEM CADASTRO' ? <span className="text-gray-400">fatura do Delphi</span> : f.chave ? 'autorizada' : f.tipo === 'FAG' ? 'FAG' : <span className="text-red-600">sem NF-e</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="mt-auto px-3 py-1.5 text-xs text-gray-500 border-t border-gray-200 dark:border-zinc-700">{faturasSel.length} fatura(s) neste embarque.</div>
              </div>
            </div>
          </>
        )}

        {aba === 'editar' && (
          <EditarEmbarque
            filial={filialSel || null}
            codemb={editando.codemb}
            confirmarEnviado={editando.confirmarEnviado}
            usuario={usuario()}
            onFechar={async (codembSalvo) => {
              setAba('embarques');
              await consultar();
              if (codembSalvo) {
                const r = await api.get('/api/embarque-origem', { params: { acao: 'faturas', codemb: codembSalvo } }).catch(() => null);
                setSel({ codemb: String(codembSalvo), codcli, data: '', melo: filialSel?.sigla || '', faturas: r?.data?.data?.length || 0, situacao: null, envios: 0 });
                setFaturasSel(r?.data?.data || []);
              }
            }}
          />
        )}

        {aba === 'relatorios' && <RelatoriosEmbarque codembInicial={sel?.codemb || ''} />}
      </div>

      {enviarAberto && sel && (
        <ModalEnviarEmbarque
          codemb={sel.codemb}
          destino={sel.melo}
          usuario={usuario()}
          onClose={() => setEnviarAberto(false)}
          onEnviado={async () => { setEnviarAberto(false); await consultar(); }}
        />
      )}
      <ConfirmationModal
        isOpen={confirmarExcluir}
        onClose={() => setConfirmarExcluir(false)}
        onConfirm={excluir}
        title="Excluir embarque"
        type="danger"
        loading={executando}
        confirmText="Excluir"
        message={`Continuar e excluir o embarque ${sel?.codemb || ''}?${sel?.envios ? '\n\nEste embarque já foi enviado: se o destino já importou o XML, a exclusão aqui não desfaz a entrada lá.' : ''}`}
      />
      <ConfirmationModal
        isOpen={confirmarEditarEnviado}
        onClose={() => setConfirmarEditarEnviado(false)}
        onConfirm={() => {
          setConfirmarEditarEnviado(false);
          if (!sel) return;
          setCodcli(sel.codcli);
          setEditando({ codemb: Number(sel.codemb), confirmarEnviado: true });
          setAba('editar');
        }}
        title="Embarque já enviado"
        type="warning"
        confirmText="Modificar"
        message="Lote já enviado com este embarque. Deseja continuar e modificá-lo? Depois será preciso enviar de novo."
      />
    </div>
  );
};

// ---------------------------------------------------------------------------------------------

const EditarEmbarque: React.FC<{
  filial: Filial | null;
  codemb: number | null;
  confirmarEnviado: boolean;
  usuario: string;
  onFechar: (codemb: number | null) => void;
}> = ({ filial, codemb: codembInicial, confirmarEnviado, usuario, onFechar }) => {
  const { toast } = useToast();
  // Modelo novo de acessos (os demais usuários: como hoje).
  const podeAcao = usePode('/compras/embarque');
  const [codemb, setCodemb] = useState<number | null>(codembInicial);
  const [dtIni, setDtIni] = useState(diasAtras(15));
  const [dtFim, setDtFim] = useState(hoje());
  const [disponiveis, setDisponiveis] = useState<Fatura[]>([]);
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [noEmbarque, setNoEmbarque] = useState<Fatura[]>([]);
  const [marcadasEmb, setMarcadasEmb] = useState<Set<string>>(new Set());
  const [chave, setChave] = useState('');
  const [recusadas, setRecusadas] = useState<{ codfat: string; nroform: string | null; motivo: string }[]>([]);
  const [executando, setExecutando] = useState(false);
  const erro = (t: string, e: any) => toast({ title: t, description: e?.response?.data?.message || e.message, variant: 'destructive' });

  const carregarEmbarque = useCallback(async (n: number | null) => {
    if (!n) { setNoEmbarque([]); return; }
    const r = await api.get('/api/embarque-origem', { params: { acao: 'faturas', codemb: n } });
    setNoEmbarque(r.data.data || []);
  }, []);
  useEffect(() => { carregarEmbarque(codembInicial).catch((e) => erro('Erro', e)); }, [codembInicial]); // eslint-disable-line react-hooks/exhaustive-deps

  const consultar = async () => {
    if (!filial) return;
    try {
      const r = await api.get('/api/embarque-origem', { params: { acao: 'disponiveis', codcli: filial.codcli, dtIni, dtFim } });
      setDisponiveis(r.data.data || []);
      setMarcadas(new Set());
    } catch (e) { erro('Erro na consulta', e); }
  };

  const porChave = async () => {
    if (!filial || !chave.trim()) return;
    try {
      const r = await api.get('/api/embarque-origem', { params: { acao: 'chave', codcli: filial.codcli, chave: chave.trim() } });
      const f: Fatura = r.data.data;
      setDisponiveis((d) => (d.some((x) => x.codfat === f.codfat) ? d : [f, ...d]));
      setMarcadas((m) => new Set(m).add(f.codfat));
      setChave('');
    } catch (e) { erro('NF não localizada', e); }
  };

  const embarcar = async () => {
    if (!filial) return;
    if (!marcadas.size) { toast({ title: 'É necessário selecionar no mínimo uma fatura para embarcar!' }); return; }
    setExecutando(true);
    try {
      const r = await api.post('/api/embarque-origem', {
        acao: 'embarcar', codcli: filial.codcli, codemb, codfats: [...marcadas], confirmarEnviado, username: usuario,
      });
      const d = r.data.data;
      setRecusadas(d.recusadas || []);
      toast({ title: r.data.message, variant: d.embarcadas.length ? 'default' : 'destructive' });
      if (d.codemb) { setCodemb(d.codemb); await carregarEmbarque(d.codemb); }
      await consultar();
    } catch (e) { erro('Erro ao embarcar', e); } finally { setExecutando(false); }
  };

  const excluirFaturas = async () => {
    if (!codemb || !marcadasEmb.size) return;
    setExecutando(true);
    try {
      const r = await api.post('/api/embarque-origem', { acao: 'excluir-fatura', codemb, codfats: [...marcadasEmb], confirmarEnviado, username: usuario });
      toast({ title: r.data.message });
      setMarcadasEmb(new Set());
      await carregarEmbarque(codemb);
    } catch (e) { erro('Erro ao excluir', e); } finally { setExecutando(false); }
  };

  const total = useMemo(() => noEmbarque.reduce((s, f) => s + (Number(f.totalnf) || 0), 0), [noEmbarque]);
  if (!filial) return <p className="text-sm text-gray-500 py-10 text-center">Selecione a unidade Melo de destino na aba Embarques.</p>;

  const toggle = (set: Set<string>, setter: (s: Set<string>) => void, k: string) => {
    const n = new Set(set);
    if (n.has(k)) n.delete(k); else n.add(k);
    setter(n);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3 border border-gray-200 dark:border-zinc-700 rounded-lg p-3">
        <div className="text-sm"><span className="text-xs text-gray-500 block">Destino</span><b>{filial.sigla}</b> · {filial.nome} · cliente {filial.codcli}</div>
        <div className="text-sm"><span className="text-xs text-gray-500 block">Embarque</span><b>{codemb || 'novo'}</b></div>
        <div><label className="text-xs text-gray-500 block">Período</label>
          <input type="date" className={inp} value={dtIni} onChange={(e) => setDtIni(e.target.value)} /> a{' '}
          <input type="date" className={inp} value={dtFim} onChange={(e) => setDtFim(e.target.value)} />
        </div>
        <DefaultButton text="Consultar" size="sm" variant="secondary" icon={<Search className="w-4 h-4" />} onClick={consultar} />
        <div className="flex items-end gap-1">
          <div><label className="text-xs text-gray-500 block">Chave da NF-e (código de barras)</label>
            <input className={`${inp} w-[360px] font-mono`} value={chave} onChange={(e) => setChave(e.target.value.replace(/\D/g, ''))}
              onKeyDown={(e) => { if (e.key === 'Enter') porChave(); }} placeholder="Leia ou digite a chave" />
          </div>
          <DefaultButton text="Localizar" size="sm" variant="secondary" icon={<Barcode className="w-4 h-4" />} onClick={porChave} />
        </div>
        <div className="ml-auto flex gap-2">
          <DefaultButton text={executando ? 'Embarcando...' : `Embarcar (${marcadas.size})`} size="sm" disabled={executando || !marcadas.size || !podeAcao('embarcar')} onClick={embarcar} />
          <DefaultButton text="Voltar" size="sm" variant="secondary" onClick={() => onFechar(codemb)} />
        </div>
      </div>

      {recusadas.length > 0 && (
        <div className="rounded-md border border-red-300 bg-red-50 dark:bg-red-900/30 dark:border-red-700 p-3 text-sm text-red-900 dark:text-red-200">
          <b>Notas não embarcadas:</b>
          {recusadas.map((r) => <div key={r.codfat}>NF {r.nroform || r.codfat}: {r.motivo}</div>)}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3" style={{ height: 'calc(100vh - 330px)' }}>
        <div className="border border-gray-200 dark:border-zinc-700 rounded-lg overflow-auto">
          <div className="px-3 py-2 text-sm font-medium bg-gray-100 dark:bg-zinc-800">FATURAS · {disponiveis.length} encontrada(s) no período</div>
          <table className="w-full text-sm">
            <thead><tr>
              <th className={th}><input type="checkbox" checked={!!disponiveis.length && marcadas.size === disponiveis.filter((f) => f.chave || f.tipo === 'FAG').length}
                onChange={(e) => setMarcadas(e.target.checked ? new Set(disponiveis.filter((f) => f.chave || f.tipo === 'FAG').map((f) => f.codfat)) : new Set())} /></th>
              <th className={th}>Nº</th><th className={th}>Data</th><th className={th}>Vendedor</th><th className={th}>Transp.</th><th className={th}>Total</th><th className={th}>NF-e</th>
            </tr></thead>
            <tbody>
              {disponiveis.map((f) => {
                const pode = !!f.chave || f.tipo === 'FAG';
                return (
                  <tr key={f.codfat} className={pode ? '' : 'opacity-60'}>
                    <td className={td}><input type="checkbox" disabled={!pode} checked={marcadas.has(f.codfat)} onChange={() => toggle(marcadas, setMarcadas, f.codfat)} /></td>
                    <td className={td}>{f.nroform}</td><td className={td}>{fmtData(f.data)}</td><td className={td}>{f.vendedor || '-'}</td>
                    <td className={`${td} max-w-[160px] truncate`}>{f.transp || '-'}</td><td className={td}>{fmtMoeda(f.totalnf)}</td>
                    <td className={td}>{f.chave ? 'autorizada' : f.tipo === 'FAG' ? 'FAG' : <span className="text-red-600">não autorizada</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="border border-gray-200 dark:border-zinc-700 rounded-lg overflow-auto">
          <div className="px-3 py-2 text-sm font-medium bg-[#347AB6] text-white flex justify-between items-center">
            <span>FATURAS EMB: {codemb || '___'} · {noEmbarque.length} fatura(s) · {fmtMoeda(total)}</span>
            <button className="underline disabled:opacity-50" disabled={!marcadasEmb.size || executando || !podeAcao('excluir-fatura-s')} onClick={excluirFaturas}>Excluir fatura(s)</button>
          </div>
          <table className="w-full text-sm">
            <thead><tr><th className={th}></th><th className={th}>NF</th><th className={th}>Data</th><th className={th}>Total da NF</th></tr></thead>
            <tbody>
              {noEmbarque.map((f) => (
                <tr key={f.codfat}>
                  <td className={td}><input type="checkbox" checked={marcadasEmb.has(f.codfat)} onChange={() => toggle(marcadasEmb, setMarcadasEmb, f.codfat)} /></td>
                  <td className={td}>{f.nroform}</td><td className={td}>{fmtData(f.data)}</td><td className={td}>{fmtMoeda(f.totalnf)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------------------------

const RelatoriosEmbarque: React.FC<{ codembInicial: string }> = ({ codembInicial }) => {
  const { toast } = useToast();
  // Modelo novo de acessos (os demais usuários: como hoje).
  const podeAcao = usePode('/compras/embarque');
  const [codemb, setCodemb] = useState(codembInicial);
  const [rel, setRel] = useState<'relatorio1' | 'relatorio2'>('relatorio1');
  const [linhas, setLinhas] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const colunas = rel === 'relatorio1'
    ? [['marca', 'Marca'], ['ref', 'Referência'], ['aplic_extendida', 'Aplicação'], ['qtd_nf', 'Qtd (NF)'], ['qtd_fag', 'Qtd (FAG)'], ['total', 'Total (Qtd)'], ['total_nf', 'Total (NF)']]
    : [['nroform', 'Nº da fatura'], ['marca', 'Marca'], ['ref', 'Referência'], ['aplic_extendida', 'Aplicação'], ['ipi', 'IPI'], ['situacao_ipi', 'Situação IPI'], ['ncm', 'NCM'], ['qtd_nf', 'Qtd (NF)'], ['total', 'Total (NF)']];

  const consultar = async () => {
    if (!codemb) { toast({ title: 'Favor, informar o código de embarque existente para consultar!' }); return; }
    setLoading(true);
    try {
      const r = await api.get('/api/embarque-origem', { params: { acao: rel, codemb } });
      setLinhas(r.data.data || []);
      if (!r.data.data?.length) toast({ title: 'Não existem itens neste embarque (ou as faturas são do Delphi, sem itens no banco do web).' });
    } catch (e: any) { toast({ title: 'Erro na consulta', description: e?.response?.data?.message || e.message, variant: 'destructive' }); } finally { setLoading(false); }
  };

  const excel = async () => {
    const XLSX = await import('xlsx');
    const dados = linhas.map((l) => Object.fromEntries(colunas.map(([k, t]) => [t, l[k]])));
    const ws = XLSX.utils.json_to_sheet(dados);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Embarque');
    XLSX.writeFile(wb, `embarque-${codemb}-${rel === 'relatorio1' ? 'itens' : 'notas'}.xlsx`);
  };

  const moeda = rel === 'relatorio1' ? ['total_nf'] : ['total'];
  const fmt = (k: string, v: any) => (moeda.includes(k) ? fmtMoeda(v) : v ?? '-');

  return (
    <div className="space-y-3">
      <div className="flex items-end gap-3 border border-gray-200 dark:border-zinc-700 rounded-lg p-3">
        <div><label className="text-xs text-gray-500 block">Embarque</label><input className={`${inp} w-32`} value={codemb} onChange={(e) => setCodemb(e.target.value.replace(/\D/g, ''))} /></div>
        <div><label className="text-xs text-gray-500 block">Relatório</label>
          <select className={inp} value={rel} onChange={(e) => { setRel(e.target.value as any); setLinhas([]); }}>
            <option value="relatorio1">01 · Itens (NF × FAG)</option>
            <option value="relatorio2">02 · Itens por NF (IPI e NCM)</option>
          </select>
        </div>
        <DefaultButton text="Consultar" size="sm" variant="secondary" icon={<Search className="w-4 h-4" />} onClick={consultar} />
        <DefaultButton text="Excel" size="sm" variant="secondary" icon={<Download className="w-4 h-4" />} disabled={!linhas.length || !podeAcao('exportar')} onClick={excel} />
      </div>
      <div className="border border-gray-200 dark:border-zinc-700 rounded-lg overflow-auto" style={{ maxHeight: 'calc(100vh - 300px)' }}>
        <table className="w-full text-sm">
          <thead><tr>{colunas.map(([k, t]) => <th key={k} className={th}>{t}</th>)}</tr></thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={colunas.length} className="py-10 text-center"><Loader2 className="w-5 h-5 animate-spin inline" /></td></tr>
            ) : linhas.map((l, i) => (
              <tr key={i}>{colunas.map(([k]) => <td key={k} className={`${td} ${k === 'aplic_extendida' ? 'max-w-[280px] truncate' : ''}`}>{fmt(k, l[k])}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
