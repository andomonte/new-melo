/**
 * Aba "Entradas" do embarque (Delphi: Gerar Entradas, painéis de custo e conhecimento).
 * Gera uma entrada por nota, como transferência, ligada à ordem EM. O custo de cada item é
 * calculado no Confirmar Preço da tela de Entradas, como nas entradas de NF-e.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Download, Loader2, PackagePlus, Search } from 'lucide-react';
import { DefaultButton } from '@/components/common/Buttons';
import ConfirmationModal from '@/components/common/ConfirmationModal';
import api from '@/components/services/api';
import { useToast } from '@/hooks/use-toast';
import { fmtMoeda } from './EmbarqueMain';
import { usePode } from '@/hooks/usePode';

interface Situacao {
  codreq: string | null;
  codtransp: string | null;
  nome_transp: string | null;
  exec: string | null;
  total_notas: string;
  notas: number;
  conhecimento: any;
}
interface LinhaResultado { nroform: string; codfat: string; codent: string | null; itens: number; motivo?: string }

const inp = 'w-full px-2 py-1.5 border rounded text-sm dark:bg-zinc-700 dark:border-zinc-600';
const num = (s: string) => Number(String(s || '0').replace(/\./g, '').replace(',', '.')) || 0;

export const EmbarqueEntradas: React.FC<{
  embId: string;
  melo: string;
  usuario: string;
  faturas: { nroform: string | null; codent: string | null }[];
  onMudou: () => void;
}> = ({ embId, melo, usuario, faturas, onMudou }) => {
  const { toast } = useToast();
  // Modelo novo de acessos (os demais usuários: como hoje).
  const pode = usePode('/compras/entrada-xml/embarque');
  const [s, setS] = useState<Situacao | null>(null);
  const [loading, setLoading] = useState(true);
  const [executando, setExecutando] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [resultado, setResultado] = useState<LinhaResultado[] | null>(null);

  const [comCusto, setComCusto] = useState(false);
  const [custo, setCusto] = useState({ desconto: '0', acrescimo: '0', custofin: '0', verba_tmk: '0' });
  const [flags, setFlags] = useState({ desconto_icms: false, desconto_st: false, zerar_ipi: false, zerar_st: false });

  const [comCon, setComCon] = useState(false);
  const [nrocon, setNrocon] = useState('');
  const [conExistente, setConExistente] = useState<any | null | undefined>(undefined);
  const [con, setCon] = useState({
    serie: 'U', cfop: '2353', icms: '0', baseicms: '0', totalcon: '0', totaltransp: '0',
    dtcon: new Date().toISOString().slice(0, 10), cif: 'N', tipocalc: '1', tipocon: '09',
  });

  const carregar = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.get('/api/embarque/entradas', { params: { embId, melo } });
      setS(r.data.data);
      setCon((c) => ({ ...c, totaltransp: String(Number(r.data.data.total_notas || 0).toFixed(2)).replace('.', ',') }));
    } catch (e: any) {
      toast({ title: 'Erro ao carregar', description: e?.response?.data?.message || e.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [embId, melo, toast]);

  useEffect(() => { carregar(); }, [carregar]);

  const buscarCon = async () => {
    if (!nrocon.trim()) return;
    try {
      const r = await api.get('/api/embarque/entradas', { params: { embId, melo, nrocon: nrocon.trim() } });
      setConExistente(r.data.data.conhecimento || null);
    } catch {
      setConExistente(null);
    }
  };

  const gerar = async () => {
    setExecutando(true);
    try {
      const corpo: any = { embId, melo, username: usuario };
      if (comCusto) {
        corpo.custo = {
          desconto: num(custo.desconto), acrescimo: num(custo.acrescimo), custofin: num(custo.custofin), verba_tmk: num(custo.verba_tmk),
          ...flags,
        };
      }
      if (comCon && nrocon.trim()) {
        corpo.conhecimento = conExistente
          ? { nrocon: nrocon.trim(), tipocon: conExistente.tipocon }
          : {
              nrocon: nrocon.trim(), serie: con.serie, cfop: con.cfop, icms: num(con.icms), baseicms: num(con.baseicms),
              totalcon: num(con.totalcon), totaltransp: num(con.totaltransp), dtcon: con.dtcon, cif: con.cif,
              tipocalc: con.tipocalc, tipocon: con.tipocon,
            };
      }
      const r = await api.post('/api/embarque/entradas', corpo);
      toast({ title: 'Entradas geradas', description: r.data?.message });
      setResultado(r.data.data.entradas);
      setConfirmar(false);
      await carregar();
      onMudou();
    } catch (e: any) {
      toast({ title: 'Não foi possível gerar as entradas', description: e?.response?.data?.message || e.message, variant: 'destructive' });
      setConfirmar(false);
    } finally {
      setExecutando(false);
    }
  };

  const baixarTxt = (linhas: LinhaResultado[]) => {
    const txt = ['ENTRADA   NF', ...linhas.map((l) => `${l.codent || 'ERR      '} ${l.nroform.slice(-6)}${l.motivo ? ' ' + l.motivo : ''}`)].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain' }));
    a.download = `entradas-embarque-${embId}.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (loading && !s) return <div className="flex justify-center py-10"><Loader2 className="w-6 h-6 animate-spin text-blue-600" /></div>;
  if (!s) return null;

  const geradas: LinhaResultado[] | null = resultado || (s.exec === 'S'
    ? faturas.map((f) => ({ nroform: String(f.nroform || ''), codfat: '', codent: f.codent, itens: 0 }))
    : null);

  if (geradas) {
    return (
      <div className="rounded-md border border-green-300 bg-green-50 dark:bg-green-900/20 dark:border-green-700 p-4 text-sm">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2 font-medium text-green-800 dark:text-green-200">
            <CheckCircle2 className="w-5 h-5" /> Entradas geradas
          </div>
          <DefaultButton text="Salvar TXT" size="sm" variant="secondary" icon={<Download className="w-4 h-4" />} onClick={() => baixarTxt(geradas)} />
        </div>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-gray-600 dark:text-gray-300"><th className="py-1">Entrada</th><th>NF</th><th>Itens</th><th>Situação</th></tr></thead>
          <tbody>
            {geradas.map((l) => (
              <tr key={l.nroform} className="border-t border-green-200 dark:border-green-800">
                <td className="py-1 font-medium">{l.codent || '-'}</td>
                <td>{Number(l.nroform) || l.nroform}</td>
                <td>{l.itens || '-'}</td>
                <td>{l.codent ? 'Gerada' : l.motivo || '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 text-gray-700 dark:text-gray-300">
          As entradas estão abertas na tela de Entradas: lá é feito o Confirmar Preço (custo e preço de venda) e a alocação.
        </p>
      </div>
    );
  }

  if (!s.codreq) {
    return <p className="text-sm text-gray-500 py-6 text-center">Gere o pedido de compra (aba Pedido de compra) antes de gerar as entradas.</p>;
  }

  const campoNum = (rotulo: string, campo: keyof typeof custo) => (
    <div>
      <label className="text-xs text-gray-500">{rotulo}</label>
      <input className={inp} value={custo[campo]} onChange={(e) => setCusto({ ...custo, [campo]: e.target.value })} />
    </div>
  );
  const campoChk = (rotulo: string, campo: keyof typeof flags, disabled?: boolean) => (
    <label className={`flex items-center gap-2 text-sm ${disabled ? 'opacity-50' : ''}`}>
      <input type="checkbox" disabled={disabled} checked={flags[campo]} onChange={(e) => setFlags({ ...flags, [campo]: e.target.checked, ...(campo === 'desconto_icms' && !e.target.checked ? { desconto_st: false } : {}) })} />
      {rotulo}
    </label>
  );
  const campoCon = (rotulo: string, campo: keyof typeof con, tipo = 'text') => (
    <div>
      <label className="text-xs text-gray-500">{rotulo}</label>
      <input type={tipo} className={inp} value={con[campo]} onChange={(e) => setCon({ ...con, [campo]: e.target.value })} />
    </div>
  );

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-600 dark:text-gray-300">
        Ordem {s.codreq} · {s.notas} nota(s) · {fmtMoeda(s.total_notas)}. O sistema vai gerar uma entrada para cada nota do embarque.
      </p>

      <div className="border border-gray-200 dark:border-zinc-700 rounded-lg p-3">
        <label className="flex items-center gap-2 font-medium text-sm mb-2">
          <input type="checkbox" checked={comCusto} onChange={(e) => setComCusto(e.target.checked)} /> Informar dados do custo
        </label>
        {comCusto && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {campoNum('Desconto (-) %', 'desconto')}
            {campoNum('Acréscimo (+) %', 'acrescimo')}
            {campoNum('Custo financeiro (+) %', 'custofin')}
            {campoNum('Verba de marketing (+) %', 'verba_tmk')}
            {campoChk('Desconto ICMS SUFRAMA', 'desconto_icms')}
            {campoChk('Desconto aplicado na ST', 'desconto_st', !flags.desconto_icms)}
            {campoChk('Zerar IPI', 'zerar_ipi')}
            {campoChk('Zerar ST', 'zerar_st')}
          </div>
        )}
      </div>

      <div className="border border-gray-200 dark:border-zinc-700 rounded-lg p-3">
        <label className="flex items-center gap-2 font-medium text-sm mb-2">
          <input type="checkbox" checked={comCon} onChange={(e) => setComCon(e.target.checked)} /> Tem conhecimento de frete
          {s.nome_transp && <span className="font-normal text-gray-500">· transportadora {s.codtransp} {s.nome_transp}</span>}
        </label>
        {comCon && (
          <div className="space-y-3">
            <div className="flex items-end gap-2">
              <div className="w-48">
                <label className="text-xs text-gray-500">Nº do conhecimento</label>
                <input className={inp} value={nrocon} onChange={(e) => { setNrocon(e.target.value.replace(/\D/g, '')); setConExistente(undefined); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') buscarCon(); }} onBlur={buscarCon} />
              </div>
              <DefaultButton text="Buscar" size="sm" variant="secondary" icon={<Search className="w-4 h-4" />} onClick={buscarCon} />
              {conExistente !== undefined && (
                <span className={`text-sm ${conExistente ? 'text-green-700 dark:text-green-300' : 'text-amber-700 dark:text-amber-300'}`}>
                  {conExistente
                    ? conExistente.cancel === 'S' ? 'Conhecimento cancelado.' : 'Conhecimento localizado: será usado como está cadastrado.'
                    : 'Conhecimento não localizado: preencha os dados para cadastrá-lo.'}
                </span>
              )}
            </div>
            {conExistente && (
              <p className="text-sm text-gray-600 dark:text-gray-300">
                Série {conExistente.serie} · CFOP {conExistente.cfop} · total {fmtMoeda(conExistente.totalcon)} · transportado {fmtMoeda(conExistente.totaltransp)} ·
                {conExistente.cif === 'S' ? ' CIF' : ' FOB'} · {({ '08': 'Rodoviário', '09': 'Aquaviário', '10': 'Aéreo' } as any)[conExistente.tipocon] || conExistente.tipocon}
              </p>
            )}
            {conExistente === null && (
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                {campoCon('Série', 'serie')}
                {campoCon('CFOP', 'cfop')}
                {campoCon('Data', 'dtcon', 'date')}
                {campoCon('Valor total do conhecimento', 'totalcon')}
                {campoCon('Valor total transportado', 'totaltransp')}
                {campoCon('Base ICMS', 'baseicms')}
                {campoCon('ICMS', 'icms')}
                <div>
                  <label className="text-xs text-gray-500">Frete</label>
                  <select className={inp} value={con.cif} onChange={(e) => setCon({ ...con, cif: e.target.value })}>
                    <option value="N">FOB (pago pela Melo: entra no custo)</option>
                    <option value="S">CIF (pago pela origem)</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs text-gray-500">Tipo</label>
                  <select className={inp} value={con.tipocon} onChange={(e) => setCon({ ...con, tipocon: e.target.value })}>
                    <option value="08">Rodoviário</option>
                    <option value="09">Aquaviário</option>
                    <option value="10">Aéreo</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs text-gray-500">Cálculo</label>
                  <select className={inp} value={con.tipocalc} onChange={(e) => setCon({ ...con, tipocalc: e.target.value })}>
                    <option value="1">Peso</option>
                    <option value="2">Cubagem</option>
                  </select>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <DefaultButton
        text={executando ? 'Gerando...' : 'Gerar entradas'}
        size="sm"
        icon={executando ? <Loader2 className="w-4 h-4 animate-spin" /> : <PackagePlus className="w-4 h-4" />}
        disabled={executando || !pode('gerar-entradas') || (comCon && (!nrocon.trim() || conExistente === undefined || conExistente?.cancel === 'S'))}
        onClick={() => setConfirmar(true)}
      />

      <ConfirmationModal
        isOpen={confirmar}
        onClose={() => setConfirmar(false)}
        onConfirm={gerar}
        title="Gerar entradas"
        type="warning"
        loading={executando}
        confirmText="Gerar entradas"
        message={[
          `O sistema vai gerar uma entrada para cada nota do embarque (${s.notas}).`,
          !comCusto ? '• Sem dados de custo (desconto, acréscimo, custo financeiro e verba zerados).' : '',
          !comCon ? '• Sem conhecimento de frete.' : '',
          '\nO estoque entra reservado no armazém GERAL e a ordem recebe as quantidades. Deseja continuar?',
        ].filter(Boolean).join('\n')}
      />
    </div>
  );
};
