/**
 * Enviar embarque (Delphi: painel "Informações de Transporte e Envio"): transportadora, datas,
 * previsão, lacre, contêiner, mensagem e e-mails. Grava o envio e manda o e-mail com o XML e o
 * relatório em PDF.
 */
import React, { useEffect, useState } from 'react';
import { Loader2, Plus, Send, X } from 'lucide-react';
import { DefaultButton } from '@/components/common/Buttons';
import ConfirmationModal from '@/components/common/ConfirmationModal';
import api from '@/components/services/api';
import { useToast } from '@/hooks/use-toast';

const inp = 'w-full px-2 py-1.5 border rounded text-sm dark:bg-zinc-700 dark:border-zinc-600';
const hoje = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Manaus' })).toISOString().slice(0, 10);
const CHAVE_EMAILS = (destino: string) => `embarque-emails-${destino}`;

export const ModalEnviarEmbarque: React.FC<{
  codemb: string;
  destino: string;
  usuario: string;
  onClose: () => void;
  onEnviado: () => void;
}> = ({ codemb, destino, usuario, onClose, onEnviado }) => {
  const { toast } = useToast();
  const [codtransp, setCodtransp] = useState('');
  const [nomeTransp, setNomeTransp] = useState('');
  const [busca, setBusca] = useState<{ codtransp: string; nome: string; cpfcgc: string }[]>([]);
  const [dtsaida, setDtsaida] = useState(hoje());
  const [dtviaja, setDtviaja] = useState(hoje());
  const [previsao, setPrevisao] = useState('');
  const [lacre, setLacre] = useState('');
  const [conteiner, setConteiner] = useState('');
  const [obs, setObs] = useState('');
  const [emails, setEmails] = useState<string[]>([]);
  const [novoEmail, setNovoEmail] = useState('');
  const [sender, setSender] = useState('');
  const [avisos, setAvisos] = useState<string[] | null>(null);
  const [semCodunico, setSemCodunico] = useState<string[] | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    // Último envio deste embarque (reenvio com os mesmos dados) ou e-mails usados para o destino.
    api.get('/api/embarque-origem', { params: { acao: 'envio', codemb } }).then((r) => {
      const e = r.data.data;
      if (e) {
        setCodtransp(e.codtransp || ''); setNomeTransp(e.nome_transp || '');
        setPrevisao(e.previsao || ''); setLacre(e.lacre || ''); setConteiner(e.conteiner || ''); setObs(e.obs || '');
        setEmails(String(e.email || '').split(';').map((s: string) => s.trim()).filter(Boolean));
        setSender(e.sender || '');
      } else {
        try {
          const salvo = JSON.parse(localStorage.getItem(CHAVE_EMAILS(destino)) || 'null');
          if (salvo) { setEmails(salvo.emails || []); setSender(salvo.sender || ''); }
        } catch { /* ignora */ }
      }
    }).catch(() => {});
  }, [codemb, destino]);

  const buscarTransp = async (termo: string) => {
    setCodtransp(termo);
    setNomeTransp('');
    if (termo.trim().length < 2) { setBusca([]); return; }
    try {
      const r = await api.get('/api/transportadoras', { params: { search: termo.trim() } });
      const lista = r.data.data || [];
      setBusca(lista.slice(0, 30));
      const exato = lista.find((t: any) => t.codtransp === termo.trim());
      if (exato) setNomeTransp(exato.nome);
    } catch { setBusca([]); }
  };

  const addEmail = () => {
    const novos = novoEmail.split(/[;,\s]+/).map((s) => s.trim()).filter(Boolean);
    if (!novos.length) return;
    setEmails((e) => [...new Set([...e, ...novos])]);
    setNovoEmail('');
  };

  const validarEEnviar = () => {
    if (!codtransp || !nomeTransp) { toast({ title: 'INDIQUE UMA TRANSPORTADORA VÁLIDA.', variant: 'destructive' }); return; }
    if (dtviaja < dtsaida) { toast({ title: 'DATA DE VIAGEM MENOR QUE A DATA DE SAÍDA.', variant: 'destructive' }); return; }
    if (!emails.length) { toast({ title: 'Informe ao menos um endereço de e-mail para envio do embarque.', variant: 'destructive' }); return; }
    const a: string[] = [];
    if (!previsao.trim()) a.push('previsão de chegada');
    if (!lacre.trim()) a.push('lacre');
    if (!conteiner.trim()) a.push('contêiner');
    setAvisos(a);
  };

  const enviar = async () => {
    setAvisos(null);
    setEnviando(true);
    try {
      const r = await api.post('/api/embarque-origem', {
        acao: 'enviar', codemb, codtransp, dtsaida, dtviaja, previsao, lacre, conteiner, obs, emails, sender, username: usuario,
      });
      localStorage.setItem(CHAVE_EMAILS(destino), JSON.stringify({ emails, sender }));
      toast({ title: r.data.enviado ? 'Embarque enviado' : 'Embarque salvo, e-mail não enviado', description: r.data.message, variant: r.data.enviado ? 'default' : 'destructive' });
      onEnviado();
    } catch (e: any) {
      if (e?.response?.data?.codigo === 'ITENS_SEM_CODUNICO') setSemCodunico(e.response.data.itens || []);
      else toast({ title: 'Não foi possível enviar', description: e?.response?.data?.message || e.message, variant: 'destructive' });
    } finally {
      setEnviando(false);
    }
  };

  const salvarTxt = (itens: string[]) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([itens.join('\r\n')], { type: 'text/plain' }));
    a.download = `ITENS_SCODUNICO_EMB${codemb}.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex justify-center items-center px-2">
      <div className="bg-white dark:bg-zinc-800 rounded-lg shadow-xl w-full max-w-3xl max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-zinc-700">
          <h2 className="text-lg font-semibold">Informações de transporte e envio · embarque {codemb} ({destino})</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X className="w-6 h-6" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div>
            <label className="text-xs text-gray-500">Transportadora</label>
            <div className="flex gap-2 items-center">
              <input className={`${inp} w-48`} list={`tr-${codemb}`} value={codtransp} placeholder="Código ou nome"
                onChange={(e) => buscarTransp(e.target.value)} />
              <datalist id={`tr-${codemb}`}>
                {busca.map((t) => <option key={t.codtransp} value={t.codtransp}>{t.nome} · {t.cpfcgc}</option>)}
              </datalist>
              <span className={`text-sm ${nomeTransp ? '' : 'text-red-600'}`}>{nomeTransp || (codtransp ? 'Código inválido!' : '')}</span>
            </div>
          </div>

          <fieldset className="border border-gray-200 dark:border-zinc-700 rounded-lg p-3">
            <legend className="text-xs font-medium px-1">DADOS DO EMBARQUE</legend>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <div><label className="text-xs text-gray-500">Saída</label><input type="date" className={inp} value={dtsaida} onChange={(e) => setDtsaida(e.target.value)} /></div>
              <div><label className="text-xs text-gray-500">Viaja</label><input type="date" className={inp} value={dtviaja} onChange={(e) => setDtviaja(e.target.value)} /></div>
              <div><label className="text-xs text-gray-500">Previsão de chegada</label><input className={inp} maxLength={20} value={previsao} onChange={(e) => setPrevisao(e.target.value.toUpperCase())} placeholder="02 DIAS" /></div>
              <div><label className="text-xs text-gray-500">Lacre</label><input className={inp} maxLength={50} value={lacre} onChange={(e) => setLacre(e.target.value.toUpperCase())} /></div>
              <div><label className="text-xs text-gray-500">Contêiner</label><input className={inp} maxLength={50} value={conteiner} onChange={(e) => setConteiner(e.target.value.toUpperCase())} /></div>
            </div>
          </fieldset>

          <fieldset className="border border-gray-200 dark:border-zinc-700 rounded-lg p-3 space-y-3">
            <legend className="text-xs font-medium px-1">ENVIO</legend>
            <div>
              <label className="text-xs text-gray-500">Enviar para</label>
              <div className="flex gap-2">
                <input className={inp} value={novoEmail} onChange={(e) => setNovoEmail(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addEmail(); } }}
                  placeholder="Informe o endereço do destinatário (use ; para separar mais de um)" />
                <DefaultButton text="Adicionar" size="sm" variant="secondary" icon={<Plus className="w-4 h-4" />} onClick={addEmail} />
              </div>
              <div className="flex flex-wrap gap-1 mt-2">
                {emails.map((e) => (
                  <span key={e} className="text-xs bg-gray-100 dark:bg-zinc-700 rounded px-2 py-1 flex items-center gap-1">
                    {e}<button onClick={() => setEmails((l) => l.filter((x) => x !== e))}><X className="w-3 h-3" /></button>
                  </span>
                ))}
              </div>
            </div>
            <div>
              <label className="text-xs text-gray-500">Mensagem (estas informações estarão no corpo do e-mail)</label>
              <textarea className={`${inp} h-32`} value={obs} onChange={(e) => setObs(e.target.value)} placeholder={'EMBARQUE ...\nCLIENTE01: ...\n01 VOLUME CAIXA'} />
            </div>
            <div className="w-80"><label className="text-xs text-gray-500">Seu e-mail (vai em cópia)</label><input className={inp} value={sender} onChange={(e) => setSender(e.target.value.trim())} /></div>
          </fieldset>
        </div>
        <div className="p-4 border-t border-gray-200 dark:border-zinc-700 flex justify-end gap-2">
          <DefaultButton text="Cancelar" size="sm" variant="secondary" onClick={onClose} />
          <DefaultButton text={enviando ? 'Enviando...' : 'Enviar'} size="sm" disabled={enviando}
            icon={enviando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} onClick={validarEEnviar} />
        </div>
      </div>

      <ConfirmationModal
        isOpen={avisos !== null}
        onClose={() => setAvisos(null)}
        onConfirm={enviar}
        title="Enviar embarque"
        type={avisos?.length ? 'warning' : 'info'}
        loading={enviando}
        confirmText="Enviar"
        message={(avisos?.length ? `Continuar sem informar ${avisos.join(', ')}?\n\n` : '') +
          `Deseja enviar este embarque? O e-mail vai para ${emails.length} destinatário(s) com o XML e o relatório em PDF.`}
      />
      {semCodunico && (
        <div className="fixed inset-0 z-[60] bg-black/50 flex justify-center items-center">
          <div className="bg-white dark:bg-zinc-800 rounded-lg shadow-xl w-full max-w-md p-4">
            <h3 className="font-semibold mb-2">ITENS SEM IDENTIFICAÇÃO</h3>
            <p className="text-sm mb-2">Existem itens sem código único neste embarque. Salve esta relação e regularize o cadastro (ou retire a nota do embarque).</p>
            <pre className="text-xs bg-gray-100 dark:bg-zinc-900 rounded p-2 max-h-60 overflow-auto">{semCodunico.join('\n')}</pre>
            <div className="flex justify-end gap-2 mt-3">
              <DefaultButton text="Salvar TXT" size="sm" variant="secondary" onClick={() => salvarTxt(semCodunico)} />
              <DefaultButton text="Fechar" size="sm" onClick={() => setSemCodunico(null)} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
