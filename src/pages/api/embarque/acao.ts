/**
 * POST /api/embarque/acao
 * { acao: 'associar' | 'limpar' | 'automatico' | 'excluir', embId, melo, codprodOrigem?, codprodDestino?, confirmar?, username? }
 *
 * associar   — liga o item ao produto local e grava nele o código único. Sem `confirmar`, devolve
 *              os avisos (marca diferente, código único em outro produto...) sem gravar.
 * limpar     — desfaz a associação e devolve aos produtos o código único que tinham antes.
 * automatico — associa pelo código único os itens ainda sem produto.
 * excluir    — apaga um embarque importado por engano (sem pedido e sem entradas).
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { parseCookies } from 'nookies';
import { getPgPoolFilial } from '@/lib/pg';
import { resolverCodusrDelphi } from '@/lib/usuario/codusrDelphi';
import {
  associarItemEmbarque,
  associarPorCodunico,
  EmbarqueErro,
  excluirEmbarque,
  limparItemEmbarque,
} from '@/lib/compras/embarque';
import { semAcao } from '@/lib/acessos/exigirAcao';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  // Modelo novo de acessos: quem está no acesso novo precisa da ação (os demais: como hoje).
  // excluir → excluir-embarque; associar/limpar/automatico (associação de produto) → editar.
  if (req.method !== 'GET') {
    const chave = req.body?.acao === 'excluir' ? 'excluir-embarque' : 'editar';
    if (await semAcao(req, res, '/compras/entrada-xml/embarque', chave)) return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).json({ success: false, message: 'Método não permitido' });
  }
  const { acao, codprodOrigem, codprodDestino, confirmar, username } = req.body || {};
  const embId = Number(req.body?.embId);
  const melo = Number(req.body?.melo);
  if (!embId || !melo) return res.status(400).json({ success: false, message: 'Informe o embarque' });

  const cookies = parseCookies({ req });
  const pool = await getPgPoolFilial(req);
  const client = await pool.connect();
  try {
    const usr = await resolverCodusrDelphi(req, client, username || cookies.userName).catch(() => ({ login: '', codusr: null }));
    const usuario = { usuario: String(usr.login || username || cookies.userName || 'Sistema').substring(0, 100), codusr: usr.codusr };

    await client.query('BEGIN');
    let resposta: any;
    if (acao === 'associar') {
      if (!codprodOrigem || !codprodDestino) throw new EmbarqueErro('Informe o item e o produto.');
      const r = await associarItemEmbarque(client, {
        embId, melo, codprodOrigem: String(codprodOrigem), codprodDestino: String(codprodDestino).trim(),
        confirmar: !!confirmar, usuario,
      });
      if (!r.gravado) {
        await client.query('ROLLBACK');
        return res.status(200).json({ success: true, precisaConfirmar: true, avisos: r.avisos });
      }
      resposta = { message: `Item associado ao produto ${codprodDestino}.`, avisos: r.avisos };
    } else if (acao === 'limpar') {
      if (!codprodOrigem) throw new EmbarqueErro('Informe o item.');
      const r = await limparItemEmbarque(client, { embId, melo, codprodOrigem: String(codprodOrigem), usuario });
      const partes = ['Associação desfeita.'];
      if (r.restaurados.length) {
        partes.push(
          'Código único devolvido: ' +
            r.restaurados.map((x) => `${x.codprod} → ${x.codunico ?? 'sem código'}`).join(', ') + '.',
        );
      }
      if (r.mantidos.length) partes.push(`Mantido (alterado depois por outra via): ${r.mantidos.join(', ')}.`);
      resposta = { message: partes.join(' '), ...r };
    } else if (acao === 'automatico') {
      const n = await associarPorCodunico(client, embId, melo);
      resposta = { message: n ? `${n} linha(s) associada(s) pelo código único.` : 'Nenhum item novo encontrado pelo código único.' };
    } else if (acao === 'excluir') {
      await excluirEmbarque(client, embId, melo);
      resposta = { message: 'Embarque excluído. O XML pode ser importado de novo.' };
    } else {
      throw new EmbarqueErro('Ação inválida.');
    }
    await client.query('COMMIT');
    return res.status(200).json({ success: true, ...resposta });
  } catch (e: any) {
    await client.query('ROLLBACK').catch(() => {});
    if (e instanceof EmbarqueErro) return res.status(e.status).json({ success: false, message: e.message });
    console.error('Erro na ação do embarque:', e);
    return res.status(500).json({ success: false, message: e?.message || 'Erro na ação do embarque' });
  } finally {
    client.release();
  }
}
