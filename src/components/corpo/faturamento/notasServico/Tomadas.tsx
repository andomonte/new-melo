/**
 * Financeiro → Notas de Serviço → Tomadas (/admin/financeiro/notasServicoTomadas).
 * NFS-e emitidas CONTRA a empresa (serviços contratados), baixadas do portal nacional (ADN) pelo
 * botão "Buscar no portal" — não há lançamento manual. Para cada nota gera-se, manualmente, o
 * título a pagar (valor líquido; fornecedor sugerido pelo CNPJ do prestador).
 * Regras: src/lib/nfse/tomadas.ts.
 */
import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { CloudDownload, ExternalLink, Eye, FileText, Loader2, Plus, Receipt, Search, Trash2, UserPlus } from 'lucide-react';
import { AuthContext } from '@/contexts/authContexts';
import { usePode } from '@/hooks/usePode';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Autocomplete } from '@/components/common/Autocomplete';
import { mascaraInputBRL, desmascarar } from '@/utils/monetario';
import DataTable from '@/components/common/DataTablePadrao';
import { filtrarOrdenar, paginar, type ConfigGrade, type Filtro, type Ordem } from './filtroGrade';
import ModalCadastrarFornecedor from '@/components/corpo/admin/cadastro/fornecedores/modalCadastrar';

const API = '/api/nfse';
const moeda = (v: any) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v || 0));
const dataBR = (s?: string | null) => {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '-';
};
const hojeISO = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Manaus' });
const somarDias = (iso: string, dias: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + dias)).toISOString().slice(0, 10);
};
const doc = (s?: string | null) => {
  const d = String(s || '').replace(/\D/g, '');
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return s || '-';
};
const paraMascara = (v: number) => mascaraInputBRL(String(Math.round(v * 100)));
const consultaPublica = (chave: string) => `https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=${chave}`;

const th = 'px-2 py-2 text-left text-xs font-medium text-gray-500 dark:text-gray-400 whitespace-nowrap';
const td = 'px-2 py-1.5 text-sm whitespace-nowrap';
const num = 'text-right tabular-nums';
const botao = 'inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed';
const primario = `${botao} bg-blue-600 text-white hover:bg-blue-700`;
const secundario = `${botao} border border-gray-300 dark:border-zinc-600 hover:bg-gray-100 dark:hover:bg-zinc-700`;
/** Linha do rótulo dos campos do "Gerar título": mesma altura nos três, com ou sem link ao lado. */
const rotuloCampo = 'mb-1 flex h-5 items-center justify-between gap-2';

interface Tomada {
  id: string; numero: string; chave_acesso: string; dt_emissao: string; competencia: string;
  cnpj_prestador: string; nome_prestador: string; cod_servico: string; descricao: string;
  valor_servico: number; valor_liquido: number; cancelada: boolean;
  cod_credor_sugerido: string | null; nome_credor_sugerido: string | null;
  qtd_titulos: number; valor_titulos: number; valor_pago: number; titulos: string | null;
}

function Situacao({ t }: { t: Tomada }) {
  if (t.cancelada) return <span className="rounded bg-red-100 px-2 py-0.5 text-xs text-red-700 dark:bg-red-900/40 dark:text-red-300">Cancelada</span>;
  if (t.qtd_titulos > 0) return <span className="rounded bg-green-100 px-2 py-0.5 text-xs text-green-800 dark:bg-green-900/40 dark:text-green-300">Título gerado</span>;
  return <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">Pendente</span>;
}

// ---------------------------------------------------------------- grade (DataTablePadrao)
// A API devolve todas as notas do filtro (até 1.000), então filtro por coluna, ordenação
// e paginação são feitos aqui, em memória, com os mesmos operadores das outras telas.

type SituacaoFiltro = 'pendentes' | 'com_titulo' | 'canceladas' | 'todas';

const HEADERS = ['ações', 'numero', 'dt_emissao', 'competencia', 'nome_prestador', 'cnpj_prestador',
  'descricao', 'cod_servico', 'valor_servico', 'valor_liquido', 'titulos', 'situacao'];
