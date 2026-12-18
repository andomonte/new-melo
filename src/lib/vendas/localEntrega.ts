// src/lib/vendas/localEntrega.ts
//
// Local de entrega da venda, igual ao Delphi (Univenda.pas + CALCULO_IMPOSTO + FATURAMENTOS):
//  - só o cliente com dbclien.local_entrega = 'S' pode usar;
//  - o local é OUTRO cliente do cadastro; dbvenda.localentregacliente guarda o código dele;
//  - na saída, o imposto é calculado pelo cliente do local de entrega, não pelo comprador
//    (ORIGEM_DESTINO, parâmetro CodigoTerceiro);
//  - a fatura leva o código em dbfatura.local_entrega e a NF-e leva o grupo <entrega>.

type Consulta = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };

export class LocalEntregaInvalido extends Error {}

/** Código do cliente a partir de "18234" ou "18234 - NOME" (formato antigo do web). */
export function codigoLocalEntrega(valor: unknown): string | null {
  const m = String(valor ?? '').trim().match(/^(\d{1,5})(?:\s*-.*)?$/);
  return m ? m[1].padStart(5, '0') : null;
}

// Saídas em que o Oracle não troca o destino pelo local de entrega.
const SAIDA_SEM_LOCAL = [
  'DEVOLUCAO', 'REMESSA_GARANTIA_FABRICA', 'REMESSA_CONSERTO', 'EXTRAVIO_AVARIA',
];

/** Cliente que define o imposto: o do local de entrega, quando houver, senão o comprador. */
export function clienteDoImposto(
  codcli: unknown,
  localEntrega: unknown,
  movimentacao: string = 'SAIDA',
  operacao: string = 'VENDA',
): string {
  const comprador = String(codcli ?? '').trim();
  const local = codigoLocalEntrega(localEntrega);
  if (!local || String(movimentacao).toUpperCase() !== 'SAIDA') return comprador;
  const op = String(operacao).toUpperCase();
  return SAIDA_SEM_LOCAL.some((p) => op.startsWith(p)) ? comprador : local;
}

/** Confere o local informado na venda e devolve o código a gravar (null = sem local). */
export async function validarLocalEntrega(
  client: Consulta, codcli: unknown, valor: unknown,
): Promise<string | null> {
  const local = codigoLocalEntrega(valor);
  const comprador = String(codcli ?? '').trim();
  if (!local || local === comprador) return null;
  const { rows } = await client.query(
    `SELECT codcli, local_entrega FROM dbclien WHERE codcli = ANY($1)`, [[comprador, local]],
  );
  const doCodigo = (c: string) => rows.find((r) => String(r.codcli).trim() === c);
  if (String(doCodigo(comprador)?.local_entrega ?? '').toUpperCase() !== 'S') {
    throw new LocalEntregaInvalido('Este cliente não está habilitado para local de entrega (cadastro do cliente, aba Comercial).');
  }
  if (!doCodigo(local)) throw new LocalEntregaInvalido(`Local de entrega inválido: cliente ${local} não encontrado.`);
  return local;
}

/** Local de entrega das vendas de uma fatura. A nota só comporta um. */
export async function localEntregaDasVendas(client: Consulta, codvendas: any[]): Promise<string | null> {
  if (!codvendas.length) return null;
  const { rows } = await client.query(
    `SELECT localentregacliente FROM dbvenda WHERE codvenda = ANY($1)`, [codvendas.map(String)],
  );
  const locais = Array.from(new Set(rows.map((r) => codigoLocalEntrega(r.localentregacliente)).filter(Boolean))) as string[];
  if (locais.length > 1) {
    throw new LocalEntregaInvalido(`As vendas têm locais de entrega diferentes (${locais.join(', ')}). Fature cada uma separadamente.`);
  }
  return locais[0] ?? null;
}

const digitos = (v: unknown) => String(v ?? '').replace(/\D/g, '');
const texto = (v: unknown) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, 60).trim();

/**
 * Grupo <entrega> da NF-e (UniXmlNfe.pas, MontaNivelG), a partir de dbfatura.local_entrega.
 * null = fatura sem local de entrega. Local no exterior (UF EX) ou consumidor balcão não gera grupo.
 */
export async function entregaDaFatura(
  client: Consulta, codfat: unknown,
): Promise<{ entrega: Record<string, string>; cMunDest: string | null } | null> {
  if (!codfat) return null;
  const { rows } = await client.query(
    `SELECT le.codcli, le.nome, le.cpfcgc, le.ender, le.numero, le.bairro, le.codmunicipio, le.uf, le.cep, le.iest,
            COALESCE(m.descricao, le.cidade) AS municipio, c.codmunicipio AS cmun_dest, f.codcli AS comprador
       FROM dbfatura f
       JOIN dbclien c ON c.codcli = f.codcli
       JOIN dbclien le ON le.codcli = substring(btrim(f.local_entrega) from '^[0-9]{5}')
       LEFT JOIN dbmunicipio m ON m.codmunicipio = le.codmunicipio
      WHERE f.codfat = $1 LIMIT 1`,
    [String(codfat)],
  );
  const l = rows[0];
  if (!l || l.codcli === l.comprador || l.codcli === '99999' || String(l.uf).trim().toUpperCase() === 'EX') return null;

  const doc = digitos(l.cpfcgc);
  const cMun = digitos(l.codmunicipio);
  const faltando = [
    doc.length !== 14 && doc.length !== 11 ? 'CNPJ/CPF' : '',
    texto(l.ender).length < 2 ? 'endereço' : '',
    texto(l.bairro).length < 2 ? 'bairro' : '',
    cMun.length !== 7 ? 'município' : '',
  ].filter(Boolean);
  if (faltando.length) {
    throw new LocalEntregaInvalido(`Complete o cadastro do local de entrega (cliente ${l.codcli}): ${faltando.join(', ')}.`);
  }
  const cep = digitos(l.cep);
  const ie = digitos(l.iest);
  const dest = digitos(l.cmun_dest);
  return {
    entrega: {
      ...(doc.length === 14 ? { CNPJ: doc } : { CPF: doc }),
      xNome: texto(l.nome),
      xLgr: texto(l.ender),
      nro: texto(l.numero) || 'S/N',
      xBairro: texto(l.bairro),
      cMun,
      xMun: texto(l.municipio),
      UF: String(l.uf).trim().toUpperCase(),
      ...(cep.length === 8 ? { CEP: cep } : {}),
      cPais: '1058',
      xPais: 'BRASIL',
      ...(ie.length >= 2 ? { IE: ie } : {}),
    },
    cMunDest: dest.length === 7 ? dest : null,
  };
}
