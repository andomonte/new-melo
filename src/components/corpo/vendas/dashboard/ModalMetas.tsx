// Cadastro das metas mensais de venda por vendedor (função VMET).
// Lista os vendedores do mês com a meta e, como referência, a meta e o realizado do mês anterior.
import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Loader2, Save } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { DefaultButton, AuxButton } from '@/components/common/Buttons';
import { useToast } from '@/hooks/use-toast';
import api from '@/components/services/api';

interface LinhaMeta {
  codvend: string;
  nome: string;
  meta: number | null;
  metaAnterior: number | null;
  realizadoAnterior: number;
}

const brl = (v: number) => (v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const paraTexto = (v: number | null) =>
  v == null ? '' : v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Aceita "500000", "500.000", "500.000,50" ou "500000.5". Vazio = sem meta. */
function paraNumero(t: string): number | null | 'invalido' {
  const s = t.trim();
  if (!s) return null;
  const limpo = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/\.(?=\d{3}(\D|$))/g, '');
  const v = Number(limpo);
  return Number.isFinite(v) && v >= 0 ? v : 'invalido';
}

export function ModalMetas({
  aberto,
  aoFechar,
  aoSalvar,
  mesInicial,
}: {
  aberto: boolean;
  aoFechar: () => void;
  aoSalvar: () => void;
  mesInicial: string; // 'YYYY-MM'
}) {
  const { toast } = useToast();
  const [mes, setMes] = useState(mesInicial);
  const [linhas, setLinhas] = useState<LinhaMeta[]>([]);
  const [textos, setTextos] = useState<Record<string, string>>({});
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [filtro, setFiltro] = useState('');

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const r = await api.get<{ vendedores: LinhaMeta[] }>('/api/vendas/dashboard/metas', { params: { mes } });
      setLinhas(r.data.vendedores);
      setTextos(Object.fromEntries(r.data.vendedores.map((l) => [l.codvend, paraTexto(l.meta)])));
    } catch (e: any) {
      toast({ title: 'Erro', description: e?.response?.data?.error || 'Não foi possível carregar as metas.', variant: 'destructive' });
    } finally {
      setCarregando(false);
    }
  }, [mes, toast]);

  useEffect(() => {
    if (aberto) carregar();
  }, [aberto, carregar]);

  const copiarAnterior = () =>
    setTextos((t) => {
      const novo = { ...t };
      for (const l of linhas) if (l.metaAnterior != null && !novo[l.codvend]) novo[l.codvend] = paraTexto(l.metaAnterior);
      return novo;
    });

  const salvar = async () => {
    const metas: { codvend: string; valor: number | null }[] = [];
    for (const l of linhas) {
      const v = paraNumero(textos[l.codvend] ?? '');
      if (v === 'invalido') {
        toast({ title: 'Meta inválida', description: `Confira o valor de ${l.nome}.`, variant: 'destructive' });
        return;
      }
      if (v !== l.meta) metas.push({ codvend: l.codvend, valor: v });
    }
    if (!metas.length) {
      aoFechar();
      return;
    }
    setSalvando(true);
    try {
      await api.post('/api/vendas/dashboard/metas', { mes, metas });
      toast({ title: 'Metas salvas', description: `${metas.length} vendedor(es) atualizados.` });
      aoSalvar();
      aoFechar();
    } catch (e: any) {
      toast({ title: 'Erro', description: e?.response?.data?.error || 'Não foi possível salvar.', variant: 'destructive' });
    } finally {
      setSalvando(false);
    }
  };

  const total = linhas.reduce((t, l) => {
    const v = paraNumero(textos[l.codvend] ?? '');
    return t + (typeof v === 'number' ? v : 0);
  }, 0);
  const visiveis = linhas.filter(
    (l) => !filtro || `${l.nome} ${l.codvend}`.toUpperCase().includes(filtro.toUpperCase()),
  );

  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && aoFechar()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Metas de venda por vendedor</DialogTitle>
          <DialogDescription>
            Meta em R$ para o mês. Deixe vazio para não ter meta. O realizado conta os itens das vendas não
            canceladas do vendedor.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm">
            Mês{' '}
            <input
              type="month"
              value={mes}
              onChange={(e) => e.target.value && setMes(e.target.value)}
              className="ml-1 rounded border border-input bg-background px-2 py-1 text-sm"
            />
          </label>
          <input
            placeholder="Filtrar vendedor"
            value={filtro}
            onChange={(e) => setFiltro(e.target.value)}
            className="rounded border border-input bg-background px-2 py-1 text-sm w-48"
          />
          <DefaultButton
            type="button"
            variant="secondary"
            size="sm"
            onClick={copiarAnterior}
            disabled={carregando}
            text="Copiar metas do mês anterior"
            icon={<Copy className="h-4 w-4" />}
          />
          <span className="ml-auto text-sm">
            Total: <strong>{brl(total)}</strong>
          </span>
        </div>
        <div className="max-h-[55vh] overflow-y-auto border rounded">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-muted">
              <tr className="text-left">
                <th className="p-2">Vendedor</th>
                <th className="p-2 text-right">Meta mês anterior</th>
                <th className="p-2 text-right">Realizado mês anterior</th>
                <th className="p-2 text-right w-40">Meta (R$)</th>
              </tr>
            </thead>
            <tbody>
              {carregando ? (
                <tr>
                  <td colSpan={4} className="p-6 text-center text-muted-foreground">
                    <Loader2 className="inline h-4 w-4 animate-spin mr-2" />
                    Carregando...
                  </td>
                </tr>
              ) : (
                visiveis.map((l) => (
                  <tr key={l.codvend} className="border-t">
                    <td className="p-2">
                      {l.nome} <span className="text-muted-foreground">({l.codvend})</span>
                    </td>
                    <td className="p-2 text-right">{l.metaAnterior == null ? '—' : brl(l.metaAnterior)}</td>
                    <td className="p-2 text-right">{brl(l.realizadoAnterior)}</td>
                    <td className="p-1 text-right">
                      <input
                        inputMode="decimal"
                        value={textos[l.codvend] ?? ''}
                        onChange={(e) => setTextos((t) => ({ ...t, [l.codvend]: e.target.value }))}
                        className={`w-36 rounded border bg-background px-2 py-1 text-right ${
                          paraNumero(textos[l.codvend] ?? '') === 'invalido' ? 'border-red-500' : 'border-input'
                        }`}
                      />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <DialogFooter>
          <AuxButton type="button" variant="secondary" size="sm" onClick={aoFechar} text="Cancelar" />
          <DefaultButton
            type="button"
            size="sm"
            onClick={salvar}
            disabled={carregando || salvando}
            text={salvando ? 'Salvando...' : 'Salvar metas'}
            icon={<Save className="h-4 w-4" />}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
