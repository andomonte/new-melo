import React, { useState, useEffect, useCallback } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/hooks/use-toast';
import { TrendingUp, Loader2 } from 'lucide-react';
import { Produto } from '@/data/produtos/produtos';

/**
 * Demanda do produto (Delphi TfrmConsultaDemanda, Ctrl+D).
 * Mês corrente + 12 anteriores. As abas de filiais do Delphi (PVH/REC/FLZ/JPS)
 * dependiam das bases das filiais e não existem no web; a aba TOTAIS soma as
 * abas visíveis — aqui, só Manaus.
 */
interface DemandaModalProps {
  isOpen: boolean;
  onClose: () => void;
  produto: Produto | null;
}

interface DemandaItem {
  periodo: string;
  demanda: number;
  pendencia: number;
  mao_gar: number;
  pph_transf: number;
  rec_transf: number;
  fl2_transf: number;
  dp5_transf: number;
  total: number;
}

interface Stats {
  media12Meses: number;
  media3Meses: number;
  atualizadoEm: string | null;
}

const COLUNAS: { campo: keyof DemandaItem; titulo: string }[] = [
  { campo: 'demanda', titulo: 'DEMANDA' },
  { campo: 'pendencia', titulo: 'PENDENCIA' },
  { campo: 'mao_gar', titulo: 'MAO GAR' },
  { campo: 'pph_transf', titulo: 'PVH TRANSF' },
  { campo: 'rec_transf', titulo: 'REC TRANSF' },
  { campo: 'fl2_transf', titulo: 'FLZ TRANSF' },
  { campo: 'dp5_transf', titulo: 'JPS TRANSF' },
  { campo: 'total', titulo: 'TOTAL' },
];

const fmt = (n: number, casas = 0) =>
  (n || 0).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });

export const DemandaModal: React.FC<DemandaModalProps> = ({ isOpen, onClose, produto }) => {
  const [loading, setLoading] = useState(false);
  const [demandaData, setDemandaData] = useState<DemandaItem[]>([]);
  const [stats, setStats] = useState<Stats>({ media12Meses: 0, media3Meses: 0, atualizadoEm: null });
  const { toast } = useToast();

  const fetchDemanda = useCallback(async () => {
    if (!produto) return;
    setLoading(true);
    try {
      const response = await fetch('/api/produtos/demanda', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codprod: produto.codprod }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Erro ao buscar demanda');
      setDemandaData(data.demanda || []);
      setStats(data.stats || { media12Meses: 0, media3Meses: 0, atualizadoEm: null });
    } catch (error: any) {
      toast({ title: 'Erro ao carregar demanda', description: error.message, variant: 'destructive' });
      setDemandaData([]);
    } finally {
      setLoading(false);
    }
  }, [produto, toast]);

  useEffect(() => {
    if (isOpen && produto) fetchDemanda();
  }, [isOpen, produto, fetchDemanda]);

  if (!produto) return null;

  const soma = (campo: keyof DemandaItem) =>
    demandaData.reduce((s, item) => s + (Number(item[campo]) || 0), 0);

  const carregando = (
    <div className="flex items-center justify-center py-8">
      <Loader2 className="h-8 w-8 animate-spin text-blue-500" />
    </div>
  );

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-[90vw] w-[90vw] max-h-[90vh] overflow-y-auto bg-white dark:bg-zinc-900">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <TrendingUp className="h-5 w-5" />
            Demanda do Produto
          </DialogTitle>
          <DialogDescription>
            {produto.codprod} - {produto.ref ? `${produto.ref} - ` : ''}
            {produto.descr}
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="manaus" className="w-full">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="manaus">MANAUS</TabsTrigger>
            <TabsTrigger value="totais">TOTAIS</TabsTrigger>
          </TabsList>

          <TabsContent value="manaus" className="space-y-4">
            {loading ? (
              carregando
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-blue-600 text-white">
                    <tr>
                      <th className="p-2 text-left">PERIODO</th>
                      {COLUNAS.map((c) => (
                        <th key={c.campo} className="p-2 text-right">
                          {c.titulo}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {demandaData.length === 0 ? (
                      <tr>
                        <td colSpan={COLUNAS.length + 1} className="p-4 text-center text-muted-foreground">
                          Nenhum dado de demanda encontrado
                        </td>
                      </tr>
                    ) : (
                      demandaData.map((item) => (
                        <tr key={item.periodo} className="border-b hover:bg-gray-50 dark:hover:bg-slate-800">
                          <td className="p-2">{item.periodo}</td>
                          {COLUNAS.map((c) => (
                            <td
                              key={c.campo}
                              className={`p-2 text-right tabular-nums ${c.campo === 'total' ? 'font-semibold' : ''}`}
                            >
                              {fmt(Number(item[c.campo]))}
                            </td>
                          ))}
                        </tr>
                      ))
                    )}
                    {demandaData.length > 0 && (
                      <tr className="bg-yellow-100 dark:bg-yellow-900 font-semibold">
                        <td className="p-2">TOTAL</td>
                        {COLUNAS.map((c) => (
                          <td key={c.campo} className="p-2 text-right tabular-nums">
                            {fmt(soma(c.campo))}
                          </td>
                        ))}
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            <div className="grid grid-cols-3 gap-4 p-4 bg-gray-50 dark:bg-slate-800 rounded-lg">
              <div>
                <p className="text-xs text-muted-foreground">DEMANDA 12 MESES (média):</p>
                <p className="text-lg font-semibold">{fmt(stats.media12Meses, 2)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">3 ÚLT. MESES (média):</p>
                <p className="text-lg font-semibold">{fmt(stats.media3Meses, 2)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Hora de atualização:</p>
                <p className="text-lg font-semibold">
                  {stats.atualizadoEm ? new Date(stats.atualizadoEm).toLocaleString('pt-BR') : '-'}
                </p>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Médias da coluna DEMANDA nos meses anteriores ao mês corrente. O TOTAL não inclui JPS TRANSF
              (igual ao Delphi).
            </p>
          </TabsContent>

          <TabsContent value="totais">
            {loading ? (
              carregando
            ) : (
              <table className="w-full text-sm">
                <thead className="bg-blue-600 text-white">
                  <tr>
                    <th className="p-2 text-left">PERIODO</th>
                    <th className="p-2 text-right">MANAUS</th>
                    <th className="p-2 text-right">TOTAL</th>
                  </tr>
                </thead>
                <tbody>
                  {demandaData.map((item) => (
                    <tr key={item.periodo} className="border-b">
                      <td className="p-2">{item.periodo}</td>
                      <td className="p-2 text-right tabular-nums">{fmt(item.total)}</td>
                      <td className="p-2 text-right tabular-nums font-semibold">{fmt(item.total)}</td>
                    </tr>
                  ))}
                  {demandaData.length > 0 && (
                    <tr className="bg-yellow-100 dark:bg-yellow-900 font-semibold">
                      <td className="p-2">TOTAL</td>
                      <td className="p-2 text-right tabular-nums">{fmt(soma('total'))}</td>
                      <td className="p-2 text-right tabular-nums">{fmt(soma('total'))}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </TabsContent>
        </Tabs>

        <DialogFooter>
          <Button onClick={onClose}>FECHAR</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
