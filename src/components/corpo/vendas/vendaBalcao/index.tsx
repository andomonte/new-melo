/**
 * Vendas › Venda Balcão (porte do Delphi frmVendaBalcao).
 *
 * Pré-pedido de cliente autorizado → FAG para o cliente (prazos digitados) + NFC-e pelo custo
 * para o 99999 BALCAO, até R$ 10.000 por nota. Regras: src/lib/vendas/vendaBalcao.ts.
 * As NFC-e são transmitidas aqui, uma a uma, pela mesma emissão do Caixa.
 */
import React, { useCallback, useContext, useEffect, useState } from 'react';
import { Eraser, ListChecks, Loader2, Pencil, Plus, RefreshCw, Search, Send, Store, Trash2, Users } from 'lucide-react';
import { AuthContext } from '@/contexts/authContexts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useConfirmarSalvar } from '@/hooks/useConfirmarSalvar';
import { mostrarAlerta } from '@/components/common/AlertaCentralGlobal';
import { emitirNotaDaFatura } from '@/data/caixa/faturarPreVenda';
import { carregarFeriados, getProximoDiaUtil } from '@/components/corpo/vendas/novaVenda/prazo';

const API = '/api/vendas/venda-balcao';
const moeda = (v: unknown) =>
  (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (v: unknown) => (Number(v) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 4 });
const dataBr = (iso: string) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');
const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

interface Item {
  codprod: string;
  ref: string;
  descr: string;
  qtd: number;
  prunit: number;
  custo: number;
}
interface Venda {
  codvenda: string;
  nrovenda: string;
  codcli: string;
  nomeCli: string;
  codcliFinal: string;
  nomeCliFinal: string;
  codvend: string | null;
  nomeVend: string | null;
  data: string;
  total: number;
  pedido: string | null;
  obs: string | null;
  obsfat: string | null;
  transp: string | null;
  prazo: string | null;
  usuarioResp: string | null;
  operacao: string | null;
  prazosVenda: number[];
  itens: Item[];
}
interface Nota {
  itens: { codprod: string; ref: string; qtd: number; custo: number }[];
  total: number;
}
interface NotaProc {
  codfat: string;
  codint: string | null;
  nroform: string;
  serie: string;
  total: number;
  cancel: string | null;
  nfe_status: string | null;
  nfe_motivo: string | null;
  nfe_numero: string | null;
}
interface Pendente {
  codvenda: string;
  nrovenda: string;
  data: string;
  codcli: string;
  nome: string | null;
  total: number;
  status: string | null;
  itens: number;
}
interface ClienteBalcao {
  codcli: string;
  nome: string | null;
  codcli_final: string;
  nome_final: string | null;
  abertos: number;
}
interface Processo {
  id: number;
  codvenda: string;
  nrovenda: string;
  data: string;
  usuario: string;
  codcli: string;
  nome_cli: string;
  codfat_fag: string;
  total_fag: number;
  prazos: string;
  notas: NotaProc[];
}

async function lerJson(r: Response) {
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.message || d.error || `Erro ${r.status}`);
  return d;
}

const Campo: React.FC<{ rotulo: string; children?: React.ReactNode }> = ({ rotulo, children }) => (
  <div className="min-w-0">
    <div className="text-[11px] uppercase text-gray-500">{rotulo}</div>
    <div className="truncate">{children || '-'}</div>
  </div>
);

