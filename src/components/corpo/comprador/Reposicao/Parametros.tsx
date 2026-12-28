// Parâmetros da Reposição de Estoque (função RPPA). Valem no próximo cálculo da filial.
import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api, dataHoraTz, primario, secundario } from './comum';

const CAMPOS: { k: string; nome: string; ajuda: string }[] = [
  { k: 'prazo_nacional', nome: 'Prazo nacional (dias)', ajuda: 'Do pedido à chegada, produto nacional' },
  { k: 'prazo_internacional', nome: 'Prazo importado (dias)', ajuda: 'Produto com origem em dólar no cadastro' },
  { k: 'pct_sobra', nome: 'Sobra acima de (%)', ajuda: 'Posição acima deste % da necessidade = sobrando' },
  { k: 'pct_falta', nome: 'Falta abaixo de (%)', ajuda: 'Posição abaixo deste % da necessidade = faltando' },
  { k: 'valor_minimo', nome: 'Valor mínimo (R$)', ajuda: 'Sobra/falta só conta se valer mais que isto' },
  { k: 'dias_iminente', nome: 'Iminente até (dias)', ajuda: 'Comprar em até N dias = reposição iminente' },
  { k: 'dias_breve', nome: 'Comprar em breve até (dias)', ajuda: 'Comprar em até N dias = comprar em breve' },
  { k: 'meses_preco', nome: 'Meses para o preço médio', ajuda: 'Janela de vendas para o preço médio' },
  {
    k: 'pct_discrepancia',
    nome: 'Discrepância acima/abaixo de (%)',
    ajuda: 'Comprar mais ou menos que este % do sugerido conta como discrepância (não muda o cálculo)',
  },
  {
    k: 'valor_discrepancia',
    nome: 'Discrepância mínima (R$)',
    ajuda: 'A diferença pelo custo precisa passar deste valor (não muda o cálculo)',
  },
];

export default function Parametros({
  aberto,
  parametros,
  onFechar,
  onSalvo,
}: {
  aberto: boolean;
  parametros: any;
  onFechar: () => void;
  onSalvo: (recalcular: boolean) => void;
}) {
  const [v, setV] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(false);
  useEffect(() => {
    if (aberto && parametros) setV(Object.fromEntries(CAMPOS.map((c) => [c.k, String(Math.trunc(Number(parametros[c.k] ?? 0)))])));
  }, [aberto, parametros]);

  const salvar = async (recalcular: boolean) => {
    setSalvando(true);
    try {
      await api('/api/compras/reposicao/parametros', { method: 'PUT', body: JSON.stringify(v) });
      toast.success('Parâmetros gravados.');
      onSalvo(recalcular);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && onFechar()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Parâmetros da reposição</DialogTitle>
          <DialogDescription>
            Valem a partir do próximo cálculo da filial.
            {parametros?.atualizado_por ? ` Última alteração: ${parametros.atualizado_por} em ${dataHoraTz(parametros.atualizado_em)}.` : ''}
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {CAMPOS.map((c) => (
            <label key={c.k} className="text-sm">
              <div className="font-medium">{c.nome}</div>
              <input
                type="number"
                className="mt-1 h-8 w-full rounded border border-gray-300 px-2 dark:border-zinc-600 dark:bg-zinc-800"
                value={v[c.k] ?? ''}
                onChange={(e) => setV((x) => ({ ...x, [c.k]: e.target.value }))}
              />
              <div className="text-xs text-gray-500">{c.ajuda}</div>
            </label>
          ))}
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button className={secundario} onClick={onFechar} disabled={salvando}>
            Cancelar
          </button>
          <button className={secundario} onClick={() => salvar(false)} disabled={salvando}>
            Gravar
          </button>
          <button className={primario} onClick={() => salvar(true)} disabled={salvando}>
            {salvando && <Loader2 className="h-4 w-4 animate-spin" />} Gravar e recalcular
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
