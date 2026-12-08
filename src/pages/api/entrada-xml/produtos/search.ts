import type { NextApiRequest, NextApiResponse } from 'next';
import { getPgPool } from '@/lib/pgClient';

interface Produto {
  id: string;
  referencia: string;
  ref?: string; // Referência de fábrica (dbprod.ref)
  descricao: string;
  codigoBarras?: string;
  marca: string;
  estoque: number;
  tipo: string;
  localizacao?: string;
  /** Achado por referência com um caractere a mais ou a menos (outra marca, cadastro diferente). */
  refParecida?: boolean;
}

interface ProdutoSearchResponse {
  success: boolean;
  data?: Produto[];
  message?: string;
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<ProdutoSearchResponse>
) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', ['GET']);
    return res.status(405).end(`Method ${req.method} Not Allowed`);
  }

  const { search } = req.query;

  if (!search || typeof search !== 'string') {
    return res.status(400).json({
      success: false,
      message: 'Termo de busca é obrigatório'
    });
  }

  // Quando true, casa SOMENTE pela referência (p.ref) com match EXATO.
  const somenteRef = String(req.query.somenteRef ?? '') === 'true';
  // Quando true, casa SOMENTE pelo código interno (p.codprod): usado por quem já tem o
  // produto em mãos, como o item da ordem de compra.
  const somenteCodprod = String(req.query.somenteCodprod ?? '') === 'true';

  let client;

  try {
    const pool = getPgPool('manaus');
    client = await pool.connect();

    console.log('Buscando produtos com termo:', search);

    // Buscar produtos no banco de dados
    let result;

    if (somenteCodprod) {
      result = await client.query(`
        SELECT
          p.codprod as id,
          p.codprod as referencia,
          p.ref as ref,
          p.descr as descricao,
          p.codbar as codigo_barras,
          COALESCE(m.descr, 'SEM MARCA') as marca,
          COALESCE(p.qtest, 0) - COALESCE(p.qtdreservada, 0) as estoque,
          p.tipo as tipo,
          COALESCE(p.local, 'MERCADORIA') as localizacao
        FROM dbprod p
        LEFT JOIN dbmarcas m ON p.codmarca = m.codmarca
        WHERE p.codprod = $1
      `, [search.trim()]);
    } else if (somenteRef) {
      // "Somente referência": match EXATO em p.ref, tolerante a espaço/vírgula
      // (ex.: "MB 482" == "MB,482" == "mb  482"). "/" separa ref / marca:
      //   "MB 482"          => ref exata
      //   "MB 482 / bosch"  => ref exata E marca casa "bosch" (nome ou código)
      const barra = search.indexOf('/');
      const refParte = barra >= 0 ? search.slice(0, barra) : search;
      const marcaParte = (barra >= 0 ? search.slice(barra + 1) : '').trim();
      // normaliza: maiúsculo, trim, vírgula->espaço, colapsa espaços
      const norm = (s: string) =>
        s.toUpperCase().trim().replace(/,/g, ' ').replace(/\s+/g, ' ');
      const cond = [
        `REGEXP_REPLACE(REPLACE(UPPER(TRIM(p.ref)), ',', ' '), '\\s+', ' ', 'g') = $1`,
      ];
      const paramsRef: string[] = [norm(refParte)];
      if (marcaParte) {
        cond.push(`(m.descr ILIKE $2 OR p.codmarca ILIKE $2)`);
        paramsRef.push(`%${marcaParte}%`);
      }
      result = await client.query(`
        SELECT
          p.codprod as id,
          p.codprod as referencia,
          p.ref as ref,
          p.descr as descricao,
          p.codbar as codigo_barras,
          COALESCE(m.descr, 'SEM MARCA') as marca,
          COALESCE(p.qtest, 0) - COALESCE(p.qtdreservada, 0) as estoque,
          p.tipo as tipo,
          COALESCE(p.local, 'MERCADORIA') as localizacao
        FROM dbprod p
        LEFT JOIN dbmarcas m ON p.codmarca = m.codmarca
        WHERE ${cond.join(' AND ')}
        ORDER BY p.descr
        LIMIT 20
      `, paramsRef);
    } else {

    // Primeira tentativa: busca exata por código de barras
    result = await client.query(`
      SELECT
        p.codprod as id,
        p.codprod as referencia,
        p.ref as ref,
        p.descr as descricao,
        p.codbar as codigo_barras,
        COALESCE(m.descr, 'SEM MARCA') as marca,
        COALESCE(p.qtest, 0) - COALESCE(p.qtdreservada, 0) as estoque,
        p.tipo as tipo,
        COALESCE(p.local, 'MERCADORIA') as localizacao
      FROM dbprod p
      LEFT JOIN dbmarcas m ON p.codmarca = m.codmarca
      WHERE p.codbar = $1
      ORDER BY p.descr
      LIMIT 5
    `, [search]);

    // Se não encontrou por código de barras, buscar por descrição/código produto
    if (result.rows.length === 0) {
      // Quebrar busca em palavras para melhor matching
      const searchWords = search.trim().split(/\s+/);
      const whereConditions = searchWords.map((_, idx) =>
        `LOWER(p.descr) LIKE LOWER($${idx + 1})`
      ).join(' AND ');
      const searchParams = searchWords.map(word => `%${word}%`);

      result = await client.query(`
        SELECT
          p.codprod as id,
          p.codprod as referencia,
          p.ref as ref,
          p.descr as descricao,
          p.codbar as codigo_barras,
          COALESCE(m.descr, 'SEM MARCA') as marca,
          COALESCE(p.qtest, 0) - COALESCE(p.qtdreservada, 0) as estoque,
          p.tipo as tipo,
          COALESCE(p.local, 'MERCADORIA') as localizacao
        FROM dbprod p
        LEFT JOIN dbmarcas m ON p.codmarca = m.codmarca
        WHERE (
          LOWER(p.descr) LIKE LOWER($${searchParams.length + 1})
          OR LOWER(p.ref) LIKE LOWER($${searchParams.length + 1})
          OR p.codbar LIKE $${searchParams.length + 2}
          OR p.codprod = TRIM($${searchParams.length + 2})
          OR (${whereConditions})
        )
        ORDER BY
          CASE
            -- Prioridade 1: Match EXATO de referência (case-insensitive)
            WHEN p.ref = $${searchParams.length + 2} THEN 1
            -- Prioridade 2: Match EXATO de código de barras
            WHEN p.codbar = $${searchParams.length + 2} THEN 2
            -- Código interno digitado (ex.: 437197): depois da referência e do código de barras
            WHEN p.codprod = TRIM($${searchParams.length + 2}) THEN 2
            -- Prioridade 3: Referência começa com o termo (mas não é exato)
            WHEN LOWER(p.ref) LIKE LOWER($${searchParams.length + 1}) THEN 3
            -- Prioridade 4: Descrição contém o termo
            WHEN LOWER(p.descr) LIKE LOWER($${searchParams.length + 1}) THEN 4
            ELSE 5
          END,
          p.codprod, -- Ordenar por código em caso de empate
          p.descr
        LIMIT 10
      `, [...searchParams, `%${search}%`, search]);
    }

    // Referência parecida: um caractere a mais ou a menos no código da peça (o mesmo item
    // cadastrado em outra marca, ex.: "GC0590066 STD" METAL LEVE × "GC059066 STD" MAHLE).
    // Troca de caractere não entra: "GC0590066" × "GC0590067" são peças diferentes.
    const termo = search.trim().toUpperCase().split(/\s+/)[0].replace(/[^A-Z0-9]/g, '');
    if (termo.length >= 6 && /\d/.test(termo)) {
      const semUm = [...new Set([...termo].map((_, i) => termo.slice(0, i) + termo.slice(i + 1)))];
      const comUm = [...termo, ''].map((_, i) => `${termo.slice(0, i)}_${termo.slice(i)}`);
      const jaAchados = result.rows.map((r: any) => String(r.id));
      const parecidas = await client.query(`
        SELECT
          p.codprod as id,
          p.codprod as referencia,
          p.ref as ref,
          p.descr as descricao,
          p.codbar as codigo_barras,
          COALESCE(m.descr, 'SEM MARCA') as marca,
          COALESCE(p.qtest, 0) - COALESCE(p.qtdreservada, 0) as estoque,
          p.tipo as tipo,
          COALESCE(p.local, 'MERCADORIA') as localizacao,
          true as ref_parecida
        FROM (
          SELECT p.*, REGEXP_REPLACE(UPPER(SPLIT_PART(TRIM(p.ref), ' ', 1)), '[^A-Z0-9]', '', 'g') AS ref_peca
          FROM dbprod p
          WHERE p.ref IS NOT NULL
        ) p
        LEFT JOIN dbmarcas m ON p.codmarca = m.codmarca
        WHERE (p.ref_peca = ANY($1::text[]) OR p.ref_peca LIKE ANY($2::text[]))
          AND NOT (p.codprod = ANY($3::text[]))
        ORDER BY p.ref, p.codprod
        LIMIT 5
      `, [semUm, comUm, jaAchados]);
      result = { ...result, rows: [...result.rows, ...parecidas.rows] };
    }
    }

    if (result.rows.length === 0) {
      console.log('Nenhum produto encontrado');
      return res.status(200).json({
        success: true,
        data: [],
        message: 'Nenhum produto encontrado'
      });
    }

    // Mapear dados reais do banco
    const produtos: Produto[] = result.rows.map((row: any) => ({
      id: row.id,
      referencia: row.referencia,
      ref: row.ref || '',
      descricao: row.descricao || 'Descrição não informada',
      codigoBarras: row.codigo_barras,
      marca: row.marca || 'MARCA NÃO INFORMADA',
      estoque: parseInt(row.estoque || 0),
      tipo: row.tipo || 'PRODUTO',
      localizacao: row.localizacao || 'NÃO INFORMADO',
      ...(row.ref_parecida ? { refParecida: true } : {}),
    }));

    console.log(`Encontrados ${produtos.length} produtos para busca: ${search}`);

    return res.status(200).json({
      success: true,
      data: produtos
    });

  } catch (err) {
    console.error('Erro ao buscar produtos:', err);

    // Em caso de erro, retornar produto mock para não quebrar o fluxo
    const fallbackProdutos: Produto[] = [
      {
        id: 'ERRO',
        referencia: 'ERRO',
        descricao: 'Erro ao conectar com banco - Produto de teste',
        codigoBarras: search,
        marca: 'TESTE',
        estoque: 1,
        tipo: 'PRODUTO TESTE'
      }
    ];

    return res.status(200).json({
      success: true,
      data: fallbackProdutos
    });
  } finally {
    if (client) {
      client.release();
    }
  }
}