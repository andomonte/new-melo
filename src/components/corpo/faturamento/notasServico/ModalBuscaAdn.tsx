/**
 * Notas de Serviço → "Buscar no portal": NFS-e nacionais baixadas do ADN.
 *   Pendentes : notas em que a empresa é PRESTADORA, para conferir e importar (cliente e serviço
 *               sugeridos pelo CNPJ do tomador e pelo código nacional; títulos opcionais).
 *               Dá para marcar várias e importar/ignorar de uma vez: cada nota vai numa transação
 *               própria (a que falhar não impede as outras) e no fim aparece o resumo.
 *   (As notas TOMADAS — que a empresa recebeu — ficam na tela Notas de Serviço > Tomadas.)
 *   Eventos   : cancelamentos e outros eventos — avisa quando se referem a uma nota já importada.
 *   Tratadas  : importadas ou ignoradas.
 * Títulos: vencimento padrão hoje + 30 dias, editável (CamposCobranca). Regras: src/lib/nfse/adn/distribuicao.ts.
 */
import React, { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { CheckSquare, CloudDownload, Download, Loader2, Square, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Autocomplete } from '@/components/common/Autocomplete';
import DataTable from '@/components/common/DataTablePadrao';
import { AuthContext } from '@/contexts/authContexts';
import { usePode } from '@/hooks/usePode';
import CamposCobranca, { corpoCobranca, erroCobranca, novaCobranca } from './CamposCobranca';
import { filtrarOrdenar, norm, paginar, type ConfigGrade, type Filtro, type Ordem } from './filtroGrade';

const API = '/api/nfse';
const moeda = (v: any) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v || 0));
const dataBR = (s?: string | null) => {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  return m ? `${m[3]}/${m[2]}/${m[1]}${m[4] ? ` ${m[4]}:${m[5]}` : ''}` : '-';
};
const doc = (s?: string | null) => {
  const d = String(s || '');
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return d || '-';
};
const botao = 'inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed';
const primario = `${botao} bg-blue-600 text-white hover:bg-blue-700`;
const secundario = `${botao} border border-gray-300 dark:border-zinc-600 hover:bg-gray-100 dark:hover:bg-zinc-700`;
const ABAS = [['pendentes', 'Pendentes'], ['eventos', 'Eventos'], ['tratadas', 'Tratadas']] as const;
type Aba = typeof ABAS[number][0];
type Escolha = { codcli: string; sen_id: string };
type Falha = { numero: string; tomador: string; motivo: string };

// ---------------------------------------------------------------- colunas por aba

const COLUNAS: Record<Aba, string[]> = {
  pendentes: ['selecionar', 'ações', 'numero', 'dt_emissao', 'nome_tomador', 'doc_tomador', 'descricao',
    'valor_servico', 'valor_liquido', 'cliente', 'servico'],
  tratadas: ['numero', 'dt_emissao', 'nome_tomador', 'doc_tomador', 'descricao', 'valor_servico', 'valor_liquido',
    'situacao', 'tratado_por', 'codfat'],
  eventos: ['nsu', 'tipo_evento', 'descricao', 'chave_referida', 'no_sistema'],
};
const ROTULOS: Record<string, string> = {
  selecionar: '✓', ações: 'Ações', numero: 'Nº', dt_emissao: 'Emissão', nome_tomador: 'Tomador', doc_tomador: 'CNPJ/CPF',
  descricao: 'Serviço', valor_servico: 'Valor', valor_liquido: 'Líquido', cliente: 'Cliente no sistema',
  servico: 'Serviço no cadastro', situacao: 'Situação', tratado_por: 'Tratada por', codfat: 'Fatura',
  nsu: 'NSU', tipo_evento: 'Tipo', chave_referida: 'Nota referida', no_sistema: 'No sistema',
};
const NAO_FILTRA = ['selecionar', 'ações', 'cliente', 'servico'];
const noSistema = (d: any) => (d.codfat_referida
  ? `fatura ${d.codfat_referida}${d.cancel_referida === 'S' ? ' (já cancelada)' : ' — confira e cancele se for o caso'}`
  : 'não importada');