const ROTULOS: Record<string, string> = {
  ações: 'Ações', numero: 'Nº', dt_emissao: 'Emissão', competencia: 'Compet.', nome_prestador: 'Prestador',
  cnpj_prestador: 'CNPJ/CPF', descricao: 'Serviço', cod_servico: 'Cód. serviço', valor_servico: 'Valor serviço',
  valor_liquido: 'Líquido', titulos: 'Títulos', situacao: 'Situação',
};
const SITUACOES = [
  { value: 'pendentes', label: 'Pendentes (sem título)' },
  { value: 'com_titulo', label: 'Com título gerado' },
  { value: 'canceladas', label: 'Canceladas' },
];

const textoSituacao = (t: Tomada) => (t.cancelada ? 'Cancelada' : t.qtd_titulos > 0 ? 'Título gerado' : 'Pendente');

const CONFIG: ConfigGrade<Tomada> = {
  valor: (t, campo) => {
    switch (campo) {
      case 'dt_emissao': return String(t.dt_emissao || '').slice(0, 10);
      case 'situacao': return textoSituacao(t);
      case 'valor_servico': return Number(t.valor_servico || 0);
      case 'valor_liquido': return Number(t.valor_liquido || 0);
      default: return (t as any)[campo] ?? '';
    }
  },
  numericas: ['valor_servico', 'valor_liquido'],
  datas: ['dt_emissao'],
  documentos: ['cnpj_prestador'],
  ignorar: ['situacao', 'ações'],
};

