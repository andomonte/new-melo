/**
 * Estoque › Inventário. Aba Contar (Contar.tsx): só para quem está marcado em "Quem pode contar".
 * Montar.tsx: filtro avançado para abrir o inventário. As outras abas acompanham o andamento,
 * bloqueiam/liberam para venda e mostram as contagens. Regras: src/lib/estoque/inventarioPainel.ts.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import Contar from './Contar';
import Montar from './Montar';
import Relatorios, { type RelatorioAberto } from './Relatorios';
import { BarChart3, ClipboardList, Lock, LockOpen, Plus, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useConfirmarSalvar } from '@/hooks/useConfirmarSalvar';
import { mostrarAlerta } from '@/components/common/AlertaCentralGlobal';

type Tipo = 'PRODUTOS' | 'LOCALIZACAO' | 'MARCA' | 'GERAL';
interface Inventario {
  id: string; tipo: Tipo; descricao: string; situacao: 'A' | 'F' | 'C'; bloquear_venda: boolean; armazem: string; criado_por: string;
  criado_em: number; encerrado_em: number | null; total: number; contados: number; contando: number; com_diferenca: number; bloqueados: number;
}
interface Item {
  id: string; codprod: string; ref: string; descr: string; armazem: string; situacao: string; locacao: string | null; inventario: string | null;
  bloqueado: boolean; nome: string | null; metodo: string | null; contada: number | null; esperado: number | null; ajuste: number | null; valor_ajuste: number | null;
  bloqueado_em: number | null; inicio: number | null; fim: number | null; total: number;
}
interface Usuario { login: string; pode_contar: boolean; pode_recontar: boolean; origem: string; atualizado_por: string | null; sem_login: boolean }
interface Painel {
  usuarios: Usuario[];
  inventarios: Inventario[]; bloqueados: Item[]; contando: Item[]; contados: Item[]; totalBloqueados: number;
  armazens: { id: number; nome: string }[]; pode: { abrir: boolean; bloquear: boolean; usuarios: boolean; contar: boolean };
}

const API = '/api/estoque/inventario';
const num = (v: unknown) => (Number(v) || 0).toLocaleString('pt-BR');
const moeda = (v: unknown) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const sinal = (v: number) => (v > 0 ? '+' : '') + num(v);
const quando = (t: number | null) => (t ? new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '-');
const TIPOS: Record<Tipo, string> = { LOCALIZACAO: 'Localização', MARCA: 'Marca', PRODUTOS: 'Produtos', GERAL: 'Geral' };
const SITUACAO = {
  A: { texto: 'Aberto', cor: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300' },
  F: { texto: 'Encerrado', cor: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300' },
  C: { texto: 'Cancelado', cor: 'bg-gray-200 text-gray-700 dark:bg-zinc-700 dark:text-zinc-300' },
};

async function lerJson(r: Response) {
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.message || d.error || `Erro ${r.status}`);
  return d;
}
const enviar = (dados: Record<string, unknown>) =>
  fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dados) }).then(lerJson);

const Tabela: React.FC<{ colunas: string[]; vazio: string; children: React.ReactNode[] }> = ({ colunas, vazio, children }) => (
  <div className="flex-1 overflow-auto">
    <table className="w-full text-xs">
      <thead className="sticky top-0 bg-blue-600 text-white">
        <tr>{colunas.map((c, i) => <th key={c || i} className="whitespace-nowrap p-2 text-left">{c}</th>)}</tr>
      </thead>
      <tbody className="divide-y divide-gray-200 dark:divide-zinc-700">
        {children.length ? children : <tr><td colSpan={colunas.length} className="p-6 text-center text-gray-500">{vazio}</td></tr>}
      </tbody>
    </table>
  </div>
);
const Produto: React.FC<{ i: Item }> = ({ i }) => (
  <td className="p-2"><div className="font-semibold">{i.ref || i.codprod}</div><div className="text-gray-500">{i.codprod} · {i.descr}</div></td>
);

/** Aba "Quem pode contar": no Delphi, a tela Controle de Usuário (CONTROLE_USUARIO_INV). */
const UsuariosContagem: React.FC<{
  usuarios: Usuario[]; ocupado: boolean; aoMarcar: (u: { login: string; contar: boolean; recontar: boolean }) => void;
}> = ({ usuarios, ocupado, aoMarcar }) => {
  const [busca, setBusca] = useState('');
  const [logins, setLogins] = useState<string[] | null>(null);
  useEffect(() => {
    if (busca.trim().length < 2) { setLogins(null); return; }
    let vivo = true;
    const t = setTimeout(() => {
      fetch(`${API}?logins=${encodeURIComponent(busca.trim())}`).then(lerJson).then((d) => vivo && setLogins(d.logins))
        .catch((e) => mostrarAlerta({ titulo: 'Inventário', mensagem: e.message }));
    }, 300);
    return () => { vivo = false; clearTimeout(t); };
  }, [busca]);
  return (
    <>
      <div className="space-y-2 p-3 text-sm">
        <p>Só quem está marcado vê a aba Contar ao entrar no sistema.</p>
        <label className="block max-w-sm">Liberar outro usuário
          <Input placeholder="Digite parte do usuário" value={busca} onChange={(e) => setBusca(e.target.value.toUpperCase())} />
        </label>
        {logins && (
          <div className="flex flex-wrap gap-1">
            {logins.length === 0 && <span className="text-gray-500">Nenhum usuário encontrado fora da lista.</span>}
            {logins.map((l) => (
              <Button key={l} size="sm" variant="outline" className="h-7" disabled={ocupado}
                onClick={() => { aoMarcar({ login: l, contar: true, recontar: false }); setBusca(''); }}><Plus className="mr-1 h-3 w-3" />{l}</Button>
            ))}
          </div>
        )}
      </div>
      <Tabela colunas={['Usuário', 'Pode contar', 'Pode recontar (contado há menos de 30 dias)', 'Origem', 'Alterado por']} vazio="Ninguém liberado para contar nesta filial.">
        {usuarios.map((u) => (
          <tr key={u.login} className="hover:bg-gray-50 dark:hover:bg-zinc-800">
            <td className="p-2 font-semibold">{u.login}
              {u.sem_login && <div className="font-normal text-amber-700 dark:text-amber-300">Sem usuário no web: crie o acesso para poder contar</div>}
            </td>
            <td className="p-2">
              <input type="checkbox" className="h-4 w-4" aria-label={`${u.login} pode contar`} checked={u.pode_contar} disabled={ocupado}
                onChange={(e) => aoMarcar({ login: u.login, contar: e.target.checked, recontar: u.pode_recontar })} />
            </td>
            <td className="p-2">
              <input type="checkbox" className="h-4 w-4" aria-label={`${u.login} pode recontar`} checked={u.pode_recontar} disabled={ocupado || !u.pode_contar}
                onChange={(e) => aoMarcar({ login: u.login, contar: true, recontar: e.target.checked })} />
            </td>
            <td className="p-2">{u.origem === 'DELPHI' ? 'Delphi' : 'Web'}</td>
            <td className="p-2">{u.atualizado_por}</td>
          </tr>
        ))}
      </Tabela>
    </>
  );
};

