import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, X, Loader2 } from 'lucide-react';
import DataTablePadrao from '@/components/common/DataTablePadrao';
import { useToast } from '@/hooks/use-toast';
import { useConfirmarSalvar } from '@/hooks/useConfirmarSalvar';
import { precosDerivados } from '@/lib/produtos/precoKickback';

/**
 * Preços Kickback Bosch — porte do "Atualizar preço KICKBACK" do Delphi (Operação de compra).
 * Altera os três preços base (balcão, revenda, fora do estado); as colunas 1,8% e 4,5% são
 * recalculadas. Grava só na filial do usuário (cada filial tem a sua tabela).
 */

const moeda = (v: unknown) =>
  v === null || v === undefined || v === ''
    ? ''
    : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const COLUNAS: { key: string; label: string; preco?: boolean }[] = [
  { key: 'ref', label: 'Referência' },
  { key: 'codprod', label: 'Código' },
  { key: 'descr', label: 'Descrição' },
  { key: 'marca', label: 'Marca' },
  { key: 'dscbalcao', label: 'Balcão', preco: true },
  { key: 'dscbalcao18', label: 'Balcão −1,8%', preco: true },
  { key: 'dscbalcao45', label: 'Balcão −4,5%', preco: true },
  { key: 'dscrev30', label: 'Revenda', preco: true },
  { key: 'dscrev3018', label: 'Revenda −1,8%', preco: true },
  { key: 'dscrev3045', label: 'Revenda −4,5%', preco: true },
  { key: 'dscbv30', label: 'Fora do Estado', preco: true },
  { key: 'dscbv3018', label: 'Fora do Estado −1,8%', preco: true },
  { key: 'dscbv3045', label: 'Fora do Estado −4,5%', preco: true },
];

/** Máscara de dinheiro estilo Delphi: os dígitos digitados entram pela direita (÷100). */
const mascara = (v: string) => {
  const d = (v || '').replace(/\D/g, '');
  return d ? parseInt(d, 10) / 100 : 0;
};

