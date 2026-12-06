/**
 * Cadastro das Tabelas de Preço (cad_tabela_preco, migration 111).
 *
 * Cada tabela: código (= TIPOPRECO dos produtos = tabela do cliente), descrição, "Editar preço" S/N,
 * margem mínima nacional/importado (%) e Ativa. Tabela nova nasce inativa.
 * Editar preço e margens passam a valer na venda na etapa 2 da proposta (regra na Nova Venda V2).
 * Tabela nova (8, 9) pode ser preenchida a partir de outra (copia impostos, margem e preço, com ajuste
 * opcional em %), em lotes com progresso. Só sem clientes ligados; não toca nas outras tabelas.
 * Rotas: /api/tabelas-preco, /api/tabelas-preco/[tipo] e /api/tabelas-preco/preencher.
 */
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { CopyPlus, Eraser, History, Layers, Loader2, Pencil, Plus, Users } from 'lucide-react';
import { AuthContext } from '@/contexts/authContexts';
import { usePode } from '@/hooks/usePode';
import DataTable from '@/components/common/DataTablePadrao';
import PrecosEmLote from './PrecosEmLote';
import SugestaoClientes from './SugestaoClientes';
import { useConfirmarSalvar } from '@/hooks/useConfirmarSalvar';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  filtrarOrdenar,
  paginar,
  type ConfigGrade,
  type Filtro,
  type Ordem,
} from '@/components/corpo/faturamento/notasServico/filtroGrade';

const PATH = '/admin/cadastros/tabelasPreco';
const TIPO_MAX = 9;
const TIPO_MIN_NOVA = 8; // só tabelas novas podem ser preenchidas/limpas

interface Tabela {
  tipo: number;
  descricao: string;
  editar_preco: 'S' | 'N';
  margem_nacional: number;
  margem_importado: number;
  ativa: 'S' | 'N';
  calculo_como?: number | null;
  clientes: number;
  produtos: number;
  alterado_em?: string | null;
  alterado_por?: string | null;
  criado_em?: string | null;
  criado_por?: string | null;
}

const HEADERS = ['ações', 'tipo', 'descricao', 'editar_preco', 'margem_nacional', 'margem_importado', 'ativa', 'clientes', 'produtos', 'alterado'];
const ROTULOS: Record<string, string> = {
  ações: 'Ações',
  tipo: 'Código',
  descricao: 'Descrição',
  editar_preco: 'Editar preço',
  margem_nacional: 'Margem nacional (%)',
  margem_importado: 'Margem importado (%)',
  ativa: 'Ativa',
  clientes: 'Clientes',
  produtos: 'Produtos com preço',
  alterado: 'Última alteração',
  calculo_como: 'Calcula como a tabela',
  preenchimento: 'Preenchimento de preços',
  'limpeza de preços': 'Limpeza de preços (qtd. apagada)',
  inclusão: 'Inclusão',
};

const botao = 'inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed';
const primario = `${botao} bg-blue-600 text-white hover:bg-blue-700`;
const secundario = `${botao} border border-gray-300 dark:border-zinc-600 hover:bg-gray-100 dark:hover:bg-zinc-700`;
const seletor = 'h-9 w-full rounded-md border border-gray-300 bg-white px-2 text-sm dark:border-zinc-600 dark:bg-zinc-800 dark:text-gray-100';

