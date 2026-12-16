/**
 * Portal Clientes › Acessos e Convites. O portal é só por convite: a Melo convida, o cliente cria
 * a senha e a Melo libera. Regras em src/lib/portal/interno.ts.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useConfirmarSalvar } from '@/hooks/useConfirmarSalvar';
import { usePode } from '@/hooks/usePode';
import { BOTAO, BOTAO_PERIGO, CAMPO, CARTAO, chamar, Erro, MUDO } from './comum';
import Convidar, { API, falhou, PERFIS } from './Convidar';
import DetalheAcesso, { TagSituacao } from './DetalheAcesso';

interface Item {
  tipo: 'usuario' | 'convite';
  id: number;
  situacao: string;
  codcli: string;
  empresa: string;
  documento: string;
  email: string;
  quando: string;
  perfil: string;
  resumo: string;
}

const FILTROS = [
  ['AGUARDANDO', 'Aguardando liberação'],
  ['CONVITE', 'Convites enviados'],
  ['APROVADO', 'Aprovados'],
  ['BLOQUEADO', 'Bloqueados'],
] as const;

export default function AcessosDoPortal() {
  const podeConvidar = usePode('/portal-clientes/acessos')('convidar');
  const [itens, setItens] = useState<Item[] | null>(null);
  const [erro, setErro] = useState('');
  const [filtro, setFiltro] = useState<string>('AGUARDANDO');
  const [texto, setTexto] = useState('');
  const [sel, setSel] = useState<Item | null>(null);
  const [convidando, setConvidando] = useState(false);
  const { pedirConfirmacao, ConfirmacaoSalvarModal } = useConfirmarSalvar();

  const carregar = useCallback(async () => {
    try {
      setItens((await chamar<{ itens: Item[] }>(API)).itens);
      setErro('');
    } catch (e: any) {
      setErro(e.message);
    }
  }, []);
  useEffect(() => {
    carregar();
  }, [carregar]);

  const lista = useMemo(() => {
    const t = texto.trim().toLowerCase();
    if (!t) return (itens ?? []).filter((i) => i.situacao === filtro);
    // com texto, procura em todas as situações
    const n = t.replace(/\D/g, '');
    return (itens ?? []).filter(
      (i) => `${i.empresa} ${i.email} ${i.codcli}`.toLowerCase().includes(t) || (n.length >= 4 && i.documento.replace(/\D/g, '').includes(n)),
    );
  }, [itens, filtro, texto]);

  const cancelar = (i: Item) =>
    pedirConfirmacao(
      async () => {
        try {
          await chamar(`${API}?convite=${i.id}`, 'DELETE');
          setSel(null);
          await carregar();
        } catch (e) {
          falhou(e);
        }
      },
      { title: 'Cancelar convite', message: `O link enviado para ${i.email} deixa de funcionar.`, confirmText: 'Cancelar convite', cancelText: 'Voltar', type: 'warning' },
    );
  const marcado = (i: Item) => sel?.tipo === i.tipo && sel.id === i.id;

  return (
    <div className="h-full overflow-y-auto bg-[#f6f8fa] p-4 text-gray-900 dark:bg-zinc-900 dark:text-gray-100 md:p-6">
      {ConfirmacaoSalvarModal}
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h1 className="text-2xl font-extrabold tracking-tight text-[#2f4972] dark:text-blue-300">Acessos e Convites</h1>
          <p className={`text-sm ${MUDO}`}>O portal é só por convite. O cliente cria a senha e só entra depois que a Melo libera.</p>
        </div>
        {podeConvidar && !convidando && <button type="button" className={BOTAO} onClick={() => setConvidando(true)}>+ Convidar cliente</button>}
      </div>
      {convidando && <Convidar fechar={() => setConvidando(false)} feito={carregar} />}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {FILTROS.map(([k, n]) => {
          const ativo = filtro === k && !texto;
          return (
            <button
              key={k}
              type="button"
              aria-pressed={ativo}
              onClick={() => { setFiltro(k); setTexto(''); setSel(null); }}
              className={`rounded-full border px-4 py-1.5 text-sm font-semibold ${
                ativo
                  ? 'border-[#2f4972] bg-[#2f4972] text-white'
                  : 'border-gray-300 bg-white text-gray-700 hover:bg-[#e9eef6] dark:border-zinc-600 dark:bg-zinc-800 dark:text-gray-200 dark:hover:bg-zinc-700'
              }`}
            >
              {n} ({(itens ?? []).filter((i) => i.situacao === k).length})
            </button>
          );
        })}
        <input
          type="search" className={`${CAMPO} md:ml-auto md:max-w-xs`} placeholder="CNPJ, razão social ou e-mail" aria-label="Buscar acesso"
          value={texto} onChange={(e) => setTexto(e.target.value)}
        />
      </div>
      {erro && <Erro>{erro}</Erro>}
      {!itens && !erro && <p className={`p-8 text-center ${MUDO}`}>Carregando…</p>}
      {itens && (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(300px,1fr)_minmax(0,1.8fr)]">
          <div className="space-y-2">
            {!lista.length && <p className={`${CARTAO} p-6 text-center text-sm ${MUDO}`}>{texto ? 'Nada encontrado.' : 'Nenhum acesso nesta situação.'}</p>}
            {lista.map((i) => (
              <button
                key={`${i.tipo}${i.id}`}
                type="button"
                aria-current={marcado(i)}
                onClick={() => setSel(i)}
                className={`${CARTAO} block w-full p-4 text-left text-sm ${marcado(i) ? 'ring-2 ring-[#2f4972]' : 'hover:bg-gray-50 dark:hover:bg-zinc-700/40'}`}
              >
                <span className="flex items-start justify-between gap-2"><b>{i.empresa}</b><TagSituacao s={i.situacao} /></span>
                <span className={`block break-words text-xs ${MUDO}`}>{i.documento} · {i.email}</span>
                <span className={`block text-xs ${MUDO}`}>{i.resumo} · {i.quando}</span>
              </button>
            ))}
          </div>
          {sel?.tipo === 'usuario' && <DetalheAcesso key={sel.id} id={sel.id} mudou={carregar} />}
          {sel?.tipo === 'convite' && (
            <section className={`${CARTAO} space-y-3 p-5 text-sm`}>
              <h2 className="text-lg font-bold">{sel.empresa}</h2>
              <p>{sel.email} · {PERFIS[sel.perfil] ?? sel.perfil}</p>
              <p className={MUDO}>{sel.resumo}</p>
              <p className={MUDO}>Por segurança o link não fica guardado. Se o cliente perdeu o e-mail, faça outro convite para o mesmo endereço: o anterior deixa de valer.</p>
              {podeConvidar && <button type="button" className={BOTAO_PERIGO} onClick={() => cancelar(sel)}>Cancelar convite</button>}
            </section>
          )}
          {!sel && <p className={`${CARTAO} p-10 text-center text-sm ${MUDO}`}>Escolha um acesso na lista para ver a conferência e liberar.</p>}
        </div>
      )}
    </div>
  );
}
