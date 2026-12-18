import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle, Info, AlertCircle, Loader2 } from 'lucide-react';

interface ConfirmationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  type?: 'warning' | 'danger' | 'info' | 'success';
  confirmText?: string;
  cancelText?: string;
  loading?: boolean;
  /** Alerta de um botão só (esconde o Cancelar) */
  hideCancel?: boolean;
  /** Ignora o Enter por N ms após abrir (evita que o Enter de um modal anterior
   *  cascateie e confirme este sem querer). Padrão 0 (sem guarda). */
  enterDelayMs?: number;
}

const ConfirmationModal: React.FC<ConfirmationModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  type = 'info',
  confirmText = 'Confirmar',
  cancelText = 'Cancelar',
  loading = false,
  hideCancel = false,
  enterDelayMs = 0,
}) => {
  // Teclado: Enter confirma, Esc cancela/fecha (padrão do sistema antigo).
  useEffect(() => {
    if (!isOpen) return;
    // Janela de guarda: ignora o Enter nos primeiros enterDelayMs após abrir,
    // para o Enter que confirmou um modal anterior não cascatear neste.
    const abertoEm = Date.now();
    const onKey = (e: KeyboardEvent) => {
      if (loading) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        if (enterDelayMs > 0 && Date.now() - abertoEm < enterDelayMs) return;
        onConfirm();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, loading, onConfirm, onClose, enterDelayMs]);

  if (!isOpen || typeof document === 'undefined') return null;

  const getIcon = () => {
    switch (type) {
      case 'warning':
        return <AlertTriangle className="w-8 h-8 text-yellow-500" />;
      case 'danger':
        return <AlertCircle className="w-8 h-8 text-red-500" />;
      case 'success':
        return <CheckCircle className="w-8 h-8 text-green-500" />;
      case 'info':
      default:
        return <Info className="w-8 h-8 text-blue-500" />;
    }
  };

  const getButtonColor = () => {
    switch (type) {
      case 'warning':
        return 'bg-yellow-600 hover:bg-yellow-700';
      case 'danger':
        return 'bg-red-600 hover:bg-red-700';
      case 'success':
        return 'bg-green-600 hover:bg-green-700';
      case 'info':
      default:
        return 'bg-blue-600 hover:bg-blue-700';
    }
  };

  // Portal para o body + z acima do Dialog (z-50) e pointer-events reabilitado,
  // pois o Radix Dialog aplica pointer-events:none no body enquanto aberto.
  // Sem isso, a confirmação aninhada em um modal ficava atrás/inclicável.
  return createPortal(
    <div
      data-confirmacao-modal
      className="fixed inset-0 bg-black bg-opacity-50 flex justify-center items-center z-[60] pointer-events-auto"
    >
      <div className="bg-white dark:bg-slate-800 p-6 rounded-md shadow-lg sm:min-w-[400px] max-w-[500px] mx-4">
        <div className="text-center mb-6">
          <div className="flex justify-center mb-4">
            {getIcon()}
          </div>
          <h2 className="text-lg font-semibold text-gray-800 dark:text-gray-100 mb-3">
            {title}
          </h2>
          <p className="text-gray-700 dark:text-gray-300 leading-relaxed whitespace-pre-line">
            {message}
          </p>
        </div>
        
        <div className="flex justify-end space-x-3">
          {!hideCancel && (
            <button
              onClick={onClose}
              disabled={loading}
              className="px-4 py-2 text-gray-600 dark:text-gray-300 border border-gray-300 dark:border-gray-600 rounded hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
            >
              {cancelText}
            </button>
          )}
          <button
            onClick={onConfirm}
            disabled={loading}
            className={`px-4 py-2 text-white rounded disabled:opacity-50 flex items-center gap-2 ${getButtonColor()}`}
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {loading ? 'Processando...' : confirmText}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default ConfirmationModal;