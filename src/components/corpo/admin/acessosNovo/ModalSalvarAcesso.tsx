/**
 * Confirmação de gravação do editor de acessos: resumo do que muda (uma linha por tela:
 * "Tela: Nível antes → Nível depois (libera …; retira …)"), aviso de sensíveis, motivo e validade.
 */
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Loader2, X } from 'lucide-react';

export default function ModalSalvarAcesso({
  aberto, titulo, linhas, aviso, motivoObrigatorio, pedeValidade, txtOk, salvando, onCancelar, onConfirmar,
}: {
  aberto: boolean; titulo: string; linhas: string[]; aviso?: string;
  motivoObrigatorio: boolean; pedeValidade: boolean; txtOk: string; salvando: boolean;
  onCancelar: () => void; onConfirmar: (motivo: string, validoAte: string | null) => void;
}) {
  const [motivo, setMotivo] = useState('');
  const [comValidade, setComValidade] = useState(false);
  const [data, setData] = useState('');
  useEffect(() => { if (aberto) { setMotivo(''); setComValidade(false); setData(''); } }, [aberto]);
  if (!aberto || typeof document === 'undefined') return null;

  const falta = motivoObrigatorio && motivo.trim().length < 5 ? 'Informe o motivo (pelo menos 5 letras).'
    : comValidade && !data ? 'Informe a data da validade.' : '';

  return createPortal(
    <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4"
      onKeyDown={(e) => { if (e.key === 'Escape' && !salvando) onCancelar(); }}>
      <div className="bg-white dark:bg-zinc-800 rounded-lg shadow-xl w-full max-w-2xl max-h-[85vh] flex flex-col">
        <div className="flex items-center justify-between px-4 py-3 border-b dark:border-zinc-700">
          <h3 className="font-semibold">{titulo}</h3>
          <button onClick={onCancelar} disabled={salvando} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
        </div>
        <div className="px-4 py-3 overflow-auto space-y-3">
          <ul className="text-sm space-y-1 list-disc pl-5">
            {linhas.map((l, i) => <li key={i}>{l}</li>)}
          </ul>
          {aviso && (
            <div className="flex gap-2 items-start text-sm rounded border border-red-200 bg-red-50 text-red-800 px-3 py-2 dark:bg-red-900/30 dark:border-red-800 dark:text-red-200">
              <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" /> {aviso}
            </div>
          )}
          <div>
            <label className="text-xs text-gray-500">{motivoObrigatorio ? 'Motivo (obrigatório)' : 'Motivo (opcional)'}</label>
            <input autoFocus className="w-full px-2 py-1.5 border rounded text-sm dark:bg-zinc-700 dark:border-zinc-600"
              value={motivo} maxLength={200} onChange={(e) => setMotivo(e.target.value)} />
          </div>
          {pedeValidade && (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="text-xs text-gray-500">Validade das exceções novas:</span>
              <label className="flex items-center gap-1"><input type="radio" checked={!comValidade} onChange={() => setComValidade(false)} /> sem validade</label>
              <label className="flex items-center gap-1"><input type="radio" checked={comValidade} onChange={() => setComValidade(true)} /> até</label>
              {comValidade && (
                <input type="date" className="px-2 py-1 border rounded text-sm dark:bg-zinc-700 dark:border-zinc-600"
                  value={data} onChange={(e) => setData(e.target.value)} />
              )}
            </div>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t dark:border-zinc-700">
          {falta && <span className="text-xs text-amber-600 mr-auto">{falta}</span>}
          <button className="px-3 py-1.5 rounded border text-sm dark:border-zinc-600" disabled={salvando} onClick={onCancelar}>Cancelar</button>
          <button className="flex items-center gap-1 px-4 py-1.5 rounded bg-blue-600 text-white text-sm disabled:opacity-40"
            disabled={!!falta || salvando} onClick={() => onConfirmar(motivo.trim(), comValidade ? data : null)}>
            {salvando && <Loader2 className="w-4 h-4 animate-spin" />} {txtOk}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
