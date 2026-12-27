// Utilidades das rotas /api/compras/reposicao/* (ver tela.ts).
import type { NextApiRequest, NextApiResponse } from 'next';
import { ErroTela, type FiltrosTela } from './tela';


/** Filtros da tela vindos da query (?situacao=&codseg=&codmarca=&codgpp=&busca=&todos=1&colunas=[json]). */
export function filtrosDaQuery(q: NextApiRequest['query']): FiltrosTela {
  const s = (k: string) => (typeof q[k] === 'string' ? String(q[k]).trim() : '') || undefined;
  let colunas: FiltrosTela['colunas'] = [];
  try {
    const c = s('colunas');
    if (c) colunas = (JSON.parse(c) as any[]).filter((x) => x && typeof x.campo === 'string').slice(0, 30);
  } catch {
    colunas = [];
  }
  return {
    situacao: s('situacao'),
    situacaoQuebras: s('situacaoQuebras'),
    codseg: s('codseg'),
    codmarca: s('codmarca'),
    codgpp: s('codgpp'),
    busca: s('busca'),
    soComAcao: s('todos') !== '1',
    colunas,
  };
}

export function erro(res: NextApiResponse, e: any) {
  if (e instanceof ErroTela) return res.status(400).json({ error: e.message });
  console.error('[reposicao]', e);
  return res.status(500).json({ error: 'Erro ao processar a reposição de estoque.', detalhe: e?.message });
}
