import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Loader2, Warehouse } from 'lucide-react';

/** Estoque do produto por armazém (qtde, reservada, disponível e bloqueio). */
interface ArmazemEstoque {
  armId: number;
  armDescricao: string;
  qtest: number;
  qtestReservada: number;
  qtestDisponivel: number;
  bloqueado: boolean;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  produto: { codprod: string; ref?: string; descr?: string } | null;
}

const fmt = (v: unknown) => (Number(v) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 4 });

export const EstoqueArmazemModal: React.FC<Props> = ({ isOpen, onClose, produto }) => {
  const [armazens, setArmazens] = useState<ArmazemEstoque[]>([]);
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState('');

  useEffect(() => {
    if (!isOpen || !produto?.codprod) return;
    let ativo = true;
    setLoading(true);
    setErro('');
    setArmazens([]);
    fetch('/api/armazem/estoque-produto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ codprods: [produto.codprod] }),
    })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!ativo) return;
        if (!r.ok) setErro(d.error || 'Erro ao consultar o estoque');
        else setArmazens(d.data?.[0]?.armazens || []);
      })
      .catch(() => ativo && setErro('Erro ao consultar o estoque'))
      .finally(() => ativo && setLoading(false));
    return () => {
      ativo = false;
    };
  }, [isOpen, produto?.codprod]);

  const total = (campo: keyof ArmazemEstoque) =>
    armazens.reduce((s, a) => s + (Number(a[campo]) || 0), 0);

  return (
    <Dialog open={isOpen} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Warehouse className="h-5 w-5" /> Estoque por Armazém
          </DialogTitle>
          <DialogDescription>
            {produto?.codprod}
            {produto?.ref ? ` - ${produto.ref}` : ''}
            {produto?.descr ? ` - ${produto.descr}` : ''}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[60vh] overflow-auto rounded-md border">
          {loading ? (
            <div className="flex items-center justify-center py-8 text-gray-500">
              <Loader2 className="h-5 w-5 animate-spin mr-2" /> Consultando...
            </div>
          ) : erro ? (
            <div className="p-4 text-sm text-red-600">{erro}</div>
          ) : armazens.length === 0 ? (
            <div className="p-6 text-center text-sm text-gray-500">Sem estoque em armazéns.</div>
          ) : (
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-blue-600 text-white">
                <tr>
                  <th className="p-2 text-left">ARMAZÉM</th>
                  <th className="p-2 text-center">STATUS</th>
                  <th className="p-2 text-right">QTDE</th>
                  <th className="p-2 text-right">RESERVADA</th>
                  <th className="p-2 text-right">DISPONÍVEL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 dark:divide-zinc-700">
                {armazens.map((a) => (
                  <tr key={a.armId} className="hover:bg-gray-50 dark:hover:bg-zinc-800">
                    <td className="p-2">{a.armDescricao}</td>
                    <td className="p-2 text-center">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          a.bloqueado
                            ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
                            : 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300'
                        }`}
                      >
                        {a.bloqueado ? 'BLOQUEADO' : 'ATIVO'}
                      </span>
                    </td>
                    <td className="p-2 text-right font-semibold tabular-nums">{fmt(a.qtest)}</td>
                    <td className="p-2 text-right tabular-nums">{fmt(a.qtestReservada)}</td>
                    <td
                      className={`p-2 text-right font-semibold tabular-nums ${
                        a.qtestDisponivel > 0 ? 'text-green-600 dark:text-green-400' : 'text-gray-400'
                      }`}
                    >
                      {fmt(a.qtestDisponivel)}
                    </td>
                  </tr>
                ))}
                {armazens.length > 1 && (
                  <tr className="bg-yellow-100 dark:bg-yellow-900 font-semibold">
                    <td className="p-2" colSpan={2}>
                      TOTAL
                    </td>
                    <td className="p-2 text-right tabular-nums">{fmt(total('qtest'))}</td>
                    <td className="p-2 text-right tabular-nums">{fmt(total('qtestReservada'))}</td>
                    <td className="p-2 text-right tabular-nums">{fmt(total('qtestDisponivel'))}</td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>

        <div className="flex justify-end">
          <Button variant="outline" onClick={onClose}>
            Voltar
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default EstoqueArmazemModal;
