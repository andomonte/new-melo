import type { PoolClient } from 'pg';
import { sqlPromocaoDoCliente } from '@/lib/vendas/promocaoCliente';
import {
  avaliarPreco,
  precoComPromocao,
  regraPadrao,
  type AvaliacaoPreco,
  type PermissaoPreco,
  type RegraTabela,
} from '@/lib/vendas/regraPreco';

/**
 * Confere os preços de uma venda no SERVIDOR (etapa 2 do documento "Alteração Vendas").
 * O preço de referência vem do banco (tabela do cliente em dbformacaoprvenda), nunca do que a tela mandou.
 */

export interface ItemConferir {
  codprod: string;
  prunit: number;
  qtd?: number;
  ref?: string;
  id_promocao_item?: number | null;
  promocao?: { id_promocao_item?: number } | null;
  promoInfo?: { id_promocao_item?: number } | null;
}

export interface ItemConferido {
  codprod: string;
  ref: string;
  qtd: number;
  preco: number;
  precoTabela: number;
  custo: number;
  avaliacao: AvaliacaoPreco;
}

export interface ResultadoConferencia {
  tipo: number;
  regra: RegraTabela;
  permissao: PermissaoPreco;
  itens: ItemConferido[];
  recusados: ItemConferido[];
  liberacao: boolean; // algum item exige liberação
  excecoes: ItemConferido[]; // reduções abaixo da tabela aceitas (registrar)
}

export async function carregarRegraTabela(client: PoolClient, tipo: number): Promise<RegraTabela> {
  const ok = await client.query(`SELECT to_regclass('cad_tabela_preco') IS NOT NULL AS ok`);
  if (!ok.rows[0]?.ok) return regraPadrao(tipo);
  const r = await client.query(
    `SELECT tipo, descricao, editar_preco, margem_nacional, margem_importado FROM cad_tabela_preco WHERE tipo = $1`,
    [tipo],
  );
  const x = r.rows[0];
  if (!x) return regraPadrao(tipo);
  return {
    tipo,
    descricao: String(x.descricao ?? '').trim(),
    editar_preco: x.editar_preco === 'S' ? 'S' : 'N',
    margem_nacional: Number(x.margem_nacional),
    margem_importado: Number(x.margem_importado),
  };
}

