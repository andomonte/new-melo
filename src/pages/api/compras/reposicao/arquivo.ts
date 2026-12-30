// GET /api/compras/reposicao/arquivo?tipo=faltando|sobrando|breve|iminente|perda&comprador=
// Baixa o arquivo do e-mail (formato do SAV) com a posição atual. Quem não tem RPTD recebe só os grupos
// do seu comprador.
import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPool } from '@/lib/pg';
import * as t from '@/lib/compras/reposicao/tela';
import { gerarArquivo, TIPOS_ARQUIVO, type TipoArquivo } from '@/lib/compras/reposicao/relatorios';
import { erro } from '@/lib/compras/reposicao/rotas';

export const config = { api: { responseLimit: false } };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Método não permitido' });
  }
  try {
    const e = await t.escopo(req, String(req.query.comprador || ''), { livre: true });
    if (!e) return res.status(403).json({ error: 'Sem acesso à Reposição de Estoque.' });
    if (e.semComprador) return res.status(403).json({ error: 'Seu login não tem comprador nesta filial.' });
    const tipo = String(req.query.tipo || '') as TipoArquivo;
    if (!TIPOS_ARQUIVO.includes(tipo)) return res.status(400).json({ error: 'Arquivo inválido.' });
    const a = await gerarArquivo(getPgPool(), tipo, { comprador: e.comprador });
    res.setHeader('Content-Type', a.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${a.nome}"`);
    res.setHeader('Content-Length', String(a.conteudo.length));
    return res.status(200).send(a.conteudo);
  } catch (x) {
    return erro(res, x);
  }
}