const pct = (n: number) => Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dataHora = (s?: string | null) => (s ? new Date(s).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');
const SimNao = ({ v, verde = true }: { v: 'S' | 'N'; verde?: boolean }) => (
  <span className={`rounded px-2 py-0.5 text-xs font-medium ${v === 'S' ? (verde ? 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300' : 'bg-blue-100 text-blue-700') : 'bg-gray-100 text-gray-600 dark:bg-zinc-700 dark:text-gray-300'}`}>
    {v === 'S' ? 'Sim' : 'Não'}
  </span>
);

const CONFIG: ConfigGrade<Tabela> = {
  valor: (t, c) => (c === 'alterado' ? `${dataHora(t.alterado_em)} ${t.alterado_por ?? ''}` : c === 'editar_preco' || c === 'ativa' ? ((t as any)[c] === 'S' ? 'sim' : 'não') : (t as any)[c]),
  numericas: ['tipo', 'margem_nacional', 'margem_importado', 'clientes', 'produtos'],
  ignorar: ['ações'],
};

type Form = {
  tipo: string; descricao: string; editar_preco: 'S' | 'N'; margem_nacional: string; margem_importado: string; ativa: 'S' | 'N';
  origem: string; ajuste: string; inativos: boolean; // "Iniciar preços a partir de" (só na inclusão de 8+)
};

interface Preenchimento {
  tabela: Tabela;
  origem: string;
  ajuste: string;
  inativos: boolean;
  rodando: boolean;
  total: number;
  feitos: number;
  inseridos: number;
  semCusto: number;
  fim: number | null; // produtos na tabela ao terminar
  erro: string | null;
}

const numBR = (s: string) => Number(String(s).trim().replace(/\./g, '').replace(',', '.'));

export default function TabelasPrecoPage() {
  const { user } = useContext(AuthContext) as any;
  const pode = usePode(PATH);
  const legado = (user?.permissoes ?? []).find((p: any) => p?.tb_telas?.PATH_TELA === PATH);
  const podeIncluir = pode('incluir', !!legado?.cadastrar);
  const podeEditar = pode('editar', !!legado?.editar);

  const [tabelas, setTabelas] = useState<Tabela[]>([]);
  const [cadastro, setCadastro] = useState(true);
  const [carregando, setCarregando] = useState(false);
  const [busca, setBusca] = useState('');
  const [filtros, setFiltros] = useState<Filtro[]>([]);
  const [ordem, setOrdem] = useState<Ordem>(null);
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(20);

  const [form, setForm] = useState<{ modo: 'novo' | 'editar'; dados: Form; original?: Tabela } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [historico, setHistorico] = useState<{ tabela: Tabela; itens: any[] | null } | null>(null);
  const [preench, setPreench] = useState<Preenchimento | null>(null);
  const [loteAberto, setLoteAberto] = useState(false);
  const [sugestaoAberta, setSugestaoAberta] = useState(false);
  const { pedirConfirmacao, ConfirmacaoSalvarModal } = useConfirmarSalvar();
  const cancelar = useRef(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const r = await fetch('/api/tabelas-preco?contagens=1');
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error || 'Erro ao carregar as tabelas.');
      setTabelas(j.tabelas || []);
      setCadastro(j.cadastro !== false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao carregar as tabelas.');
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => { carregar(); }, [carregar]);

  const visiveis = useMemo(() => {
    const b = busca.trim().toLowerCase();
    const base = b ? tabelas.filter((t) => `${t.tipo} ${t.descricao}`.toLowerCase().includes(b)) : tabelas;
    return filtrarOrdenar(base, filtros, ordem, CONFIG);
  }, [tabelas, busca, filtros, ordem]);
  const { meta, itens } = paginar(visiveis, pagina, porPagina);

  const proximoCodigo = () => {
    const usados = new Set(tabelas.map((t) => t.tipo));
    for (let i = 0; i <= TIPO_MAX; i++) if (!usados.has(i)) return String(i);
    return '';
  };

  const abrirNovo = () =>
    setForm({ modo: 'novo', dados: { tipo: proximoCodigo(), descricao: '', editar_preco: 'N', margem_nacional: '20', margem_importado: '40', ativa: 'N', origem: '', ajuste: '0', inativos: false } });
  const abrirEditar = (t: Tabela) =>
    setForm({
      modo: 'editar',
      original: t,
      dados: { tipo: String(t.tipo), descricao: t.descricao, editar_preco: t.editar_preco, margem_nacional: pct(t.margem_nacional), margem_importado: pct(t.margem_importado), ativa: t.ativa, origem: '', ajuste: '0', inativos: false },
    });

  const abrirHistorico = async (t: Tabela) => {
    setHistorico({ tabela: t, itens: null });
    try {
      const r = await fetch(`/api/tabelas-preco/${t.tipo}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error || 'Erro ao carregar o histórico.');
      setHistorico({ tabela: t, itens: j.historico || [] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao carregar o histórico.');
      setHistorico(null);
    }
  };

  const salvar = async (confirmarDesativar = false) => {
    if (!form) return;
    const d = form.dados;
    const num = (s: string) => Number(String(s).replace(/\./g, '').replace(',', '.'));
    if (!d.descricao.trim()) return toast.error('Informe a descrição.');
    if (form.modo === 'novo' && (d.tipo === '' || !Number.isInteger(Number(d.tipo)) || Number(d.tipo) < 0 || Number(d.tipo) > TIPO_MAX)) {
      return toast.error(`Código deve ser de 0 a ${TIPO_MAX}.`);
    }
    for (const [k, rot] of [['margem_nacional', 'nacional'], ['margem_importado', 'importado']] as const) {
      const n = num(d[k]);
      if (!Number.isFinite(n) || n < 0) return toast.error(`Margem ${rot} inválida.`);
    }
    const iniciar = form.modo === 'novo' && Number(d.tipo) >= TIPO_MIN_NOVA && d.origem !== '';
    if (iniciar && !(numBR(d.ajuste) > -100)) return toast.error('Ajuste (%) inválido.');
    const corpo = {
      tipo: Number(d.tipo),
      descricao: d.descricao.trim().toUpperCase(),
      editar_preco: d.editar_preco,
      margem_nacional: num(d.margem_nacional),
      margem_importado: num(d.margem_importado),
      ativa: d.ativa,
      confirmarDesativar,
    };
    setSalvando(true);
    try {
      const r = await fetch(form.modo === 'novo' ? '/api/tabelas-preco' : `/api/tabelas-preco/${d.tipo}`, {
        method: form.modo === 'novo' ? 'POST' : 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(corpo),
      });
      const j = await r.json();
      if (r.status === 409 && j?.precisaConfirmar) {
        setSalvando(false);
        pedirConfirmacao(() => { salvar(true); }, {
          title: 'Desativar tabela',
          message: `${j.error}\n\nDesativada, a tabela não poderá ser escolhida para novos clientes. Os clientes que já estão nela continuam. Desativar mesmo assim?`,
          type: 'warning',
          confirmText: 'Sim, desativar',
          cancelText: 'Cancelar',
        });
        return;
      }
      if (!r.ok) throw new Error(j?.error || 'Erro ao salvar.');
      toast.success(form.modo === 'novo' ? `Tabela ${d.tipo} incluída${d.ativa === 'N' ? ' (inativa)' : ''}.` : j.alterados ? 'Tabela alterada.' : 'Nada foi alterado.');
      setForm(null);
      carregar();
      if (iniciar) {
        const tabela: Tabela = { ...j.tabela, clientes: 0, produtos: 0 };
        iniciarPreenchimento(tabela, d.origem, d.ajuste, d.inativos);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao salvar.');
    } finally {
      setSalvando(false);
    }
  };

  const abrirPreencher = (t: Tabela) =>
    setPreench({ tabela: t, origem: '', ajuste: '0', inativos: false, rodando: false, total: 0, feitos: 0, inseridos: 0, semCusto: 0, fim: null, erro: null });

  /** Chama a rota lote a lote até terminar (ou até o usuário interromper). */
  const iniciarPreenchimento = async (tabela: Tabela, origem: string, ajuste: string, inativos: boolean) => {
    const ajustePct = numBR(ajuste || '0');
    if (origem === '') return toast.error('Escolha a tabela de origem.');
    if (!Number.isFinite(ajustePct) || ajustePct <= -100) return toast.error('Ajuste (%) inválido.');
    cancelar.current = false;
    let st: Preenchimento = { tabela, origem, ajuste, inativos, rodando: true, total: 0, feitos: 0, inseridos: 0, semCusto: 0, fim: null, erro: null };
    setPreench(st);
    let depois: string | null = null;
    try {
      for (;;) {
        const r: Response = await fetch('/api/tabelas-preco/preencher', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ destino: tabela.tipo, origem: Number(origem), ajustePct, incluirInativos: inativos, depois }),
        });
        const j: any = await r.json();
        if (!r.ok) throw new Error(j?.error || 'Erro ao preencher.');
        st = {
          ...st,
          total: j.total ?? st.total,
          feitos: st.feitos + j.processados,
          inseridos: st.inseridos + j.inseridos,
          semCusto: st.semCusto + j.semCusto,
          fim: j.proximo ? null : j.totalDestino ?? null,
        };
        setPreench(st);
        if (!j.proximo) break;
        depois = j.proximo;
        if (cancelar.current) throw new Error('Interrompido. Os produtos já copiados ficaram na tabela; use "Limpar preços" para recomeçar.');
      }
      toast.success(`Tabela ${tabela.tipo} preenchida: ${st.inseridos.toLocaleString('pt-BR')} produtos.`);
    } catch (e) {
      st = { ...st, erro: e instanceof Error ? e.message : 'Erro ao preencher.' };
      setPreench(st);
    } finally {
      setPreench((p) => (p ? { ...p, rodando: false } : p));
      carregar();
    }
  };

  const limparPrecos = (t: Tabela) => {
    pedirConfirmacao(() => { executarLimpeza(t); }, {
      title: `Apagar os preços da tabela ${t.tipo}`,
      message: `Apagar os ${t.produtos.toLocaleString('pt-BR')} preços da tabela ${t.tipo} - ${t.descricao}?\n\n` +
        'As outras tabelas não são alteradas. Esta ação não pode ser desfeita.',
      type: 'danger',
      confirmText: 'Sim, apagar',
      cancelText: 'Cancelar',
    });
  };

  const executarLimpeza = async (t: Tabela) => {
    try {
      const r = await fetch('/api/tabelas-preco/preencher', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ acao: 'limpar', destino: t.tipo }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.error || 'Erro ao limpar.');
      toast.success(`${Number(j.apagados).toLocaleString('pt-BR')} preços apagados da tabela ${t.tipo}.`);
      carregar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao limpar.');
    }
  };

  const origens = (destino: number) => tabelas.filter((o) => o.tipo !== destino && o.produtos > 0);
  const rotuloTabela = (tipo: number | null | undefined) => {
    const o = tabelas.find((x) => x.tipo === tipo);
    return o ? `${o.tipo} - ${o.descricao}` : String(tipo ?? '');
  };

  const linhas = itens.map((t) => ({
    tipo: <span className="font-mono">{t.tipo}</span>,
    ações: (
      <div className="flex justify-center gap-1">
        {podeEditar && cadastro && (
          <button className={`${secundario} px-2 py-1`} title="Alterar" onClick={() => abrirEditar(t)}><Pencil className="h-4 w-4" /></button>
        )}
        {cadastro && (
          <button className={`${secundario} px-2 py-1`} title="Histórico de alterações" onClick={() => abrirHistorico(t)}><History className="h-4 w-4" /></button>
        )}
        {podeEditar && cadastro && t.tipo >= TIPO_MIN_NOVA && t.clientes === 0 && t.produtos === 0 && (
          <button className={`${secundario} px-2 py-1 text-blue-700`} title="Preencher preços a partir de outra tabela" onClick={() => abrirPreencher(t)}>
            <CopyPlus className="h-4 w-4" />
          </button>
        )}
        {podeEditar && cadastro && t.tipo >= TIPO_MIN_NOVA && t.clientes === 0 && t.produtos > 0 && (
          <button className={`${secundario} px-2 py-1 text-red-600`} title="Limpar preços desta tabela" onClick={() => limparPrecos(t)}>
            <Eraser className="h-4 w-4" />
          </button>
        )}
      </div>
    ),
    descricao: (
      <span className="font-medium">
        {t.descricao}
        {t.tipo >= TIPO_MIN_NOVA && t.calculo_como != null && (
          <span className="ml-2 text-xs font-normal text-gray-500" title="Impostos calculados com a regra desta tabela">
            calcula como {rotuloTabela(t.calculo_como)}
          </span>
        )}
      </span>
    ),
    editar_preco: <SimNao v={t.editar_preco} verde={false} />,
    margem_nacional: <div className="text-right tabular-nums">{pct(t.margem_nacional)}</div>,
    margem_importado: <div className="text-right tabular-nums">{pct(t.margem_importado)}</div>,
    ativa: <SimNao v={t.ativa} />,
    clientes: <div className="text-right tabular-nums">{t.clientes.toLocaleString('pt-BR')}</div>,
    produtos: <div className={`text-right tabular-nums ${t.produtos === 0 ? 'text-red-500' : ''}`}>{t.produtos.toLocaleString('pt-BR')}</div>,
    alterado: (
      <div className="text-left text-xs text-gray-600 dark:text-gray-300">
        {t.alterado_em ? `${dataHora(t.alterado_em)} · ${t.alterado_por ?? ''}` : t.criado_por ? `criada ${dataHora(t.criado_em)} · ${t.criado_por}` : ''}
      </div>
    ),
    __tipo: t.tipo,
  }));

  const set = (k: keyof Form, v: string | boolean) => setForm((f) => (f ? { ...f, dados: { ...f.dados, [k]: v } } : f));
  const semCodigoLivre = tabelas.length > TIPO_MAX;

  return (
    <div className="flex h-full flex-col px-4 py-3">
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-gray-800 dark:text-gray-100">Tabelas de Preço</h1>
          <p className="max-w-3xl text-xs text-gray-500 dark:text-gray-400">
            Cada cliente é ligado a uma tabela. <b>Editar preço</b> diz se o vendedor sem permissão pode reduzir o preço na venda;
            a <b>margem mínima</b> (sobre o custo) é o limite dessa redução na venda. <b>Preços em lote</b> copia ou reajusta preços por grupo, marca ou referências; <b>Sugestão de clientes</b> lista quem compra acima de um valor por mês para mudar de tabela.
          </p>
        </div>
        <div className="flex gap-2">
        {podeEditar && cadastro && (
          <button className={secundario} onClick={() => setSugestaoAberta(true)} title="Clientes que compram acima de um valor por mês, para mudar de tabela">
            <Users className="h-4 w-4" /> Sugestão de clientes
          </button>
        )}
        {podeEditar && cadastro && (
          <button className={secundario} onClick={() => setLoteAberto(true)} title="Copiar/reajustar preços por grupo, marca ou referências">
            <Layers className="h-4 w-4" /> Preços em lote
          </button>
        )}
        {podeIncluir && cadastro && (
          <button className={primario} onClick={abrirNovo} disabled={semCodigoLivre} title={semCodigoLivre ? `Códigos 0 a ${TIPO_MAX} já usados` : undefined}>
            <Plus className="h-4 w-4" /> Nova tabela
          </button>
        )}
        </div>
      </div>

      {ConfirmacaoSalvarModal}
      <SugestaoClientes aberto={sugestaoAberta} onFechar={() => setSugestaoAberta(false)} tabelas={tabelas} onAplicado={carregar} />
      <PrecosEmLote aberto={loteAberto} onFechar={() => setLoteAberto(false)} tabelas={tabelas} onAplicado={carregar} />

      {!cadastro && (
        <div className="mb-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          O cadastro de tabelas ainda não foi criado nesta filial (migration 111). A lista abaixo mostra as tabelas padrão, só para consulta.
        </div>
      )}

      <div className="flex min-h-20 flex-1 flex-col">
        <DataTable
          screenKey="cadastro-tabelas-preco"
          userName={user?.usuario}
          carregando={carregando}
          headers={HEADERS}
          columnLabels={ROTULOS}
          rows={linhas}
          meta={meta}
          getRowKey={(r: any) => String(r.__tipo)}
          semColunaDeAcaoPadrao
          mostrarFiltrosSempre
          nonsortableColumns={['ações']}
          colunasSemFiltro={['ações']}
          ordenacaoServidor
          onSort={(col, dir) => setOrdem({ col, dir })}
          onFiltroChange={(f) => { setFiltros(f); setPagina(1); }}
          onLimparFiltros={() => { setFiltros([]); setBusca(''); setPagina(1); }}
          onPageChange={(p) => setPagina(p)}
          onPerPageChange={(pp) => { setPorPagina(pp); setPagina(1); }}
          searchValue={busca}
          onSearch={(e) => { setBusca(e.target.value); setPagina(1); }}
          searchInputPlaceholder="Código ou descrição"
          searchCompacto
          noDataMessage={carregando ? 'Carregando…' : 'Nenhuma tabela.'}
        />
      </div>

      {/* Incluir / alterar */}
      <Dialog open={!!form} onOpenChange={(o) => { if (!o && !salvando) setForm(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{form?.modo === 'novo' ? 'Nova tabela de preço' : `Alterar tabela ${form?.dados.tipo}`}</DialogTitle>
            <DialogDescription>
              {form?.modo === 'novo'
                ? 'Os preços podem ser iniciados a partir de outra tabela (código 8 ou 9) ou preenchidos depois pela Análise de Margem.'
                : 'O código não muda: é ele que liga a tabela aos clientes e aos preços dos produtos.'}
            </DialogDescription>
          </DialogHeader>
          {form && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Código</Label>
                <Input value={form.dados.tipo} disabled={form.modo === 'editar'} inputMode="numeric" maxLength={1}
                  onChange={(e) => set('tipo', e.target.value.replace(/\D/g, ''))} />
              </div>
              <div>
                <Label>Ativa</Label>
                <select className={seletor} value={form.dados.ativa} onChange={(e) => set('ativa', e.target.value)}>
                  <option value="S">Sim</option>
                  <option value="N">Não</option>
                </select>
              </div>
              <div className="col-span-2">
                <Label>Descrição</Label>
                <Input value={form.dados.descricao} maxLength={40} onChange={(e) => set('descricao', e.target.value.toUpperCase())} />
              </div>
              <div className="col-span-2">
                <Label>Editar preço</Label>
                <select className={seletor} value={form.dados.editar_preco} onChange={(e) => set('editar_preco', e.target.value)}>
                  <option value="S">Sim — pode reduzir até a margem mínima</option>
                  <option value="N">Não — só pode aumentar o preço</option>
                </select>
                <p className="mt-1 text-xs text-gray-500">
                  Vale para o vendedor sem permissão de preço. Com &quot;Sim&quot;, a venda com preço reduzido vai para liberação.
                </p>
              </div>
              <div>
                <Label>Margem mínima nacional (%)</Label>
                <Input value={form.dados.margem_nacional} inputMode="decimal" onChange={(e) => set('margem_nacional', e.target.value)} />
              </div>
              <div>
                <Label>Margem mínima importado (%)</Label>
                <Input value={form.dados.margem_importado} inputMode="decimal" onChange={(e) => set('margem_importado', e.target.value)} />
              </div>
              {form.modo === 'novo' && Number(form.dados.tipo) >= TIPO_MIN_NOVA && (
                <CamposOrigem
                  origens={origens(Number(form.dados.tipo))}
                  origem={form.dados.origem}
                  ajuste={form.dados.ajuste}
                  inativos={form.dados.inativos}
                  comNaoIniciar
                  onChange={(k, v) => set(k, v)}
                />
              )}
              {form.modo === 'novo' && form.dados.ativa === 'S' && (
                <div className="col-span-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  Recomendado criar <b>inativa</b>: a tabela começa sem preços, e um cliente ligado a ela não encontraria produtos na venda.
                </div>
              )}
              {form.modo === 'editar' && form.original && form.dados.ativa === 'N' && form.original.ativa === 'S' && form.original.clientes > 0 && (
                <div className="col-span-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  {form.original.clientes.toLocaleString('pt-BR')} cliente(s) estão nesta tabela. Desativada, ela não poderá ser escolhida para novos clientes.
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <button className={secundario} onClick={() => setForm(null)} disabled={salvando}>Cancelar</button>
            <button className={primario} onClick={() => salvar()} disabled={salvando}>
              {salvando && <Loader2 className="h-4 w-4 animate-spin" />} Salvar
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Preencher preços */}
      <Dialog open={!!preench} onOpenChange={(o) => { if (!o && !preench?.rodando) setPreench(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Preencher preços — tabela {preench?.tabela.tipo} {preench?.tabela.descricao}</DialogTitle>
            <DialogDescription>
              Copia, de cada produto com preço na origem, os impostos, a comissão, as despesas, a margem e o preço.
              Os preços das outras tabelas não mudam.
            </DialogDescription>
          </DialogHeader>
          {preench && (
            <div className="grid grid-cols-2 gap-3">
              {!preench.rodando && preench.feitos === 0 && !preench.erro ? (
                <CamposOrigem
                  origens={origens(preench.tabela.tipo)}
                  origem={preench.origem}
                  ajuste={preench.ajuste}
                  inativos={preench.inativos}
                  onChange={(k, v) => setPreench((p) => (p ? { ...p, [k]: v } : p))}
                />
              ) : (
                <div className="col-span-2 space-y-2 text-sm">
                  <div>
                    A partir de <b>{rotuloTabela(Number(preench.origem))}</b>
                    {numBR(preench.ajuste) ? <> com ajuste de <b>{preench.ajuste}%</b></> : null}
                    {preench.inativos ? ' (com produtos inativos)' : ''}
                  </div>
                  <div className="h-3 w-full overflow-hidden rounded bg-gray-200 dark:bg-zinc-700">
                    <div className="h-full bg-blue-600 transition-all" style={{ width: `${preench.total ? Math.min(100, (preench.feitos / preench.total) * 100) : 0}%` }} />
                  </div>
                  <div className="tabular-nums text-gray-600 dark:text-gray-300">
                    {preench.feitos.toLocaleString('pt-BR')} de {preench.total ? preench.total.toLocaleString('pt-BR') : '…'} produtos
                    {' · '}{preench.inseridos.toLocaleString('pt-BR')} incluídos
                  </div>
                  {preench.semCusto > 0 && (
                    <div className="text-xs text-amber-700">
                      {preench.semCusto.toLocaleString('pt-BR')} produto(s) sem custo: preço ajustado, margem copiada da origem.
                    </div>
                  )}
                  {preench.fim != null && (
                    <div className="rounded border border-green-300 bg-green-50 px-3 py-2 text-green-800">
                      Concluído: a tabela tem {preench.fim.toLocaleString('pt-BR')} produtos com preço. Confira na Consulta de Preços antes de ativá-la.
                    </div>
                  )}
                  {preench.erro && <div className="rounded border border-red-300 bg-red-50 px-3 py-2 text-red-700">{preench.erro}</div>}
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            {preench?.rodando ? (
              <button className={secundario} onClick={() => { cancelar.current = true; }}>Interromper</button>
            ) : (
              <button className={secundario} onClick={() => setPreench(null)}>Fechar</button>
            )}
            {preench && !preench.rodando && preench.feitos === 0 && !preench.erro && (
              <button className={primario} onClick={() => iniciarPreenchimento(preench.tabela, preench.origem, preench.ajuste, preench.inativos)}>
                <CopyPlus className="h-4 w-4" /> Preencher
              </button>
            )}
            {preench?.rodando && <Loader2 className="h-5 w-5 animate-spin self-center" />}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Histórico */}
      <Dialog open={!!historico} onOpenChange={(o) => { if (!o) setHistorico(null); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Histórico — tabela {historico?.tabela.tipo} {historico?.tabela.descricao}</DialogTitle>
            <DialogDescription>Alterações feitas no cadastro (últimas 200).</DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-auto">
            {!historico?.itens ? (
              <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin" /></div>
            ) : historico.itens.length === 0 ? (
              <div className="py-6 text-center text-sm text-gray-500">Nenhuma alteração registrada.</div>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-gray-500">
                    <th className="px-2 py-1">Data</th><th className="px-2 py-1">Usuário</th><th className="px-2 py-1">Campo</th>
                    <th className="px-2 py-1">De</th><th className="px-2 py-1">Para</th>
                  </tr>
                </thead>
                <tbody>
                  {historico.itens.map((h) => (
                    <tr key={h.id} className="border-b border-gray-100 dark:border-zinc-700">
                      <td className="whitespace-nowrap px-2 py-1">{dataHora(h.data)}</td>
                      <td className="px-2 py-1">{h.usuario || '-'}</td>
                      <td className="px-2 py-1">{ROTULOS[h.campo] ?? h.campo}</td>
                      <td className="px-2 py-1 text-gray-500">{h.valor_anterior ?? ''}</td>
                      <td className="px-2 py-1">{h.valor_novo ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Origem + ajuste + inativos, usado na inclusão e no diálogo de preencher. */
function CamposOrigem(props: {
  origens: Tabela[];
  origem: string;
  ajuste: string;
  inativos: boolean;
  comNaoIniciar?: boolean;
  onChange: (k: 'origem' | 'ajuste' | 'inativos', v: string | boolean) => void;
}) {
  const { origens, origem, ajuste, inativos, comNaoIniciar, onChange } = props;
  return (
    <>
      <div className="col-span-2">
        <Label>Iniciar preços a partir de</Label>
        <select className={seletor} value={origem} onChange={(e) => onChange('origem', e.target.value)}>
          <option value="">{comNaoIniciar ? 'Não iniciar (tabela vazia)' : 'Escolha a tabela'}</option>
          {origens.map((o) => (
            <option key={o.tipo} value={String(o.tipo)}>
              {o.tipo} - {o.descricao} ({o.produtos.toLocaleString('pt-BR')} produtos)
            </option>
          ))}
        </select>
        <p className="mt-1 text-xs text-gray-500">
          A tabela nova calcula os impostos com a mesma regra da origem (ex.: copiada da ZFM, calcula como ZFM).
        </p>
      </div>
      {origem !== '' && (
        <>
          <div>
            <Label>Ajuste sobre o preço (%)</Label>
            <Input value={ajuste} inputMode="decimal" onChange={(e) => onChange('ajuste', e.target.value)} />
            <p className="mt-1 text-xs text-gray-500">0 = mesmo preço. Ex.: -5 = 5% mais barato (a margem é recalculada).</p>
          </div>
          <label className="mt-6 flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={inativos} onChange={(e) => onChange('inativos', e.target.checked)} />
            Incluir produtos inativos
          </label>
        </>
      )}
    </>
  );
}
