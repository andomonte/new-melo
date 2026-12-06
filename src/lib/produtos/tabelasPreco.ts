/**
 * Tabelas de preço de venda (dbformacaoprvenda."TIPOPRECO" e dbclien.prvenda).
 *
 * Lista única para as telas novas. Quando existir o cadastro de tabelas de preço,
 * esta lista passa a vir dele; até lá, são as 8 tabelas do Oracle.
 */
export interface TabelaPreco {
  tipo: number;
  rotulo: string;
}

export const TABELAS_PRECO: TabelaPreco[] = [
  { tipo: 0, rotulo: 'Balcão' },
  { tipo: 1, rotulo: 'ZFM' },
  { tipo: 2, rotulo: 'Interior' },
  { tipo: 3, rotulo: 'ALC' },
  { tipo: 4, rotulo: 'Amazônia Ocidental' },
  { tipo: 5, rotulo: 'Fora do Estado' },
  { tipo: 6, rotulo: 'Fora do Estado Varejo' },
  { tipo: 7, rotulo: 'Roraima' },
];

/** Chave da coluna de preço de uma tabela na consulta (preco_0, preco_1...). */
export const colunaPreco = (tipo: number) => `preco_${tipo}`;
