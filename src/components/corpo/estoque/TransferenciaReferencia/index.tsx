/**
 * Estoque › Transferência por Referência (porte do Delphi frmTransferenciadeReferencia).
 *
 * Tira a quantidade do produto de ORIGEM e põe no produto de DESTINO (mesma peça, referência
 * diferente), com duas NF-e (saída 5949 do origem e entrada 1949 do destino) e a entrada
 * automática do destino. Regras e documentos: src/lib/estoque/transferenciaReferencia.ts.
 */
import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ArrowRight, Loader2, Play, RefreshCw, Repeat, Search, Undo2 } from 'lucide-react';
import { AuthContext } from '@/contexts/authContexts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useConfirmarSalvar } from '@/hooks/useConfirmarSalvar';
import { mostrarAlerta } from '@/components/common/AlertaCentralGlobal';

interface Produto {
  codprod: string;
  ref: string;
  descr: string;
  marca: string;
  prcompra: number;
  bloqueado: boolean;
  disponivel: number;
}

interface Armazem {
  arm_id: number;
  arm_descricao: string;
}

interface Transf {
  id: number;
  criado_em: string;
  usuario: string;
  qtd: number;
  arm_descricao: string;
  codprod_origem: string;
  ref_origem: string;
  descr_origem: string;
  codprod_destino: string;
  ref_destino: string;
  descr_destino: string;
  prunit_origem: number;
  prunit_destino: number;
  codvenda: string;
  codint: string;
  codent: string | null;
  codfat_saida: string;
  codfat_entrada: string;
  nf_saida: string | null;
  nf_entrada: string | null;
  status: string;
  mensagem: string | null;
  desfeita_em: string | null;
  desfeita_por: string | null;
  motivo_desfazer: string | null;
}

const API = '/api/estoque/transferencia-referencia';
const moeda = (v: unknown) =>
  (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (v: unknown) => (Number(v) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 4 });

