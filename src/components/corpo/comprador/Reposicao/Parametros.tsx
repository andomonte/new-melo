// Parâmetros da Reposição de Estoque (função RPPA). Valem no próximo cálculo da filial.
// Abas: Geral (o de sempre + a chave "usar exceções"), Exceções (por produto, fornecedor ou grupo, com
// simulação que não grava nada) e Prazo real (dias da ordem de compra até a entrada, por fornecedor).
import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Pencil, Play, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useConfirmarSalvar } from '@/hooks/useConfirmarSalvar';
import { api, dataHoraTz, inteiro, moeda, primario, secundario, SeloSituacao } from './comum';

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

/** Campos que uma exceção pode trocar; vazio = segue o próximo nível (grupo, fornecedor ou geral). */
const CAMPOS_EXC: { k: string; nome: string; curto: string }[] = [
  { k: 'prazo', nome: 'Prazo (dias)', curto: 'Prazo' },
  { k: 'pct_sobra', nome: 'Sobra acima de (%)', curto: 'Sobra' },
  { k: 'pct_falta', nome: 'Falta abaixo de (%)', curto: 'Falta' },
  { k: 'valor_minimo', nome: 'Valor mínimo (R$)', curto: 'Mín. R$' },
  { k: 'dias_iminente', nome: 'Iminente até (dias)', curto: 'Imin.' },
  { k: 'dias_breve', nome: 'Em breve até (dias)', curto: 'Breve' },
];
const TIPOS = [
  { v: 'PRODUTO', nome: 'Produto', ajuda: 'código, referência ou descrição' },
  { v: 'GRUPO_FORN', nome: 'Grupo + fornecedor', ajuda: 'código ou nome do grupo' },
  { v: 'FORNECEDOR', nome: 'Fornecedor', ajuda: 'código ou nome do fornecedor' },
  { v: 'GRUPO', nome: 'Grupo', ajuda: 'código ou nome do grupo' },
];
const nomeTipo = (t: string) => TIPOS.find((x) => x.v === t)?.nome || t;
/** Rótulo de origem do parâmetro ('GRUPO_FORN 02074/04102' → 'grupo 02074 + fornecedor 04102'). */
export const nomeOrigemParametro = (o: string) =>
  o === 'GERAL'
    ? 'geral'
    : o.startsWith('GRUPO_FORN ')
      ? `grupo ${o.slice(11).split('/')[0]} + fornecedor ${o.slice(11).split('/')[1] || ''}`
      : o.replace(/^PRODUTO /, 'produto ').replace(/^FORNECEDOR /, 'fornecedor ').replace(/^GRUPO /, 'grupo ');
type FornGrupo = { credor: string; nome: string | null; produtos: number; grupo: boolean; mediana: number | null; p80: number | null };

const entrada = 'mt-1 h-8 w-full rounded border border-gray-300 px-2 text-sm dark:border-zinc-600 dark:bg-zinc-800';
const aba = (ativa: boolean) =>
  `px-3 py-1.5 text-sm border-b-2 ${ativa ? 'border-blue-600 font-semibold text-blue-700 dark:text-blue-300' : 'border-transparent text-gray-600 hover:text-gray-900 dark:text-gray-300'}`;

type Excecao = Record<string, any> & { id?: number; tipo: string; codigo: string; ativo: boolean; nome?: string | null };
type Prazo = { credor: string; nome: string; itens: number; ordens: number; comEntrada: number; mesmoDia: number; media: number | null; mediana: number | null; p80: number | null; internacional: boolean; grupo: boolean };

