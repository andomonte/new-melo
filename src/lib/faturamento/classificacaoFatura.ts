import type { PoolClient } from 'pg';

/**
 * Campos de classificação do cabeçalho da fatura (dbfatura), preenchidos como no Delphi
 * (UniFrmFaturamentoUnificado → FATURA_INCLUIR):
 *
 *  tipodoc  'V' = fatura de vendas ('I' = documento interno; o web só fatura vendas).
 *  tipofat  '1' = nota fiscal, '3' = F.A.G.
 *  tiponf   'C' = NFC-e (cupom, série 3), 'A' = NF-e; nulo na F.A.G.
 *  tipodest 'C' = cliente, 'M' = Melo:
 *             - entrada → 'M';
 *             - saída em nota fiscal → 'C' só nas operações VENDA e EXTRAVIO/AVARIA; as demais
 *               (transferência, remessas, devolução de compra…) → 'M';
 *             - F.A.G. → 'C', a não ser que o cliente seja uma filial (dbclien_filial) → 'M'.
 *  cfop1/cfop2  1º CFOP dos itens e o 1º CFOP diferente dele; nulos na F.A.G.
 *
 * Relatórios e rotinas portados do Delphi filtram por tipodoc='V', tipodest='C' e cfop1
 * (curva ABC, estoque mínimo, comissão, análise de faturamento…).
 */

const OPERACOES_DESTINO_CLIENTE = new Set(['VENDA', 'EXTRAVIO_AVARIA_FABRICA', 'EXTRAVIO_AVARIA_CLIENTE']);

/** O front manda 'F' (FAG) ou 'N' (nota fiscal) em "Tipo Documentação"; aceita também 'FAG'. */
export function ehFag(tipoDocumentacao: unknown): boolean {
  const t = String(tipoDocumentacao ?? '').toUpperCase().trim();
  return t === 'F' || t.includes('FAG');
}

export async function tipoDestinoFatura(
  client: PoolClient,
  p: { fag: boolean; movimentacao?: string | null; operacao?: string | null; codcli: string },
): Promise<'C' | 'M'> {
  if (String(p.movimentacao ?? 'SAIDA').toUpperCase().trim() === 'ENTRADA') return 'M';
  if (!p.fag) {
    return OPERACOES_DESTINO_CLIENTE.has(String(p.operacao ?? 'VENDA').toUpperCase().trim()) ? 'C' : 'M';
  }
  const filial = await client.query('SELECT 1 FROM dbclien_filial WHERE codcli = $1 LIMIT 1', [p.codcli]);
  return filial.rows.length ? 'M' : 'C';
}

/** Grava cfop1/cfop2 a partir dos itens já gravados em dbprodfat (nada na F.A.G.). */
export async function gravarCfopsCabecalho(client: PoolClient, codfat: string, fag: boolean): Promise<void> {
  if (fag) return;
  await client.query(
    `WITH itens AS (
       SELECT NULLIF(trim(cfop), '') AS cfop,
              row_number() OVER (ORDER BY codvenda, NULLIF(regexp_replace(nritem::text, '\\D', '', 'g'), '')::int NULLS LAST, ctid) AS ord
         FROM dbprodfat WHERE codfat = $1),
     c1 AS (SELECT cfop FROM itens WHERE cfop IS NOT NULL ORDER BY ord LIMIT 1),
     c2 AS (SELECT i.cfop FROM itens i, c1 WHERE i.cfop IS NOT NULL AND i.cfop <> c1.cfop ORDER BY i.ord LIMIT 1)
     UPDATE dbfatura SET cfop1 = (SELECT cfop FROM c1), cfop2 = (SELECT cfop FROM c2)
      WHERE codfat = $1`,
    [codfat],
  );
}