const STATUS: Record<string, { texto: string; cor: string }> = {
  FATURADA: { texto: 'Aguardando NF de saída', cor: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' },
  SAIDA_AUTORIZADA: { texto: 'Aguardando NF de entrada', cor: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' },
  ENTRADA_AUTORIZADA: { texto: 'Aguardando entrada', cor: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' },
  CONCLUIDA: { texto: 'Concluída', cor: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300' },
  ESTORNADA: { texto: 'Estornada', cor: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300' },
  DESFEITA: { texto: 'Desfeita', cor: 'bg-gray-200 text-gray-700 dark:bg-zinc-700 dark:text-zinc-300' },
};
const pendente = (s: string) => s === 'FATURADA' || s === 'SAIDA_AUTORIZADA' || s === 'ENTRADA_AUTORIZADA';

async function lerJson(r: Response) {
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.message || d.error || `Erro ${r.status}`);
  return d;
}

/** Campo de busca de produto (código, referência ou descrição) com lista de resultados. */
const BuscaProduto: React.FC<{
  titulo: string;
  armId: number;
  produto: Produto | null;
  onSelecionar: (p: Produto | null) => void;
  autoFocus?: boolean;
}> = ({ titulo, armId, produto, onSelecionar, autoFocus }) => {
  const [texto, setTexto] = useState('');
  const [lista, setLista] = useState<Produto[]>([]);
  const [aberta, setAberta] = useState(false);
  const [buscando, setBuscando] = useState(false);
  const [ativo, setAtivo] = useState(0);
  const seq = useRef(0);

  const buscar = useCallback(
    async (t: string) => {
      const s = ++seq.current;
      if (t.trim().length < 2) {
        setLista([]);
        return;
      }
      setBuscando(true);
      try {
        const d = await lerJson(await fetch(`${API}/produtos?busca=${encodeURIComponent(t.trim())}&armId=${armId}`));
        if (s !== seq.current) return;
        setLista(d.produtos || []);
        setAtivo(0);
        setAberta(true);
      } catch (e: any) {
        if (s === seq.current) mostrarAlerta({ titulo: 'Busca de produto', mensagem: e.message });
      } finally {
        if (s === seq.current) setBuscando(false);
      }
    },
    [armId],
  );

  // armazém mudou: atualiza o disponível do produto escolhido
  useEffect(() => {
    if (!produto) return;
    let vivo = true;
    fetch(`${API}/produtos?busca=${encodeURIComponent(produto.codprod)}&armId=${armId}`)
      .then(lerJson)
      .then((d) => {
        const p = (d.produtos || []).find((x: Produto) => x.codprod === produto.codprod);
        if (vivo && p && p.disponivel !== produto.disponivel) onSelecionar(p);
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [armId]);

  const escolher = (p: Produto) => {
    onSelecionar(p);
    setTexto('');
    setLista([]);
    setAberta(false);
  };

  return (
    <div className="rounded-lg border bg-white p-3 dark:bg-zinc-900 dark:border-zinc-700">
      <div className="mb-2 text-sm font-semibold text-blue-700 dark:text-blue-300">{titulo}</div>
      <div className="relative">
        <div className="flex gap-2">
          <Input
            autoFocus={autoFocus}
            value={texto}
            placeholder="Código, referência ou descrição (Enter para buscar)"
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (aberta && lista[ativo]) escolher(lista[ativo]);
                else buscar(texto);
              } else if (e.key === 'ArrowDown' && aberta) {
                e.preventDefault();
                setAtivo((i) => Math.min(i + 1, lista.length - 1));
              } else if (e.key === 'ArrowUp' && aberta) {
                e.preventDefault();
                setAtivo((i) => Math.max(i - 1, 0));
              } else if (e.key === 'Escape') {
                setAberta(false);
              }
            }}
          />
          <Button variant="outline" onClick={() => buscar(texto)} disabled={buscando} title="Buscar">
            {buscando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
          </Button>
        </div>
        {aberta && (
          <div className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-md border bg-white shadow-lg dark:bg-zinc-800 dark:border-zinc-700">
            {lista.length === 0 ? (
              <div className="p-3 text-sm text-gray-500">Nenhum produto encontrado.</div>
            ) : (
              lista.map((p, i) => (
                <button
                  key={p.codprod}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    escolher(p);
                  }}
                  className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs ${
                    i === ativo ? 'bg-blue-100 dark:bg-blue-900/50' : 'hover:bg-gray-100 dark:hover:bg-zinc-700'
                  }`}
                >
                  <span className="w-14 font-mono">{p.codprod}</span>
                  <span className="w-36 truncate font-semibold">{p.ref}</span>
                  <span className="flex-1 truncate">{p.descr}</span>
                  <span className="w-24 truncate text-gray-500">{p.marca}</span>
                  <span className="w-16 text-right tabular-nums">{num(p.disponivel)}</span>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm md:grid-cols-4">
        <Campo rotulo="Código" valor={produto?.codprod} />
        <Campo rotulo="Referência" valor={produto?.ref} destaque />
        <Campo rotulo="Marca" valor={produto?.marca} />
        <Campo rotulo="Preço de custo" valor={produto ? moeda(produto.prcompra) : ''} />
        <div className="col-span-2 md:col-span-3">
          <Campo rotulo="Descrição" valor={produto?.descr} />
        </div>
        <Campo rotulo="Disponível no armazém" valor={produto ? num(produto.disponivel) : ''} destaque />
      </div>
      {produto && (produto.bloqueado || !(produto.prcompra > 0)) && (
        <div className="mt-2 text-xs font-semibold text-red-600">
          {produto.bloqueado ? 'Produto bloqueado para inventário.' : 'Preço de custo deve ser maior que zero.'}
        </div>
      )}
    </div>
  );
};

const Campo: React.FC<{ rotulo: string; valor?: React.ReactNode; destaque?: boolean }> = ({ rotulo, valor, destaque }) => (
  <div className="min-w-0">
    <div className="text-[11px] uppercase text-gray-500">{rotulo}</div>
    <div className={`truncate ${destaque ? 'font-semibold' : ''}`}>{valor || '-'}</div>
  </div>
);

const TransferenciaReferencia: React.FC = () => {
  const { user } = useContext(AuthContext) as any;
  const username = user?.usuario || '';
  const { pedirConfirmacao, ConfirmacaoSalvarModal } = useConfirmarSalvar();

  const [armazens, setArmazens] = useState<Armazem[]>([]);
  const [armId, setArmId] = useState(1001);
  const [origem, setOrigem] = useState<Produto | null>(null);
  const [destino, setDestino] = useState<Produto | null>(null);
  const [qtd, setQtd] = useState('');
  const [lista, setLista] = useState<Transf[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [processando, setProcessando] = useState<number | 'nova' | null>(null);
  const [desfazer, setDesfazer] = useState<Transf | null>(null);
  const [motivo, setMotivo] = useState('');
  const [ultima, setUltima] = useState<{ status: string; concluida: boolean; mensagem: string | null; id: number } | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const d = await lerJson(await fetch(API));
      setArmazens(d.armazens || []);
      setLista(d.transferencias || []);
    } catch (e: any) {
      mostrarAlerta({ titulo: 'Transferência por Referência', mensagem: e.message });
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const q = Number(qtd);
  const erroForm = !origem || !destino
    ? 'Selecione os produtos de origem e de destino.'
    : origem.codprod === destino.codprod
      ? 'Transferência somente com produtos diferentes.'
      : !Number.isInteger(q) || q <= 0
        ? 'Quantidade deve ser um número inteiro maior que zero.'
        : q > origem.disponivel
          ? `Quantidade maior que o disponível no armazém (${num(origem.disponivel)}).`
          : null;

  const avisoResultado = (r: { status: string; concluida: boolean; mensagem: string | null }, id: number) => {
    setUltima({ ...r, id });
    if (!r.concluida) {
      mostrarAlerta({
        titulo: `Transferência ${id}: ${STATUS[r.status]?.texto || r.status}`,
        mensagem: r.mensagem || 'Transferência não concluída.',
        tipo: r.status === 'ESTORNADA' ? 'danger' : 'warning',
      });
    }
  };

  const executar = async () => {
    if (!origem || !destino) return;
    setProcessando('nova');
    try {
      const d = await lerJson(
        await fetch(API, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ codprodOrigem: origem.codprod, codprodDestino: destino.codprod, qtd: q, armId, username }),
        }),
      );
      avisoResultado(d, d.id);
      if (d.concluida) {
        setOrigem(null);
        setDestino(null);
        setQtd('');
      }
    } catch (e: any) {
      mostrarAlerta({ titulo: 'Transferência não realizada', mensagem: e.message, tipo: 'danger' });
    } finally {
      setProcessando(null);
      carregar();
    }
  };

  const confirmarTransferencia = () => {
    if (erroForm) {
      mostrarAlerta({ titulo: 'Transferência por Referência', mensagem: erroForm });
      return;
    }
    pedirConfirmacao(executar, {
      title: 'Confirmar transferência',
      message:
        `Transferir ${num(q)} unidade(s) de ${origem!.ref} (${origem!.codprod}) para ${destino!.ref} ` +
        `(${destino!.codprod}) no armazém ${armazens.find((a) => a.arm_id === armId)?.arm_descricao || armId}? ` +
        'Serão emitidas duas NF-e (saída 5949 e entrada 1949).',
      confirmText: 'Sim, transferir',
      type: 'warning',
    });
  };

  const continuar = async (t: Transf) => {
    setProcessando(t.id);
    try {
      const d = await lerJson(
        await fetch(`${API}/continuar`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: t.id, username }),
        }),
      );
      avisoResultado(d, t.id);
    } catch (e: any) {
      mostrarAlerta({ titulo: `Transferência ${t.id}`, mensagem: e.message, tipo: 'danger' });
    } finally {
      setProcessando(null);
      carregar();
    }
  };

  const executarDesfazer = async () => {
    if (!desfazer) return;
    const t = desfazer;
    setProcessando(t.id);
    try {
      await lerJson(
        await fetch(`${API}/desfazer`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: t.id, motivo, username }),
        }),
      );
      setDesfazer(null);
      setMotivo('');
      setUltima({ id: t.id, status: 'DESFEITA', concluida: false, mensagem: null });
    } catch (e: any) {
      mostrarAlerta({ titulo: `Desfazer transferência ${t.id}`, mensagem: e.message, tipo: 'danger' });
    } finally {
      setProcessando(null);
      carregar();
    }
  };

  return (
    <div className="flex h-full flex-col gap-3 overflow-auto p-4">
      <div className="flex items-center justify-between">
        <h1 className="flex items-center gap-2 text-xl font-bold text-gray-800 dark:text-gray-100">
          <Repeat className="h-5 w-5" /> Transferência por Referência
        </h1>
        <div className="flex items-center gap-2 text-sm">
          <label htmlFor="tr-arm" className="text-gray-600 dark:text-gray-300">Armazém</label>
          <select
            id="tr-arm"
            value={armId}
            onChange={(e) => setArmId(Number(e.target.value))}
            className="h-9 rounded-md border px-2 dark:bg-zinc-900 dark:border-zinc-700"
          >
            {(armazens.length ? armazens : [{ arm_id: 1001, arm_descricao: 'GERAL' }]).map((a) => (
              <option key={a.arm_id} value={a.arm_id}>
                {a.arm_id} - {a.arm_descricao}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[1fr_auto_1fr]">
        <BuscaProduto titulo="Origem (documento debitado)" armId={armId} produto={origem} onSelecionar={setOrigem} autoFocus />
        <div className="hidden self-center lg:block">
          <ArrowRight className="h-8 w-8 text-blue-600" />
        </div>
        <BuscaProduto titulo="Destino (documento creditado)" armId={armId} produto={destino} onSelecionar={setDestino} />
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-white p-3 dark:bg-zinc-900 dark:border-zinc-700">
        <div>
          <label htmlFor="tr-qtd" className="text-[11px] uppercase text-gray-500">Quantidade</label>
          <Input
            id="tr-qtd"
            className="w-32 text-right"
            inputMode="numeric"
            value={qtd}
            onChange={(e) => setQtd(e.target.value.replace(/\D/g, ''))}
            onKeyDown={(e) => e.key === 'Enter' && confirmarTransferencia()}
          />
        </div>
        <div className="text-sm text-gray-600 dark:text-gray-300">
          <div>Débito (origem): <b>{origem && q > 0 ? moeda(q * origem.prcompra) : '-'}</b></div>
          <div>Crédito (destino): <b>{destino && q > 0 ? moeda(q * destino.prcompra) : '-'}</b></div>
        </div>
        <div className="flex-1" />
        <Button
          onClick={confirmarTransferencia}
          disabled={processando !== null}
          className="bg-blue-600 text-white hover:bg-blue-700"
        >
          {processando === 'nova' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Repeat className="mr-2 h-4 w-4" />}
          Transferir
        </Button>
      </div>

      {ultima && (
        <div
          className={`rounded-md border p-2 text-sm ${
            ultima.concluida
              ? 'border-green-300 bg-green-50 text-green-800 dark:bg-green-900/30 dark:text-green-200'
              : 'border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200'
          }`}
        >
          Transferência {ultima.id}: <b>{STATUS[ultima.status]?.texto || ultima.status}</b>
          {ultima.mensagem ? ` — ${ultima.mensagem}` : ''}
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col rounded-lg border bg-white dark:bg-zinc-900 dark:border-zinc-700">
        <div className="flex items-center justify-between border-b p-2 dark:border-zinc-700">
          <span className="text-sm font-semibold">Últimas transferências</span>
          <Button variant="outline" size="sm" onClick={carregar} disabled={carregando}>
            <RefreshCw className={`mr-1 h-4 w-4 ${carregando ? 'animate-spin' : ''}`} /> Atualizar
          </Button>
        </div>
        <div className="flex-1 overflow-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-blue-600 text-white">
              <tr>
                <th className="p-2 text-left">Nº</th>
                <th className="p-2 text-left">Data</th>
                <th className="p-2 text-left">Usuário</th>
                <th className="p-2 text-left">Origem</th>
                <th className="p-2 text-left">Destino</th>
                <th className="p-2 text-right">Qtde</th>
                <th className="p-2 text-left">Armazém</th>
                <th className="p-2 text-left">Venda / Doc. int.</th>
                <th className="p-2 text-left">NF saída / entrada</th>
                <th className="p-2 text-left">Entrada</th>
                <th className="p-2 text-left">Situação</th>
                <th className="p-2 text-center">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-zinc-700">
              {lista.length === 0 ? (
                <tr>
                  <td colSpan={12} className="p-6 text-center text-gray-500">
                    {carregando ? 'Carregando...' : 'Nenhuma transferência.'}
                  </td>
                </tr>
              ) : (
                lista.map((t) => {
                  const st = STATUS[t.status] || { texto: t.status, cor: '' };
                  const ocupado = processando === t.id;
                  return (
                    <tr key={t.id} className="hover:bg-gray-50 dark:hover:bg-zinc-800 align-top">
                      <td className="p-2 font-mono">{t.id}</td>
                      <td className="p-2 whitespace-nowrap">{t.criado_em}</td>
                      <td className="p-2">{t.usuario}</td>
                      <td className="p-2">
                        <div className="font-semibold">{t.ref_origem}</div>
                        <div className="text-gray-500">{t.codprod_origem} · {moeda(t.prunit_origem)}</div>
                      </td>
                      <td className="p-2">
                        <div className="font-semibold">{t.ref_destino}</div>
                        <div className="text-gray-500">{t.codprod_destino} · {moeda(t.prunit_destino)}</div>
                      </td>
                      <td className="p-2 text-right tabular-nums">{num(t.qtd)}</td>
                      <td className="p-2">{t.arm_descricao}</td>
                      <td className="p-2 font-mono">{t.codvenda}<br />{t.codint}</td>
                      <td className="p-2 font-mono">
                        {t.nf_saida ? Number(t.nf_saida) : '-'} / {t.nf_entrada ? Number(t.nf_entrada) : '-'}
                        <div className="text-gray-500">fat. {t.codfat_saida}/{t.codfat_entrada}</div>
                      </td>
                      <td className="p-2 font-mono">{t.codent || '-'}</td>
                      <td className="p-2 max-w-xs">
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${st.cor}`}>{st.texto}</span>
                        {t.mensagem && <div className="mt-1 text-[11px] text-red-600">{t.mensagem}</div>}
                        {t.desfeita_em && (
                          <div className="mt-1 text-[11px] text-gray-500">
                            {t.desfeita_em} por {t.desfeita_por}: {t.motivo_desfazer}
                          </div>
                        )}
                      </td>
                      <td className="p-2 text-center whitespace-nowrap">
                        {pendente(t.status) && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="mr-1 h-7"
                            disabled={processando !== null}
                            onClick={() => continuar(t)}
                            title="Retomar: transmite a NF que falta e gera a entrada"
                          >
                            {ocupado ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
                          </Button>
                        )}
                        {t.status !== 'DESFEITA' && t.status !== 'ESTORNADA' && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-red-600"
                            disabled={processando !== null}
                            onClick={() => {
                              setMotivo('');
                              setDesfazer(t);
                            }}
                            title="Desfazer: cancela as NF-e e estorna o estoque"
                          >
                            <Undo2 className="h-3 w-3" />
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

      <Dialog open={!!desfazer} onOpenChange={(o) => !o && processando === null && setDesfazer(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Desfazer transferência {desfazer?.id}</DialogTitle>
            <DialogDescription>
              {desfazer?.ref_origem} → {desfazer?.ref_destino}, {num(desfazer?.qtd)} unidade(s). As NF-e autorizadas
              serão canceladas na SEFAZ (prazo de 24 h) e o estoque volta para o produto de origem.
            </DialogDescription>
          </DialogHeader>
          <label htmlFor="tr-motivo" className="text-sm font-medium">Motivo (mínimo 15 caracteres)</label>
          <textarea
            id="tr-motivo"
            rows={3}
            maxLength={200}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            className="w-full rounded-md border p-2 text-sm dark:bg-zinc-900 dark:border-zinc-700"
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDesfazer(null)} disabled={processando !== null}>
              Voltar
            </Button>
            <Button
              className="bg-red-600 text-white hover:bg-red-700"
              disabled={motivo.trim().length < 15 || processando !== null}
              onClick={executarDesfazer}
            >
              {processando !== null && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Desfazer
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {ConfirmacaoSalvarModal}
    </div>
  );
};

export default TransferenciaReferencia;