export default function PrecosKickbackPage() {
  const { toast } = useToast();
  const [dados, setDados] = useState<any>({ data: [], meta: {} });
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(20);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);

  const [editando, setEditando] = useState<any | null>(null);
  const [form, setForm] = useState({ balcao: 0, revenda: 0, foraEstado: 0 });
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const { pedirConfirmacao, ConfirmacaoSalvarModal } = useConfirmarSalvar({
    title: 'Preços Kickback',
    message: 'Deseja realmente salvar os preços?',
  });

  const carregar = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(
        `/api/produtos/precos-kickback?page=${page}&perPage=${perPage}&search=${encodeURIComponent(search)}`,
      );
      const j = r.ok ? await r.json() : { data: [], meta: {} };
      setDados({ data: j.data || [], meta: j.meta || {} });
    } catch {
      toast({ description: 'Erro ao carregar os preços.', variant: 'destructive' });
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, perPage, search]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const abrir = (item: any) => {
    setEditando(item);
    setForm({
      balcao: Number(item.dscbalcao) || 0,
      revenda: Number(item.dscrev30) || 0,
      foraEstado: Number(item.dscbv30) || 0,
    });
    setErro('');
  };

  const salvar = async () => {
    if (!editando) return;
    setErro('');
    setSalvando(true);
    try {
      const r = await fetch('/api/produtos/precos-kickback', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codprod: editando.codprod, ...form }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErro(j?.error || 'Falha ao salvar.');
        return;
      }
      toast({ description: 'Preços kickback salvos.' });
      setEditando(null);
      carregar();
    } catch {
      setErro('Erro ao salvar.');
    } finally {
      setSalvando(false);
    }
  };

  const headers = ['ações', ...COLUNAS.map((c) => c.key)];
  const columnLabels = COLUNAS.reduce<Record<string, string>>((a, c) => ({ ...a, [c.key]: c.label }), {});
  const rows = (dados.data || []).map((item: any) => {
    const linha: Record<string, any> = {
      ações: (
        <div className="flex items-center justify-center">
          <button type="button" onClick={() => abrir(item)} className="text-gray-500 hover:text-blue-600" title="Alterar preços">
            <Pencil size={16} />
          </button>
        </div>
      ),
    };
    COLUNAS.forEach((c) => {
      linha[c.key] = c.preco ? moeda(item[c.key]) : item[c.key] ?? '';
    });
    return linha;
  });

  const previa = precosDerivados(form.balcao, form.revenda, form.foraEstado);
  const linhasPrevia: [string, keyof typeof form, number, number][] = [
    ['Balcão', 'balcao', previa.dscbalcao18, previa.dscbalcao45],
    ['Revenda', 'revenda', previa.dscrev3018, previa.dscrev3045],
    ['Fora do Estado (BV)', 'foraEstado', previa.dscbv3018, previa.dscbv3045],
  ];

  return (
    <div className="h-full w-full flex flex-col flex-grow bg-white dark:bg-slate-900">
      <main className="flex-1 flex flex-col p-4 w-full overflow-hidden">
        <header className="mb-2">
          <div className="flex justify-between mb-4 mr-6 ml-6">
            <div className="text-lg font-bold text-[#347AB6] dark:text-gray-200">Preços Kickback Bosch</div>
          </div>
        </header>
        <div className="flex-1 min-h-20 flex flex-col">
          <DataTablePadrao
            screenKey="precos-kickback"
            headers={headers}
            columnLabels={columnLabels}
            rows={rows}
            semColunaDeAcaoPadrao
            nonsortableColumns={['ações']}
            meta={dados.meta}
            carregando={loading}
            onPageChange={(p) => setPage(p)}
            onPerPageChange={(pp) => {
              setPerPage(pp);
              setPage(1);
            }}
            onSearch={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            onSearchBlur={() => {}}
            searchInputPlaceholder="Pesquisar por referência, código ou descrição..."
          />
        </div>
      </main>

      {editando && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-4">
          <div className="bg-white dark:bg-slate-800 rounded-lg shadow-lg w-full max-w-2xl p-5">
            <div className="flex items-center justify-between mb-1">
              <h3 className="text-base font-semibold text-blue-600 dark:text-blue-300">Alterar preços kickback</h3>
              <button type="button" onClick={() => setEditando(null)} className="text-gray-500 hover:text-red-500">
                <X size={18} />
              </button>
            </div>
            <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">
              {editando.ref} — {editando.descr} <span className="text-gray-400">({editando.codprod})</span>
            </p>

            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 dark:text-gray-400">
                  <th className="pb-2 font-medium">Preço</th>
                  <th className="pb-2 font-medium">Base (R$)</th>
                  <th className="pb-2 font-medium text-right">−1,8%</th>
                  <th className="pb-2 font-medium text-right">−4,5%</th>
                </tr>
              </thead>
              <tbody>
                {linhasPrevia.map(([rotulo, campo, p18, p45]) => (
                  <tr key={campo}>
                    <td className="py-1 pr-3 text-gray-700 dark:text-gray-200">{rotulo}</td>
                    <td className="py-1 pr-3">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={form[campo].toFixed(2).replace('.', ',')}
                        onChange={(e) => setForm((f) => ({ ...f, [campo]: mascara(e.target.value) }))}
                        className="w-40 h-9 px-3 text-sm text-right border rounded bg-white dark:bg-zinc-800 border-gray-300 dark:border-zinc-600 text-gray-800 dark:text-gray-100"
                      />
                    </td>
                    <td className="py-1 text-right tabular-nums text-gray-600 dark:text-gray-300">{moeda(p18)}</td>
                    <td className="py-1 text-right tabular-nums text-gray-600 dark:text-gray-300">{moeda(p45)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-3">
              Os preços com −1,8% e −4,5% são calculados a partir do preço base. Vale só para esta filial.
            </p>

            {erro && <p className="text-red-500 text-xs mt-2">{erro}</p>}

            <div className="flex justify-end gap-2 mt-5">
              <button
                type="button"
                onClick={() => setEditando(null)}
                className="px-4 py-2 text-sm rounded border border-gray-300 dark:border-zinc-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-zinc-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() =>
                  pedirConfirmacao(salvar, {
                    title: 'Confirmar alteração',
                    message: 'Deseja realmente salvar os preços kickback?',
                  })
                }
                disabled={salvando}
                className="flex items-center gap-1 px-4 py-2 text-sm rounded bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white"
              >
                {salvando && <Loader2 className="h-4 w-4 animate-spin" />}
                Salvar
              </button>
            </div>
          </div>
        </div>
      )}

      {ConfirmacaoSalvarModal}
    </div>
  );
}
