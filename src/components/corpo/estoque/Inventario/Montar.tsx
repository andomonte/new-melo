/**
 * Estoque › Inventário › Abrir: filtro avançado, lista para marcar e bloqueio para venda.
 * Começa sem lista e sem nada marcado: só entra o que for marcado, juntando várias buscas, ou o filtro
 * inteiro por "Marcar todos do filtro". O armazém inteiro só pelo botão "Inventário geral".
 * API: /api/estoque/inventario (listar, abrir). Regras: src/lib/estoque/inventarioPainel.ts.
 */
import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useConfirmarSalvar } from '@/hooks/useConfirmarSalvar';

interface Opcao { cod: string; nome: string }
interface Filtros {
  texto: string; marcas: Opcao[]; grupos: Opcao[]; funcoes: Opcao[]; curvas: string[]; local: string; diasSemContar: string; semEstoque: boolean;
}
interface Linha {
  codprod: string; ref: string; descr: string; marca: string | null; grupo: string | null; curva: string | null; local: string | null;
  ultima: string | null; ja_aberto: boolean;
}
interface Resultado { total: number; em_outro: number; pagina: number; paginas: number; itens: Linha[] }

const API = '/api/estoque/inventario';
const VAZIO: Filtros = { texto: '', marcas: [], grupos: [], funcoes: [], curvas: [], local: '', diasSemContar: '', semEstoque: false };
/** Marcados ou desmarcados um a um: acima disso, é caso de filtro (e o servidor recusa envio grande). */
const LIMITE = 1400;
const num = (v: number) => v.toLocaleString('pt-BR');
const selecao = 'h-10 w-full rounded-md border bg-white px-2 text-sm dark:border-zinc-700 dark:bg-zinc-900';

async function lerJson(r: Response) {
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.message || d.error || `Erro ${r.status}`);
  return d;
}
const enviar = (dados: object) =>
  fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dados) }).then(lerJson);

