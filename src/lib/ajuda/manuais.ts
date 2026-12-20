/**
 * Lê o texto do manual (o mesmo que gera o Word e o PDF) como blocos para a página de Ajuda.
 * Só no servidor.
 */
import fs from 'fs';
import path from 'path';
import compras from './compras/conteudo';
import estoque from './estoque/conteudo';
import financeiro from './financeiro/conteudo';
import vendas from './vendas/conteudo';

export type Bloco =
  | { t: 'h1' | 'h2' | 'h3'; id: string; texto: string; so?: string }
  | { t: 'p' | 'dica' | 'aten'; texto: string; so?: string }
  | { t: 'ul'; itens: string[]; so?: string }
  | { t: 'ol'; itens: string[]; so?: string }
  | { t: 'img'; nome: string; legenda: string; fig: number; w: number; h: number; largura: number; so?: string }
  | { t: 'tab'; cab: string[]; linhas: string[][]; larguras: number[]; so?: string };

export type Manual = { titulo: string; versao: string; blocos: Bloco[] };

const FONTES: Record<string, any> = { compras, estoque, financeiro, vendas };

export const pastaManual = (slug: string) => path.join(process.cwd(), 'src', 'lib', 'ajuda', slug);
export const existeManual = (slug: string) => Object.prototype.hasOwnProperty.call(FONTES, slug);
export const arquivoPdf = (slug: string) => `${FONTES[slug].arquivo}.pdf`;

const prontos = new Map<string, Manual>();

export function lerManual(slug: string): Manual {
  const pronto = prontos.get(slug);
  if (pronto && process.env.NODE_ENV === 'production') return pronto;
  const fonte = FONTES[slug];
  const blocos: Bloco[] = [];
  let cap = 0;
  let sec = 0;
  let fig = 0;
  const texto = (t: 'p' | 'dica' | 'aten') => (s: string, o: { so?: string } = {}) => { blocos.push({ t, texto: s, so: o.so }); };
  const lista = (t: 'ul' | 'ol') => (...itens: string[]) => { blocos.push({ t, itens }); };
  const sub = (t: 'h2' | 'h3') => (s: string, o: { so?: string } = {}) => {
    sec += 1;
    blocos.push({ t, id: `c${cap}-${sec}`, texto: s, so: o.so });
  };
  fonte.conteudo({
    h1: (s: string) => { cap += 1; sec = 0; blocos.push({ t: 'h1', id: `c${cap}`, texto: s }); },
    h2: sub('h2'),
    h3: sub('h3'),
    p: texto('p'), dica: texto('dica'), aten: texto('aten'),
    ul: lista('ul'), ol: lista('ol'),
    tab: (cab: string[], linhas: string[][], larguras: number[], o: { so?: string } = {}) => {
      blocos.push({ t: 'tab', cab, linhas, larguras, so: o.so });
    },
    img: (nome: string, legenda: string, largura = 640) => {
      // PNG: largura e altura nos bytes 16 a 24. A página reserva o espaço antes de carregar.
      const b = fs.readFileSync(path.join(pastaManual(slug), 'img', `${nome}.png`));
      fig += 1;
      blocos.push({ t: 'img', nome, legenda, fig, w: b.readUInt32BE(16), h: b.readUInt32BE(20), largura });
    },
  });
  const manual = { titulo: fonte.titulo, versao: fonte.versao, blocos };
  prontos.set(slug, manual);
  return manual;
}