export const idPromo = (it: ItemConferir) => {
  const v = it.id_promocao_item ?? it.promocao?.id_promocao_item ?? it.promoInfo?.id_promocao_item;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

export async function conferirPrecosVenda(
  client: PoolClient,
  codcli: string,
  itens: ItemConferir[],
  permissao: PermissaoPreco,
): Promise<ResultadoConferencia> {
  const cli = await client.query(`SELECT prvenda FROM dbclien WHERE codcli = $1`, [String(codcli).trim()]);
  const tipo = Number(String(cli.rows[0]?.prvenda ?? '0').trim()) || 0;
  const regra = await carregarRegraTabela(client, tipo);

  const cods = Array.from(new Set(itens.map((i) => String(i.codprod).trim())));
  const pr = await client.query(
    `SELECT p.codprod, p.ref,
            COALESCE(p.prcompra,0)::float AS prcompra, COALESCE(p.dolar,'N') AS dolar,
            COALESCE(p.txdolarcompra,0)::float AS tx,
            (SELECT MAX(f."PRECOVENDA") FROM dbformacaoprvenda f
              WHERE f."CODPROD" = p.codprod AND f."TIPOPRECO" = $2 AND f."PRECOVENDA" > 0)::float AS preco_tabela
       FROM dbprod p WHERE p.codprod = ANY($1::text[])`,
    [cods, tipo],
  );
  const prods = new Map(pr.rows.map((r: any) => [String(r.codprod).trim(), r]));

  const ids = Array.from(new Set(itens.map(idPromo).filter((x): x is number => x != null)));
  const promos = new Map<number, { codprod: string; tipo: string; valor: number }>();
  if (ids.length) {
    const r = await client.query(
      `SELECT dpi.id_promocao_item, dpi.codprod,
              COALESCE(dpi.tipo_desconto_item, dp.tipo_desconto) AS tipo,
              COALESCE(dpi.valor_desconto_item, dp.valor_desconto) AS valor
         FROM dbpromocao_item dpi JOIN dbpromocao dp ON dp.id_promocao = dpi.id_promocao
        WHERE dpi.id_promocao_item = ANY($1::bigint[]) AND dp.ativa = TRUE
          AND now() BETWEEN dp.data_inicio AND dp.data_fim
          AND ${sqlPromocaoDoCliente('dp', '$2')}`,
      [ids, String(codcli).trim()],
    );
    for (const x of r.rows) promos.set(Number(x.id_promocao_item), { codprod: String(x.codprod).trim(), tipo: x.tipo, valor: Number(x.valor) });
  }

  const conferidos: ItemConferido[] = itens.map((it) => {
    const cod = String(it.codprod).trim();
    const p: any = prods.get(cod) ?? {};
    const precoTabela = Number(p.preco_tabela) || 0;
    const importado = p.dolar === 'S';
    const custo = Math.round(Number(p.prcompra || 0) * (importado && p.tx > 0 ? p.tx : 1) * 100) / 100;
    const promo = idPromo(it) != null ? promos.get(idPromo(it)!) : undefined;
    const precoPromocao = promo && promo.codprod === cod && precoTabela > 0 ? precoComPromocao(precoTabela, promo.tipo, promo.valor) : null;
    const preco = Number(it.prunit) || 0;
    return {
      codprod: cod,
      ref: String(it.ref || p.ref || cod).trim(),
      qtd: Number(it.qtd) || 0,
      preco,
      precoTabela,
      custo,
      avaliacao: avaliarPreco(permissao, regra, { precoTabela, preco, custo, importado, precoPromocao }),
    };
  });

  return {
    tipo,
    regra,
    permissao,
    itens: conferidos,
    recusados: conferidos.filter((c) => c.avaliacao.situacao === 'recusado'),
    liberacao: conferidos.some((c) => c.avaliacao.situacao === 'liberacao'),
    // Toda redução abaixo da tabela que passou (MPV, BPV ou indo p/ liberação) fica gravada
    // com o preço de tabela do momento — base do histórico de descontos da liberação.
    excecoes: conferidos.filter((c) => c.avaliacao.reduzido && c.avaliacao.situacao !== 'recusado'),
  };
}

function motivoReducao(r: ResultadoConferencia, e: ItemConferido): string {
  if (e.avaliacao.motivo) return e.avaliacao.motivo;
  if (e.avaliacao.situacao === 'liberacao') return 'Redução: venda para liberação';
  return `${r.permissao || 'Redução'}: reduzido até a margem`;
}

export function mensagemRecusados(r: ResultadoConferencia): string {
  const linhas = r.recusados.slice(0, 5).map((c) => `${c.ref}: ${c.avaliacao.motivo}`);
  const mais = r.recusados.length > 5 ? ` (+${r.recusados.length - 5})` : '';
  return `Preço não permitido — ${linhas.join(' · ')}${mais}`;
}

/** Grava as reduções de preço (se a tabela existir na filial). Roda dentro da transação da venda. */
export async function registrarExcecoesPreco(client: PoolClient, codvenda: string, r: ResultadoConferencia, usuario: string) {
  if (!r.excecoes.length) return;
  const ok = await client.query(`SELECT to_regclass('vda_preco_excecao') IS NOT NULL AS ok`);
  if (!ok.rows[0]?.ok) return;
  for (const e of r.excecoes) {
    await client.query(
      `INSERT INTO vda_preco_excecao (codvenda, codprod, tipo_preco, preco_tabela, preco_vendido, preco_margem, custo, qtd, permissao, motivo, usuario)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [codvenda, e.codprod, r.tipo, e.avaliacao.referencia, e.preco, e.avaliacao.precoMargem, e.custo, e.qtd, r.permissao, motivoReducao(r, e).slice(0, 60), usuario || null],
    );
  }
}
