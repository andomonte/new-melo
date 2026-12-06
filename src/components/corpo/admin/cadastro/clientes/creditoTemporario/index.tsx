import React, { useContext, useEffect, useState } from 'react';
import { AuthContext } from '@/contexts/authContexts';
import { CreditoTemporarioContent } from './CreditoTemporarioContent';
import { SolicitacoesCredito } from './SolicitacoesCredito';

/** sessionStorage: o aviso do topo pede para abrir direto na aba de solicitações. */
export const CHAVE_ABA_SOLICITACOES = 'creditoTemp_abaSolicitacoes';

/**
 * Página de Crédito Temporário (acessada pelo menu Cadastro).
 * Aba "Créditos ativos": reutiliza o conteúdo do modal aberto pelo Zoom do cliente.
 * Aba "Solicitações da venda": quem libera crédito (CLI_FIN ou CLI_FIN_RES, como no Delphi).
 */
const CreditoTemporarioPage = () => {
  const { user } = useContext(AuthContext);
  const podeLiberarCredito = !!user?.funcoes?.some((f: any) => ['CLI_FIN', 'CLI_FIN_RES'].includes(typeof f === 'string' ? f : f?.sigla));
  const [aba, setAba] = useState<'creditos' | 'solicitacoes'>('creditos');

  useEffect(() => {
    if (!podeLiberarCredito) return;
    let abrir = false;
    try {
      abrir = sessionStorage.getItem(CHAVE_ABA_SOLICITACOES) === '1';
      sessionStorage.removeItem(CHAVE_ABA_SOLICITACOES);
    } catch { /* sem sessionStorage */ }
    if (abrir) setAba('solicitacoes');
    const ir = () => setAba('solicitacoes');
    window.addEventListener('creditoTemp:abrirSolicitacoes', ir);
    return () => window.removeEventListener('creditoTemp:abrirSolicitacoes', ir);
  }, [podeLiberarCredito]);

  const classeAba = (a: string) => `px-4 py-2 text-sm font-semibold border-b-2 -mb-px ${aba === a
    ? 'border-[#347AB6] text-[#347AB6] dark:text-sky-300'
    : 'border-transparent text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'}`;

  return (
    <div className="h-full flex flex-col flex-grow border border-gray-300 bg-white dark:bg-slate-900">
      <main className="flex-1 flex flex-col p-4 overflow-auto">
        <div className="mb-3">
          <h1 className="text-base font-semibold text-black dark:text-white">
            Crédito Temporário
          </h1>
          <p className="text-xs text-gray-600 dark:text-gray-400 mt-0.5">
            Libere um limite de crédito temporário para clientes, com data de
            vencimento.{podeLiberarCredito ? ' Em “Solicitações da venda” ficam os pedidos de crédito feitos pelos vendedores.' : ''}
          </p>
        </div>
        {podeLiberarCredito ? (
          <div className="flex gap-1 border-b border-gray-200 dark:border-zinc-700 mb-4">
            <button className={classeAba('creditos')} onClick={() => setAba('creditos')}>Créditos ativos</button>
            <button className={classeAba('solicitacoes')} onClick={() => setAba('solicitacoes')}>Solicitações da venda</button>
          </div>
        ) : null}
        {aba === 'solicitacoes' && podeLiberarCredito ? <SolicitacoesCredito /> : <CreditoTemporarioContent />}
      </main>
    </div>
  );
};

export default CreditoTemporarioPage;