const VendaBalcao: React.FC = () => {
  const { user } = useContext(AuthContext) as any;
  const username = user?.usuario || '';
  const { pedirConfirmacao, ConfirmacaoSalvarModal } = useConfirmarSalvar();

  const [nro, setNro] = useState('');
  const [venda, setVenda] = useState<Venda | null>(null);
  const [notas, setNotas] = useState<Nota[] | null>(null);
  const [erroPlano, setErroPlano] = useState<string | null>(null);
  const [limite, setLimite] = useState(1200);
  const [faixa, setFaixa] = useState({ minimo: 100, maximo: 10000, padrao: 1200 });
  const [editLimite, setEditLimite] = useState<string | null>(null);
  const [salvandoLimite, setSalvandoLimite] = useState(false);
  const [buscando, setBuscando] = useState(false);

  const [diasPrazo, setDiasPrazo] = useState('');
  const [dataPrazo, setDataPrazo] = useState(ymd(new Date()));
  const [prazos, setPrazos] = useState<number[]>([]);
  const [intervalo, setIntervalo] = useState('30');
  const [qtdParcelas, setQtdParcelas] = useState('');

  const [processando, setProcessando] = useState(false);
  const [etapa, setEtapa] = useState('');
  const [processos, setProcessos] = useState<Processo[]>([]);
  const [carregandoLista, setCarregandoLista] = useState(false);
  const [transmitindo, setTransmitindo] = useState<string | null>(null);

  // lista de pré-pedidos abertos (lupa sem número)
  const [abrirPend, setAbrirPend] = useState(false);
  const [pendentes, setPendentes] = useState<Pendente[]>([]);
  const [diasPend, setDiasPend] = useState(90);
  const [filtroPend, setFiltroPend] = useState('');
  const [carregandoPend, setCarregandoPend] = useState(false);

  // clientes autorizados
  const [abrirCli, setAbrirCli] = useState(false);
  const [clientes, setClientes] = useState<ClienteBalcao[]>([]);
  const [novoCli, setNovoCli] = useState('');
  const [carregandoCli, setCarregandoCli] = useState(false);

  const carregarLista = useCallback(async () => {
    setCarregandoLista(true);
    try {
      const d = await lerJson(await fetch(API));
      setProcessos(d.processos || []);
      if (d.limite) setLimite(Number(d.limite));
      if (d.maximo) setFaixa({ minimo: Number(d.minimo), maximo: Number(d.maximo), padrao: Number(d.padrao) });
    } catch (e: any) {
      mostrarAlerta({ titulo: 'Venda Balcão', mensagem: e.message });
    } finally {
      setCarregandoLista(false);
    }
  }, []);

  useEffect(() => {
    carregarLista();
  }, [carregarLista]);

  // feriados do ano (vencimento cai no próximo dia útil, como no faturamento)
  useEffect(() => {
    carregarFeriados(new Date().getFullYear());
  }, []);

  const limpar = () => {
    setVenda(null);
    setNotas(null);
    setErroPlano(null);
    setPrazos([]);
    setDiasPrazo('');
    setDataPrazo(ymd(new Date()));
    setQtdParcelas('');
    setNro('');
  };

  const buscar = async (nroBusca = nro) => {
    if (!nroBusca.trim()) {
      mostrarAlerta({ titulo: 'Venda Balcão', mensagem: 'Informe o NÚMERO DA VENDA!' });
      return;
    }
    setBuscando(true);
    setVenda(null);
    setNotas(null);
    setErroPlano(null);
    setPrazos([]);
    try {
      const d = await lerJson(await fetch(`${API}?nrovenda=${encodeURIComponent(nroBusca.trim())}`));
      setVenda(d.venda);
      await carregarFeriados(new Date().getFullYear());
      setPrazos(normalizar((d.venda.prazosVenda || []).map(diasUteis)));
      setNotas(d.notas);
      setErroPlano(d.erroPlano);
      setLimite(Number(d.limite) || limite);
      setNro(String(Number(d.venda.nrovenda)));
    } catch (e: any) {
      mostrarAlerta({ titulo: 'Venda Balcão', mensagem: e.message });
    } finally {
      setBuscando(false);
    }
  };

  const hoje0 = () => {
    const h = new Date();
    h.setHours(0, 0, 0, 0);
    return h;
  };
  const dataDe = (dias: number) => {
    const d = hoje0();
    d.setDate(d.getDate() + dias);
    return d;
  };
  /** Dias até o vencimento já no próximo dia útil (fim de semana/feriado), como no faturamento. 0 = à vista. */
  const diasUteis = (dias: number) => {
    if (!(dias > 0)) return 0;
    const util = getProximoDiaUtil(dataDe(dias));
    return Math.round((util.getTime() - hoje0().getTime()) / 86400000);
  };
  const normalizar = (lista: number[]) =>
    Array.from(new Set(lista.filter((d) => Number.isInteger(d) && d >= 0))).sort((a, b) => a - b).slice(0, 12);
  const limite12m = () => {
    const l = hoje0();
    l.setMonth(l.getMonth() + 12);
    return l;
  };
  const passa12m = (dias: number) => dataDe(dias).getTime() > limite12m().getTime();
  const avisar12m = () =>
    mostrarAlerta({
      titulo: 'Parcelamento acima de 12 meses',
      mensagem: `O último vencimento não pode passar de ${limite12m().toLocaleDateString('pt-BR')}.`,
    });

  const adicionarPrazo = () => {
    const d = Number(diasPrazo);
    if (!diasPrazo.trim() || !Number.isInteger(d) || d < 0) return;
    if (prazos.length >= 12) return;
    const du = diasUteis(d);
    if (passa12m(du)) return avisar12m();
    setPrazos(normalizar([...prazos, du]));
    setDiasPrazo('');
    setDataPrazo(ymd(new Date()));
  };

  /** Gera N parcelas a cada X dias (como o "Gerar" do faturamento); substitui as atuais. */
  const gerarParcelas = () => {
    const x = parseInt(intervalo, 10) || 0;
    const n = parseInt(qtdParcelas, 10) || 0;
    if (x <= 0 || n <= 0) {
      mostrarAlerta({ titulo: 'Venda Balcão', mensagem: 'Informe o intervalo em dias e a quantidade de parcelas.' });
      return;
    }
    if (n > 12) {
      mostrarAlerta({ titulo: 'Venda Balcão', mensagem: 'No máximo 12 parcelas.' });
      return;
    }
    const lista = Array.from({ length: n }, (_, i) => diasUteis(x * (i + 1)));
    if (passa12m(lista[lista.length - 1])) return avisar12m();
    setPrazos(normalizar(lista));
  };

  /** Editar os dias de uma parcela → vencimento no próximo dia útil. */
  const alterarDias = (idx: number, valor: string) => {
    const d = parseInt(valor, 10);
    if (!Number.isInteger(d) || d < 0) return;
    const du = diasUteis(d);
    if (passa12m(du)) return avisar12m();
    setPrazos(normalizar(prazos.map((p, i) => (i === idx ? du : p))));
  };

  /** Editar o vencimento de uma parcela → dias (próximo dia útil; não aceita data passada). */
  const alterarVencimento = (idx: number, iso: string) => {
    const [a, m, d] = iso.split('-').map(Number);
    if (!a || !m || !d) return;
    const dias = Math.round((new Date(a, m - 1, d).getTime() - hoje0().getTime()) / 86400000);
    if (dias < 0) return;
    alterarDias(idx, String(dias));
  };

  const valorParcela = (i: number) => {
    const total = Number(venda?.total || 0);
    const n = prazos.length || 1;
    const parte = Math.round((total / n) * 100) / 100;
    return i === n - 1 ? Math.round((total - parte * (n - 1)) * 100) / 100 : parte;
  };

  const vencimento = (dias: number) => dataDe(dias).toLocaleDateString('pt-BR');

  /** Transmite as NFC-e (uma a uma) de uma lista de faturas. */
  const transmitir = async (codfats: string[]) => {
    const falhas: string[] = [];
    let ok = 0;
    for (const [i, codfat] of codfats.entries()) {
      setTransmitindo(codfat);
      try {
        const r = await emitirNotaDaFatura({
          codfat,
          onStep: (e) => setEtapa(`Nota ${i + 1}/${codfats.length} (fatura ${codfat}): ${e}`),
        });
        if (r.autorizada) ok++;
        else falhas.push(`Fatura ${codfat}: ${r.status || ''} ${r.motivo || ''}`.trim());
      } catch (e: any) {
        falhas.push(`Fatura ${codfat}: ${e?.message || e}`);
      }
    }
    setTransmitindo(null);
    setEtapa('');
    return { ok, falhas };
  };

  const executar = async () => {
    if (!venda) return;
    setProcessando(true);
    setEtapa('Gravando FAG, documentos internos e faturas…');
    try {
      const d = await lerJson(
        await fetch(API, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ nrovenda: venda.nrovenda, prazos, codvend: venda.codvend, username, limite }),
        }),
      );
      const codfats: string[] = (d.notas || []).map((n: any) => n.codfat);
      const t = await transmitir(codfats);
      mostrarAlerta({
        titulo: t.falhas.length ? 'Processo finalizado com pendências' : 'Processo finalizado',
        mensagem:
          `FAG ${d.codfatFag} gravada. NFC-e autorizadas: ${t.ok} de ${codfats.length}.` +
          (t.falhas.length
            ? ` Não autorizadas: ${t.falhas.join(' | ')}. Use "Transmitir" no histórico para tentar de novo.`
            : ''),
        tipo: t.falhas.length ? 'warning' : undefined,
      });
      limpar();
    } catch (e: any) {
      mostrarAlerta({ titulo: 'NÃO FOI POSSÍVEL PROCESSAR A VENDA', mensagem: e.message, tipo: 'danger' });
    } finally {
      setProcessando(false);
      setEtapa('');
      carregarLista();
    }
  };

  const salvar = () => {
    if (!venda) {
      mostrarAlerta({ titulo: 'Venda Balcão', mensagem: 'SELECIONE UMA VENDA.' });
      return;
    }
    if (erroPlano || !notas) {
      mostrarAlerta({ titulo: 'Venda Balcão', mensagem: erroPlano || 'Venda sem plano de notas.', tipo: 'danger' });
      return;
    }
    if (!prazos.length) {
      mostrarAlerta({ titulo: 'Venda Balcão', mensagem: 'NECESSÁRIO DEFINIR UM PRAZO.' });
      return;
    }
    pedirConfirmacao(executar, {
      title: 'Processar venda balcão',
      message:
        `Faturar o pré-pedido ${Number(venda.nrovenda)} (${venda.nomeCli}) como FAG de R$ ${moeda(venda.total)} ` +
        `em ${prazos.length} parcela(s) e emitir ${notas.length} NFC-e para ${venda.codcliFinal} ${venda.nomeCliFinal} ` +
        `(total R$ ${moeda(notas.reduce((s, n) => s + n.total, 0))} pelo custo)?`,
      confirmText: 'Sim, processar',
      type: 'warning',
    });
  };

  /** Grava o novo limite por nota (parâmetro) e refaz o plano da venda aberta. */
  const gravarLimite = async (valor: number) => {
    setSalvandoLimite(true);
    try {
      const d = await lerJson(
        await fetch(API, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ limite: valor }),
        }),
      );
      setLimite(Number(d.limite));
      setEditLimite(null);
      mostrarAlerta({ titulo: 'Venda Balcão', mensagem: `Limite por nota alterado para R$ ${moeda(Number(d.limite))}.` });
      if (venda) await buscar(String(Number(venda.nrovenda)));
    } catch (e: any) {
      mostrarAlerta({ titulo: 'NÃO FOI POSSÍVEL ALTERAR O LIMITE', mensagem: e.message, tipo: 'danger' });
    } finally {
      setSalvandoLimite(false);
    }
  };

  const salvarLimite = () => {
    const valor = Math.round(Number(String(editLimite ?? '').replace(/\./g, '').replace(',', '.')) * 100) / 100;
    if (!Number.isFinite(valor) || valor < faixa.minimo || valor > faixa.maximo) {
      mostrarAlerta({
        titulo: 'Venda Balcão',
        mensagem: `O limite deve ser de R$ ${moeda(faixa.minimo)} a R$ ${moeda(faixa.maximo)}.`,
      });
      return;
    }
    if (valor === limite) {
      setEditLimite(null);
      return;
    }
    pedirConfirmacao(() => gravarLimite(valor), {
      title: 'Alterar limite por nota',
      message:
        `Alterar o limite de cada NFC-e da Venda Balcão de R$ ${moeda(limite)} para R$ ${moeda(valor)} (pelo custo)? ` +
        'Vale para todas as próximas vendas.',
      confirmText: 'Sim, alterar',
      type: 'warning',
    });
  };

  const carregarPendentes = async (dias = diasPend) => {
    setCarregandoPend(true);
    try {
      const d = await lerJson(await fetch(`${API}/pendentes?dias=${dias}`));
      setPendentes(d.pendentes || []);
    } catch (e: any) {
      mostrarAlerta({ titulo: 'Venda Balcão', mensagem: e.message });
    } finally {
      setCarregandoPend(false);
    }
  };

  /** Lupa: com número busca o pré-pedido; sem número abre a lista dos abertos. */
  const pesquisar = () => {
    if (nro.trim()) {
      buscar();
      return;
    }
    setFiltroPend('');
    setAbrirPend(true);
    carregarPendentes();
  };

  const escolherPendente = (p: Pendente) => {
    const n = String(Number(p.nrovenda));
    setAbrirPend(false);
    setNro(n);
    buscar(n);
  };

  const carregarClientes = async () => {
    setCarregandoCli(true);
    try {
      const d = await lerJson(await fetch(`${API}/clientes`));
      setClientes(d.clientes || []);
    } catch (e: any) {
      mostrarAlerta({ titulo: 'Venda Balcão', mensagem: e.message });
    } finally {
      setCarregandoCli(false);
    }
  };

  const abrirClientes = () => {
    setNovoCli('');
    setAbrirCli(true);
    carregarClientes();
  };

  const alterarCliente = async (codcli: string, incluir: boolean) => {
    setCarregandoCli(true);
    try {
      const d = await lerJson(
        await fetch(incluir ? `${API}/clientes` : `${API}/clientes?codcli=${encodeURIComponent(codcli)}`, {
          method: incluir ? 'POST' : 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: incluir ? JSON.stringify({ codcli }) : undefined,
        }),
      );
      if (incluir) setNovoCli('');
      mostrarAlerta({
        titulo: 'Venda Balcão',
        mensagem: incluir
          ? `Cliente ${d.codcli}${d.nome ? ` - ${d.nome}` : ''} autorizado.`
          : `Cliente ${d.codcli}${d.nome ? ` - ${d.nome}` : ''} retirado da lista.`,
      });
    } catch (e: any) {
      mostrarAlerta({ titulo: 'NÃO FOI POSSÍVEL ALTERAR', mensagem: e.message, tipo: 'danger' });
    } finally {
      await carregarClientes();
    }
  };

  const incluirCliente = () => {
    const cod = novoCli.replace(/\D/g, '');
    if (!cod) {
      mostrarAlerta({ titulo: 'Venda Balcão', mensagem: 'Informe o código do cliente.' });
      return;
    }
    pedirConfirmacao(() => alterarCliente(cod, true), {
      title: 'Autorizar cliente',
      message: `Autorizar o cliente ${cod.padStart(5, '0')} a usar a Venda Balcão (notas para o 99999 BALCAO)?`,
      confirmText: 'Sim, autorizar',
      type: 'warning',
    });
  };

  const retirarCliente = (c: ClienteBalcao) => {
    pedirConfirmacao(() => alterarCliente(c.codcli, false), {
      title: 'Retirar cliente',
      message:
        `Retirar ${c.codcli} - ${c.nome ?? ''} da Venda Balcão? Os processos já feitos não mudam` +
        (c.abertos ? `; os ${c.abertos} pré-pedido(s) em aberto dele não poderão mais ser processados aqui.` : '.'),
      confirmText: 'Sim, retirar',
      type: 'warning',
    });
  };

  const pendFiltrados = pendentes.filter((p) => {
    const f = filtroPend.trim().toLowerCase();
    if (!f) return true;
    return (
      String(Number(p.nrovenda)).includes(f) ||
      p.codcli.includes(f) ||
      String(p.nome ?? '').toLowerCase().includes(f)
    );
  });

  const retransmitir = async (p: Processo) => {
    const pend = p.notas.filter((n) => n.nfe_status !== '100' && n.cancel !== 'S').map((n) => n.codfat);
    if (!pend.length) return;
    setProcessando(true);
    try {
      const t = await transmitir(pend);
      mostrarAlerta({
        titulo: `Venda ${Number(p.nrovenda)}`,
        mensagem: `NFC-e autorizadas: ${t.ok} de ${pend.length}.${t.falhas.length ? ` ${t.falhas.join(' | ')}` : ''}`,
        tipo: t.falhas.length ? 'warning' : undefined,
      });
    } finally {
      setProcessando(false);
      carregarLista();
    }
  };

  const totalNotas = notas?.reduce((s, n) => s + n.total, 0) ?? 0;

  return (
    <div className="flex h-full flex-col gap-3 overflow-auto p-4">
      <h1 className="flex items-center gap-2 text-xl font-bold text-gray-800 dark:text-gray-100">
        <Store className="h-5 w-5" /> Venda Balcão
      </h1>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900">
        <span className="text-gray-600 dark:text-gray-300">Limite por NFC-e (pelo custo):</span>
        {editLimite === null ? (
          <>
            <span className="font-semibold tabular-nums">R$ {moeda(limite)}</span>
            {limite === faixa.padrao && <span className="text-xs text-gray-500">(padrão do Delphi)</span>}
            <Button
              variant="outline"
              size="sm"
              className="h-7"
              disabled={processando || salvandoLimite}
              onClick={() => setEditLimite(moeda(limite))}
            >
              <Pencil className="mr-1 h-3.5 w-3.5" /> Alterar
            </Button>
          </>
        ) : (
          <>
            <Input
              aria-label="Novo limite por nota"
              autoFocus
              className="h-7 w-32 text-right"
              value={editLimite}
              inputMode="decimal"
              onChange={(e) => setEditLimite(e.target.value.replace(/[^\d.,]/g, ''))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') salvarLimite();
                if (e.key === 'Escape') setEditLimite(null);
              }}
            />
            <Button size="sm" className="h-7" disabled={salvandoLimite} onClick={salvarLimite}>
              {salvandoLimite ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Salvar'}
            </Button>
            <Button variant="outline" size="sm" className="h-7" disabled={salvandoLimite} onClick={() => setEditLimite(null)}>
              Cancelar
            </Button>
            <span className="text-xs text-gray-500">
              de R$ {moeda(faixa.minimo)} a R$ {moeda(faixa.maximo)} (acima disso a SEFAZ exige identificar o consumidor)
            </span>
          </>
        )}
        <Button variant="outline" size="sm" className="ml-auto h-7" disabled={processando} onClick={abrirClientes}>
          <Users className="mr-1 h-3.5 w-3.5" /> Clientes autorizados
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[1fr_400px]">
        {/* dados da venda */}
        <div className="rounded-lg border bg-white p-3 dark:border-zinc-700 dark:bg-zinc-900">
          <div className="mb-3 flex items-end gap-2">
            <div>
              <label htmlFor="vb-nro" className="text-[11px] uppercase text-gray-500">Pré-pedido</label>
              <Input
                id="vb-nro"
                autoFocus
                className="w-40"
                value={nro}
                inputMode="numeric"
                onChange={(e) => setNro(e.target.value.replace(/\D/g, ''))}
                placeholder="Nº ou vazio"
                onKeyDown={(e) => e.key === 'Enter' && pesquisar()}
              />
            </div>
            <Button
              variant="outline"
              onClick={pesquisar}
              disabled={buscando || processando}
              title="Com número: busca o pré-pedido. Vazio: lista os pré-pedidos em aberto dos clientes autorizados."
            >
              {buscando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setFiltroPend('');
                setAbrirPend(true);
                carregarPendentes();
              }}
              disabled={processando}
            >
              <ListChecks className="mr-1 h-4 w-4" /> Pré-pedidos abertos
            </Button>
            <Button variant="outline" onClick={limpar} disabled={processando} title="Limpa a tela para outra venda">
              <Eraser className="mr-1 h-4 w-4" /> Limpar
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm md:grid-cols-4">
            <Campo rotulo="Tipo venda">{venda ? `Pré-Pedido: ${venda.nrovenda}` : ''}</Campo>
            <Campo rotulo="Total venda">{venda ? moeda(venda.total) : ''}</Campo>
            <Campo rotulo="Data venda">{venda ? dataBr(venda.data) : ''}</Campo>
            <Campo rotulo="Usuário resp.">{venda?.usuarioResp}</Campo>
            <div className="col-span-2">
              <Campo rotulo="Cliente">{venda ? `${venda.codcli} - ${venda.nomeCli}` : ''}</Campo>
            </div>
            <div className="col-span-2">
              <Campo rotulo="Notas para">{venda ? `${venda.codcliFinal} - ${venda.nomeCliFinal}` : ''}</Campo>
            </div>
            <div className="col-span-2">
              <Campo rotulo="Vendedor">{venda?.codvend ? `${venda.codvend} - ${venda.nomeVend ?? ''}` : ''}</Campo>
            </div>
            <Campo rotulo="Pedido">{venda?.pedido}</Campo>
            <Campo rotulo="Operação">{venda?.operacao}</Campo>
            <div className="col-span-2">
              <Campo rotulo="Observação">{venda?.obs}</Campo>
            </div>
            <Campo rotulo="Prazo da venda">{venda?.prazo}</Campo>
            <Campo rotulo="Transporte">{venda?.transp}</Campo>
            <div className="col-span-2 md:col-span-4">
              <Campo rotulo="Obs. fat.">{venda?.obsfat}</Campo>
            </div>
          </div>
        </div>

        {/* prazos */}
        <div className="rounded-lg border bg-white p-3 dark:border-zinc-700 dark:bg-zinc-900">
          <div className="mb-2 rounded bg-blue-600 py-1 text-center text-sm font-semibold text-white">PRAZOS DA FAG</div>
          {venda && (
            <div className="mb-2 flex items-center justify-between text-[11px] text-gray-500">
              <span>
                Prazo da venda: {venda.prazosVenda?.length ? venda.prazosVenda.join(' / ') : 'não informado'}
              </span>
              <button
                type="button"
                className="text-blue-600 hover:underline disabled:opacity-40"
                disabled={processando}
                onClick={() => setPrazos(normalizar((venda.prazosVenda || []).map(diasUteis)))}
              >
                Usar o da venda
              </button>
            </div>
          )}
          {/* gerar N parcelas a cada X dias (como no faturamento) */}
          <div className="flex items-end gap-2">
            <div>
              <label htmlFor="vb-intervalo" className="text-[11px] uppercase text-gray-500">A cada (dias)</label>
              <Input
                id="vb-intervalo"
                className="w-20 text-right"
                disabled={!venda || processando}
                value={intervalo}
                inputMode="numeric"
                onChange={(e) => setIntervalo(e.target.value.replace(/\D/g, ''))}
                onKeyDown={(e) => e.key === 'Enter' && gerarParcelas()}
              />
            </div>
            <div>
              <label htmlFor="vb-qtd" className="text-[11px] uppercase text-gray-500">Parcelas</label>
              <Input
                id="vb-qtd"
                className="w-16 text-right"
                disabled={!venda || processando}
                value={qtdParcelas}
                inputMode="numeric"
                onChange={(e) => setQtdParcelas(e.target.value.replace(/\D/g, '').slice(0, 2))}
                onKeyDown={(e) => e.key === 'Enter' && gerarParcelas()}
              />
            </div>
            <Button variant="outline" disabled={!venda || processando} onClick={gerarParcelas}>
              Gerar
            </Button>
          </div>
          {/* uma parcela a mais, por dias ou data */}
          <div className="mt-2 flex items-end gap-2">
            <div>
              <label htmlFor="vb-dias" className="text-[11px] uppercase text-gray-500">Dias</label>
              <Input
                id="vb-dias"
                className="w-20 text-right"
                disabled={!venda || processando}
                value={diasPrazo}
                inputMode="numeric"
                onChange={(e) => setDiasPrazo(e.target.value.replace(/\D/g, ''))}
                onKeyDown={(e) => e.key === 'Enter' && adicionarPrazo()}
              />
            </div>
            <div>
              <label htmlFor="vb-data" className="text-[11px] uppercase text-gray-500">ou vencimento</label>
              <Input
                id="vb-data"
                type="date"
                className="w-40"
                disabled={!venda || processando}
                value={dataPrazo}
                min={ymd(new Date())}
                onChange={(e) => {
                  setDataPrazo(e.target.value);
                  const [a, m, d] = e.target.value.split('-').map(Number);
                  if (a && m && d) {
                    const dias = Math.round((new Date(a, m - 1, d).getTime() - hoje0().getTime()) / 86400000);
                    setDiasPrazo(dias >= 0 ? String(dias) : '');
                  }
                }}
              />
            </div>
            <Button
              variant="outline"
              size="icon"
              title="Adicionar parcela"
              disabled={!venda || processando || prazos.length >= 12}
              onClick={adicionarPrazo}
            >
              <Plus className="h-4 w-4" />
            </Button>
          </div>
          <div className="mt-2 max-h-64 overflow-auto rounded border dark:border-zinc-700">
            {prazos.length === 0 ? (
              <div className="p-3 text-center text-xs text-gray-500">Nenhum prazo.</div>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-gray-100 text-left dark:bg-zinc-800">
                  <tr>
                    <th className="p-1">#</th>
                    <th className="p-1">Dias</th>
                    <th className="p-1">Vencimento</th>
                    <th className="p-1 text-right">Valor</th>
                    <th className="p-1" />
                  </tr>
                </thead>
                <tbody>
                  {prazos.map((d, i) => (
                    <tr key={`${i}-${d}`} className="border-t dark:border-zinc-700">
                      <td className="p-1">{i + 1}</td>
                      <td className="p-1">
                        <Input
                          aria-label={`Dias da parcela ${i + 1}`}
                          className="h-7 w-16 px-1 text-right text-xs"
                          defaultValue={String(d)}
                          inputMode="numeric"
                          disabled={processando}
                          onBlur={(e) => e.target.value !== String(d) && alterarDias(i, e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                        />
                      </td>
                      <td className="p-1">
                        <Input
                          aria-label={`Vencimento da parcela ${i + 1}`}
                          type="date"
                          className="h-7 w-[8.5rem] px-1 text-xs"
                          value={ymd(dataDe(d))}
                          min={ymd(new Date())}
                          disabled={processando}
                          onChange={(e) => alterarVencimento(i, e.target.value)}
                        />
                      </td>
                      <td className="p-1 text-right tabular-nums">{moeda(valorParcela(i))}</td>
                      <td className="p-1 text-right">
                        <button
                          type="button"
                          className="text-red-600 disabled:opacity-40"
                          disabled={processando}
                          onClick={() => setPrazos(prazos.filter((_, k) => k !== i))}
                          title="Remover"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          {prazos.length > 0 && venda && (
            <div className="mt-1 text-right text-[11px] text-gray-500">
              {prazos.length} parcela(s) · R$ {moeda(venda.total)} · 1ª em {vencimento(prazos[0])}
            </div>
          )}
          <Button
            className="mt-3 w-full bg-blue-600 text-white hover:bg-blue-700"
            disabled={!venda || processando || !!erroPlano}
            onClick={salvar}
          >
            {processando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Salvar e emitir
          </Button>
        </div>
      </div>

      {etapa && (
        <div className="flex items-center gap-2 rounded-md border border-blue-300 bg-blue-50 p-2 text-sm text-blue-800 dark:bg-blue-900/30 dark:text-blue-200">
          <Loader2 className="h-4 w-4 animate-spin" /> {etapa}
        </div>
      )}

      {/* itens e notas planejadas */}
      {venda && (
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          <div className="rounded-lg border bg-white dark:border-zinc-700 dark:bg-zinc-900">
            <div className="border-b p-2 text-sm font-semibold dark:border-zinc-700">Itens do pré-pedido</div>
            <div className="max-h-72 overflow-auto">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-blue-600 text-white">
                  <tr>
                    <th className="p-1.5 text-left">Código</th>
                    <th className="p-1.5 text-left">Referência</th>
                    <th className="p-1.5 text-right">Qtde</th>
                    <th className="p-1.5 text-right">Venda</th>
                    <th className="p-1.5 text-right">Custo</th>
                    <th className="p-1.5 text-right">Total custo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 dark:divide-zinc-700">
                  {venda.itens.map((i) => (
                    <tr key={`${i.codprod}-${i.qtd}-${i.prunit}`}>
                      <td className="p-1.5 font-mono">{i.codprod}</td>
                      <td className="p-1.5">{i.ref}</td>
                      <td className="p-1.5 text-right tabular-nums">{num(i.qtd)}</td>
                      <td className="p-1.5 text-right tabular-nums">{moeda(i.prunit)}</td>
                      <td className="p-1.5 text-right tabular-nums">{moeda(i.custo)}</td>
                      <td className="p-1.5 text-right tabular-nums">{moeda(i.qtd * i.custo)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="rounded-lg border bg-white dark:border-zinc-700 dark:bg-zinc-900">
            <div className="border-b p-2 text-sm font-semibold dark:border-zinc-700">
              NFC-e para {venda.codcliFinal} (até R$ {moeda(limite)} cada)
            </div>
            {erroPlano ? (
              <div className="p-3 text-sm font-semibold text-red-600">{erroPlano}</div>
            ) : (
              <div className="max-h-72 overflow-auto p-2 text-xs">
                {notas?.map((n, k) => (
                  <div key={k} className="mb-2 rounded border p-2 dark:border-zinc-700">
                    <div className="mb-1 flex justify-between font-semibold">
                      <span>Nota {k + 1}</span>
                      <span className="tabular-nums">R$ {moeda(n.total)}</span>
                    </div>
                    {n.itens.map((i, j) => (
                      <div key={j} className="flex justify-between text-gray-600 dark:text-gray-300">
                        <span>{i.ref || i.codprod}</span>
                        <span className="tabular-nums">{num(i.qtd)} × {moeda(i.custo)}</span>
                      </div>
                    ))}
                  </div>
                ))}
                <div className="text-right font-semibold">
                  {notas?.length} nota(s) · R$ {moeda(totalNotas)}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* histórico */}
      <div className="flex min-h-0 flex-1 flex-col rounded-lg border bg-white dark:border-zinc-700 dark:bg-zinc-900">
        <div className="flex items-center justify-between border-b p-2 dark:border-zinc-700">
          <span className="text-sm font-semibold">Últimos processos</span>
          <Button variant="outline" size="sm" onClick={carregarLista} disabled={carregandoLista}>
            <RefreshCw className={`mr-1 h-4 w-4 ${carregandoLista ? 'animate-spin' : ''}`} /> Atualizar
          </Button>
        </div>
        <div className="flex-1 overflow-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-blue-600 text-white">
              <tr>
                <th className="p-2 text-left">Data</th>
                <th className="p-2 text-left">Pré-pedido</th>
                <th className="p-2 text-left">Cliente</th>
                <th className="p-2 text-left">FAG</th>
                <th className="p-2 text-left">Doc. interno / NFC-e</th>
                <th className="p-2 text-left">Usuário</th>
                <th className="p-2 text-center">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-zinc-700">
              {processos.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-gray-500">
                    {carregandoLista ? 'Carregando...' : 'Nenhum processo.'}
                  </td>
                </tr>
              ) : (
                processos.map((p) => {
                  const pend = p.notas.filter((n) => n.nfe_status !== '100' && n.cancel !== 'S');
                  return (
                    <tr key={p.id} className="align-top hover:bg-gray-50 dark:hover:bg-zinc-800">
                      <td className="whitespace-nowrap p-2">{p.data}</td>
                      <td className="p-2 font-mono">{p.nrovenda ? Number(p.nrovenda) : p.codvenda}</td>
                      <td className="p-2">{p.codcli} - {p.nome_cli}</td>
                      <td className="p-2">
                        <div className="font-mono">{p.codfat_fag}</div>
                        <div className="text-gray-500">R$ {moeda(p.total_fag)} · prazos {p.prazos}</div>
                      </td>
                      <td className="p-2">
                        {p.notas.map((n) => (
                          <div key={n.codfat} className="flex flex-wrap items-center gap-2">
                            <span className="font-mono">DI {n.codint ?? '-'}</span>
                            <span className="font-mono">fat. {n.codfat}</span>
                            <span>NFC-e {Number(n.nroform)}/{n.serie}</span>
                            <span className="tabular-nums">R$ {moeda(n.total)}</span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                n.cancel === 'S'
                                  ? 'bg-gray-200 text-gray-700'
                                  : n.nfe_status === '100'
                                    ? 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300'
                                    : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                              }`}
                              title={n.nfe_motivo ?? ''}
                            >
                              {n.cancel === 'S'
                                ? 'Cancelada'
                                : n.nfe_status === '100'
                                  ? 'Autorizada'
                                  : n.nfe_status
                                    ? `Não autorizada (${n.nfe_status})`
                                    : 'Não transmitida'}
                            </span>
                            {transmitindo === n.codfat && <Loader2 className="h-3 w-3 animate-spin" />}
                          </div>
                        ))}
                      </td>
                      <td className="p-2">{p.usuario}</td>
                      <td className="p-2 text-center">
                        {pend.length > 0 && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7"
                            disabled={processando}
                            onClick={() => retransmitir(p)}
                            title="Transmitir as NFC-e que faltam"
                          >
                            <Send className="mr-1 h-3 w-3" /> Transmitir ({pend.length})
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* pré-pedidos em aberto dos clientes autorizados */}
      <Dialog open={abrirPend} onOpenChange={setAbrirPend}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>Pré-pedidos em aberto</DialogTitle>
            <DialogDescription>
              Pré-pedidos dos clientes autorizados que ainda não foram faturados. Clique para abrir.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor="vb-pend-dias" className="text-[11px] uppercase text-gray-500">Período</label>
              <select
                id="vb-pend-dias"
                className="block h-9 rounded-md border bg-white px-2 text-sm dark:border-zinc-700 dark:bg-zinc-900"
                value={diasPend}
                onChange={(e) => {
                  const d = Number(e.target.value);
                  setDiasPend(d);
                  carregarPendentes(d);
                }}
              >
                <option value={7}>Últimos 7 dias</option>
                <option value={30}>Últimos 30 dias</option>
                <option value={90}>Últimos 90 dias</option>
                <option value={365}>Último ano</option>
                <option value={0}>Todos</option>
              </select>
            </div>
            <div className="flex-1">
              <label htmlFor="vb-pend-filtro" className="text-[11px] uppercase text-gray-500">Filtrar</label>
              <Input
                id="vb-pend-filtro"
                placeholder="Nº do pré-pedido, código ou nome do cliente"
                value={filtroPend}
                onChange={(e) => setFiltroPend(e.target.value)}
              />
            </div>
            <Button variant="outline" onClick={() => carregarPendentes()} disabled={carregandoPend}>
              <RefreshCw className={`h-4 w-4 ${carregandoPend ? 'animate-spin' : ''}`} />
            </Button>
          </div>
          <div className="max-h-[55vh] overflow-auto rounded border dark:border-zinc-700">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-blue-600 text-left text-white">
                <tr>
                  <th className="p-2">Pré-pedido</th>
                  <th className="p-2">Data</th>
                  <th className="p-2">Cliente</th>
                  <th className="p-2 text-right">Itens</th>
                  <th className="p-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {carregandoPend ? (
                  <tr>
                    <td colSpan={5} className="p-4 text-center text-gray-500">
                      <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                    </td>
                  </tr>
                ) : pendFiltrados.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-4 text-center text-gray-500">Nenhum pré-pedido em aberto.</td>
                  </tr>
                ) : (
                  pendFiltrados.map((p) => (
                    <tr
                      key={p.codvenda}
                      tabIndex={0}
                      className="cursor-pointer border-t hover:bg-blue-50 focus:bg-blue-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                      onClick={() => escolherPendente(p)}
                      onKeyDown={(e) => e.key === 'Enter' && escolherPendente(p)}
                    >
                      <td className="p-2 font-mono">{Number(p.nrovenda)}</td>
                      <td className="p-2">{dataBr(p.data)}</td>
                      <td className="p-2">
                        {p.codcli} - {p.nome}
                      </td>
                      <td className="p-2 text-right tabular-nums">{p.itens}</td>
                      <td className="p-2 text-right tabular-nums">{moeda(p.total)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="text-xs text-gray-500">
            {pendFiltrados.length} pré-pedido(s)
            {pendFiltrados.length > 0 && ` · total R$ ${moeda(pendFiltrados.reduce((s, p) => s + Number(p.total || 0), 0))}`}
          </div>
        </DialogContent>
      </Dialog>

      {/* clientes autorizados */}
      <Dialog open={abrirCli} onOpenChange={setAbrirCli}>
        <DialogContent className="max-w-2xl" onInteractOutside={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>Clientes autorizados</DialogTitle>
            <DialogDescription>
              Clientes cujo pré-pedido pode virar FAG + NFC-e para o 99999 BALCAO. Mesma lista do Delphi
              (DBVENDA_CLIEN_BALCAO).
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-end gap-2">
            <div>
              <label htmlFor="vb-novo-cli" className="text-[11px] uppercase text-gray-500">Código do cliente</label>
              <Input
                id="vb-novo-cli"
                className="w-36"
                inputMode="numeric"
                value={novoCli}
                onChange={(e) => setNovoCli(e.target.value.replace(/\D/g, '').slice(0, 5))}
                onKeyDown={(e) => e.key === 'Enter' && incluirCliente()}
              />
            </div>
            <Button onClick={incluirCliente} disabled={carregandoCli}>
              <Plus className="mr-1 h-4 w-4" /> Autorizar
            </Button>
          </div>
          <div className="max-h-[50vh] overflow-auto rounded border dark:border-zinc-700">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-blue-600 text-left text-white">
                <tr>
                  <th className="p-2">Cliente</th>
                  <th className="p-2">Notas para</th>
                  <th className="p-2 text-right">Pré-pedidos abertos</th>
                  <th className="w-10 p-2" />
                </tr>
              </thead>
              <tbody>
                {carregandoCli && clientes.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-4 text-center">
                      <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                    </td>
                  </tr>
                ) : (
                  clientes.map((c) => (
                    <tr key={c.codcli} className="border-t dark:border-zinc-700">
                      <td className="p-2">
                        {c.codcli} - {c.nome ?? '(não cadastrado)'}
                      </td>
                      <td className="p-2">
                        {c.codcli_final} - {c.nome_final}
                      </td>
                      <td className="p-2 text-right tabular-nums">{c.abertos}</td>
                      <td className="p-2">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-red-600"
                          title="Retirar da lista"
                          disabled={carregandoCli}
                          onClick={() => retirarCliente(c)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="text-xs text-gray-500">{clientes.length} cliente(s)</div>
        </DialogContent>
      </Dialog>

      {ConfirmacaoSalvarModal}
    </div>
  );
};

export default VendaBalcao;
