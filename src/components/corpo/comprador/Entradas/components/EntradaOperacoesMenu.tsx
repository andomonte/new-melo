import React, { useState, useEffect } from 'react';
import { CircleChevronDown, Eye, RotateCcw, List, Warehouse, DollarSign, PackageCheck, Ban } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import ConfirmationModal from '@/components/common/ConfirmationModal';
import MessageModal from '@/components/common/MessageModal';
import RomaneioModal from '@/components/entradas/RomaneioModal';
import { ConfirmarPrecoModal } from './ConfirmarPrecoModal';
import { ConfirmarEstoqueModal } from './ConfirmarEstoqueModal';
import { ConsultaEntradaModal, ConsultaTipo } from './ConsultaEntradaModal';
import ExportarItensEntradaModal from './ExportarItensEntradaModal';
import ImprimirEntradaModal from './ImprimirEntradaModal';
import { usePode } from '@/hooks/usePode';
import { Truck, ShoppingCart, FileText, FileSpreadsheet, FileDown, Printer } from 'lucide-react';

/** Badge de atalho de teclado exibido à direita do item do menu. */
const Kbd: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <kbd className="ml-auto rounded border border-gray-300 dark:border-gray-600 px-1.5 text-[10px] font-semibold text-gray-500 dark:text-gray-400">
    {children}
  </kbd>
);

interface EntradaOperacoesMenuProps {
  entrada: {
    id: string;
    numeroNF: string;
    numeroEntrada?: string;
    status: string;
    temRomaneio?: boolean;
    precoConfirmado?: boolean;
  };
  onView?: () => void;
  onRefresh?: () => void;
  onViewItems?: () => void;
  /** Notifica a página quando algum modal/confirmação deste menu abre/fecha
   *  (para a navegação por teclado da lista pausar enquanto houver modal). */
  onOperacaoAtiva?: (ativa: boolean) => void;
  /** True quando esta é a linha selecionada na tabela: habilita os atalhos de
   *  teclado das ações (mesmas regras/condições do menu). */
  selecionada?: boolean;
}

