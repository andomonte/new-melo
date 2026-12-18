import { useEffect, useRef } from 'react';
import type React from 'react';

/**
 * Campos que aceitam teclado, leitor (pistola USB ou Bluetooth) e coletor com leitor embutido.
 *
 * Esses aparelhos "digitam" o código como um teclado muito rápido. A leitura termina:
 *  - com Enter ou Tab no final (o padrão de fábrica da maioria); ou
 *  - sem sufixo: rajada de teclas (menos de 35 ms entre elas) seguida de uma pausa.
 */
const INTERVALO_RAJADA = 35;
const PAUSA_FIM = 130;
const MINIMO_RAJADA = 6;

/** Separa a rajada do leitor da digitação. base = o que havia no campo antes da rajada. */
function useRajada() {
  const r = useRef({ inicio: 0, ultima: 0, teclas: 0, base: '' });
  return {
    tecla: (antes: string, nova: string) => {
      const agora = performance.now();
      const a = r.current;
      if (!a.teclas || agora - a.ultima > PAUSA_FIM || nova.length <= 1) r.current = { inicio: agora, ultima: agora, teclas: 1, base: antes };
      else r.current = { ...a, ultima: agora, teclas: a.teclas + 1 };
    },
    ehLeitor: () => {
      const a = r.current;
      return a.teclas >= MINIMO_RAJADA && (a.ultima - a.inicio) / (a.teclas - 1) < INTERVALO_RAJADA;
    },
    zerar: () => { const { base } = r.current; r.current = { inicio: 0, ultima: 0, teclas: 0, base: '' }; return base; },
  };
}

interface OpcoesLeitor {
  valor: string;
  mudar: (v: string) => void;
  /** leitura completa ou Enter */
  aoLer: (texto: string) => void;
  /** ganha o foco ao ficar ativo e recebe as teclas mesmo sem foco: a leitura não se perde */
  ativo: boolean;
  /** não abre o teclado da tela no celular/coletor (o campo é só do leitor) */
  semTecladoVirtual?: boolean;
}

/** Campo que recebe o código lido ou digitado. */
export function useLeitorCodigo({ valor, mudar, aoLer, ativo, semTecladoVirtual }: OpcoesLeitor) {
  const ref = useRef<HTMLInputElement>(null);
  const rajada = useRajada();
  const fim = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aoLerRef = useRef(aoLer);
  aoLerRef.current = aoLer;

  const concluir = (texto: string) => {
    if (fim.current) clearTimeout(fim.current);
    rajada.zerar();
    if (texto.trim()) aoLerRef.current(texto);
  };

  useEffect(() => {
    if (!ativo) return;
    const t = setTimeout(() => ref.current?.focus(), 60);
    const aoTeclar = (e: KeyboardEvent) => {
      const alvo = e.target as HTMLElement | null;
      if (e.ctrlKey || e.altKey || e.metaKey || e.key.length !== 1) return;
      if (alvo && /^(INPUT|TEXTAREA|SELECT)$/.test(alvo.tagName)) return;
      ref.current?.focus();
    };
    window.addEventListener('keydown', aoTeclar, true);
    return () => {
      clearTimeout(t);
      if (fim.current) clearTimeout(fim.current);
      window.removeEventListener('keydown', aoTeclar, true);
    };
  }, [ativo]);

  return {
    ref,
    value: valor,
    inputMode: (semTecladoVirtual ? 'none' : 'text') as 'none' | 'text',
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      const v = e.target.value;
      rajada.tecla(valor, v);
      mudar(v);
      if (fim.current) clearTimeout(fim.current);
      if (rajada.ehLeitor()) fim.current = setTimeout(() => concluir(v), PAUSA_FIM);
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key !== 'Enter' && !(e.key === 'Tab' && rajada.ehLeitor())) return;
      e.preventDefault();
      concluir(e.currentTarget.value);
    },
  };
}

interface OpcoesQtd {
  valor: string;
  mudar: (v: string) => void;
  /** leram um código com o cursor na quantidade: o campo volta ao que era e o código vem aqui */
  aoLer: (texto: string) => void;
  aoEnter: () => void;
}

/** Campo de quantidade: aceita digitação e não deixa o leitor escrever o código de barras nele. */
export function useCampoQuantidade({ valor, mudar, aoLer, aoEnter }: OpcoesQtd) {
  const rajada = useRajada();
  const fim = useRef<ReturnType<typeof setTimeout> | null>(null);
  const texto = useRef('');
  const concluir = () => {
    if (fim.current) clearTimeout(fim.current);
    const base = rajada.zerar();
    const lido = texto.current;
    mudar(base);
    // o código entrou depois do que já estava no campo (ou no lugar, se estava selecionado)
    aoLer(base && lido.startsWith(base) && lido.length - base.length >= MINIMO_RAJADA ? lido.slice(base.length) : lido);
  };
  useEffect(() => () => { if (fim.current) clearTimeout(fim.current); }, []);
  return {
    value: valor,
    inputMode: 'numeric' as const,
    onFocus: (e: React.FocusEvent<HTMLInputElement>) => e.currentTarget.select(),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      texto.current = e.target.value;
      rajada.tecla(valor, e.target.value);
      mudar(e.target.value.replace(/\D/g, ''));
      if (fim.current) clearTimeout(fim.current);
      if (rajada.ehLeitor()) fim.current = setTimeout(concluir, PAUSA_FIM);
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key !== 'Enter' && !(e.key === 'Tab' && rajada.ehLeitor())) return;
      e.preventDefault();
      if (rajada.ehLeitor()) concluir(); else aoEnter();
    },
  };
}
