import React, { useContext, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Undo2 } from 'lucide-react';
import { AuthContext } from '@/contexts/authContexts';

const TELA_DEVOLVER = '/estoque/devolver-prateleira';

interface ResumoLivres {
  pecas: number;
  vendas: number;
  atrasadas: number;
  diasAlerta: number;
  codigo_filial: number | null;
}

/** Tela inicial do Estoque: pendências do depósito. */
export default function EstoqueInicial() {
  const { user } = useContext(AuthContext) as any;
  const [resumo, setResumo] = useState<ResumoLivres | null>(null);
  const [erro, setErro] = useState(false);
  const podeAbrir = !!user?.permissoes?.some((p: any) => p.tb_telas?.PATH_TELA === TELA_DEVOLVER);

  useEffect(() => {
    let vivo = true;
    fetch('/api/estoque/devolver-prateleira?resumo=1')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => vivo && setResumo(d))
      .catch(() => vivo && setErro(true));
    return () => {
      vivo = false;
    };
  }, []);

  const atrasado = !!resumo && resumo.atrasadas > 0;
  return (
    <div className="flex h-full w-full flex-col gap-3 overflow-auto p-4 text-black dark:text-gray-50">
      <h1 className="text-xl font-bold">Estoque</h1>
      <div
        className={`max-w-md rounded-lg border bg-white p-4 dark:bg-zinc-900 ${
          atrasado ? 'border-amber-400' : 'dark:border-zinc-700'
        }`}
      >
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Undo2 className="h-4 w-4" /> Peças livres na expedição
        </div>
        <div className="mt-2 text-3xl font-bold tabular-nums">
          {resumo ? resumo.pecas.toLocaleString('pt-BR') : erro ? '-' : '...'}
        </div>
        <div className="text-sm text-gray-600 dark:text-gray-300">
          {erro
            ? 'Não foi possível consultar agora.'
            : resumo && (resumo.pecas ? `de ${resumo.vendas} venda(s), para devolver à prateleira` : 'Nada a devolver.')}
        </div>
        {atrasado && (
          <div className="mt-2 flex items-center gap-1 text-sm font-semibold text-amber-700 dark:text-amber-300">
            <AlertTriangle className="h-4 w-4" />
            {resumo!.atrasadas.toLocaleString('pt-BR')} parada(s) há mais de {resumo!.diasAlerta} dias
          </div>
        )}
        {podeAbrir && (
          <Link href={`/devolucao-estacao${resumo?.codigo_filial ? `/${resumo.codigo_filial}` : ''}`} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block text-sm font-semibold text-blue-600 hover:underline">
            Abrir a Estação de Devolução
          </Link>
        )}
      </div>
    </div>
  );
}
