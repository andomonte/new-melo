/**
 * Mantém um menu flutuante (dropdown de "Ações" renderizado via portal no
 * <body>) inteiro dentro da janela.
 *
 * As telas calculam a posição do menu ao clicar, com uma altura ESTIMADA. Quando
 * o menu é maior que a estimativa (ex.: Produtos, com muitas opções) ou a linha
 * está perto do rodapé, ele ficava cortado embaixo. Esta função mede a altura
 * REAL depois de renderizado e:
 *  - sobe o menu o necessário para caber (efeito de "abrir para cima");
 *  - se nem a tela inteira comporta, limita a altura e liga a rolagem.
 *
 * Uso: no ref do menu — `ref={(el) => { dropdownRefs.current[id] = el; ajustarMenuNaTela(el); }}`.
 * Idempotente: pode ser chamada a cada render.
 */
export function ajustarMenuNaTela(el: HTMLElement | null): void {
  if (typeof window === 'undefined' || !el) return;

  const aplicar = () => {
    if (!el.isConnected) return;
    const posicao = getComputedStyle(el).position;
    // Só menus soltos na página; nunca mexe em elementos do fluxo normal.
    if (posicao !== 'absolute' && posicao !== 'fixed') return;

    const margem = 8;
    const alturaTela = window.innerHeight;
    const alturaMax = alturaTela - margem * 2;

    if (el.scrollHeight > alturaMax) {
      el.style.maxHeight = `${alturaMax}px`;
      el.style.overflowY = 'auto';
    }

    const r = el.getBoundingClientRect();
    const topoIdeal = Math.min(Math.max(r.top, margem), alturaTela - margem - r.height);
    const delta = r.top - Math.max(topoIdeal, margem);
    if (Math.abs(delta) < 1) return;

    const topoAtual = posicao === 'fixed' ? r.top : el.offsetTop;
    el.style.top = `${topoAtual - delta}px`;
  };

  // Mede depois do layout (o ref é chamado logo que o nó entra no DOM).
  window.requestAnimationFrame(aplicar);
}

export default ajustarMenuNaTela;