export default function NotasServicoTomadas() {
  // Modelo novo de acessos: some a ação que o usuário não tem (os demais: como hoje).
  const pode = usePode('/admin/financeiro/notasServicoTomadas');
  const { user } = useContext(AuthContext) as any;
  const usuario = user?.usuario || user?.nome || '';
  const [de, setDe] = useState('');
  const [ate, setAte] = useState('');
  const [situacao, setSituacao] = useState<SituacaoFiltro>('pendentes');
  const [busca, setBusca] = useState('');
  const [notas, setNotas] = useState<Tomada[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [buscandoPortal, setBuscandoPortal] = useState(false);
  const [aberta, setAberta] = useState<{ id: string; gerar: boolean } | null>(null);
  const [filtros, setFiltros] = useState<Filtro[]>([]);
  const [ordem, setOrdem] = useState<Ordem>(null);
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(50);

  /** Busca no servidor (período, situação e texto). `q` sobrepõe a busca digitada (ex.: ao limpar). */
  const carregar = useCallback(async (q?: string) => {
    setCarregando(true);
    try {
      const p = new URLSearchParams({ situacao });
      if (de) p.set('de', de);
      if (ate) p.set('ate', ate);
      const termo = (q ?? busca).trim();
      if (termo) p.set('q', termo);
      const r = await fetch(`${API}/tomadas?${p}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j?.erro || 'Erro ao carregar');
      setNotas(j.notas || []);
      setPagina(1);
      if (j.aviso) toast.warning(j.aviso);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setCarregando(false);
    }
  }, [de, ate, situacao, busca]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { carregar(); }, [situacao]);

  const filtradas = useMemo(() => filtrarOrdenar(notas, filtros, ordem, CONFIG), [notas, filtros, ordem]);

  const totais = useMemo(() => filtradas.reduce((t, r) => {
    t.qtd += 1; t.servico += Number(r.valor_servico || 0); t.liquido += Number(r.valor_liquido || 0); t.titulos += Number(r.valor_titulos || 0);
    return t;
  }, { qtd: 0, servico: 0, liquido: 0, titulos: 0 }), [filtradas]);

  const { meta, itens } = paginar(filtradas, pagina, porPagina);

  const linhas = itens.map((t) => ({
    id: t.id,
    ações: (
      <div className="flex justify-center gap-1">
        <button className={`${secundario} px-2 py-1`} title="Ver nota" onClick={() => setAberta({ id: t.id, gerar: false })}><Eye className="h-4 w-4" /></button>
        {!t.cancelada && t.qtd_titulos === 0 && pode('gerar-titulo-a-pagar') && (
          <button className={`${primario} px-2 py-1 text-xs`} title="Gerar título a pagar" onClick={() => setAberta({ id: t.id, gerar: true })}>
            <FileText className="h-4 w-4" /> Gerar título
          </button>
        )}
      </div>
    ),
    numero: <span className="font-mono">{t.numero}</span>,
    dt_emissao: dataBR(t.dt_emissao),
    competencia: t.competencia || '-',
    nome_prestador: <div className="max-w-[260px] truncate text-left" title={t.nome_prestador}>{t.nome_prestador || '-'}</div>,
    cnpj_prestador: <span className="whitespace-nowrap">{doc(t.cnpj_prestador)}</span>,
    descricao: <div className="max-w-[320px] truncate text-left" title={t.descricao}>{t.descricao || '-'}</div>,
    cod_servico: t.cod_servico || '-',
    valor_servico: <div className="whitespace-nowrap text-right tabular-nums">{moeda(t.valor_servico)}</div>,
    valor_liquido: <div className="whitespace-nowrap text-right font-medium tabular-nums">{moeda(t.valor_liquido)}</div>,
    titulos: t.titulos || '-',
    situacao: <Situacao t={t} />,
  }));

  const buscarPortal = async () => {
    setBuscandoPortal(true);
    try {
      const r = await fetch(`${API}/adn/sincronizar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.erro || 'Erro na busca do portal');
      toast.success(j.novos ? `${j.novos} documento(s) novo(s) do portal.` : 'Nenhum documento novo no portal.');
      if (j.situacao === 'HA_MAIS') toast.info('Ainda há documentos no portal — clique em "Buscar no portal" de novo.');
      await carregar();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBuscandoPortal(false);
    }
  };

  return (
    <div className="flex h-full flex-grow flex-col border border-gray-300 bg-white dark:bg-slate-900">
      <main className="flex flex-1 flex-col overflow-hidden p-4">
        <header className="mb-2 flex flex-wrap items-center justify-between gap-2 px-2">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold text-[#347AB6] dark:text-gray-200">
              <Receipt className="h-5 w-5" /> Notas de Serviço — Tomadas
            </h1>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Notas de serviço emitidas para a empresa, baixadas do portal nacional da NFS-e. Gere o título a pagar de cada nota.
            </p>
          </div>
          <button className={secundario} onClick={buscarPortal} disabled={buscandoPortal}>
            {buscandoPortal ? <Loader2 className="h-4 w-4 animate-spin" /> : <CloudDownload className="h-4 w-4" />} Buscar no portal
          </button>
        </header>

        <div className="mb-2 flex flex-wrap gap-6 px-2 text-sm">
          <span><b>{totais.qtd}</b> nota(s){filtradas.length !== notas.length ? ` de ${notas.length}` : ''}</span>
          <span>Serviços: <b>{moeda(totais.servico)}</b></span>
          <span>Líquido: <b className="text-green-700 dark:text-green-400">{moeda(totais.liquido)}</b></span>
          <span>Em títulos: <b>{moeda(totais.titulos)}</b></span>
        </div>

        <div className="flex min-h-20 flex-1 flex-col">
          <DataTable
            screenKey="financeiro-nfse-tomadas"
            userName={user?.usuario}
            carregando={carregando}
            headers={HEADERS}
            columnLabels={ROTULOS}
            rows={linhas}
            meta={meta}
            getRowKey={(r: any) => String(r.id)}
            semColunaDeAcaoPadrao
            mostrarFiltrosSempre
            nonsortableColumns={['ações']}
            ordenacaoServidor
            onSort={(col, dir) => setOrdem({ col, dir })}
            onFiltroChange={(f) => { setFiltros(f); setPagina(1); }}
            onLimparFiltros={() => { setFiltros([]); setBusca(''); setPagina(1); carregar(''); }}
            statusFilterColumn="situacao"
            statusFilterOptions={SITUACOES}
            statusFilterValue={situacao}
            onStatusFilterChange={(v) => setSituacao((v || 'todas') as SituacaoFiltro)}
            onPageChange={(p) => setPagina(p)}
            onPerPageChange={(pp) => { setPorPagina(pp); setPagina(1); }}
            searchValue={busca}
            onSearch={(e) => setBusca(e.target.value)}
            onSearchKeyDown={(e) => { if (e.key === 'Enter') carregar(); }}
            searchInputPlaceholder="Nº, prestador, CNPJ, discriminação ou chave (Enter)"
            searchCompacto
            headerLeftSlot={
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-gray-600 dark:text-gray-300">Emissão de</span>
                <Input type="date" className="h-8 w-36 text-xs" value={de} onChange={(e) => setDe(e.target.value)} />
                <span className="text-gray-600 dark:text-gray-300">até</span>
                <Input type="date" className="h-8 w-36 text-xs" value={ate} onChange={(e) => setAte(e.target.value)} />
                <button className={`${primario} h-8 text-xs`} onClick={() => carregar()} disabled={carregando}>
                  {carregando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Pesquisar
                </button>
              </div>
            }
            noDataMessage={carregando ? 'Carregando…' : 'Nenhuma nota tomada. Use "Buscar no portal" para baixar as notas emitidas para a empresa.'}
          />
        </div>
      </main>

      {aberta && (
        <ModalTomada id={aberta.id} iniciarGerando={aberta.gerar} usuario={usuario}
          onFechar={() => setAberta(null)} onGerado={() => { setAberta(null); carregar(); }} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- detalhe + gerar título

function ModalTomada({ id, iniciarGerando, usuario, onFechar, onGerado }: {
  id: string; iniciarGerando: boolean; usuario: string; onFechar: () => void; onGerado: () => void;
}) {
  // Modelo novo de acessos: some a ação que o usuário não tem (os demais: como hoje).
  const pode = usePode('/admin/financeiro/notasServicoTomadas');
  const [d, setD] = useState<any>(null);
  const [gerando, setGerando] = useState(iniciarGerando);
  const [gravando, setGravando] = useState(false);
  const [credor, setCredor] = useState('');
  const [cof, setCof] = useState('');
  const [conta, setConta] = useState('');
  const [obs, setObs] = useState('');
  const [parcelas, setParcelas] = useState<{ dt_venc: string; valor: string }[]>([]);
  // Cadastro do fornecedor na hora (CNPJ do prestador não está no cadastro).
  const podeCadastrarFornecedor = usePode('/admin/cadastros/fornecedores')('incluir');
  const [cadFornAberto, setCadFornAberto] = useState(false);
  const [credorLabel, setCredorLabel] = useState<string | undefined>(undefined);
  const [versaoFornecedor, setVersaoFornecedor] = useState(0); // remonta o campo Fornecedor após cadastrar

  const buscarDetalhe = () => fetch(`${API}/tomadas/${id}`)
    .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j?.erro || 'Erro'); return j; });

  useEffect(() => {
    buscarDetalhe()
      .then((j) => {
        setD(j);
        setCredor(j.nota.cod_credor_sugerido || '');
        setCredorLabel(j.nota.cod_credor_sugerido ? `${j.nota.cod_credor_sugerido} - ${j.nota.nome_credor_sugerido}` : undefined);
        setParcelas([{ dt_venc: somarDias(hojeISO(), 30), valor: paraMascara(Number(j.nota.valor_liquido)) }]);
      })
      .catch((e) => { toast.error(e.message); onFechar(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  /** Depois de cadastrar: relê a nota, que agora acha o fornecedor pelo CNPJ, e já o seleciona. */
  const aposCadastrarFornecedor = async () => {
    setCadFornAberto(false);
    try {
      const j = await buscarDetalhe();
      setD(j);
      if (j.nota.cod_credor_sugerido) {
        setCredor(j.nota.cod_credor_sugerido);
        setCredorLabel(`${j.nota.cod_credor_sugerido} - ${j.nota.nome_credor_sugerido}`);
        setVersaoFornecedor((x) => x + 1);
        setGerando(true);
        toast.success(`Fornecedor ${j.nota.cod_credor_sugerido} - ${j.nota.nome_credor_sugerido} selecionado.`);
      } else {
        toast.warning('O fornecedor foi salvo com outro CNPJ/CPF — selecione-o no campo Fornecedor.');
      }
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  /** Dados da nota (prestador do XML) para abrir o cadastro de fornecedor já preenchido. */
  const dadosFornecedor = () => {
    const p = d?.prestador || {};
    const e = p.endereco || {};
    const documento = String(p.doc || d?.nota?.cnpj_prestador || '').replace(/\D/g, '');
    const nome = String(p.nome || d?.nota?.nome_prestador || '').trim();
    const so = (s: any, max: number) => (s ? String(s).trim().slice(0, max) : undefined);
    return {
      tipo: documento.length === 11 ? 'F' : 'J',
      cpf_cgc: documento,
      nome: so(nome, 40),
      nome_fant: so(nome, 40),
      endereco: so(e.logradouro, 100),
      numero: so(e.numero, 60),
      complemento: so(e.complemento, 100),
      bairro: so(e.bairro, 70),
      cidade: so(e.cidade, 70),
      uf: so(e.uf, 2),
      cep: so(String(e.cep || '').replace(/\D/g, ''), 9),
      codmunicipio: so(e.codMunicipio, 7),
      codpais: 1058,
      imun: so(p.im, 20),
      // dbcredor não tem e-mail: telefone e e-mail do XML vão em "contatos" (50).
      contatos: so([p.fone, p.email ? String(p.email).toLowerCase() : ''].filter(Boolean).join(' / '), 50),
    } as any;
  };

  const n = d?.nota;
  const v = d?.valores;
  const liquido = Number(n?.valor_liquido || 0);
  const soma = useMemo(() => Math.round(parcelas.reduce((s, p) => s + desmascarar(p.valor), 0) * 100) / 100, [parcelas]);
  const diferenca = Math.round((liquido - soma) * 100) / 100;
  const podeGerar = !!n && !n.cancelada && Number(n.qtd_titulos) === 0;
  const valido = podeGerar && !!credor && parcelas.length > 0 && diferenca === 0
    && parcelas.every((p) => /^\d{4}-\d{2}-\d{2}$/.test(p.dt_venc) && desmascarar(p.valor) > 0);

  const setP = (i: number, k: 'dt_venc' | 'valor', val: string) =>
    setParcelas((ps) => ps.map((p, j) => (j === i ? { ...p, [k]: k === 'valor' ? mascaraInputBRL(val) : val } : p)));
  const dividirIgual = () => setParcelas((ps) => {
    const q = ps.length;
    const base = Math.floor((liquido / q) * 100) / 100;
    const primeira = Math.round((liquido - base * (q - 1)) * 100) / 100;
    return ps.map((p, i) => ({ ...p, valor: paraMascara(i === 0 ? primeira : base) }));
  });

  const gerar = async () => {
    setGravando(true);
    try {
      const r = await fetch(`${API}/tomadas/${id}/gerar-titulo`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cod_credor: credor, pag_cof_id: cof || null, cod_conta: conta || null, obs: obs || null, usuario,
          parcelas: parcelas.map((p) => ({ dt_venc: p.dt_venc, valor: desmascarar(p.valor) })),
        }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.erro || 'Erro ao gerar o título');
      toast.success(`Título a pagar gerado: ${j.titulos.map((t: any) => t.nro_dup).join(', ')} (${j.fornecedor}).`);
      onGerado();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setGravando(false);
    }
  };

  const linha = (rot: string, val: React.ReactNode) => (
    <div className="flex justify-between gap-4 border-b border-gray-100 py-1 text-sm dark:border-zinc-700">
      <span className="text-gray-500">{rot}</span><span className="text-right">{val}</span>
    </div>
  );

  return (
    <>
    {/* Enquanto o cadastro de fornecedor está aberto, esta janela fica escondida (o estado é mantido)
        — o Dialog modal bloquearia cliques e foco no cadastro. */}
    <Dialog open={!cadFornAberto} onOpenChange={(o) => !o && !gravando && !cadFornAberto && onFechar()}>
      <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Receipt className="h-5 w-5" /> NFS-e tomada nº {n?.numero || '...'}
            {n?.cancelada && <span className="rounded bg-red-100 px-2 text-xs text-red-700 dark:bg-red-900/40 dark:text-red-300">CANCELADA NO PORTAL</span>}
          </DialogTitle>
          <DialogDescription>{n ? `${n.nome_prestador} · ${doc(n.cnpj_prestador)}` : 'Carregando…'}</DialogDescription>
        </DialogHeader>

        {!d ? (
          <div className="flex items-center gap-2 py-6 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" /> Carregando…</div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-x-6 md:grid-cols-2">
              <div>
                {linha('Emissão / competência', `${dataBR(n.dt_emissao)} · ${n.competencia || '-'}`)}
                {linha('Serviço', `${n.cod_servico || ''}${d.codServicoMun ? ` · mun. ${d.codServicoMun}` : ''}`)}
                {linha('Chave de acesso', <a className="inline-flex items-center gap-1 break-all font-mono text-xs text-blue-600 hover:underline dark:text-blue-400"
                  href={consultaPublica(n.chave_acesso)} target="_blank" rel="noreferrer">{n.chave_acesso} <ExternalLink className="h-3 w-3" /></a>)}
                {linha('Fornecedor no cadastro', n.cod_credor_sugerido ? `${n.cod_credor_sugerido} - ${n.nome_credor_sugerido}` : (
                  <span className="inline-flex flex-wrap items-center justify-end gap-2">
                    <span className="text-amber-700 dark:text-amber-300">não encontrado pelo CNPJ</span>
                    {podeGerar && podeCadastrarFornecedor && (
                      <button type="button" className={`${secundario} px-2 py-0.5 text-xs`} onClick={() => setCadFornAberto(true)}>
                        <UserPlus className="h-3.5 w-3.5" /> Cadastrar fornecedor
                      </button>
                    )}
                  </span>
                ))}
              </div>
              <div>
                {linha('Valor do serviço', moeda(n.valor_servico))}
                {v && linha(`ISS (${Number(v.issAliquota || 0).toLocaleString('pt-BR')}%)`, `${moeda(v.issValor)}${v.issRetido ? ' · retido pela empresa' : ''}`)}
                {v && linha('PIS / COFINS / CSLL', `${moeda(v.pis)} / ${moeda(v.cofins)} / ${moeda(v.csll)}`)}
                {v && linha('IRRF / INSS', `${moeda(v.ir)} / ${moeda(v.inss)}`)}
                {v && linha('Total retido (a empresa recolhe)', moeda(v.totalRetido))}
                {linha('Líquido a pagar ao fornecedor', <b className="text-green-700 dark:text-green-400">{moeda(liquido)}</b>)}
              </div>
            </div>
            <div>
              <div className="mb-1 text-xs font-semibold uppercase text-gray-500">Discriminação</div>
              <p className="whitespace-pre-wrap text-sm">{n.descricao || '-'}</p>
            </div>

            {d.titulos.length > 0 && (
              <div>
                <div className="mb-1 text-xs font-semibold uppercase text-gray-500">Títulos a pagar</div>
                <table className="w-full">
                  <thead><tr><th className={th}>Duplicata</th><th className={th}>Vencimento</th><th className={`${th} ${num}`}>Valor</th><th className={`${th} ${num}`}>Pago</th><th className={th}>Situação</th></tr></thead>
                  <tbody>
                    {d.titulos.map((t: any) => (
                      <tr key={t.cod_pgto} className="border-t border-gray-100 dark:border-zinc-700">
                        <td className={`${td} font-mono`}>{t.nro_dup}</td>
                        <td className={td}>{dataBR(t.dt_venc)}</td>
                        <td className={`${td} ${num}`}>{moeda(t.valor_pgto)}</td>
                        <td className={`${td} ${num}`}>{moeda(t.valor_pago)}</td>
                        <td className={td}>{t.cancel === 'S' ? 'Cancelado' : t.paga === 'S' ? 'Pago' : t.valor_pago > 0 ? 'Parcial' : 'Em aberto'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {gerando && podeGerar && (
              <div className="space-y-3 rounded-md border border-blue-200 p-3 dark:border-blue-900">
                <div className="text-sm font-semibold">Gerar título a pagar</div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <div>
                    <div className={rotuloCampo}>
                      <Label>Fornecedor *</Label>
                      {!credor && podeCadastrarFornecedor && (
                        <button type="button" className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                          onClick={() => setCadFornAberto(true)} title="Cadastrar o prestador como fornecedor, com os dados da nota">
                          <UserPlus className="h-3.5 w-3.5" /> Cadastrar fornecedor
                        </button>
                      )}
                    </div>
                    <Autocomplete key={`forn-${versaoFornecedor}`} placeholder="Buscar fornecedor..." apiUrl="/api/contas-pagar/fornecedores" value={credor}
                      initialLabel={credorLabel}
                      onChange={(val) => { setCredor(val); setCredorLabel(undefined); }} mapResponse={(data) => data.fornecedores || []} />
                  </div>
                  <div>
                    <div className={rotuloCampo}><Label>Conta financeira</Label></div>
                    <Autocomplete placeholder="Buscar conta financeira..." apiUrl="/api/contas-pagar/contas" value={cof}
                      onChange={(val) => setCof(val)} mapResponse={(data) => data.contas || []} />
                  </div>
                  <div>
                    <div className={rotuloCampo}><Label>Código da conta</Label></div>
                    <Autocomplete placeholder="Buscar conta..." apiUrl="/api/contas-pagar/contas-dbconta" value={conta}
                      onChange={(val) => setConta(val)} mapResponse={(data) => data.contas || []} />
                  </div>
                </div>

                <table className="w-full">
                  <thead><tr><th className={th}>#</th><th className={th}>Vencimento</th><th className={`${th} ${num}`}>Valor (R$)</th><th /></tr></thead>
                  <tbody>
                    {parcelas.map((p, i) => (
                      <tr key={i} className="border-t border-gray-100 dark:border-zinc-700">
                        <td className={td}>{i + 1}</td>
                        <td className={td}><Input type="date" className="h-8 w-40" value={p.dt_venc} onChange={(e) => setP(i, 'dt_venc', e.target.value)} /></td>
                        <td className={td}><Input inputMode="numeric" className="h-8 w-36 text-right" value={p.valor}
                          onFocus={(e) => e.target.select()} onChange={(e) => setP(i, 'valor', e.target.value)} /></td>
                        <td className={td}>
                          {parcelas.length > 1 && (
                            <button type="button" title="Remover parcela" className="rounded p-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                              onClick={() => setParcelas((ps) => ps.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" className={`${secundario} text-xs`} onClick={() => setParcelas((ps) => [...ps, {
                    dt_venc: somarDias(ps[ps.length - 1]?.dt_venc || hojeISO(), 30), valor: paraMascara(Math.max(diferenca, 0)),
                  }])}><Plus className="h-3.5 w-3.5" /> Incluir parcela</button>
                  <button type="button" className={`${secundario} text-xs`} onClick={dividirIgual}>Dividir o líquido igualmente</button>
                  <span className="ml-auto text-sm">
                    Soma <b>{moeda(soma)}</b> · Diferença{' '}
                    <b className={diferenca === 0 ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}>{moeda(diferenca)}</b>
                  </span>
                </div>
                <div><Label>Observação</Label><Input maxLength={200} value={obs} onChange={(e) => setObs(e.target.value)} /></div>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <button className={secundario} onClick={onFechar} disabled={gravando}>Fechar</button>
          {podeGerar && !gerando && pode('gerar-titulo-a-pagar') && <button className={primario} onClick={() => setGerando(true)}><FileText className="h-4 w-4" /> Gerar título a pagar</button>}
          {podeGerar && gerando && (
            <button className={primario} onClick={gerar} disabled={!valido || gravando || !pode('gerar-titulo-a-pagar')}>
              {gravando && <Loader2 className="h-4 w-4 animate-spin" />} Confirmar título a pagar
            </button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>

    {cadFornAberto && (
      <ModalCadastrarFornecedor
        isOpen={cadFornAberto}
        onClose={() => setCadFornAberto(false)}
        onSuccess={aposCadastrarFornecedor}
        onEditarFornecedor={(cod) => {
          // O documento já é de um fornecedor (cadastrado com outro formato): usa esse.
          setCadFornAberto(false);
          setCredor(String(cod).trim());
          setCredorLabel(undefined);
          setVersaoFornecedor((x) => x + 1);
          setGerando(true);
        }}
        dadosIniciais={dadosFornecedor()}
      />
    )}
    </>
  );
}