const vazio = (): Record<string, string> => ({ tipo: 'FORNECEDOR', codigo: '', codigo2: '', observacao: '', ...Object.fromEntries(CAMPOS_EXC.map((c) => [c.k, ''])) });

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
  const [guia, setGuia] = useState<'geral' | 'excecoes' | 'prazo'>('geral');
  const [v, setV] = useState<Record<string, string>>({});
  const [usar, setUsar] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const { pedirConfirmacao, ConfirmacaoSalvarModal } = useConfirmarSalvar();

  // exceções
  const [lista, setLista] = useState<Excecao[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [form, setForm] = useState<Record<string, string>>(vazio());
  const [editando, setEditando] = useState<number | null>(null);
  const [formKey, setFormKey] = useState(0); // recria os campos de busca ao limpar o formulário
  const [ativo, setAtivo] = useState(true);
  const [prazoForn, setPrazoForn] = useState<Prazo | null | 'carregando'>(null);
  const [fornGrupo, setFornGrupo] = useState<{ semFornecedor: number; fornecedores: FornGrupo[] } | null | 'carregando'>(null);
  const [sim, setSim] = useState<any>(null);
  const [simulando, setSimulando] = useState<string | null>(null);

  // prazo real
  const [ranking, setRanking] = useState<{ ate: string; fornecedores: Prazo[] } | null>(null);
  const [carregandoRanking, setCarregandoRanking] = useState(false);

  useEffect(() => {
    if (aberto && parametros) {
      setV(Object.fromEntries(CAMPOS.map((c) => [c.k, String(Math.trunc(Number(parametros[c.k] ?? 0)))])));
      setUsar(parametros.usar_excecoes === true);
    }
    if (!aberto) {
      setGuia('geral');
      setSim(null);
    }
  }, [aberto, parametros]);

  const carregarLista = useCallback(async () => {
    setCarregando(true);
    try {
      const r = await api<{ excecoes: Excecao[]; usarExcecoes: boolean }>('/api/compras/reposicao/excecoes');
      setLista(r.excecoes);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    if (aberto && guia === 'excecoes') carregarLista();
    if (aberto && guia === 'prazo' && !ranking && !carregandoRanking) {
      setCarregandoRanking(true);
      api('/api/compras/reposicao/prazo-real')
        .then(setRanking)
        .catch((e: any) => toast.error(e.message))
        .finally(() => setCarregandoRanking(false));
    }
  }, [aberto, guia, carregarLista, ranking, carregandoRanking]);

  // prazo real do fornecedor escolhido no formulário (fornecedor, ou o fornecedor do grupo + fornecedor)
  const credorForm = (form.tipo === 'FORNECEDOR' ? form.codigo : form.tipo === 'GRUPO_FORN' ? form.codigo2 : '').trim();
  useEffect(() => {
    if (!/^\w{2,20}$/.test(credorForm)) {
      setPrazoForn(null);
      return;
    }
    const t = setTimeout(() => {
      setPrazoForn('carregando');
      api<{ fornecedores: Prazo[] }>(`/api/compras/reposicao/prazo-real?credor=${encodeURIComponent(credorForm)}`)
        .then((r) => setPrazoForn(r.fornecedores[0] || null))
        .catch(() => setPrazoForn(null));
    }, 400);
    return () => clearTimeout(t);
  }, [credorForm]);

  // fornecedores atuais do grupo escolhido (grupo + fornecedor ou grupo)
  const grupoForm = form.tipo === 'GRUPO_FORN' || form.tipo === 'GRUPO' ? form.codigo.trim() : '';
  useEffect(() => {
    if (!/^\w{2,20}$/.test(grupoForm)) {
      setFornGrupo(null);
      return;
    }
    const t = setTimeout(() => {
      setFornGrupo('carregando');
      api(`/api/compras/reposicao/excecao-apoio?grupo=${encodeURIComponent(grupoForm)}`)
        .then(setFornGrupo)
        .catch(() => setFornGrupo(null));
    }, 400);
    return () => clearTimeout(t);
  }, [grupoForm]);

  const salvar = async (recalcular: boolean) => {
    setSalvando(true);
    try {
      await api('/api/compras/reposicao/parametros', { method: 'PUT', body: JSON.stringify({ ...v, usar_excecoes: usar }) });
      toast.success('Parâmetros gravados.');
      onSalvo(recalcular);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSalvando(false);
    }
  };

  const corpoForm = () => {
    const codigo = form.tipo === 'GRUPO_FORN' ? `${form.codigo.trim()}/${form.codigo2.trim()}` : form.codigo.trim();
    const b: Record<string, any> = { tipo: form.tipo, codigo, ativo, observacao: form.observacao };
    for (const c of CAMPOS_EXC) b[c.k] = form[c.k] === '' ? null : Number(String(form[c.k]).replace(',', '.'));
    if (editando) b.id = editando;
    return b;
  };

  const gravarExcecao = async () => {
    setSalvando(true);
    try {
      await api('/api/compras/reposicao/excecoes', { method: 'POST', body: JSON.stringify(corpoForm()) });
      toast.success(editando ? 'Exceção alterada.' : 'Exceção gravada.');
      novo();
      carregarLista();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSalvando(false);
    }
  };

  const novo = () => {
    setForm(vazio());
    setEditando(null);
    setAtivo(true);
    setFormKey((k) => k + 1);
  };

  const editar = (x: Excecao) => {
    setEditando(x.id ?? null);
    setAtivo(x.ativo);
    setForm({
      tipo: x.tipo,
      codigo: x.tipo === 'GRUPO_FORN' ? x.codigo.split('/')[0] : x.codigo,
      codigo2: x.tipo === 'GRUPO_FORN' ? x.codigo.split('/')[1] || '' : '',
      observacao: x.observacao || '',
      ...Object.fromEntries(CAMPOS_EXC.map((c) => [c.k, x[c.k] === null || x[c.k] === undefined ? '' : String(Number(x[c.k]))])),
    });
  };

  const excluir = (x: Excecao) =>
    pedirConfirmacao(
      async () => {
        try {
          await api(`/api/compras/reposicao/excecoes?id=${x.id}`, { method: 'DELETE' });
          toast.success('Exceção excluída.');
          if (editando === x.id) novo();
          carregarLista();
        } catch (e: any) {
          toast.error(e.message);
        }
      },
      {
        title: 'Excluir exceção',
        message: `Excluir a exceção de ${x.tipo.toLowerCase()} ${x.codigo}? Os produtos voltam a seguir o próximo nível no próximo cálculo.`,
        type: 'danger',
        confirmText: 'Excluir',
      },
    );

  const simular = async (rotulo: string, corpo: any) => {
    setSimulando(rotulo);
    setSim(null);
    try {
      const r = await api('/api/compras/reposicao/simular', { method: 'POST', body: JSON.stringify(corpo) });
      setSim({ ...r, rotulo });
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSimulando(null);
    }
  };

  const valores = (x: Excecao) =>
    CAMPOS_EXC.filter((c) => x[c.k] !== null && x[c.k] !== undefined)
      .map((c) => `${c.curto} ${c.k === 'valor_minimo' ? moeda(x[c.k]) : inteiro(x[c.k])}`)
      .join(' · ');

  const ativas = lista.filter((x) => x.ativo).length;

  return (
    <Dialog open={aberto} onOpenChange={(o) => !o && onFechar()}>
      <DialogContent className="max-h-[92vh] max-w-6xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Parâmetros da reposição</DialogTitle>
          <DialogDescription>
            Valem a partir do próximo cálculo da filial.
            {parametros?.atualizado_por ? ` Última alteração: ${parametros.atualizado_por} em ${dataHoraTz(parametros.atualizado_em)}.` : ''}
          </DialogDescription>
        </DialogHeader>
        <div className="flex gap-1 border-b dark:border-zinc-700">
          <button className={aba(guia === 'geral')} onClick={() => setGuia('geral')}>Geral</button>
          <button className={aba(guia === 'excecoes')} onClick={() => setGuia('excecoes')}>Exceções</button>
          <button className={aba(guia === 'prazo')} onClick={() => setGuia('prazo')}>Prazo real dos fornecedores</button>
        </div>

        {guia === 'geral' && (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {CAMPOS.map((c) => (
                <label key={c.k} className="text-sm">
                  <div className="font-medium">{c.nome}</div>
                  <input
                    type="number"
                    className={entrada}
                    value={v[c.k] ?? ''}
                    onChange={(e) => setV((x) => ({ ...x, [c.k]: e.target.value }))}
                  />
                  <div className="text-xs text-gray-500">{c.ajuda}</div>
                </label>
              ))}
            </div>
            <label className="mt-2 flex items-start gap-2 rounded border border-gray-200 p-3 text-sm dark:border-zinc-700">
              <input type="checkbox" className="mt-1" checked={usar} onChange={(e) => setUsar(e.target.checked)} />
              <span>
                <span className="font-medium">Usar exceções no cálculo</span>
                <span className="block text-xs text-gray-500">
                  Desligado, o cálculo é o de sempre: todos os produtos com os parâmetros acima, mesmo com exceções
                  cadastradas. Ligado, cada campo segue produto → fornecedor → grupo → geral. Vale para a tela, o
                  e-mail e a discrepância a partir do próximo cálculo.
                </span>
              </span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button className={secundario} onClick={onFechar} disabled={salvando}>Cancelar</button>
              <button className={secundario} onClick={() => salvar(false)} disabled={salvando}>Gravar</button>
              <button className={primario} onClick={() => salvar(true)} disabled={salvando}>
                {salvando && <Loader2 className="h-4 w-4 animate-spin" />} Gravar e recalcular
              </button>
            </div>
          </>
        )}

        {guia === 'excecoes' && (
          <div className="space-y-3 text-sm">
            <div
              className={`rounded p-2 text-xs ${parametros?.usar_excecoes ? 'bg-green-50 text-green-800 dark:bg-green-950 dark:text-green-200' : 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200'}`}
            >
              {parametros?.usar_excecoes
                ? 'As exceções ativas entram no cálculo (chave ligada na aba Geral).'
                : 'A chave "usar exceções" está desligada: as exceções ficam só cadastradas e podem ser simuladas, sem mudar o cálculo.'}{' '}
              Campo vazio segue o próximo nível (produto → grupo + fornecedor → fornecedor → grupo → geral). O fornecedor do produto é o da
              última entrada; sem entrada, o da última requisição.
            </div>

            <div className="rounded border border-gray-200 p-3 dark:border-zinc-700">
              <div className="mb-2 font-medium">{editando ? `Alterando exceção #${editando}` : 'Nova exceção'}</div>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <label>
                  <div className="text-xs font-medium">Tipo</div>
                  <select className={entrada} value={form.tipo} onChange={(e) => setForm((f) => ({ ...f, tipo: e.target.value }))}>
                    {TIPOS.map((t) => (
                      <option key={t.v} value={t.v}>{t.nome}</option>
                    ))}
                  </select>
                </label>
                <div>
                  <div className="text-xs font-medium">
                    {form.tipo === 'PRODUTO' ? 'Produto' : form.tipo === 'FORNECEDOR' ? 'Fornecedor' : 'Grupo'}
                  </div>
                  <CampoCodigo
                    key={`c1-${form.tipo}-${editando ?? 'novo'}-${formKey}`}
                    tipo={form.tipo === 'PRODUTO' ? 'PRODUTO' : form.tipo === 'FORNECEDOR' ? 'FORNECEDOR' : 'GRUPO'}
                    valor={form.codigo}
                    placeholder={TIPOS.find((t) => t.v === form.tipo)?.ajuda || ''}
                    onChange={(c) => setForm((f) => ({ ...f, codigo: c }))}
                  />
                </div>
                {form.tipo === 'GRUPO_FORN' && (
                  <div>
                    <div className="text-xs font-medium">Fornecedor</div>
                    <CampoCodigo
                      key={`c2-${editando ?? 'novo'}-${formKey}`}
                      tipo="FORNECEDOR"
                      valor={form.codigo2}
                      placeholder="código ou nome do fornecedor"
                      onChange={(c) => setForm((f) => ({ ...f, codigo2: c }))}
                    />
                  </div>
                )}
                <label className={form.tipo === 'GRUPO_FORN' ? '' : 'col-span-2'}>
                  <div className="text-xs font-medium">Observação</div>
                  <input
                    className={entrada}
                    maxLength={200}
                    value={form.observacao}
                    placeholder="Motivo da exceção"
                    onChange={(e) => setForm((f) => ({ ...f, observacao: e.target.value }))}
                  />
                </label>
                {CAMPOS_EXC.map((c) => (
                  <label key={c.k}>
                    <div className="text-xs font-medium">{c.nome}</div>
                    <input
                      type="number"
                      className={entrada}
                      value={form[c.k]}
                      placeholder={c.k === 'prazo' ? 'geral' : String(Math.trunc(Number(parametros?.[c.k] ?? 0)))}
                      onChange={(e) => setForm((f) => ({ ...f, [c.k]: e.target.value }))}
                    />
                  </label>
                ))}
                <label className="flex items-end gap-2 pb-1">
                  <input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} /> Ativa
                </label>
              </div>
              {grupoForm && fornGrupo && (
                <div className="mt-2 rounded border border-gray-200 p-2 text-xs dark:border-zinc-700">
                  {fornGrupo === 'carregando' ? (
                    <span className="inline-flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" /> Buscando os fornecedores do grupo…</span>
                  ) : (
                    <>
                      <div className="mb-1 text-gray-600 dark:text-gray-300">
                        Fornecedores atuais dos produtos do grupo ({inteiro(fornGrupo.fornecedores.length)}; {inteiro(fornGrupo.semFornecedor)} produtos sem
                        entrada nem requisição).{' '}
                        {form.tipo === 'GRUPO_FORN'
                          ? 'Clique para escolher o fornecedor.'
                          : 'Uma exceção de grupo vale para todos eles; para um só, use "Grupo + fornecedor".'}
                      </div>
                      <div className="max-h-40 overflow-auto">
                        <table className="w-full">
                          <thead className="sticky top-0 bg-white text-left text-gray-500 dark:bg-zinc-900">
                            <tr>
                              <th className="py-1">Fornecedor</th>
                              <th className="text-right">Produtos</th>
                              <th className="text-right">Mediana</th>
                              <th className="text-right">80% até</th>
                            </tr>
                          </thead>
                          <tbody>
                            {fornGrupo.fornecedores.map((f) => (
                              <tr
                                key={f.credor}
                                className={`cursor-pointer border-t hover:bg-blue-50 dark:border-zinc-700 dark:hover:bg-blue-950 ${form.codigo2 === f.credor && form.tipo === 'GRUPO_FORN' ? 'bg-blue-50 dark:bg-blue-950' : ''} ${f.grupo ? 'text-gray-500' : ''}`}
                                onClick={() => setForm((x) => ({ ...x, tipo: 'GRUPO_FORN', codigo2: f.credor }))}
                              >
                                <td className="py-1">
                                  <span className="font-mono">{f.credor}</span> {f.nome}
                                  {f.grupo && (
                                    <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] text-amber-800 dark:bg-amber-950 dark:text-amber-200">grupo · transferência</span>
                                  )}
                                </td>
                                <td className="text-right">{inteiro(f.produtos)}</td>
                                <td className="text-right">{f.mediana ?? '—'}</td>
                                <td className="text-right">{f.p80 ?? '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              )}
              {credorForm && prazoForn && (
                <div className="mt-2 rounded bg-blue-50 p-2 text-xs text-blue-900 dark:bg-blue-950 dark:text-blue-100">
                  {prazoForn === 'carregando' ? (
                    <span className="inline-flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" /> Buscando o prazo real…</span>
                  ) : (
                    <>
                      {prazoForn.grupo && (
                        <div className="mb-1 font-semibold text-amber-800 dark:text-amber-200">
                          Empresa do próprio grupo (mesma raiz de CNPJ): é transferência, não compra. Não use como prazo de fornecedor.
                        </div>
                      )}
                      <b>{prazoForn.nome}</b>{prazoForn.internacional ? ' (importado)' : ''} · prazo real nos últimos 12 meses: mediana <b>{prazoForn.mediana ?? '—'} dias</b>, 80% chegaram em
                      até <b>{prazoForn.p80 ?? '—'} dias</b> ({inteiro(prazoForn.comEntrada - prazoForn.mesmoDia)} itens medidos de{' '}
                      {inteiro(prazoForn.ordens)} ordens; {inteiro(prazoForn.mesmoDia)} com entrada no mesmo dia da ordem, fora da conta).
                      {prazoForn.p80 && !prazoForn.grupo ? (
                        <button
                          className="ml-2 underline"
                          onClick={() => setForm((f) => ({ ...f, prazo: String(prazoForn.p80) }))}
                        >
                          usar {prazoForn.p80} dias
                        </button>
                      ) : null}
                    </>
                  )}
                </div>
              )}
              <div className="mt-3 flex flex-wrap justify-end gap-2">
                {editando && <button className={secundario} onClick={novo}>Nova</button>}
                <button
                  className={secundario}
                  disabled={!!simulando || !form.codigo.trim() || (form.tipo === 'GRUPO_FORN' && !form.codigo2.trim())}
                  onClick={() => simular(`${nomeTipo(form.tipo).toLowerCase()} ${corpoForm().codigo} (sem gravar)`, { proposta: corpoForm() })}
                >
                  {simulando?.endsWith('(sem gravar)') ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />} Simular esta
                </button>
                <button
                  className={primario}
                  disabled={salvando || !form.codigo.trim() || (form.tipo === 'GRUPO_FORN' && !form.codigo2.trim())}
                  onClick={gravarExcecao}
                >
                  {salvando && <Loader2 className="h-4 w-4 animate-spin" />} {editando ? 'Gravar alteração' : 'Gravar exceção'}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <div className="font-medium">
                Exceções cadastradas {carregando && <Loader2 className="inline h-4 w-4 animate-spin" />}
                <span className="ml-2 text-xs font-normal text-gray-500">{lista.length} no total, {ativas} ativas</span>
              </div>
              <button className={secundario} disabled={!ativas || !!simulando} onClick={() => simular('todas as exceções ativas', {})}>
                {simulando === 'todas as exceções ativas' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />} Simular todas as ativas
              </button>
            </div>
            <div className="max-h-64 overflow-auto rounded border border-gray-200 dark:border-zinc-700">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-gray-50 text-left dark:bg-zinc-800">
                  <tr>
                    <th className="p-2">Tipo</th>
                    <th className="p-2">Código</th>
                    <th className="p-2">Nome</th>
                    <th className="p-2">Troca</th>
                    <th className="p-2">Situação</th>
                    <th className="p-2">Alterada</th>
                    <th className="p-2" />
                  </tr>
                </thead>
                <tbody>
                  {!lista.length && (
                    <tr>
                      <td colSpan={7} className="p-3 text-center text-gray-500">
                        Nenhuma exceção. Enquanto não houver, o cálculo usa só o geral.
                      </td>
                    </tr>
                  )}
                  {lista.map((x) => (
                    <tr key={x.id} className={`border-t dark:border-zinc-700 ${editando === x.id ? 'bg-blue-50 dark:bg-blue-950' : ''}`}>
                      <td className="p-2">{nomeTipo(x.tipo)}</td>
                      <td className="p-2 font-mono">{x.codigo}</td>
                      <td className="p-2" title={x.observacao || ''}>{x.nome || '—'}</td>
                      <td className="p-2">{valores(x)}</td>
                      <td className="p-2">{x.ativo ? 'Ativa' : <span className="text-gray-500">Inativa</span>}</td>
                      <td className="p-2 text-gray-500">{x.alterado_por} {x.alterado_em}</td>
                      <td className="whitespace-nowrap p-2 text-right">
                        <button title="Simular" className="p-1 hover:text-blue-600" disabled={!!simulando} onClick={() => simular(`${nomeTipo(x.tipo).toLowerCase()} ${x.codigo}`, { ids: [x.id] })}>
                          <Play className="h-4 w-4" />
                        </button>
                        <button title="Alterar" className="p-1 hover:text-blue-600" onClick={() => editar(x)}>
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button title="Excluir" className="p-1 hover:text-red-600" onClick={() => excluir(x)}>
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {simulando && (
              <div className="flex items-center gap-2 text-gray-600">
                <Loader2 className="h-4 w-4 animate-spin" /> Simulando {simulando}… (calcula os produtos atingidos duas vezes; pode levar alguns segundos)
              </div>
            )}
            {sim && <ResultadoSimulacao r={sim} />}
          </div>
        )}

        {guia === 'prazo' && (
          <div className="space-y-2 text-sm">
            <div className="text-xs text-gray-500">
              Dias da ordem de compra até a primeira entrada do mesmo fornecedor com o produto, nos 12 meses até a posição
              atual{ranking ? ` (${ranking.ate.split('-').reverse().join('/')})` : ''}. Entradas no mesmo dia da ordem (ordem
              lançada junto com a nota) ficam fora da conta. Hoje o cálculo usa {parametros?.prazo_nacional} dias para
              nacional e {parametros?.prazo_internacional} para importado; a coluna “× geral” compara com o prazo que o cálculo
              usa para a maioria dos produtos do fornecedor. Empresas do próprio grupo (mesma raiz de CNPJ) são transferência e
              aparecem marcadas. É uma sugestão: nada muda sem cadastrar a exceção.
            </div>
            {carregandoRanking && (
              <div className="flex items-center gap-2 text-gray-600">
                <Loader2 className="h-4 w-4 animate-spin" /> Medindo os prazos… (cerca de 15 segundos)
              </div>
            )}
            {ranking && (
              <div className="max-h-[60vh] overflow-auto rounded border border-gray-200 dark:border-zinc-700">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-gray-50 text-left dark:bg-zinc-800">
                    <tr>
                      <th className="p-2">Fornecedor</th>
                      <th className="p-2 text-right">Ordens</th>
                      <th className="p-2 text-right">Itens medidos</th>
                      <th className="p-2 text-right">Mesmo dia</th>
                      <th className="p-2 text-right">Média</th>
                      <th className="p-2 text-right">Mediana</th>
                      <th className="p-2 text-right">80% até</th>
                      <th className="p-2 text-right">Geral</th>
                      <th className="p-2 text-right">× geral</th>
                      <th className="p-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {ranking.fornecedores.map((p) => {
                      const prazoGeral = Number((p.internacional ? parametros?.prazo_internacional : parametros?.prazo_nacional) || 0);
                      const dif = p.mediana === null || p.grupo ? null : p.mediana - prazoGeral;
                      return (
                        <tr key={p.credor} className={`border-t dark:border-zinc-700 ${p.grupo ? 'bg-gray-50 text-gray-500 dark:bg-zinc-800/50' : ''}`}>
                          <td className="p-2">
                            <span className="font-mono">{p.credor}</span> {p.nome}
                            {p.internacional && <span className="ml-1 rounded bg-purple-100 px-1 text-[10px] text-purple-800 dark:bg-purple-950 dark:text-purple-200">importado</span>}
                            {p.grupo && (
                              <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] text-amber-800 dark:bg-amber-950 dark:text-amber-200" title="Mesma raiz de CNPJ de uma empresa do sistema">
                                grupo · transferência
                              </span>
                            )}
                          </td>
                          <td className="p-2 text-right">{inteiro(p.ordens)}</td>
                          <td className="p-2 text-right">{inteiro(p.comEntrada - p.mesmoDia)}</td>
                          <td className="p-2 text-right">{inteiro(p.mesmoDia)}</td>
                          <td className="p-2 text-right">{p.media ?? '—'}</td>
                          <td className="p-2 text-right font-semibold">{p.mediana ?? '—'}</td>
                          <td className="p-2 text-right">{p.p80 ?? '—'}</td>
                          <td className="p-2 text-right text-gray-500">{prazoGeral}</td>
                          <td className={`p-2 text-right ${dif === null ? '' : dif < 0 ? 'text-green-700' : dif > 0 ? 'text-red-700' : ''}`}>
                            {dif === null ? '—' : `${dif > 0 ? '+' : ''}${dif} d`}
                          </td>
                          <td className="p-2 text-right">
                            {!p.grupo && (
                            <button
                              className="underline hover:text-blue-600"
                              onClick={() => {
                                novo();
                                setForm({ ...vazio(), tipo: 'FORNECEDOR', codigo: p.credor, prazo: p.p80 ? String(p.p80) : '', observacao: `Prazo real: mediana ${p.mediana ?? '—'}, 80% até ${p.p80 ?? '—'} dias` });
                                setGuia('excecoes');
                              }}
                            >
                              criar exceção
                            </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
        {ConfirmacaoSalvarModal}
      </DialogContent>
    </Dialog>
  );
}

/** Campo de código com busca por nome (produto, fornecedor ou grupo). Digitar o código direto também vale. */
function CampoCodigo({ tipo, valor, placeholder, onChange }: { tipo: 'PRODUTO' | 'FORNECEDOR' | 'GRUPO'; valor: string; placeholder: string; onChange: (c: string) => void }) {
  const [texto, setTexto] = useState(valor);
  const [itens, setItens] = useState<{ codigo: string; nome: string; extra: string | null }[]>([]);
  const [aberta, setAberta] = useState(false);
  const [escolhido, setEscolhido] = useState<string | null>(null);
  useEffect(() => {
    setTexto((t) => (valor === '' && !/^\d+$/.test(t.trim()) ? t : valor));
  }, [valor]);
  useEffect(() => {
    const t = texto.trim();
    if (t.length < 2 || t === valor) {
      setItens([]);
      return;
    }
    const h = setTimeout(() => {
      api<{ itens: typeof itens }>(`/api/compras/reposicao/excecao-apoio?buscar=${tipo}&q=${encodeURIComponent(t)}`)
        .then((r) => {
          setItens(r.itens);
          setAberta(true);
        })
        .catch(() => setItens([]));
    }, 300);
    return () => clearTimeout(h);
  }, [texto, tipo, valor]);
  // nome do código já preenchido (edição ou clique na lista)
  useEffect(() => {
    if (!valor) {
      setEscolhido(null);
      return;
    }
    let vivo = true;
    api<{ itens: typeof itens }>(`/api/compras/reposicao/excecao-apoio?buscar=${tipo}&q=${encodeURIComponent(valor)}`)
      .then((r) => vivo && setEscolhido(r.itens.find((i) => i.codigo === valor)?.nome ?? null))
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [valor, tipo]);
  return (
    <div className="relative">
      <input
        className={entrada}
        value={texto}
        placeholder={placeholder}
        onChange={(e) => {
          setTexto(e.target.value);
          if (/^\d{1,20}$/.test(e.target.value.trim())) onChange(e.target.value.trim());
          else onChange('');
        }}
        onFocus={() => itens.length && setAberta(true)}
        onBlur={() => setTimeout(() => setAberta(false), 150)}
      />
      {escolhido && <div className="truncate text-[11px] text-gray-500" title={escolhido}>{escolhido}</div>}
      {aberta && itens.length > 0 && (
        <div className="absolute z-50 mt-1 max-h-60 w-[28rem] max-w-[80vw] overflow-auto rounded border border-gray-200 bg-white shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
          {itens.map((i) => (
            <button
              key={i.codigo}
              type="button"
              className="block w-full px-2 py-1 text-left text-xs hover:bg-blue-50 dark:hover:bg-blue-950"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange(i.codigo);
                setTexto(i.codigo);
                setAberta(false);
              }}
            >
              <span className="font-mono">{i.codigo}</span> {i.nome}
              {i.extra ? <span className="text-gray-500"> · {i.extra}</span> : null}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Cartao({ titulo, antes, depois, fmt, menorMelhor }: { titulo: string; antes: number; depois: number; fmt: (n: number) => string; menorMelhor?: boolean }) {
  const d = depois - antes;
  const cor = !d ? 'text-gray-500' : (d < 0) === !!menorMelhor ? 'text-green-700' : 'text-amber-700';
  return (
    <div className="rounded border border-gray-200 p-2 dark:border-zinc-700">
      <div className="text-xs text-gray-500">{titulo}</div>
      <div className="font-semibold">
        {fmt(antes)} → {fmt(depois)}
      </div>
      <div className={`text-xs ${cor}`}>{d ? `${d > 0 ? '+' : ''}${fmt(d)}` : 'sem mudança'}</div>
    </div>
  );
}

function ResultadoSimulacao({ r }: { r: any }) {
  const t = r.totais;
  return (
    <div className="space-y-2 rounded border border-blue-200 p-3 dark:border-blue-900">
      <div className="font-medium">
        Simulação: {r.rotulo}
        <span className="ml-2 text-xs font-normal text-gray-500">
          posição de {String(r.instante).slice(0, 16).replace(/(\d+)-(\d+)-(\d+)/, '$3/$2/$1')} · nada foi gravado
        </span>
      </div>
      <div className="text-xs text-gray-600 dark:text-gray-300">
        {inteiro(r.produtos)} produtos atingidos ({inteiro(r.aplicados)} com algum parâmetro diferente do geral);{' '}
        {inteiro(r.mudaramSituacao)} mudam de situação e {inteiro(r.mudaramCompra)} mudam a quantidade a comprar. Antes = cálculo só com o
        geral; depois = com as exceções.
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Cartao titulo="Produtos a comprar" antes={t.aComprarAntes} depois={t.aComprarDepois} fmt={inteiro} />
        <Cartao titulo="Unidades a comprar" antes={t.compraAntes} depois={t.compraDepois} fmt={inteiro} />
        <Cartao titulo="Valor a comprar (venda)" antes={t.valorAntes} depois={t.valorDepois} fmt={(n) => moeda(n)} />
        <Cartao titulo="Perda até a chegada" antes={t.perdaAntes} depois={t.perdaDepois} fmt={(n) => moeda(n)} menorMelhor />
      </div>
      {r.matriz.length > 0 && (
        <div className="flex flex-wrap gap-2 text-xs">
          {r.matriz.map((m: any) => (
            <span key={m.de + m.para} className="inline-flex items-center gap-1 rounded bg-gray-100 px-2 py-1 dark:bg-zinc-800">
              <SeloSituacao situacao={m.de} /> → <SeloSituacao situacao={m.para} /> <b>{inteiro(m.n)}</b>
            </span>
          ))}
        </div>
      )}
      {r.linhas.length > 0 && (
        <div className="max-h-80 overflow-auto rounded border border-gray-200 dark:border-zinc-700">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-gray-50 text-left dark:bg-zinc-800">
              <tr>
                <th className="p-2">Produto</th>
                <th className="p-2">Regra</th>
                <th className="p-2 text-right">Prazo</th>
                <th className="p-2">Situação</th>
                <th className="p-2 text-right">Comprar</th>
                <th className="p-2 text-right">Valor</th>
                <th className="p-2 text-right">Perda até chegar</th>
              </tr>
            </thead>
            <tbody>
              {r.linhas.map((l: any) => (
                <tr key={l.codprod} className="border-t dark:border-zinc-700">
                  <td className="p-2">
                    <span className="font-mono">{l.codprod}</span> {l.ref} · {l.descr}
                    {l.marca ? <span className="text-gray-500"> · {l.marca}</span> : null}
                  </td>
                  <td className="p-2 text-gray-500">{l.origem}</td>
                  <td className="p-2 text-right">{l.prazo_antes === l.prazo_depois ? l.prazo_antes : `${l.prazo_antes} → ${l.prazo_depois}`}</td>
                  <td className="p-2">
                    {l.situacao_antes === l.situacao_depois ? (
                      <SeloSituacao situacao={l.situacao_depois} />
                    ) : (
                      <span className="inline-flex items-center gap-1"><SeloSituacao situacao={l.situacao_antes} /> → <SeloSituacao situacao={l.situacao_depois} /></span>
                    )}
                  </td>
                  <td className="p-2 text-right">{inteiro(l.compra_antes)} → {inteiro(l.compra_depois)}</td>
                  <td className="p-2 text-right">{moeda(l.valor_antes)} → {moeda(l.valor_depois)}</td>
                  <td className="p-2 text-right">{moeda(l.perda_antes)} → {moeda(l.perda_depois)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {r.linhas.length >= 500 && <div className="text-xs text-gray-500">Mostrando os 500 produtos com maior diferença de valor.</div>}
    </div>
  );
}
