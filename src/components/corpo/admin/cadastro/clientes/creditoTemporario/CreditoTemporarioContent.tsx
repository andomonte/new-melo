import React, { useCallback, useContext, useEffect, useState } from 'react';
import { AuthContext } from '@/contexts/authContexts';
import { useConfirmarSalvar } from '@/hooks/useConfirmarSalvar';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2, Plus, Trash2, Search, X } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

interface CreditoTemp {
  id: number;
  codcli: string;
  nome: string | null;
  data: string;
  datavencimento: string;
  limite: number | string;
  limite_usado: number | string;
  status: string;
  modo?: 'TOTAL' | 'DIFERENCA';
  expirado?: boolean;
}

interface SituacaoCliente {
  saldo: number;
  limite: number;
  debito: number;
  dias_atraso: number;
  limite_atraso: number;
  credito: { disponivel: number; modo: string; datavencimento: string } | null;
}

const MODO_TEXTO: Record<string, string> = { TOTAL: 'Valor total', DIFERENCA: 'Só o que falta' };

interface Props {
  /** Quando aberto a partir do Zoom de um cliente, pré-seleciona o cliente no formulário */
  clientePreselecionado?: { codcli: string; nome: string } | null;
}

const brl = (v: number | string) =>
  Number(v || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const fmtData = (v: string) => {
  if (!v) return '-';
  const d = new Date(v);
  return isNaN(d.getTime()) ? '-' : d.toLocaleDateString('pt-BR');
};

// yyyy-mm-dd de hoje (para o input date)
const hojeISO = () => {
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
};

// Máscara de moeda "da direita p/ esquerda": os dígitos digitados são os centavos.
// Ex.: "150000" → 150000 centavos → "1.500,00". digitosParaCent(display)/100 = valor em reais.
const digitosParaCent = (t: string) => {
  const d = String(t ?? '').replace(/\D/g, '');
  return d ? parseInt(d, 10) : 0;
};
const centParaBRL = (c: number) =>
  (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function CreditoTemporarioContent({ clientePreselecionado }: Props) {
  const { toast } = useToast();
  const { user } = useContext(AuthContext);
  // Liberar/alterar/cancelar: CLI_FIN ou CLI_FIN_RES (igual ao Delphi). O servidor confere de novo.
  const podeLiberar = !!user?.funcoes?.some((f: any) => ['CLI_FIN', 'CLI_FIN_RES'].includes(typeof f === 'string' ? f : f?.sigla));
  const { pedirConfirmacao, ConfirmacaoSalvarModal } = useConfirmarSalvar();
  const [situacao, setSituacao] = useState<SituacaoCliente | null>(null);
  const [valorVenda, setValorVenda] = useState('');
  const [modo, setModo] = useState<'TOTAL' | 'DIFERENCA'>('TOTAL');
  const [lista, setLista] = useState<CreditoTemp[]>([]);
  const [loading, setLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [salvando, setSalvando] = useState(false);

  // Formulário de adicionar
  const [codcli, setCodcli] = useState('');
  const [nomeCliente, setNomeCliente] = useState('');
  const [limite, setLimite] = useState('');
  const [datavencimento, setDatavencimento] = useState(hojeISO());
  const [buscandoCliente, setBuscandoCliente] = useState(false);

  const fetchLista = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/clientes/credito-temporario');
      if (!res.ok) throw new Error((await res.json()).error || 'Erro ao listar');
      setLista(await res.json());
    } catch (e) {
      toast({
        title: 'Erro ao carregar',
        description: e instanceof Error ? e.message : 'Falha ao listar créditos.',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchLista();
  }, [fetchLista]);

  // Abre o formulário já com o cliente pré-selecionado (vindo do Zoom)
  useEffect(() => {
    if (clientePreselecionado?.codcli) {
      setCodcli(clientePreselecionado.codcli);
      setNomeCliente(clientePreselecionado.nome || '');
      setShowForm(true);
      fetch(`/api/clientes/credito-temporario?codcli=${encodeURIComponent(clientePreselecionado.codcli)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => setSituacao(d))
        .catch(() => setSituacao(null));
    }
  }, [clientePreselecionado]);

  const buscarCliente = useCallback(async () => {
    const cod = codcli.trim();
    if (!cod) return;
    setBuscandoCliente(true);
    try {
      const res = await fetch(`/api/clientes/get/${cod}`);
      if (!res.ok) {
        setNomeCliente('');
        toast({ title: 'Cliente não encontrado', variant: 'destructive' });
        return;
      }
      const data = await res.json();
      setNomeCliente(data.nome || '');
      const rs = await fetch(`/api/clientes/credito-temporario?codcli=${encodeURIComponent(cod)}`);
      setSituacao(rs.ok ? await rs.json() : null);
    } catch {
      setNomeCliente('');
      setSituacao(null);
    } finally {
      setBuscandoCliente(false);
    }
  }, [codcli, toast]);

  const resetForm = () => {
    setCodcli('');
    setNomeCliente('');
    setLimite('');
    setDatavencimento(hojeISO());
    setSituacao(null);
    setValorVenda('');
    setModo('TOTAL');
    setShowForm(false);
  };

  // Valor da venda informado → quanto falta (venda − saldo normal) e atalhos dos dois modelos.
  const vendaNum = digitosParaCent(valorVenda) / 100;
  const saldoNum = situacao?.saldo ?? 0;
  const faltaNum = Math.max(Math.round((vendaNum - Math.max(saldoNum, 0)) * 100) / 100, 0);
  const temAtraso = (situacao?.dias_atraso || 0) > 0;
  const escolherModo = (m: 'TOTAL' | 'DIFERENCA') => {
    setModo(m);
    if (vendaNum > 0) {
      const v = m === 'TOTAL' ? vendaNum : faltaNum;
      setLimite(v > 0 ? centParaBRL(Math.round(v * 100)) : '');
    }
  };

  const handleAdicionar = async () => {
    if (!codcli.trim()) {
      toast({ title: 'Informe o cliente', variant: 'destructive' });
      return;
    }
    const limiteNum = digitosParaCent(limite) / 100; // "1.500,00" → 1500.00
    // "Só o que falta" com valor 0 = só libera o atraso (o saldo já cobre a venda)
    if (limiteNum < 0 || (limiteNum === 0 && !(modo === 'DIFERENCA' && temAtraso))) {
      toast({ title: 'Adicione um limite válido', variant: 'destructive' });
      return;
    }
    setSalvando(true);
    try {
      const res = await fetch('/api/clientes/credito-temporario', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          codcli: codcli.trim(),
          limite: limiteNum,
          datavencimento,
          modo,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao adicionar');
      toast({ title: 'Crédito temporário cadastrado com sucesso.' });
      resetForm();
      fetchLista();
    } catch (e) {
      toast({
        title: 'Não foi possível adicionar',
        description: e instanceof Error ? e.message : undefined,
        variant: 'destructive',
      });
    } finally {
      setSalvando(false);
    }
  };

  const handleRemover = (item: CreditoTemp) => {
    pedirConfirmacao(() => { void removerCredito(item); }, {
      title: 'Remover crédito temporário',
      message: `Remover o crédito temporário do cliente ${item.codcli}${item.nome ? ` - ${item.nome}` : ''}?`,
      type: 'danger',
      confirmText: 'Remover',
      cancelText: 'Voltar',
    });
  };

  const removerCredito = async (item: CreditoTemp) => {
    try {
      const res = await fetch(`/api/clientes/credito-temporario/${item.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao remover');
      toast({ title: 'Crédito temporário removido com sucesso.' });
      fetchLista();
    } catch (e) {
      toast({
        title: 'Não foi possível remover',
        description: e instanceof Error ? e.message : undefined,
        variant: 'destructive',
      });
    }
  };

  return (
    <div className="space-y-4">
      {ConfirmacaoSalvarModal}
      {/* Barra de ações */}
      <div className="flex items-center justify-between">
        <div className="text-sm text-gray-600 dark:text-gray-400">
          {loading ? 'Carregando...' : `${lista.filter((c) => !c.expirado).length} crédito(s) válido(s)`}
          <span className="ml-2 text-xs text-gray-500">— o crédito vale até o fim do dia do vencimento</span>
        </div>
        {!showForm && podeLiberar && (
          <Button size="sm" onClick={() => setShowForm(true)}>
            <Plus className="h-4 w-4 mr-2" />
            Adicionar
          </Button>
        )}
      </div>

      {/* Formulário de adicionar */}
      {showForm && (
        <div className="border border-gray-200 dark:border-gray-700 rounded-md p-4 bg-gray-50 dark:bg-zinc-900/50">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-sm font-semibold">Adicionar Crédito Temporário</h4>
            <button
              onClick={resetForm}
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
              aria-label="Fechar formulário"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <div>
              <Label>Cliente (código)</Label>
              <div className="flex gap-1">
                <Input
                  value={codcli}
                  onChange={(e) => setCodcli(e.target.value.replace(/\D/g, ''))}
                  onBlur={buscarCliente}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') buscarCliente();
                  }}
                  placeholder="Código"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={buscarCliente}
                  disabled={buscandoCliente}
                >
                  {buscandoCliente ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Search className="h-4 w-4" />
                  )}
                </Button>
              </div>
            </div>
            <div className="md:col-span-1">
              <Label>Nome</Label>
              <Input value={nomeCliente} readOnly className="bg-gray-100 dark:bg-zinc-800" />
            </div>
            <div>
              <Label>Limite (R$)</Label>
              <Input
                type="text"
                inputMode="numeric"
                value={limite}
                onChange={(e) => {
                  const c = digitosParaCent(e.target.value);
                  setLimite(c ? centParaBRL(c) : '');
                }}
                placeholder="0,00"
                className="text-right tabular-nums"
              />
            </div>
            <div>
              <Label>Data de Vencimento</Label>
              <Input
                type="date"
                value={datavencimento}
                min={hojeISO()}
                onChange={(e) => setDatavencimento(e.target.value)}
              />
            </div>
          </div>
          {situacao ? (
            <div className="mt-3 grid grid-cols-2 md:grid-cols-5 gap-2 text-xs">
              <div className="rounded-md bg-white dark:bg-zinc-800 border p-2"><div className="text-gray-500">Saldo (limite − débito)</div><div className={`font-bold ${saldoNum <= 0 ? 'text-red-600' : ''}`}>R$ {brl(saldoNum)}</div></div>
              <div className="rounded-md bg-white dark:bg-zinc-800 border p-2"><div className="text-gray-500">Atraso</div><div className={`font-bold ${temAtraso ? 'text-red-600' : ''}`}>{situacao.dias_atraso} dia(s)</div></div>
              <div className="rounded-md bg-white dark:bg-zinc-800 border p-2">
                <div className="text-gray-500">Valor da venda</div>
                <Input
                  type="text" inputMode="numeric" value={valorVenda} placeholder="0,00"
                  onChange={(e) => { const c = digitosParaCent(e.target.value); setValorVenda(c ? centParaBRL(c) : ''); }}
                  className="h-7 mt-0.5 text-right tabular-nums text-xs"
                />
              </div>
              <div className="rounded-md bg-white dark:bg-zinc-800 border p-2"><div className="text-gray-500">Falta para fechar</div><div className="font-bold">{vendaNum > 0 ? `R$ ${brl(faltaNum)}` : '-'}</div></div>
              <div className="rounded-md bg-white dark:bg-zinc-800 border p-2"><div className="text-gray-500">Crédito atual</div><div className="font-bold">{situacao.credito ? `R$ ${brl(situacao.credito.disponivel)} (${MODO_TEXTO[situacao.credito.modo] || situacao.credito.modo})` : 'nenhum'}</div></div>
            </div>
          ) : null}
          <div className="mt-3 flex flex-col md:flex-row gap-2">
            {(['TOTAL', 'DIFERENCA'] as const).map((m) => (
              <label key={m} className={`flex-1 flex items-start gap-2 p-2 rounded-md border cursor-pointer text-xs ${modo === m ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20' : 'border-gray-200 dark:border-zinc-700'}`}>
                <input type="radio" name="modoCredito" checked={modo === m} onChange={() => escolherModo(m)} className="mt-0.5" />
                <span>
                  <span className="font-semibold">{m === 'TOTAL' ? 'Valor total da venda' : 'Só o que falta'}</span>
                  <span className="block text-gray-500">
                    {m === 'TOTAL'
                      ? 'Como hoje no Delphi: o crédito sozinho cobre a venda (libera mesmo com atraso) e não usa o saldo normal.'
                      : 'Soma com o saldo normal; libera o atraso. A venda consome só a parte acima do saldo (0 = só libera o atraso).'}
                  </span>
                </span>
              </label>
            ))}
          </div>
          <div className="flex justify-end gap-2 mt-4">
            <Button variant="outline" size="sm" onClick={resetForm}>
              Voltar
            </Button>
            <Button size="sm" onClick={handleAdicionar} disabled={salvando}>
              {salvando ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
              Confirmar
            </Button>
          </div>
        </div>
      )}

      {/* Tabela */}
      <div className="border border-gray-200 dark:border-gray-700 rounded-md bg-white dark:bg-zinc-900">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Código</TableHead>
              <TableHead>Nome</TableHead>
              <TableHead>Data</TableHead>
              <TableHead>Vencimento</TableHead>
              <TableHead className="text-right">Limite</TableHead>
              <TableHead className="text-right">Limite Usado</TableHead>
              <TableHead className="text-right">Disponível</TableHead>
              <TableHead>Modelo</TableHead>
              <TableHead className="text-center">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={9} className="text-center py-8">
                  <Loader2 className="h-6 w-6 animate-spin inline text-blue-600" />
                </TableCell>
              </TableRow>
            ) : lista.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="text-center py-8 text-muted-foreground">
                  Nenhum crédito temporário ativo
                </TableCell>
              </TableRow>
            ) : (
              lista.map((item) => {
                const disp = Number(item.limite || 0) - Number(item.limite_usado || 0);
                return (
                  <TableRow key={item.id}>
                    <TableCell className="font-medium">{item.codcli}</TableCell>
                    <TableCell>{item.nome || '-'}</TableCell>
                    <TableCell>{fmtData(item.data)}</TableCell>
                    <TableCell>
                      {fmtData(item.datavencimento)}
                      {item.expirado ? <span className="ml-2 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-gray-200 text-gray-700 dark:bg-zinc-700 dark:text-gray-200">Expirado</span> : null}
                    </TableCell>
                    <TableCell className="text-right">R$ {brl(item.limite)}</TableCell>
                    <TableCell className="text-right">R$ {brl(item.limite_usado)}</TableCell>
                    <TableCell className="text-right font-semibold">
                      {item.expirado ? <span className="text-gray-400 line-through">R$ {brl(disp)}</span> : <>R$ {brl(disp)}</>}
                    </TableCell>
                    <TableCell className="text-xs">{MODO_TEXTO[item.modo || 'TOTAL']}</TableCell>
                    <TableCell className="text-center">
                      {podeLiberar ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleRemover(item)}
                        title="Remover"
                        className="text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/30"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

export default CreditoTemporarioContent;
