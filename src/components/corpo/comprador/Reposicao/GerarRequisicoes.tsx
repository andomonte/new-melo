// Gerar requisições a partir dos itens marcados na Reposição de Estoque.
// O comprador ajusta quantidade e fornecedor; a prévia mostra um grupo por fornecedor (itens,
// valor a custo e chegada prevista). Ao confirmar, cria UMA requisição (tipo RP, rascunho) por
// fornecedor — em lotes de até 250 itens, porque o nginx de homologação corta POST grande.
import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Loader2, Search, Trash2, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api, hojeMais, inteiro, moeda, primario, secundario, type ItemSel } from './comum';

const LOTE = 250;

type Resultado = { credor: string; nome: string; reqs: string[]; inseridos: number; recusados: { codprod: string; motivo: string }[]; erro?: string };

function BuscaFornecedor({ onEscolher, onCancelar }: { onEscolher: (cod: string, nome: string) => void; onCancelar: () => void }) {
  const [texto, setTexto] = useState('');
  const [lista, setLista] = useState<{ cod_credor: string; nome: string; nome_fant?: string }[]>([]);
  const [buscando, setBuscando] = useState(false);
  useEffect(() => {
    const t = texto.trim();
    if (t.length < 2) {
      setLista([]);
      return;
    }
    const h = setTimeout(async () => {
      setBuscando(true);
      try {
        const r = await api<{ fornecedores: any[] }>(`/api/compras/fornecedores?perPage=8&search=${encodeURIComponent(t)}`);
        setLista(r.fornecedores || []);
      } catch {
        setLista([]);
      } finally {
        setBuscando(false);
      }
    }, 300);
    return () => clearTimeout(h);
  }, [texto]);
  return (
    <div className="relative">
      <div className="flex items-center gap-1">
        <input
          autoFocus
          className="h-7 w-48 rounded border border-gray-300 px-2 text-xs dark:border-zinc-600 dark:bg-zinc-800"
          placeholder="Código, nome ou CNPJ"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && onCancelar()}
        />
        {buscando ? <Loader2 className="h-3 w-3 animate-spin" /> : <Search className="h-3 w-3 text-gray-400" />}
        <button onClick={onCancelar} title="Cancelar">
          <X className="h-3 w-3" />
        </button>
      </div>
      {lista.length > 0 && (
        <div className="absolute z-50 mt-1 max-h-52 w-80 overflow-y-auto rounded border border-gray-300 bg-white shadow-lg dark:border-zinc-600 dark:bg-zinc-800">
          {lista.map((f) => (
            <button
              key={f.cod_credor}
              className="block w-full px-2 py-1 text-left text-xs hover:bg-blue-50 dark:hover:bg-zinc-700"
              onClick={() => onEscolher(String(f.cod_credor).trim(), String(f.nome || '').trim())}
            >
              <b>{f.cod_credor}</b> {f.nome}
              {f.nome_fant ? <span className="text-gray-500"> · {f.nome_fant}</span> : null}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function GerarRequisicoes({
  aberto,
  itens,
  compradores,
  compradorPadrao,
  podeEscolherComprador,
  onFechar,
  onAlterar,
  onRemover,
  onConcluido,
}: {
  aberto: boolean;
  itens: ItemSel[];
  compradores: { codcomprador: string; nome: string }[];
  compradorPadrao: string | null;
  podeEscolherComprador: boolean;
  onFechar: () => void;
  onAlterar: (codprod: string, mud: Partial<ItemSel>) => void;
  onRemover: (codprods: string[]) => void;
  onConcluido: () => void;
}) {
  const [comprador, setComprador] = useState(compradorPadrao || '');
  const [trocando, setTrocando] = useState<string | null>(null); // codprod ou 'grupo:<credor>'
  const [gerando, setGerando] = useState(false);
  const [resultado, setResultado] = useState<Resultado[] | null>(null);

  useEffect(() => {
    if (aberto) {
      setResultado(null);
      setComprador((c) => c || compradorPadrao || '');
    }
  }, [aberto, compradorPadrao]);

  const grupos = useMemo(() => {
    const m = new Map<string, { credor: string; nome: string; itens: ItemSel[]; custo: number; prazo: number }>();
    for (const i of itens) {
      const k = i.fornecedor || '';
      let g = m.get(k);
      if (!g) m.set(k, (g = { credor: k, nome: i.fornecedor_nome || '', itens: [], custo: 0, prazo: 0 }));
      g.itens.push(i);
      g.custo += (Number(i.qtd) || 0) * i.custo;
      g.prazo = Math.max(g.prazo, i.prazo);
    }
    return [...m.values()].sort((a, b) => (a.credor ? 0 : -1) - (b.credor ? 0 : -1) || b.custo - a.custo);
  }, [itens]);

  const semFornecedor = itens.filter((i) => !i.fornecedor).length;
  const qtdInvalida = itens.filter((i) => !(Number(i.qtd) > 0)).length;
  const total = grupos.reduce((s, g) => s + g.custo, 0);

  const gerar = async () => {
    if (!comprador) return toast.error('Escolha o comprador.');
    if (semFornecedor) return toast.error(`${semFornecedor} item(ns) sem fornecedor.`);
    if (qtdInvalida) return toast.error(`${qtdInvalida} item(ns) com quantidade zerada.`);
    setGerando(true);
    const res: Resultado[] = [];
    const concluidos: string[] = [];
    for (const g of grupos) {
      const r: Resultado = { credor: g.credor, nome: g.nome, reqs: [], inseridos: 0, recusados: [] };
      let reqId: string | null = null;
      try {
        for (let i = 0; i < g.itens.length; i += LOTE) {
          const lote = g.itens.slice(i, i + LOTE);
          const x: { reqId: string | null; composto: string | null; inseridos: number; recusados: any[] } = await api<{ reqId: string | null; composto: string | null; inseridos: number; recusados: any[] }>(
            '/api/compras/reposicao/gerar',
            {
              method: 'POST',
              body: JSON.stringify({ credor: g.credor, comprador, reqId, itens: lote.map((it) => ({ c: it.codprod, q: Math.trunc(Number(it.qtd)) })) }),
            },
          );
          if (x.reqId) reqId = x.reqId;
          if (x.composto && !r.reqs.includes(x.composto)) r.reqs.push(x.composto);
          r.inseridos += x.inseridos;
          r.recusados.push(...x.recusados);
          const recusados = new Set(x.recusados.map((y: any) => y.codprod));
          concluidos.push(...lote.filter((it) => !recusados.has(it.codprod)).map((it) => it.codprod));
        }
      } catch (e: any) {
        r.erro = e.message;
      }
      res.push(r);
    }
    setGerando(false);
    setResultado(res);
    if (concluidos.length) {
      onRemover(concluidos);
      onConcluido();
    }
    const n = res.filter((r) => r.inseridos > 0).length;
    if (n) toast.success(`${n} requisição(ões) criada(s) como rascunho em Requisições de Compra.`);
    else toast.error('Nenhuma requisição criada. Veja os motivos.');
  };

  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && !gerando && onFechar()}>
      <DialogContent className="max-h-[92vh] max-w-6xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Gerar requisições de compra</DialogTitle>
          <DialogDescription>
            Uma requisição por fornecedor, tipo Reposição, criada como rascunho (status P) para revisar e submeter em
            Requisições de Compra. Fornecedor sugerido = o da última entrada do produto (sem entrada, o da última
            requisição).
          </DialogDescription>
        </DialogHeader>

        {resultado ? (
          <div className="space-y-2 text-sm">
            {resultado.map((r) => (
              <div key={r.credor} className="rounded border border-gray-200 p-2 dark:border-zinc-700">
                <div className="font-medium">
                  {r.credor} {r.nome} —{' '}
                  {r.erro ? (
                    <span className="text-red-600">erro: {r.erro}</span>
                  ) : r.inseridos ? (
                    <span className="text-green-700 dark:text-green-400">
                      {r.reqs.join(', ')} com {r.inseridos} item(ns)
                    </span>
                  ) : (
                    <span className="text-amber-700">nenhum item aceito</span>
                  )}
                </div>
                {r.recusados.length > 0 && (
                  <ul className="mt-1 list-disc pl-5 text-xs text-amber-800 dark:text-amber-300">
                    {r.recusados.map((x) => (
                      <li key={x.codprod}>
                        {x.codprod}: {x.motivo}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
            <div className="flex justify-end">
              <button className={primario} onClick={onFechar}>
                Fechar
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2">
                Comprador
                <select
                  className="h-8 rounded border border-gray-300 px-2 text-sm dark:border-zinc-600 dark:bg-zinc-800"
                  value={comprador}
                  disabled={!podeEscolherComprador}
                  onChange={(e) => setComprador(e.target.value)}
                >
                  <option value="">Escolha…</option>
                  {compradores.map((c) => (
                    <option key={c.codcomprador} value={c.codcomprador}>
                      {c.codcomprador} · {c.nome}
                    </option>
                  ))}
                </select>
              </label>
              <span>
                <b>{itens.length}</b> item(ns) · <b>{grupos.filter((g) => g.credor).length}</b> fornecedor(es) · total a custo{' '}
                <b>{moeda(total)}</b>
              </span>
              {semFornecedor > 0 && (
                <span className="flex items-center gap-1 text-amber-700 dark:text-amber-400">
                  <AlertTriangle className="h-4 w-4" /> {semFornecedor} sem fornecedor
                </span>
              )}
            </div>

            {grupos.map((g) => (
              <div key={g.credor || '-'} className="rounded-md border border-gray-200 dark:border-zinc-700">
                <div className="flex flex-wrap items-center justify-between gap-2 bg-gray-50 px-3 py-2 dark:bg-zinc-800">
                  <div className="font-medium">
                    {g.credor ? (
                      <>
                        {g.credor} · {g.nome}
                      </>
                    ) : (
                      <span className="text-amber-700 dark:text-amber-400">Sem fornecedor — escolha um para cada item</span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span>{g.itens.length} item(ns)</span>
                    <span>a custo <b>{moeda(g.custo)}</b></span>
                    <span>chegada prevista <b>{hojeMais(g.prazo)}</b></span>
                    {trocando === `grupo:${g.credor}` ? (
                      <BuscaFornecedor
                        onCancelar={() => setTrocando(null)}
                        onEscolher={(cod, nome) => {
                          g.itens.forEach((i) => onAlterar(i.codprod, { fornecedor: cod, fornecedor_nome: nome, fornecedor_origem: 'escolhido' }));
                          setTrocando(null);
                        }}
                      />
                    ) : (
                      <button className="text-blue-600 hover:underline" onClick={() => setTrocando(`grupo:${g.credor}`)}>
                        trocar fornecedor do grupo
                      </button>
                    )}
                  </div>
                </div>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b text-left text-gray-500 dark:border-zinc-700">
                      <th className="px-3 py-1">Produto</th>
                      <th>Situação</th>
                      <th className="text-right">Sugerido</th>
                      <th className="text-right">Quantidade</th>
                      <th className="text-right">Custo un.</th>
                      <th className="text-right">Total</th>
                      <th className="pl-3">Fornecedor</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {g.itens.map((i) => {
                      const q = Number(i.qtd) || 0;
                      const foraMultiplo = i.multiplo > 1 && q % i.multiplo !== 0;
                      return (
                        <tr key={i.codprod} className="border-b dark:border-zinc-800">
                          <td className="max-w-[320px] truncate px-3 py-1" title={i.descr}>
                            <b>{i.codprod}</b> {i.descr}
                          </td>
                          <td className="whitespace-nowrap">{i.situacao.replace('Produto ', '').replace('Reposição ', '')}</td>
                          <td className="text-right tabular-nums">{inteiro(i.sugerido)}</td>
                          <td className="text-right">
                            <input
                              type="number"
                              min={0}
                              step={i.multiplo > 1 ? i.multiplo : 1}
                              className={`h-7 w-24 rounded border px-1 text-right text-xs dark:bg-zinc-800 ${foraMultiplo ? 'border-amber-500' : 'border-gray-300 dark:border-zinc-600'}`}
                              // 0 aparece vazio: ao apagar e digitar de novo não fica "050"
                              value={i.qtd || ''}
                              placeholder="0"
                              onFocus={(e) => e.target.select()}
                              title={foraMultiplo ? `Fora do múltiplo de compra (${i.multiplo})` : ''}
                              onChange={(e) => onAlterar(i.codprod, { qtd: Math.max(0, Math.trunc(Number(e.target.value) || 0)) })}
                            />
                          </td>
                          <td className="text-right tabular-nums">{moeda(i.custo)}</td>
                          <td className="text-right tabular-nums">{moeda(q * i.custo)}</td>
                          <td className="pl-3">
                            {trocando === i.codprod ? (
                              <BuscaFornecedor
                                onCancelar={() => setTrocando(null)}
                                onEscolher={(cod, nome) => {
                                  onAlterar(i.codprod, { fornecedor: cod, fornecedor_nome: nome, fornecedor_origem: 'escolhido' });
                                  setTrocando(null);
                                }}
                              />
                            ) : (
                              <button className="text-blue-600 hover:underline" onClick={() => setTrocando(i.codprod)}>
                                {i.fornecedor ? 'trocar' : 'escolher'}
                              </button>
                            )}
                          </td>
                          <td className="pr-2 text-right">
                            <button title="Tirar da seleção" onClick={() => onRemover([i.codprod])}>
                              <Trash2 className="h-3.5 w-3.5 text-gray-400 hover:text-red-600" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ))}

            <div className="flex justify-end gap-2 border-t pt-3 dark:border-zinc-700">
              <button className={secundario} onClick={onFechar} disabled={gerando}>
                Voltar
              </button>
              <button className={primario} onClick={gerar} disabled={gerando || !itens.length}>
                {gerando && <Loader2 className="h-4 w-4 animate-spin" />} Confirmar e gerar {grupos.length} requisição(ões)
              </button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
