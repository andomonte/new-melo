/**
 * Cabecalho da tela de Entradas de Mercadorias
 */

import React from 'react';
import { Package, RefreshCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { usePode } from '@/hooks/usePode';

interface EntradasHeaderProps {
  onRefresh: () => void;
  onNovaEntrada: () => void;
  onGerarEntrada: () => void;
  canManageEntradas: boolean;
}

export const EntradasHeader: React.FC<EntradasHeaderProps> = ({
  onRefresh,
  onNovaEntrada,
  onGerarEntrada,
  canManageEntradas,
}) => {
  // Modelo novo de acessos: quem está no acesso novo precisa da ação (os demais: como hoje).
  const pode = usePode('/compras/entradas');
  return (
    <div className="px-6 pt-4 pb-2 flex-shrink-0">
      <div className="flex justify-between items-center">
        <div className="text-lg font-bold text-[#347AB6] dark:text-gray-200">
          Entradas de Mercadorias
        </div>

        <div className="flex items-center gap-2">
          <Button
            onClick={onRefresh}
            variant="outline"
            size="sm"
            className="flex items-center gap-1"
          >
            <RefreshCcw size={16} />
          </Button>

          {canManageEntradas && pode('gerar-entrada') && (
            // Mesmo "Gerar Entrada" da tela Entrada por XML/NFe: gera a entrada
            // a partir de uma NF-e já recebida/associada, sem sair desta tela.
            <Button
              onClick={onGerarEntrada}
              size="sm"
              className="flex items-center gap-1 bg-green-600 hover:bg-green-700 text-white"
            >
              <Package size={18} />
              Gerar Entrada
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};