export const EntradaOperacoesMenu: React.FC<EntradaOperacoesMenuProps> = ({
  entrada,
  onView,
  onRefresh,
  onViewItems,
  onOperacaoAtiva,
  selecionada = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  // Modelo novo de acessos: quem está no acesso novo precisa da ação (os demais: como hoje).
  const pode = usePode('/compras/entradas');
  const [showConfirmReabrir, setShowConfirmReabrir] = useState(false);
  const [showRomaneio, setShowRomaneio] = useState(false);
  const [showConfirmarPreco, setShowConfirmarPreco] = useState(false);
  const [showConfirmarSemCusto, setShowConfirmarSemCusto] = useState(false);
  const [showConfirmarEstoque, setShowConfirmarEstoque] = useState(false);
  const [consultaTipo, setConsultaTipo] = useState<ConsultaTipo | null>(null);
  const [showConfirmCancelar, setShowConfirmCancelar] = useState(false);
  const [showMessage, setShowMessage] = useState(false);
  const [showImprimir, setShowImprimir] = useState(false);
  const [messageData, setMessageData] = useState({ title: '', message: '', type: 'info' as any });
  const [loading, setLoading] = useState(false);
  const [exportarItensModal, setExportarItensModal] = useState<{ open: boolean; formato: 'excel' | 'pdf' }>({
    open: false,
    formato: 'excel',
  });

  // Sinaliza à página quando há qualquer modal/confirmação deste menu aberto,
  // para pausar a navegação por teclado da lista (evita empilhar modais).
  const algumModalOperacaoAberto =
    showConfirmReabrir || showRomaneio || showConfirmarPreco || showConfirmarSemCusto ||
    showConfirmarEstoque || showConfirmCancelar || showMessage || consultaTipo !== null ||
    exportarItensModal.open || showImprimir;
  useEffect(() => {
    onOperacaoAtiva?.(algumModalOperacaoAberto);
  }, [algumModalOperacaoAberto, onOperacaoAtiva]);

  // O romaneio nasce na geração; pode alterar até liberar para o recebimento
  const canFazerRomaneio = entrada.status === 'PENDENTE' || entrada.status === 'PRECO_CONFIRMADO';

  // Pode confirmar preco se ainda nao foi confirmado
  // (independe do recebimento desde 22/11/2026: pode confirmar com a entrada já em
  // recebimento ou alocação)
  const podeConfirmarPrecoStatus = !entrada.precoConfirmado && entrada.status !== 'CANCELADA';
  const canConfirmarPreco = podeConfirmarPrecoStatus && pode('confirmar-preco');
  const canConfirmarSemCusto = podeConfirmarPrecoStatus && pode('confirmar-sem-custo');

  // Confirmar Preço — não depende do romaneio (o romaneio é opcional; se não
  // houver, a alocação por armazém segue no padrão).
  const handleAbrirConfirmarPreco = () => {
    setIsOpen(false);
    setShowConfirmarPreco(true);
  };

  // "Confirmar sem Custo": confirma sem recalcular o custo médio/preço dos
  // produtos. Também não depende do romaneio.
  const handleAbrirConfirmarSemCusto = () => {
    setIsOpen(false);
    setShowConfirmarSemCusto(true);
  };

  const handleConfirmarSemCusto = async () => {
    setShowConfirmarSemCusto(false);
    setLoading(true);
    try {
      const response = await fetch(`/api/entradas/${entrada.id}/confirmar-preco`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ semCusto: true, atualizarPrecoVenda: false }),
      });
      const data = await response.json();
      if (data.success) {
        setMessageData({
          title: 'Entrada Confirmada (sem custo)',
          message: 'A entrada foi confirmada sem recalcular o custo médio/preço dos produtos.',
          type: 'success',
        });
        setShowMessage(true);
        if (onRefresh) setTimeout(() => onRefresh(), 1000);
      } else {
        setMessageData({
          title: 'Erro ao Confirmar sem Custo',
          message: data.error || 'Ocorreu um erro desconhecido',
          type: 'error',
        });
        setShowMessage(true);
      }
    } catch (error) {
      console.error('Erro ao confirmar sem custo:', error);
      setMessageData({
        title: 'Erro de Comunicação',
        message: 'Não foi possível conectar com o servidor. Tente novamente.',
        type: 'error',
      });
      setShowMessage(true);
    } finally {
      setLoading(false);
    }
  };

  // "Confirmar Estoque" (liberar para recebimento) deixou de ser necessário em
  // 22/11/2026: entrada gerada já aparece no Recebimento, com ou sem preço, e o
  // romaneio padrão é criado ao iniciar o recebimento. Mantido oculto.
  const canConfirmarEstoque = false && pode('confirmar-estoque');

  const handleReabrirEntrada = () => {
    setShowConfirmReabrir(true);
  };

  const handleConfirmarReabrir = async () => {
    setShowConfirmReabrir(false);
    setLoading(true);

    try {
      const response = await fetch(`/api/entradas/${entrada.id}/reabrir`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          observacao: `Entrada ${entrada.numeroNF} reaberta para correções`
        }),
      });

      const data = await response.json();

      if (data.success) {
        setMessageData({
          title: 'Entrada Reaberta!',
          message: 'A entrada foi reaberta com sucesso e está disponível para edição.',
          type: 'success'
        });
        setShowMessage(true);

        // Refresh da lista
        if (onRefresh) {
          setTimeout(() => onRefresh(), 1000);
        }
      } else {
        setMessageData({
          title: 'Erro ao Reabrir Entrada',
          message: data.error || 'Ocorreu um erro desconhecido',
          type: 'error'
        });
        setShowMessage(true);
      }
    } catch (error) {
      console.error('Erro ao reabrir entrada:', error);
      setMessageData({
        title: 'Erro de Comunicação',
        message: 'Não foi possível conectar com o servidor. Tente novamente.',
        type: 'error'
      });
      setShowMessage(true);
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmarPreco = async (atualizarPrecoVenda: boolean, observacao: string, itensEditados?: any[]) => {
    setShowConfirmarPreco(false);
    setLoading(true);

    try {
      const response = await fetch(`/api/entradas/${entrada.id}/confirmar-preco`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          atualizarPrecoVenda,
          observacao,
          itensEditados: itensEditados?.map(item => ({
            id: item.id,
            produto_cod: item.produto_cod,
            preco_unitario: item.preco_unitario,
            preco_total: item.preco_total,
          })),
        }),
      });

      const data = await response.json();

      if (data.success) {
        setMessageData({
          title: 'Preco Confirmado!',
          message: 'Os precos foram confirmados e os custos atualizados com sucesso.',
          type: 'success'
        });
        setShowMessage(true);

        if (onRefresh) {
          setTimeout(() => onRefresh(), 1000);
        }
      } else {
        setMessageData({
          title: 'Erro ao Confirmar Preco',
          message: data.error || 'Ocorreu um erro desconhecido',
          type: 'error'
        });
        setShowMessage(true);
      }
    } catch (error) {
      console.error('Erro ao confirmar preco:', error);
      setMessageData({
        title: 'Erro de Comunicacao',
        message: 'Nao foi possivel conectar com o servidor. Tente novamente.',
        type: 'error'
      });
      setShowMessage(true);
    } finally {
      setLoading(false);
    }
  };

  // Exporta os itens da entrada (Excel/PDF) — "Copiar para o Excel" do Delphi.
  // Abre um modal para o usuário escolher as colunas antes de gerar.
  const handleExportarItens = (formato: 'excel' | 'pdf') => {
    setIsOpen(false);
    setExportarItensModal({ open: true, formato });
  };

  const handleConfirmarCancelar = async () => {
    setShowConfirmCancelar(false);
    setLoading(true);
    try {
      const response = await fetch(`/api/entradas/${entrada.id}/cancelar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ observacao: `Entrada ${entrada.numeroNF} cancelada` }),
      });
      const data = await response.json();
      if (data.success) {
        setMessageData({
          title: 'Entrada Cancelada',
          message: 'A entrada foi cancelada, o estoque revertido e a NFe liberada para reprocessar.',
          type: 'success',
        });
        setShowMessage(true);
        if (onRefresh) setTimeout(() => onRefresh(), 1000);
      } else {
        setMessageData({
          title: 'Erro ao Cancelar Entrada',
          message: data.error || 'Ocorreu um erro desconhecido',
          type: 'error',
        });
        setShowMessage(true);
      }
    } catch (error) {
      console.error('Erro ao cancelar entrada:', error);
      setMessageData({
        title: 'Erro de Comunicação',
        message: 'Não foi possível conectar com o servidor. Tente novamente.',
        type: 'error',
      });
      setShowMessage(true);
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmarEstoque = async (observacao: string) => {
    setShowConfirmarEstoque(false);
    setLoading(true);
    try {
      const response = await fetch(`/api/entradas/${entrada.id}/confirmar-estoque`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ observacao }),
      });
      const data = await response.json();
      if (data.success) {
        setMessageData({
          title: 'Estoque Confirmado!',
          message: 'O estoque foi confirmado e os produtos liberados para venda.',
          type: 'success',
        });
        setShowMessage(true);
        if (onRefresh) setTimeout(() => onRefresh(), 1000);
      } else {
        setMessageData({
          title: 'Erro ao Confirmar Estoque',
          message: data.error || 'Ocorreu um erro desconhecido',
          type: 'error',
        });
        setShowMessage(true);
      }
    } catch (error) {
      console.error('Erro ao confirmar estoque:', error);
      setMessageData({
        title: 'Erro de Comunicação',
        message: 'Não foi possível conectar com o servidor. Tente novamente.',
        type: 'error',
      });
      setShowMessage(true);
    } finally {
      setLoading(false);
    }
  };

  // Regras de disponibilidade das ações que dependem de status (espelham a
  // renderização condicional do menu abaixo) — reaproveitadas pelos atalhos.
  const canReabrir = entrada.status !== 'PENDENTE' && entrada.status !== 'PROCESSANDO' && pode('reabrir-entrada');
  const canCancelar = entrada.status !== 'CANCELADA' && pode('cancelar-entrada');

  // ⌨️ Atalhos de teclado das ações — ativos só quando esta é a linha
  // selecionada e não há modal deste menu aberto. Cada tecla respeita a mesma
  // condição do item correspondente no menu (igual às telas de Ordem/Requisição).
  useEffect(() => {
    if (!selecionada || algumModalOperacaoAberto) return;

    const onKey = (e: KeyboardEvent) => {
      // Não interfere na digitação (busca/filtros) nem em combinações com Ctrl.
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const disparar = (fn: () => void) => {
        e.preventDefault();
        setIsOpen(false);
        fn();
      };

      switch (e.key.toLowerCase()) {
        case 'c':
          return disparar(() => setConsultaTipo('conhecimento'));
        case 'd':
          return disparar(() => setConsultaTipo('pedidos'));
        case 'n':
          return disparar(() => setConsultaTipo('notas'));
        case 'x':
          return disparar(() => handleExportarItens('excel'));
        case 'p':
          return disparar(() => handleExportarItens('pdf'));
        case 'r':
          if (canFazerRomaneio) return disparar(() => setShowRomaneio(true));
          return;
        case 'f':
          if (canConfirmarPreco) return disparar(() => handleAbrirConfirmarPreco());
          return;
        case 'u':
          if (canConfirmarSemCusto) return disparar(() => handleAbrirConfirmarSemCusto());
          return;
        case 'e':
          if (canConfirmarEstoque) return disparar(() => setShowConfirmarEstoque(true));
          return;
        case 'a':
          if (canReabrir) return disparar(() => handleReabrirEntrada());
          return;
        default:
          // Delete tem key === 'Delete' (não vira minúscula útil aqui)
          if (e.key === 'Delete' && canCancelar) {
            return disparar(() => setShowConfirmCancelar(true));
          }
          return;
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    selecionada,
    algumModalOperacaoAberto,
    canFazerRomaneio,
    canConfirmarPreco,
    canConfirmarSemCusto,
    canConfirmarEstoque,
    canReabrir,
    canCancelar,
  ]);

  return (
    <>
      <div className="flex items-center justify-center">
        {/* Menu de Operações */}
        <DropdownMenu open={isOpen} onOpenChange={setIsOpen}>
          <DropdownMenuTrigger asChild>
            <button
              className="p-2 rounded-full text-gray-600 dark:text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-gray-100 dark:hover:bg-gray-700 transition-all duration-200"
              title="Ações"
              disabled={loading}
              style={{ transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)' }}
            >
              <CircleChevronDown size={20} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {/* Visualizar */}
            <DropdownMenuItem onClick={onView}>
              <Eye className="mr-2 h-4 w-4" />
              Visualizar
              <Kbd>V</Kbd>
            </DropdownMenuItem>

            {/* Ver Itens */}
            <DropdownMenuItem onClick={onViewItems}>
              <List className="mr-2 h-4 w-4" />
              Ver Itens
              <Kbd>I</Kbd>
            </DropdownMenuItem>

            {/* Consultas (read-only) */}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setConsultaTipo('conhecimento')}>
              <Truck className="mr-2 h-4 w-4 text-blue-600" />
              Consultar Conhecimento
              <Kbd>C</Kbd>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setConsultaTipo('pedidos')}>
              <ShoppingCart className="mr-2 h-4 w-4 text-orange-600" />
              Consultar Pedidos
              <Kbd>D</Kbd>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setConsultaTipo('notas')}>
              <FileText className="mr-2 h-4 w-4 text-green-600" />
              Consultar Notas Fiscais
              <Kbd>N</Kbd>
            </DropdownMenuItem>

            {/* Exportar itens (Excel/PDF) — "Copiar para o Excel" do Delphi */}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => handleExportarItens('excel')}>
              <FileSpreadsheet className="mr-2 h-4 w-4 text-green-700" />
              Exportar Itens (Excel)
              <Kbd>X</Kbd>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => handleExportarItens('pdf')}>
              <FileDown className="mr-2 h-4 w-4 text-red-600" />
              Exportar Itens (PDF)
              <Kbd>P</Kbd>
            </DropdownMenuItem>

            {/* Imprimir (Entrada + Romaneio) — PDF ou matricial (robô) */}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setShowImprimir(true)}>
              <Printer className="mr-2 h-4 w-4 text-slate-700 dark:text-slate-300" />
              Imprimir (Entrada/Romaneio)
            </DropdownMenuItem>

            {/* Fazer Romaneio */}
            {canFazerRomaneio && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => setShowRomaneio(true)}>
                  <Warehouse className="mr-2 h-4 w-4 text-purple-600" />
                  Fazer Romaneio
                  <Kbd>R</Kbd>
                </DropdownMenuItem>
              </>
            )}

            {/* Confirmar Preco (exige romaneio, como no Delphi) */}
            {canConfirmarPreco && (
              <DropdownMenuItem onClick={handleAbrirConfirmarPreco}>
                <DollarSign className="mr-2 h-4 w-4 text-green-600" />
                Confirmar Preco
                <Kbd>F</Kbd>
              </DropdownMenuItem>
            )}

            {/* Confirmar sem Custo (Delphi): confirma sem recalcular custo médio */}
            {canConfirmarSemCusto && (
              <DropdownMenuItem onClick={handleAbrirConfirmarSemCusto}>
                <DollarSign className="mr-2 h-4 w-4 text-amber-600" />
                Confirmar sem Custo
                <Kbd>U</Kbd>
              </DropdownMenuItem>
            )}

            {/* Confirmar Estoque (apos o preco) */}
            {canConfirmarEstoque && (
              <DropdownMenuItem onClick={() => setShowConfirmarEstoque(true)}>
                <PackageCheck className="mr-2 h-4 w-4 text-emerald-600" />
                Confirmar Estoque
                <Kbd>E</Kbd>
              </DropdownMenuItem>
            )}

            {/* Reabrir (se necessário) */}
            {canReabrir && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-orange-600"
                  onClick={() => handleReabrirEntrada()}
                >
                  <RotateCcw className="mr-2 h-4 w-4" />
                  Reabrir Entrada
                  <Kbd>A</Kbd>
                </DropdownMenuItem>
              </>
            )}

            {/* Cancelar Entrada (destrutivo) */}
            {canCancelar && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-red-600"
                  onClick={() => setShowConfirmCancelar(true)}
                >
                  <Ban className="mr-2 h-4 w-4" />
                  Cancelar Entrada
                  <Kbd>Del</Kbd>
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Modais de Confirmação */}
      <ConfirmationModal
        isOpen={showConfirmReabrir}
        onClose={() => setShowConfirmReabrir(false)}
        onConfirm={handleConfirmarReabrir}
        title="Reabrir Entrada"
        message={`Deseja reabrir a entrada ${entrada.numeroNF}?\n\nEsta ação irá:\n• Retornar a entrada para o status PROCESSANDO\n• Permitir alterações nos valores e quantidades\n• Reverter confirmações anteriores`}
        type="warning"
        confirmText="Sim, Reabrir Entrada"
        cancelText="Cancelar"
        loading={loading}
      />

      <ConfirmationModal
        isOpen={showConfirmCancelar}
        onClose={() => setShowConfirmCancelar(false)}
        onConfirm={handleConfirmarCancelar}
        title="Cancelar Entrada"
        message={`Deseja CANCELAR a entrada ${entrada.numeroNF}?\n\nEsta ação irá:\n• Reverter o estoque adicionado por esta entrada\n• Cancelar o romaneio e devolver o estoque por armazém\n• Reabrir as ordens de compra atendidas\n• Marcar a entrada como CANCELADA\n• Liberar a NFe para reprocessamento\n\nEsta ação não pode ser desfeita.`}
        type="danger"
        confirmText="Sim, Cancelar Entrada"
        cancelText="Voltar"
        loading={loading}
      />

      <ConfirmationModal
        isOpen={showConfirmarSemCusto}
        onClose={() => setShowConfirmarSemCusto(false)}
        onConfirm={handleConfirmarSemCusto}
        title="Confirmar sem Custo"
        message={`Confirmar a entrada ${entrada.numeroNF} SEM recalcular o custo?\n\n• O custo do item é calculado normalmente\n• O custo médio e o preço de venda dos produtos NÃO são atualizados\n\n(Equivale ao "Confirmar Entrada sem CUSTO" do sistema antigo.)`}
        type="warning"
        confirmText="Sim, Confirmar sem Custo"
        cancelText="Cancelar"
        loading={loading}
      />

      <MessageModal
        isOpen={showMessage}
        onClose={() => setShowMessage(false)}
        title={messageData.title}
        message={messageData.message}
        type={messageData.type}
      />

      <ExportarItensEntradaModal
        isOpen={exportarItensModal.open}
        onClose={() => setExportarItensModal((s) => ({ ...s, open: false }))}
        entradaId={entrada.id}
        formato={exportarItensModal.formato}
      />

      <ImprimirEntradaModal
        isOpen={showImprimir}
        onClose={() => setShowImprimir(false)}
        entradaId={entrada.id}
        numeroEntrada={entrada.numeroEntrada || entrada.numeroNF}
      />

      <RomaneioModal
        open={showRomaneio}
        onClose={() => setShowRomaneio(false)}
        entradaId={entrada.id}
        numeroEntrada={entrada.numeroEntrada || entrada.numeroNF}
        obrigatorio={false}
        onSalvoComSucesso={() => {
          setShowRomaneio(false);
          setMessageData({
            title: 'Romaneio Salvo!',
            message: 'Os produtos foram distribuídos entre os armazéns com sucesso.',
            type: 'success'
          });
          setShowMessage(true);
          if (onRefresh) {
            setTimeout(() => onRefresh(), 1000);
          }
        }}
      />

      <ConfirmarPrecoModal
        isOpen={showConfirmarPreco}
        onClose={() => setShowConfirmarPreco(false)}
        onConfirm={handleConfirmarPreco}
        numeroNF={entrada.numeroNF}
        entradaId={entrada.id}
        loading={loading}
      />

      <ConfirmarEstoqueModal
        isOpen={showConfirmarEstoque}
        onClose={() => setShowConfirmarEstoque(false)}
        onConfirm={handleConfirmarEstoque}
        numeroNF={entrada.numeroNF}
        entradaId={entrada.id}
        loading={loading}
      />

      {consultaTipo && (
        <ConsultaEntradaModal
          isOpen={!!consultaTipo}
          tipo={consultaTipo}
          entradaId={entrada.id}
          numeroEntrada={entrada.numeroEntrada || entrada.numeroNF}
          onClose={() => setConsultaTipo(null)}
        />
      )}
    </>
  );
};