type Aba = 'contar' | 'inventarios' | 'bloqueados' | 'contagens' | 'relatorios' | 'usuarios';

const InventarioPainel: React.FC = () => {
  const { pedirConfirmacao, ConfirmacaoSalvarModal } = useConfirmarSalvar();
  const [dados, setDados] = useState<Painel | null>(null);
  const [aba, setAba] = useState<Aba | null>(null);
  const [montando, setMontando] = useState(false);
  /** inventário recém-aberto: a aba Contar já entra nele */
  const [recente, setRecente] = useState<string | null>(null);
  const [relatorio, setRelatorio] = useState<RelatorioAberto>({ slug: 'inventariados' });
  const [carregando, setCarregando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState('');

  const carregar = useCallback(async (silencioso = false) => {
    if (!silencioso) setCarregando(true);
    try { setDados(await fetch(API, { cache: 'no-store' }).then(lerJson)); } catch (e: any) {
      if (!silencioso) mostrarAlerta({ titulo: 'Inventário', mensagem: e.message });
    } finally { if (!silencioso) setCarregando(false); }
  }, []);
  useEffect(() => {
    carregar();
  }, [carregar]);
  // nas abas Contar e Relatórios o painel fica parado: não precisam dele
  const atual: Aba = aba ?? (dados?.pode.contar ? 'contar' : 'inventarios');
  useEffect(() => {
    if (atual === 'contar' || atual === 'relatorios') return;
    const t = setInterval(() => carregar(true), 15_000);
    return () => clearInterval(t);
  }, [carregar, atual]);

  const executar = async (corpo: Record<string, unknown>, ok: (d: any) => string) => {
    setOcupado(true);
    setAviso('');
    try { setAviso(ok(await enviar(corpo))); } catch (e: any) {
      mostrarAlerta({ titulo: 'Inventário', mensagem: e.message, tipo: 'danger' });
    } finally { setOcupado(false); carregar(true); }
  };
  const montar = () => { setAviso(''); setMontando(true); };
  const encerrar = (v: Inventario) => pedirConfirmacao(
    () => executar({ acao: 'encerrar', id: v.id }, (d) => `${v.descricao} encerrado: ${num(d.contados)} contado(s), ${num(d.semContar)} sem contar.`),
    {
      title: 'Encerrar inventário', type: 'warning', confirmText: 'Sim, encerrar',
      message: `Encerrar "${v.descricao}"? ${num(v.contados)} produto(s) contados ficam gravados. ${num(v.total - v.contados)} sem contar saem da lista e voltam a vender.`,
    },
  );
  const bloquear = (v: Inventario, b: boolean) => pedirConfirmacao(
    () => executar({ acao: 'bloquear', id: v.id, bloquear: b }, (d) => `${num(d.itens)} produto(s) ${b ? 'bloqueados para' : 'liberados para'} venda.`),
    {
      title: b ? 'Bloquear para venda' : 'Liberar para venda', type: 'warning', confirmText: b ? 'Sim, bloquear' : 'Sim, liberar',
      message: b
        ? `Bloquear para venda os ${num(v.total - v.contados)} produto(s) que faltam contar em "${v.descricao}"? Ninguém consegue vender esses produtos até a contagem deles terminar.`
        : `Liberar para venda os ${num(v.bloqueados)} produto(s) de "${v.descricao}"? A contagem continua.`,
    },
  );

  const abas: { id: Aba; nome: string; n?: number }[] = [
    ...(dados?.pode.contar ? [{ id: 'contar' as const, nome: 'Contar' }] : []),
    { id: 'inventarios' as const, nome: 'Inventários', n: dados?.inventarios.filter((i) => i.situacao === 'A').length },
    { id: 'bloqueados' as const, nome: 'Bloqueados para venda', n: dados?.totalBloqueados },
    { id: 'contagens' as const, nome: 'Contagens', n: dados?.contando.length },
    { id: 'relatorios' as const, nome: 'Relatórios' },
    ...(dados?.pode.usuarios ? [{ id: 'usuarios' as const, nome: 'Quem pode contar', n: dados.usuarios.filter((u) => u.pode_contar).length }] : []),
  ];

  return (
    <div className="flex h-full flex-col gap-3 overflow-auto p-4 text-black dark:text-gray-50">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto flex items-center gap-2 text-xl font-bold"><ClipboardList className="h-5 w-5" /> Inventário</h1>
        {atual !== 'contar' && atual !== 'relatorios' && !montando && (
          <Button variant="outline" size="sm" onClick={() => carregar()} disabled={carregando}>
            <RefreshCw className={`mr-1 h-4 w-4 ${carregando ? 'animate-spin' : ''}`} /> Atualizar
          </Button>
        )}
        {dados?.pode.abrir && !montando && (
          <Button size="sm" className="bg-blue-600 text-white hover:bg-blue-700" onClick={montar}><Plus className="mr-1 h-4 w-4" /> Abrir inventário</Button>
        )}
      </div>

      {aviso && (
        <div role="status" className="rounded-md border border-green-300 bg-green-50 p-2 text-sm text-green-800 dark:bg-green-900/30 dark:text-green-200">{aviso}</div>
      )}

      {montando && dados ? (
        <Montar armazens={dados.armazens} podeBloquear={dados.pode.bloquear} podeContar={dados.pode.contar} aoFechar={() => setMontando(false)}
          aoAbrir={(id, n) => {
            setMontando(false);
            setRecente(id);
            setAba(dados.pode.contar ? 'contar' : 'inventarios');
            setAviso(`Inventário aberto com ${num(n)} produto(s).`);
            carregar(true);
          }} />
      ) : (
      <div className="flex min-h-0 flex-1 flex-col rounded-lg border bg-white dark:border-zinc-700 dark:bg-zinc-900">
        <div role="tablist" className="flex flex-none gap-1 overflow-x-auto border-b p-2 dark:border-zinc-700">
          {abas.map((a) => (
            <button key={a.id} role="tab" aria-selected={atual === a.id} onClick={() => { setAba(a.id); setRecente(null); if (a.id !== 'contar') carregar(true); }}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-semibold ${atual === a.id ? 'bg-blue-600 text-white' : 'text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-zinc-800'}`}>
              {a.nome}{a.n ? ` (${num(a.n)})` : ''}
            </button>
          ))}
        </div>

        {atual === 'contar' && dados && <Contar inicial={recente} aoMontar={dados.pode.abrir ? montar : undefined} />}
        {atual === 'inventarios' && (
          <Tabela colunas={['Inventário', 'Armazém', 'Aberto por', 'Andamento', 'Com diferença', 'Venda', 'Situação', '']}
            vazio={dados ? 'Nenhum inventário aberto ainda.' : 'Carregando...'}>
            {(dados?.inventarios ?? []).map((v) => (
              <tr key={v.id} className="align-top hover:bg-gray-50 dark:hover:bg-zinc-800">
                <td className="p-2"><div className="font-semibold">{v.descricao}</div><div className="text-gray-500">Nº {v.id} · {TIPOS[v.tipo]}</div></td>
                <td className="p-2">{v.armazem}</td>
                <td className="p-2">{v.criado_por}<div className="text-gray-500">{quando(v.criado_em)}</div></td>
                <td className="min-w-[150px] p-2">
                  <div className="h-2 overflow-hidden rounded-full bg-gray-200 dark:bg-zinc-700">
                    <div className="h-full bg-green-600" style={{ width: `${v.total ? (100 * v.contados) / v.total : 0}%` }} />
                  </div>
                  <div className="mt-1 tabular-nums">{num(v.contados)} de {num(v.total)}{v.contando > 0 && ` · ${num(v.contando)} em contagem`}</div>
                </td>
                <td className="p-2 tabular-nums">{num(v.com_diferenca)}</td>
                <td className="p-2">{v.bloqueados > 0 ? <span className="font-semibold text-amber-700 dark:text-amber-300">{num(v.bloqueados)} bloqueado(s)</span> : 'Liberada'}</td>
                <td className="p-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${SITUACAO[v.situacao].cor}`}>{SITUACAO[v.situacao].texto}</span></td>
                <td className="whitespace-nowrap p-2 text-right">
                  {v.contados > 0 && (
                    <Button size="sm" variant="outline" className="mr-1 h-7"
                      onClick={() => { setRelatorio({ slug: 'resultado', iniciais: { inventario: v.id } }); setAba('relatorios'); }}>
                      <BarChart3 className="mr-1 h-3 w-3" />Resultado
                    </Button>
                  )}
                  {v.situacao === 'A' && dados?.pode.bloquear && (
                    <>
                      {v.bloqueados < v.total - v.contados && (
                        <Button size="sm" variant="outline" className="mr-1 h-7" disabled={ocupado} onClick={() => bloquear(v, true)}><Lock className="mr-1 h-3 w-3" />Bloquear venda</Button>
                      )}
                      {v.bloqueados > 0 && (
                        <Button size="sm" variant="outline" className="mr-1 h-7" disabled={ocupado} onClick={() => bloquear(v, false)}><LockOpen className="mr-1 h-3 w-3" />Liberar venda</Button>
                      )}
                    </>
                  )}
                  {v.situacao === 'A' && dados?.pode.abrir && (
                    <Button size="sm" variant="outline" className="h-7" disabled={ocupado} onClick={() => encerrar(v)}>Encerrar</Button>
                  )}
                </td>
              </tr>
            ))}
          </Tabela>
        )}

        {atual === 'bloqueados' && (
          <>
            {(dados?.totalBloqueados ?? 0) > 200 && <div className="p-2 text-xs text-gray-600 dark:text-gray-300">Mostrando os 200 mais antigos de {num(dados!.totalBloqueados)}.</div>}
            <Tabela colunas={['Produto', 'Armazém', 'Localização', 'Inventário', 'Bloqueado desde', 'Situação', '']} vazio="Nenhum produto bloqueado para venda.">
              {(dados?.bloqueados ?? []).map((i) => (
                <tr key={i.id} className="hover:bg-gray-50 dark:hover:bg-zinc-800">
                  <Produto i={i} />
                  <td className="p-2">{i.armazem}</td>
                  <td className="p-2">{i.locacao || '-'}</td>
                  <td className="p-2">{i.inventario || 'Contagem avulsa'}</td>
                  <td className="whitespace-nowrap p-2">{quando(i.bloqueado_em)}</td>
                  <td className="p-2">{i.situacao === 'CONTANDO' ? `Em contagem com ${i.nome}` : 'A contar'}</td>
                  <td className="p-2 text-right">
                    {dados?.pode.bloquear && (
                      <Button size="sm" variant="outline" className="h-7" disabled={ocupado}
                        onClick={() => executar({ acao: 'bloquear-item', id: i.id, bloquear: false }, () => `${i.ref} liberado para venda.`)}>
                        <LockOpen className="mr-1 h-3 w-3" />Liberar
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </Tabela>
          </>
        )}

        {atual === 'contagens' && (
          <Tabela colunas={['Produto', 'Armazém', 'Inventário', 'Contado por', 'Quando', 'Esperado', 'Contado', 'Ajuste', 'Ajuste em R$ (custo)', '']} vazio="Nenhuma contagem ainda.">
            {[...(dados?.contando ?? []), ...(dados?.contados ?? [])].map((i) => {
              const aberta = i.situacao === 'CONTANDO';
              return (
                <tr key={i.id} className="hover:bg-gray-50 dark:hover:bg-zinc-800">
                  <Produto i={i} />
                  <td className="p-2">{i.armazem}</td>
                  <td className="p-2">{i.inventario || 'Avulsa'}</td>
                  <td className="p-2">{i.nome}</td>
                  <td className="whitespace-nowrap p-2">{aberta ? `Desde ${quando(i.inicio)}` : quando(i.fim)}</td>
                  <td className="p-2 tabular-nums">{aberta ? '-' : num(i.esperado)}</td>
                  <td className="p-2 tabular-nums">{aberta ? 'contando' : num(i.contada)}</td>
                  <td className={`p-2 tabular-nums ${i.ajuste ? 'font-semibold text-amber-700 dark:text-amber-300' : ''}`}>{aberta ? '-' : sinal(i.ajuste ?? 0)}</td>
                  <td className="p-2 tabular-nums">{aberta ? '-' : moeda(i.valor_ajuste)}</td>
                  <td className="p-2 text-right">
                    {aberta && dados?.pode.abrir && (
                      <Button size="sm" variant="outline" className="h-7" disabled={ocupado}
                        onClick={() => pedirConfirmacao(
                          () => executar({ acao: 'liberar-contagem', id: i.id }, () => `Contagem de ${i.ref} solta.`),
                          { title: 'Soltar contagem', type: 'warning', confirmText: 'Sim, soltar', message: `Descartar o que ${i.nome} já contou de ${i.ref}? O produto fica livre para outra pessoa contar.` },
                        )}>Soltar</Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </Tabela>
        )}

        {atual === 'relatorios' && <Relatorios aberto={relatorio} aoEscolher={setRelatorio} />}

        {atual === 'usuarios' && dados && (
          <UsuariosContagem usuarios={dados.usuarios} ocupado={ocupado}
            aoMarcar={(u) => executar({ acao: 'usuario', ...u }, () => `${u.login}: ${!u.contar ? 'não conta mais' : u.recontar ? 'pode contar e recontar' : 'pode contar'}.`)} />
        )}
      </div>
      )}
      {ConfirmacaoSalvarModal}
    </div>
  );
};

/**
 * O menu monta cada tela duas vezes (computador e celular) e esconde uma. Aqui só a visível roda:
 * duas contagens abertas disputariam o leitor e fariam as consultas em dobro.
 */
const InventarioVisivel: React.FC = () => {
  const ref = useRef<HTMLDivElement>(null);
  const [visivel, setVisivel] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const o = new ResizeObserver(() => setVisivel(el.offsetWidth > 0));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return <div ref={ref} className="h-full w-full min-w-0">{visivel && <InventarioPainel />}</div>;
};

export default InventarioVisivel;