/** Escolhe várias marcas ou grupos digitando parte do nome. */
const Escolher: React.FC<{ rotulo: string; tipo: 'marcas' | 'grupos' | 'funcoes'; valor: Opcao[]; mudar: (v: Opcao[]) => void }> = ({ rotulo, tipo, valor, mudar }) => {
  const [texto, setTexto] = useState('');
  const [opcoes, setOpcoes] = useState<Opcao[] | null>(null);
  useEffect(() => {
    if (texto.trim().length < 2) { setOpcoes(null); return; }
    let vivo = true;
    const t = setTimeout(() => {
      fetch(`${API}?opcoes=${tipo}&texto=${encodeURIComponent(texto.trim())}`).then(lerJson)
        .then((d) => vivo && setOpcoes(d.opcoes)).catch(() => vivo && setOpcoes([]));
    }, 250);
    return () => { vivo = false; clearTimeout(t); };
  }, [texto, tipo]);
  const livres = opcoes?.filter((o) => !valor.some((v) => v.cod === o.cod));
  const incluir = (o: Opcao) => { mudar([...valor, o]); setTexto(''); };
  return (
    <div className="relative text-sm" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpcoes(null); }}>
      <label>{rotulo}
        <Input className="h-10" autoComplete="off" placeholder="Digite parte do nome" value={texto} onChange={(e) => setTexto(e.target.value.toUpperCase())}
          onKeyDown={(e) => { if (e.key === 'Enter' && livres?.length) { e.preventDefault(); incluir(livres[0]); } if (e.key === 'Escape') setOpcoes(null); }} />
      </label>
      {livres && (
        <div className="absolute z-20 mt-1 max-h-60 w-full min-w-[220px] overflow-auto rounded-md border bg-white shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
          {livres.length === 0 && <div className="px-3 py-2 text-gray-600 dark:text-gray-300">Nada encontrado.</div>}
          {livres.map((o) => (
            <button key={o.cod} type="button" onClick={() => incluir(o)} className="block w-full px-3 py-2 text-left hover:bg-blue-50 dark:hover:bg-zinc-800">{o.nome}</button>
          ))}
        </div>
      )}
      {valor.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1">
          {valor.map((v) => (
            <span key={v.cod} className="inline-flex items-center rounded-full bg-blue-100 pl-2 text-xs font-semibold text-blue-900 dark:bg-blue-900/40 dark:text-blue-100">
              {v.nome}
              <button type="button" aria-label={`Tirar ${v.nome}`} className="p-1.5" onClick={() => mudar(valor.filter((x) => x.cod !== v.cod))}><X className="h-3 w-3" /></button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

const Montar: React.FC<{
  armazens: { id: number; nome: string }[]; podeBloquear: boolean; podeContar: boolean;
  aoFechar: () => void; aoAbrir: (id: string, itens: number) => void;
}> = ({ armazens, podeBloquear, podeContar, aoFechar, aoAbrir }) => {
  const [armId, setArmId] = useState(armazens[0]?.id ?? 1001);
  const [f, setF] = useState<Filtros>(VAZIO);
  const [pagina, setPagina] = useState(0);
  const [res, setRes] = useState<Resultado | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  /** todos: o filtro inteiro menos `trocados`; senão, só os `trocados` */
  const [todos, setTodos] = useState(false);
  /** produto → linha e o filtro em que foi marcado */
  const [trocados, setTrocados] = useState<Map<string, { linha: Linha; chave: string }>>(new Map());
  const [geral, setGeral] = useState(false);
  const [soMarcados, setSoMarcados] = useState(false);
  const [descricao, setDescricao] = useState('');
  const [bloquear, setBloquear] = useState(false);
  const [salvando, setSalvando] = useState(false);

  const filtros = {
    texto: f.texto, marcas: f.marcas.map((o) => o.cod), grupos: f.grupos.map((o) => o.cod), funcoes: f.funcoes.map((o) => o.cod),
    curvas: f.curvas, local: f.local, diasSemContar: Number(f.diasSemContar) || null, semEstoque: f.semEstoque,
  };
  const chave = JSON.stringify([armId, filtros]);
  const semFiltro = JSON.stringify({ ...f, semEstoque: false }) === JSON.stringify(VAZIO);

  /** Outro filtro: "todos" valia só para o anterior e cai; o que foi marcado um a um continua. */
  const filtrar = (novo: Partial<Filtros>) => {
    setF((a) => ({ ...a, ...novo }));
    setPagina(0);
    setCarregando(true);
    setSoMarcados(false);
    if (todos) recomecar(false);
  };
  /** Zera a escolha: tudo do filtro marcado ou nada marcado. */
  const recomecar = (marcarTodos: boolean, armazemInteiro = false) => {
    setTodos(marcarTodos); setGeral(armazemInteiro); setTrocados(new Map()); setSoMarcados(false); setErro('');
  };

  const { pedirConfirmacao, ConfirmacaoSalvarModal } = useConfirmarSalvar();
  const pedido = useRef(0);
  useEffect(() => {
    const meu = ++pedido.current;
    if (semFiltro && !geral) { setRes(null); setCarregando(false); return; }
    setCarregando(true);
    const t = setTimeout(async () => {
      try {
        const d = await enviar({ acao: 'listar', armId, filtros, pagina });
        if (meu === pedido.current) { setRes(d); setErro(''); }
      } catch (e: any) {
        if (meu === pedido.current) { setRes(null); setErro(e.message); }
      }
      if (meu === pedido.current) setCarregando(false);
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, pagina, geral]);

  const marcado = (c: string) => trocados.has(c) !== todos;
  const trocar = (linhas: Linha[], marcar: boolean) => {
    const novo = new Map(trocados);
    for (const linha of linhas) {
      if (marcar !== todos) novo.set(linha.codprod, { linha, chave });
      else novo.delete(linha.codprod);
    }
    if (novo.size > LIMITE) {
      setErro(`Dá para ${todos ? 'desmarcar' : 'marcar'} até ${num(LIMITE)} produtos um a um. Para mais, use os filtros.`);
      return;
    }
    setErro('');
    setTrocados(novo);
    if (!novo.size) setSoMarcados(false);
  };
  const marcarTodos = () => {
    const deOutra = [...trocados.values()].filter((v) => v.chave !== chave).length;
    if (!deOutra) { recomecar(true); return; }
    pedirConfirmacao(() => recomecar(true), {
      title: 'Marcar todos do filtro', type: 'warning', confirmText: 'Marcar todos', cancelText: 'Cancelar',
      message: `Vai valer só o filtro atual: ${num(deOutra)} produto(s) marcado(s) em outra busca saem da escolha. Deseja continuar?`,
    });
  };
  const linhas = soMarcados ? [...trocados.values()].map((v) => v.linha) : res?.itens ?? [];
  const livres = linhas.filter((i) => !i.ja_aberto);
  const quantos = todos ? Math.max(0, (res?.total ?? 0) - (res?.em_outro ?? 0) - trocados.size) : trocados.size;

  const abrir = async () => {
    setSalvando(true);
    setErro('');
    try {
      const d = await enviar({ acao: 'abrir', armId, descricao, bloquear, ...(todos ? { filtros, excluidos: [...trocados.keys()], geral } : { codprods: [...trocados.keys()] }) });
      aoAbrir(d.id, d.itens);
    } catch (e: any) { setErro(e.message); setSalvando(false); }
  };

  /** Inventário geral ou com bloqueio para venda: confirma antes. */
  const confirmarAbrir = () => {
    if (!todos && !bloquear) { abrir(); return; }
    pedirConfirmacao(abrir, {
      title: geral ? 'Abrir inventário geral' : bloquear ? 'Bloquear para venda' : 'Abrir inventário',
      message: `${num(quantos)} produto(s) entram no inventário${geral ? ' (armazém inteiro)' : todos ? ' (todos do filtro)' : ''}.${bloquear ? ' Nenhum deles poderá ser vendido até ser contado.' : ''} Deseja continuar?`,
      type: bloquear ? 'danger' : 'warning', confirmText: bloquear ? 'Abrir e bloquear' : 'Abrir', cancelText: 'Cancelar',
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col rounded-lg border bg-white dark:border-zinc-700 dark:bg-zinc-900">
      <div className="flex items-center gap-3 border-b p-3 dark:border-zinc-700">
        <Button variant="outline" size="sm" disabled={salvando} onClick={aoFechar}><ArrowLeft className="mr-1 h-4 w-4" />Voltar</Button>
        <h2 className="text-lg font-bold">O que será contado?</h2>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        <div className="grid gap-3 border-b p-3 text-sm dark:border-zinc-700 sm:grid-cols-2 lg:grid-cols-4">
          <label>Referência, descrição ou código
            <Input autoFocus className="h-10" maxLength={80} autoComplete="off" value={f.texto} onChange={(e) => filtrar({ texto: e.target.value.toUpperCase() })} />
          </label>
          <Escolher rotulo="Marca" tipo="marcas" valor={f.marcas} mudar={(marcas) => filtrar({ marcas })} />
          <Escolher rotulo="Grupo de produto" tipo="grupos" valor={f.grupos} mudar={(grupos) => filtrar({ grupos })} />
          <Escolher rotulo="Grupo de função" tipo="funcoes" valor={f.funcoes} mudar={(funcoes) => filtrar({ funcoes })} />
          <label>Localização (começa com)
            <Input className="h-10" maxLength={15} autoComplete="off" placeholder="Ex.: DP1-P1/23" value={f.local} onChange={(e) => filtrar({ local: e.target.value.toUpperCase() })} />
          </label>
          <label>Última contagem
            <select className={selecao} value={f.diasSemContar} onChange={(e) => filtrar({ diasSemContar: e.target.value })}>
              <option value="">Qualquer data</option>
              {[30, 90, 180, 365].map((d) => <option key={d} value={d}>Não contado há mais de {d} dias</option>)}
            </select>
          </label>
          <fieldset>
            <legend>Curva ABC</legend>
            <div className="flex h-10 items-center gap-4">
              {['A', 'B', 'C', 'D'].map((c) => (
                <label key={c} className="flex items-center gap-1.5">
                  <input type="checkbox" className="h-4 w-4" checked={f.curvas.includes(c)}
                    onChange={(e) => filtrar({ curvas: e.target.checked ? [...f.curvas, c] : f.curvas.filter((x) => x !== c) })} />{c}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex items-end gap-3">
            {armazens.length > 1 && (
              <label className="min-w-0 flex-1">Armazém
                <select className={selecao} value={armId} onChange={(e) => { setArmId(Number(e.target.value)); setPagina(0); recomecar(false); }}>
                  {armazens.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
                </select>
              </label>
            )}
            <Button variant="outline" className="h-10" disabled={semFiltro && !f.semEstoque} onClick={() => filtrar(VAZIO)}>Limpar filtros</Button>
          </div>
          <label className="flex items-center gap-2 sm:col-span-2">
            <input type="checkbox" className="h-4 w-4" checked={f.semEstoque} onChange={(e) => filtrar({ semEstoque: e.target.checked })} />
            Incluir produtos com estoque zero no sistema
          </label>
        </div>

        {!res && !soMarcados ? (
          <div className="flex flex-col items-center gap-3 p-10 text-center text-sm text-gray-700 dark:text-gray-300">
            {carregando ? <Loader2 className="h-6 w-6 animate-spin" /> : (
              <>
                <p>Use um ou mais filtros acima para listar os produtos.</p>
                {trocados.size > 0
                  ? <Button variant="outline" onClick={() => setSoMarcados(true)}>Ver os {num(trocados.size)} marcados</Button>
                  : <Button variant="outline" onClick={() => recomecar(true, true)}>Inventário geral: armazém inteiro</Button>}
              </>
            )}
          </div>
        ) : (
        <>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3 text-sm" aria-live="polite">
          <span>
            {soMarcados ? <b>Produtos marcados</b> : (
              <>
                <b>{num(res?.total ?? 0)}</b> produto(s) {geral ? 'no armazém inteiro' : 'no filtro'}
                {!!res?.em_outro && `; ${num(res.em_outro)} já estão em outro inventário aberto`}
              </>
            )}
            {' · '}<b className="text-blue-700 dark:text-blue-300">{num(quantos)} marcado(s)</b>
            {carregando && <Loader2 className="ml-2 inline h-4 w-4 animate-spin" />}
          </span>
          <span className="ml-auto flex flex-wrap gap-2">
            {!todos && trocados.size > 0 && (
              <Button size="sm" variant="outline" onClick={() => setSoMarcados(!soMarcados)}>{soMarcados ? 'Voltar à busca' : 'Ver marcados'}</Button>
            )}
            {!soMarcados && !geral && (
              <Button size="sm" variant="outline" disabled={carregando || !res?.total || (todos && !trocados.size)} onClick={marcarTodos}>Marcar todos do filtro ({num((res?.total ?? 0) - (res?.em_outro ?? 0))})</Button>
            )}
            <Button size="sm" variant="outline" disabled={!quantos} onClick={() => recomecar(false)}>Desmarcar todos</Button>
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className={`w-full text-xs ${carregando ? 'opacity-60' : ''}`}>
            <thead className="bg-blue-600 text-white">
              <tr>
                <th className="w-10 p-2">
                  <input type="checkbox" className="h-4 w-4 align-middle" aria-label="Marcar esta página" disabled={!livres.length}
                    checked={livres.length > 0 && livres.every((i) => marcado(i.codprod))} onChange={(e) => { if (todos && !e.target.checked) recomecar(false); else trocar(livres, e.target.checked); }} />
                </th>
                {['Referência', 'Descrição', 'Marca', 'Grupo', 'Localização', 'Curva', 'Última contagem'].map((c) => (
                  <th key={c} className="whitespace-nowrap p-2 text-left">{c}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-zinc-700">
              {linhas.map((i) => (
                <tr key={i.codprod} className={i.ja_aberto ? 'text-gray-500' : 'cursor-pointer hover:bg-gray-50 dark:hover:bg-zinc-800'}
                  onClick={() => { if (!i.ja_aberto) trocar([i], !marcado(i.codprod)); }}>
                  <td className="p-2 text-center">
                    {!i.ja_aberto && (
                      <input type="checkbox" className="h-4 w-4 align-middle" aria-label={`Marcar ${i.ref}`} checked={marcado(i.codprod)}
                        onClick={(e) => e.stopPropagation()} onChange={(e) => trocar([i], e.target.checked)} />
                    )}
                  </td>
                  <td className="whitespace-nowrap p-2"><b>{i.ref || i.codprod}</b><div className="text-gray-500">{i.codprod}</div></td>
                  <td className="min-w-[220px] p-2">{i.descr}{i.ja_aberto && <div className="font-semibold">Já está em outro inventário aberto</div>}</td>
                  <td className="p-2">{i.marca}</td>
                  <td className="p-2">{i.grupo}</td>
                  <td className="whitespace-nowrap p-2">{i.local || '-'}</td>
                  <td className="p-2">{i.curva}</td>
                  <td className="whitespace-nowrap p-2">{i.ultima || 'Nunca'}</td>
                </tr>
              ))}
              {!linhas.length && <tr><td colSpan={8} className="p-6 text-center text-gray-600 dark:text-gray-300">Nenhum produto com esse filtro.</td></tr>}
            </tbody>
          </table>
        </div>
        {res && !soMarcados && res.paginas > 1 && (
          <div className="flex items-center justify-center gap-3 p-2 text-sm">
            <Button size="sm" variant="outline" aria-label="Página anterior" disabled={pagina === 0 || carregando} onClick={() => setPagina(pagina - 1)}><ChevronLeft className="h-4 w-4" /></Button>
            Página {num(pagina + 1)} de {num(res.paginas)}
            <Button size="sm" variant="outline" aria-label="Próxima página" disabled={pagina + 1 >= res.paginas || carregando} onClick={() => setPagina(pagina + 1)}><ChevronRight className="h-4 w-4" /></Button>
          </div>
        )}
        </>
        )}
      </div>

      <div className="space-y-2 border-t p-3 dark:border-zinc-700">
        {erro && <div role="alert" className="rounded-md border border-red-300 bg-red-50 p-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">{erro}</div>}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <Input className="h-11 w-full sm:w-72" maxLength={120} aria-label="Nome do inventário" placeholder="Nome do inventário (opcional)" value={descricao} onChange={(e) => setDescricao(e.target.value)} />
          {podeBloquear && (
            <label className="flex flex-1 items-center gap-2">
              <input type="checkbox" className="h-5 w-5 flex-none" checked={bloquear} onChange={(e) => setBloquear(e.target.checked)} />
              <span><b>Bloquear para venda até contar.</b> Cada produto volta a vender quando a contagem dele termina.</span>
            </label>
          )}
          <Button className="ml-auto h-11 w-full bg-blue-600 px-6 text-base text-white hover:bg-blue-700 sm:w-auto" disabled={salvando || (todos && carregando) || !quantos} onClick={confirmarAbrir}>
            {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {podeContar ? 'Abrir e contar' : 'Abrir inventário'} ({num(quantos)})
          </Button>
        </div>
      </div>
      {ConfirmacaoSalvarModal}
    </div>
  );
};

export default Montar;