const CONFIG: ConfigGrade<any> = {
  valor: (d, campo) => {
    switch (campo) {
      case 'dt_emissao': return String(d.dt_emissao || '').slice(0, 10);
      case 'descricao': return `${d.cod_servico ? `${d.cod_servico} · ` : ''}${d.descricao || ''}`;
      case 'valor_servico': case 'valor_liquido': return Number(d[campo] || 0);
      case 'situacao': return d.situacao === 'IMPORTADA' ? 'Importada' : 'Ignorada';
      case 'no_sistema': return noSistema(d);
      default: return d[campo] ?? '';
    }
  },
  numericas: ['valor_servico', 'valor_liquido'],
  datas: ['dt_emissao'],
  documentos: ['doc_tomador'],
  ignorar: NAO_FILTRA,
};

export default function ModalBuscaAdn({ usuario, onFechar, onImportou }: { usuario: string; onFechar: () => void; onImportou: () => void }) {
  // Modelo novo de acessos: some a ação que o usuário não tem (os demais: como hoje).
  const pode = usePode('/admin/financeiro/notasServico');
  const { user } = useContext(AuthContext) as any;
  const [aba, setAba] = useState<Aba>('pendentes');
  const [dados, setDados] = useState<any>(null);
  const [carregando, setCarregando] = useState(false);
  const [buscando, setBuscando] = useState(false);
  const [escolha, setEscolha] = useState<Record<string, Escolha>>({});
  const [gerarTitulos, setGerarTitulos] = useState(true);
  const [cob, setCob] = useState(novaCobranca);
  const [gravando, setGravando] = useState<string | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [progresso, setProgresso] = useState<{ feito: number; total: number; acao: string } | null>(null);
  const [resultado, setResultado] = useState<{ acao: string; ok: number; falhas: Falha[] } | null>(null);
  const [filtros, setFiltros] = useState<Filtro[]>([]);
  const [ordem, setOrdem] = useState<Ordem>(null);
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(50);
  const [busca, setBusca] = useState('');
  const ocupado = !!gravando || !!progresso;

  const carregar = useCallback(async (a: Aba = aba) => {
    setCarregando(true);
    try {
      const r = await fetch(`${API}/adn/documentos?aba=${a}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j?.erro || 'Erro');
      setDados(j);
      // sugestões: cliente único pelo CNPJ e 1º serviço pelo código nacional (mantém o que o usuário já trocou)
      setEscolha((ant) => {
        const e: Record<string, Escolha> = {};
        for (const d of j.documentos || []) {
          e[d.id] = ant[d.id] || { codcli: d.clientes?.length === 1 ? d.clientes[0].codcli : '', sen_id: d.servicos?.[0]?.sen_id || '' };
        }
        return e;
      });
      const ids = new Set<string>((j.documentos || []).map((d: any) => String(d.id)));
      setSel((s) => new Set(Array.from(s).filter((id) => ids.has(id))));
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setCarregando(false);
    }
  }, [aba]);

  useEffect(() => { carregar(aba); }, [aba, carregar]);
  const trocarAba = (a: Aba) => {
    setAba(a); setFiltros([]); setOrdem(null); setPagina(1); setSel(new Set()); setResultado(null); setBusca('');
  };

  const buscar = async () => {
    setBuscando(true);
    try {
      const r = await fetch(`${API}/adn/sincronizar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.erro || 'Erro na busca');
      toast.success(j.novos ? `${j.novos} documento(s) novo(s) do portal.` : 'Nenhum documento novo no portal.');
      if (j.situacao === 'HA_MAIS') toast.info('Ainda há documentos no portal — clique em "Buscar agora" de novo.');
      await carregar(aba);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBuscando(false);
    }
  };

  /** Uma chamada à API; devolve null se ok ou a mensagem de erro. */
  const postar = async (url: string, body: any) => {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      return r.ok ? { ok: true as const, j } : { ok: false as const, erro: String(j?.erro || `Erro ${r.status}`) };
    } catch (e: any) {
      return { ok: false as const, erro: e?.message || 'Falha de conexão' };
    }
  };
  const corpoImportar = (d: any) => {
    const esc = escolha[d.id] || { codcli: '', sen_id: '' };
    return { codcli: esc.codcli || null, sen_id: esc.sen_id || null, usuario, cobranca: gerarTitulos ? corpoCobranca(cob) : null };
  };
  const validarCobranca = () => {
    const erro = gerarTitulos ? erroCobranca(cob) : null;
    if (erro) toast.error(erro);
    return !erro;
  };

  const importar = async (d: any) => {
    if (!validarCobranca()) return;
    setGravando(d.id);
    setResultado(null);
    const r = await postar(`${API}/adn/documentos/${d.id}/importar`, corpoImportar(d));
    if (r.ok) {
      toast.success(`Nota ${d.numero} importada (fatura ${r.j.codfat})${r.j.titulos ? ` com ${r.j.titulos.titulos.length} título(s)` : ''}.`);
      await carregar(aba);
      onImportou();
    } else toast.error(r.erro);
    setGravando(null);
  };

  const ignorar = async (d: any) => {
    setGravando(d.id);
    setResultado(null);
    const r = await postar(`${API}/adn/documentos/${d.id}/ignorar`, { usuario });
    if (r.ok) await carregar(aba);
    else toast.error(r.erro);
    setGravando(null);
  };

  /** Importa (ou ignora) as marcadas, uma por vez; a que falha não interrompe as outras. */
  const emLote = async (acao: 'importar' | 'ignorar') => {
    const alvo = docs.filter((d) => sel.has(String(d.id)));
    if (!alvo.length) return;
    if (acao === 'importar' && !validarCobranca()) return;
    const msg = acao === 'importar'
      ? `Importar ${alvo.length} nota(s)${gerarTitulos ? ' gerando os títulos a receber' : ' sem gerar títulos'}?`
      : `Ignorar ${alvo.length} nota(s)? Elas saem das pendentes e não entram no sistema.`;
    if (!window.confirm(msg)) return;
    setResultado(null);
    const falhas: Falha[] = [];
    let ok = 0;
    for (let i = 0; i < alvo.length; i++) {
      const d = alvo[i];
      setProgresso({ feito: i, total: alvo.length, acao });
      const esc = escolha[d.id] || { codcli: '', sen_id: '' };
      let r: { ok: boolean; erro?: string };
      if (acao === 'importar' && (!esc.codcli || !esc.sen_id)) r = { ok: false, erro: 'Escolha o cliente e o serviço.' };
      else r = acao === 'importar'
        ? await postar(`${API}/adn/documentos/${d.id}/importar`, corpoImportar(d))
        : await postar(`${API}/adn/documentos/${d.id}/ignorar`, { usuario });
      if (r.ok) ok++;
      else falhas.push({ numero: d.numero, tomador: d.nome_tomador, motivo: r.erro || 'Erro' });
    }
    setProgresso(null);
    setSel(new Set());
    setResultado({ acao, ok, falhas });
    const verbo = acao === 'importar' ? 'importada(s)' : 'ignorada(s)';
    if (falhas.length) toast.warning(`${ok} ${verbo}, ${falhas.length} com problema — veja a lista.`);
    else toast.success(`${ok} nota(s) ${verbo}.`);
    await carregar(aba);
    if (acao === 'importar' && ok) onImportou();
  };

  const ctrl = dados?.controle?.[0];
  const docs: any[] = useMemo(() => dados?.documentos || [], [dados]);
  const filtradas = useMemo(() => {
    const q = norm(busca);
    const qDig = q.replace(/\D/g, '');
    const base = !q ? docs : docs.filter((d) =>
      [d.numero, d.nome_tomador, d.descricao, d.cod_servico, d.nsu, d.chave_referida].some((x) => norm(x).includes(q))
      || (qDig.length >= 3 && String(d.doc_tomador || '').includes(qDig)));
    return filtrarOrdenar(base, filtros, ordem, CONFIG);
  }, [docs, filtros, ordem, busca]);
  const { meta, itens } = paginar(filtradas, pagina, porPagina);
  const pronta = (d: any) => !!escolha[d.id]?.codcli && !!escolha[d.id]?.sen_id;
  const prontasFiltradas = filtradas.filter(pronta);
  const todasMarcadas = prontasFiltradas.length > 0 && prontasFiltradas.every((d) => sel.has(String(d.id)));
  const marcar = (id: string, v: boolean) => setSel((s) => {
    const n = new Set(s);
    if (v) n.add(id); else n.delete(id);
    return n;
  });
  const marcarTodas = () => setSel(todasMarcadas ? new Set() : new Set(prontasFiltradas.map((d) => String(d.id))));
  const totalSel = docs.filter((d) => sel.has(String(d.id))).reduce((t, d) => t + Number(d.valor_liquido || 0), 0);

  const linhas = itens.map((d) => {
    const id = String(d.id);
    const esc = escolha[d.id] || { codcli: '', sen_id: '' };
    const comum = {
      id,
      numero: <span className="font-mono">{d.numero}</span>,
      dt_emissao: dataBR(d.dt_emissao),
      nome_tomador: <div className="max-w-[220px] truncate text-left" title={d.nome_tomador}>{d.nome_tomador || '-'}</div>,
      doc_tomador: <span className="whitespace-nowrap">{doc(d.doc_tomador)}</span>,
      descricao: <div className="max-w-[260px] truncate text-left" title={d.descricao}>{d.cod_servico} · {d.descricao}</div>,
      valor_servico: <div className="whitespace-nowrap text-right tabular-nums">{moeda(d.valor_servico)}</div>,
      valor_liquido: <div className="whitespace-nowrap text-right font-medium tabular-nums">{moeda(d.valor_liquido)}</div>,
    };
    if (aba === 'eventos') {
      return {
        id,
        nsu: d.nsu,
        tipo_evento: d.tipo_evento || '-',
        descricao: <div className="max-w-[420px] truncate text-left" title={d.descricao}>{d.descricao || '-'}</div>,
        chave_referida: <span className="font-mono text-xs">{d.chave_referida ? `…${String(d.chave_referida).slice(-15)}` : '-'}</span>,
        no_sistema: d.codfat_referida
          ? <span className={d.cancel_referida === 'S' ? 'text-gray-500' : 'font-medium text-red-600 dark:text-red-400'}>{noSistema(d)}</span>
          : <span className="text-gray-500">não importada</span>,
      };
    }
    if (aba === 'tratadas') {
      return {
        ...comum,
        situacao: d.situacao === 'IMPORTADA'
          ? <span className="rounded bg-green-100 px-2 py-0.5 text-xs text-green-800 dark:bg-green-900/40 dark:text-green-300">Importada</span>
          : <span className="rounded bg-gray-100 px-2 py-0.5 text-xs text-gray-700 dark:bg-zinc-700 dark:text-gray-300">Ignorada</span>,
        tratado_por: d.tratado_por || '-',
        codfat: <span className="font-mono">{d.codfat || '-'}</span>,
      };
    }
    return {
      ...comum,
      selecionar: (
        <input type="checkbox" className="h-4 w-4" checked={sel.has(id)} disabled={ocupado || !pronta(d)}
          title={pronta(d) ? 'Marcar para importar/ignorar em lote' : 'Escolha o cliente e o serviço'}
          onChange={(e) => marcar(id, e.target.checked)} />
      ),
      ações: (
        <div className="flex justify-center gap-1">
          <button className={`${primario} px-2 py-1 text-xs`} disabled={ocupado || !pronta(d) || !pode('importar-adn')}
            title={!pronta(d) ? 'Escolha o cliente e o serviço' : 'Importar para as Notas de Serviço'}
            onClick={() => importar(d)}>
            {gravando === d.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Importar
          </button>
          <button className={`${secundario} px-2 py-1 text-xs`} disabled={ocupado} onClick={() => ignorar(d)}>Ignorar</button>
        </div>
      ),
      cliente: (
        <div className="w-56 text-left">
          <Autocomplete apiUrl="/api/contas-receber/clientes" mapResponse={(x) => x.clientes || []}
            value={esc.codcli}
            initialLabel={d.clientes?.length === 1 ? `${d.clientes[0].codcli} - ${d.clientes[0].nome}` : undefined}
            placeholder={d.clientes?.length > 1 ? `${d.clientes.length} com este CNPJ` : 'Não cadastrado — escolha'}
            onChange={(v) => {
              setEscolha((p) => ({ ...p, [d.id]: { ...(p[d.id] || esc), codcli: v } }));
              if (!v) marcar(id, false);
            }} />
        </div>
      ),
      servico: (
        <div className="w-56 text-left">
          <Autocomplete apiUrl={`${API}/servicos`} mapResponse={(x) => x.servicos || []}
            value={esc.sen_id}
            initialLabel={d.servicos?.[0] ? `${d.servicos[0].sen_codigo} - ${d.servicos[0].sen_atividade}` : undefined}
            placeholder="Escolha o serviço"
            onChange={(v) => {
              setEscolha((p) => ({ ...p, [d.id]: { ...(p[d.id] || esc), sen_id: v } }));
              if (!v) marcar(id, false);
            }} />
        </div>
      ),
    };
  });

  const barraLote = aba === 'pendentes' && (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <button className={`${secundario} h-8 text-xs`} onClick={marcarTodas} disabled={ocupado || !prontasFiltradas.length}
        title="Marca as notas do filtro que já têm cliente e serviço">
        {todasMarcadas ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4" />}
        {todasMarcadas ? 'Desmarcar todas' : `Marcar todas (${prontasFiltradas.length})`}
      </button>
      <button className={`${primario} h-8 text-xs`} disabled={ocupado || !sel.size || !pode('importar-adn')} onClick={() => emLote('importar')}>
        {progresso?.acao === 'importar' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
        Importar marcadas ({sel.size})
      </button>
      <button className={`${secundario} h-8 text-xs`} disabled={ocupado || !sel.size} onClick={() => emLote('ignorar')}>
        {progresso?.acao === 'ignorar' && <Loader2 className="h-4 w-4 animate-spin" />} Ignorar marcadas
      </button>
      {sel.size > 0 && <span className="text-gray-600 dark:text-gray-300">Líquido marcado: <b>{moeda(totalSel)}</b></span>}
      {progresso && <span className="font-medium text-blue-700 dark:text-blue-300">Processando {progresso.feito + 1} de {progresso.total}…</span>}
    </div>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && !buscando && !progresso && onFechar()}>
      <DialogContent className="flex h-[92vh] max-w-[95vw] flex-col gap-3 xl:max-w-[1400px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><CloudDownload className="h-5 w-5" /> Notas do portal nacional (ADN)</DialogTitle>
          <DialogDescription>
            {dados?.ambiente === 'RESTRITA' ? 'Ambiente de TESTES (produção restrita). ' : ''}
            {ctrl
              ? `CNPJ ${doc(ctrl.cnpj)} · último NSU ${ctrl.ultimo_nsu} · última busca ${dataBR(ctrl.atualizado_em)}${ctrl.ultima_situacao && ctrl.ultima_situacao !== 'EM_DIA' && ctrl.ultima_situacao !== 'OK' ? ` · ${ctrl.ultima_situacao}` : ''}`
              : 'Nenhuma busca feita ainda.'}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          <button className={primario} onClick={buscar} disabled={buscando || ocupado}>
            {buscando ? <Loader2 className="h-4 w-4 animate-spin" /> : <CloudDownload className="h-4 w-4" />} Buscar agora
          </button>
          <div className="ml-4 flex gap-1">
            {ABAS.map(([k, rot]) => (
              <button key={k} onClick={() => trocarAba(k)} disabled={ocupado}
                className={`rounded-md px-3 py-1.5 text-sm ${aba === k ? 'bg-blue-100 font-medium text-blue-800 dark:bg-blue-900/50 dark:text-blue-200' : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-zinc-700'}`}>
                {rot}
              </button>
            ))}
          </div>
        </div>

        {aba === 'pendentes' && (
          <div className="rounded-md border border-gray-200 p-3 text-sm dark:border-zinc-700">
            <label className="mb-2 flex items-center gap-2 font-medium">
              <input type="checkbox" checked={gerarTitulos} onChange={(e) => setGerarTitulos(e.target.checked)} />
              Gerar títulos a receber ao importar (valor líquido de cada nota)
            </label>
            {gerarTitulos && <CamposCobranca compacto cob={cob} setCob={setCob} />}
          </div>
        )}

        {resultado && (
          <div className={`rounded-md border p-3 text-sm ${resultado.falhas.length ? 'border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40' : 'border-green-300 bg-green-50 dark:border-green-800 dark:bg-green-950/40'}`}>
            <div className="flex items-start justify-between gap-2">
              <b>
                {resultado.ok} nota(s) {resultado.acao === 'importar' ? 'importada(s)' : 'ignorada(s)'}
                {resultado.falhas.length ? ` · ${resultado.falhas.length} não ${resultado.acao === 'importar' ? 'importada(s)' : 'ignorada(s)'}:` : '.'}
              </b>
              <button className="text-gray-500 hover:text-gray-800" onClick={() => setResultado(null)} title="Fechar"><X className="h-4 w-4" /></button>
            </div>
            {resultado.falhas.length > 0 && (
              <ul className="mt-1 max-h-32 list-disc overflow-auto pl-5">
                {resultado.falhas.map((f, i) => <li key={i}>Nota <b>{f.numero}</b> ({f.tomador}): {f.motivo}</li>)}
              </ul>
            )}
          </div>
        )}

        <div className="flex min-h-0 flex-1 flex-col">
          <DataTable
            key={aba}
            screenKey={`financeiro-nfse-adn-${aba}`}
            userName={user?.usuario}
            carregando={carregando}
            headers={COLUNAS[aba]}
            columnLabels={ROTULOS}
            rows={linhas}
            meta={meta}
            getRowKey={(r: any) => String(r.id)}
            semColunaDeAcaoPadrao
            mostrarFiltrosSempre
            nonsortableColumns={NAO_FILTRA}
            colunasSemFiltro={NAO_FILTRA}
            ordenacaoServidor
            onSort={(col, dir) => setOrdem({ col, dir })}
            onFiltroChange={(f) => { setFiltros(f); setPagina(1); }}
            onLimparFiltros={() => { setFiltros([]); setBusca(''); setPagina(1); }}
            searchValue={busca}
            onSearch={(e) => { setBusca(e.target.value); setPagina(1); }}
            searchInputPlaceholder="Nº, tomador, CNPJ ou serviço"
            searchCompacto
            onPageChange={(p) => setPagina(p)}
            onPerPageChange={(pp) => { setPorPagina(pp); setPagina(1); }}
            headerLeftSlot={barraLote || undefined}
            noDataMessage={carregando ? 'Carregando…' : 'Nada nesta aba.'}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
