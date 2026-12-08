import { NextApiRequest, NextApiResponse } from 'next';
import { parseCookies } from 'nookies';
import { getPgPool } from '@/lib/pgClient';

// Mapeamento das colunas para filtros de NFe
// Usa os mesmos nomes de campo do colunasDbNFe.ts
const filtroParaColunaSQL: Record<string, string> = {
  // Campos principais
  numeroNF: 'n.nnf',
  serie: 'n.serie',
  chaveNFe: 'n.chave',
  emitente: 'e.xnome',
  fornecedorCnpj: 'e.cpf_cnpj',
  dataEmissao: 'n.demi',
  dataUpload: 'n.dtimport',
  valorTotal: 'n.vnf',
  status: 'n.exec',
  codent: 'ent.codent',

  // Campos secundarios
  natOperacao: 'n.natop',
  modelo: 'n.mod',
  versao: 'n.versao',
  protocolo: 'n.nprot',
  totalProdutos: 'n.vprod',
  totalIcms: 'n.vicms',
  totalIpi: 'n.vipi',
  pesoLiquido: 'n.pesol',
  pesoBruto: 'n.pesob',
  tipoFrete: 'n.modfrete',
};

// O DataTablePadrao emite o `campo` do filtro em minúsculas (header.toLowerCase()),
// mas o mapa acima usa camelCase. Sem casar sem diferenciar caixa, os filtros de
// colunas camelCase (numeroNF, chaveNFe, dataEmissao, fornecedorCnpj...) caem em
// "campo não mapeado" e são silenciosamente descartados. Este índice minúsculo resolve.
const filtroColunaLower: Record<string, string> = Object.fromEntries(
  Object.entries(filtroParaColunaSQL).map(([k, v]) => [k.toLowerCase(), v]),
);

// Mapeamento de status legivel para codigo do banco
// 'N' = importada/não executada (é o que o upload grava e o legado usa).
// Antes estava mapeada como "erro", fazendo toda NFe recém-importada aparecer
// como Erro na listagem.
const statusParaCodigo: Record<string, string> = {
  'recebida': 'N',
  'processada': 'S',
  'em_andamento': 'A',
  'em andamento': 'A',
  'associacao_concluida': 'C',
};

/**
 * Status DERIVADO (o que a listagem mostra) → condição SQL real, espelhando a
 * derivação em nfesFormatted (exec + codent + nprot). Chave normalizada:
 * minúscula, espaços viram '_'. Sem parâmetros (condições estáticas).
 *   Recebida       = exec N/R
 *   Em Andamento   = exec A
 *   Associada      = exec C, OU exec S sem entrada gerada (codent nulo)
 *   Entrada Gerada = exec S COM entrada gerada (codent não nulo)
 *   Erro           = sem protocolo e exec fora dos conhecidos
 */
const STATUS_DERIVADO: Record<string, string> = {
  recebida: `(n.exec IN ('N','R'))`,
  n: `(n.exec IN ('N','R'))`,
  r: `(n.exec IN ('N','R'))`,
  em_andamento: `(n.exec = 'A')`,
  a: `(n.exec = 'A')`,
  associada: `(n.exec = 'C' OR (n.exec = 'S' AND ent.codent IS NULL))`,
  associacao_concluida: `(n.exec = 'C' OR (n.exec = 'S' AND ent.codent IS NULL))`,
  c: `(n.exec = 'C' OR (n.exec = 'S' AND ent.codent IS NULL))`,
  entrada_gerada: `(n.exec = 'S' AND ent.codent IS NOT NULL)`,
  processada: `(n.exec = 'S' AND ent.codent IS NOT NULL)`,
  s: `(n.exec = 'S' AND ent.codent IS NOT NULL)`,
  erro: `(COALESCE(n.exec,'') NOT IN ('N','R','A','C','S') AND n.nprot IS NULL)`,
};

/**
 * POSSE (cor da linha) → condição SQL. Espelha o dxDBGNFesCustomDrawCell do
 * Delphi (UniExecEntrada.pas), que pinta a linha inteira por USUARIO/SITUACAO.
 * SITUACAO aqui vira n.exec: 'N'/'R' = nada iniciado, 'A'/'C'/'S' = tem
 * progresso salvo.
 *
 * O caso "entrada gerada" (clGray) do Delphi fica de fora de propósito: lá o
 * rótulo só aparece com "Incluir entradas geradas" marcado, e aqui essa
 * informação já vem na coluna de status — a cor guarda só a posse, então quem
 * iniciou continua visível depois da entrada gerada.
 *
 * `$USR` é trocado pelo placeholder do usuário logado.
 */
const POSSE_DERIVADA: Record<string, string> = {
  voce: `n.processando_por = $USR`,
  outro: `(n.processando_por IS NOT NULL AND n.processando_por <> $USR)`,
  livre: `(n.processando_por IS NULL AND n.exec IN ('A','C','S'))`,
  nao_iniciado: `(n.processando_por IS NULL AND (n.exec IS NULL OR n.exec IN ('N','R')))`,
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Metodo nao permitido' });
  }

  const { page = 1, perPage = 10, filtros = [], search = '', sortCampo = '', sortDirecao = '', codusr = '' } = req.body;
  const offset = (Number(page) - 1) * Number(perPage);
  const limit = Number(perPage);

  const cookies = parseCookies({ req });
  const filial = cookies.filial_melo || 'manaus';

  const params: any[] = [];
  const whereGroups: string[] = [];

  // Busca geral (search)
  if (search && typeof search === 'string' && search.trim()) {
    params.push(`%${search.trim()}%`);
    whereGroups.push(`(
      n.nnf::text ILIKE $${params.length} OR
      n.serie::text ILIKE $${params.length} OR
      n.chave ILIKE $${params.length} OR
      e.xnome ILIKE $${params.length}
    )`);
  }

  // Agrupa filtros pelo campo
  const filtrosAgrupados: Record<string, { tipo: string; valor: string }[]> = {};

  filtros.forEach((filtro: { campo: string; tipo: string; valor: string }) => {
    if (!filtrosAgrupados[filtro.campo]) {
      filtrosAgrupados[filtro.campo] = [];
    }
    filtrosAgrupados[filtro.campo].push({
      tipo: filtro.tipo,
      valor: filtro.valor,
    });
  });

  // Para cada campo agrupado
  Object.entries(filtrosAgrupados).forEach(([campo, filtrosDoCampo]) => {
    // Posse: campo sintético da legenda (não existe coluna correspondente).
    if (campo === 'posse') {
      const condicoes: string[] = [];
      filtrosDoCampo.forEach((filtro) => {
        const cond = POSSE_DERIVADA[String(filtro.valor).toLowerCase().trim()];
        if (!cond) return;
        if (cond.includes('$USR')) {
          // "Iniciado por você/por outro" dependem de quem está logado.
          if (!codusr) return;
          params.push(codusr);
          condicoes.push(cond.replace(/\$USR/g, `$${params.length}`));
        } else {
          condicoes.push(cond);
        }
      });
      if (condicoes.length > 0) whereGroups.push(`(${condicoes.join(' OR ')})`);
      return;
    }

    // Casar o campo sem diferenciar maiúsc./minúsc. (DataTablePadrao envia minúsculo).
    const chaveCampo = String(campo).toLowerCase();
    const coluna = filtroParaColunaSQL[campo] ?? filtroColunaLower[chaveCampo];
    if (!coluna) {
      console.log(`Campo ${campo} nao mapeado para SQL, ignorando`);
      return;
    }

    // Identificar tipos de campo (comparação em minúsculas)
    const camposData = ['dataemissao', 'dataupload'];
    const camposNumerico = ['numeronf', 'serie', 'valortotal', 'totalprodutos', 'totalicms', 'totalipi', 'pesoliquido', 'pesobruto'];
    const operadoresTextuais = ['contém', 'começa', 'termina'];

    const isCampoData = camposData.includes(chaveCampo);
    const isCampoNumerico = camposNumerico.includes(chaveCampo);
    const isCampoStatus = chaveCampo === 'status';

    const filtrosCampoSQL: string[] = [];

    // Expressão da coluna para ILIKE textual (data → TO_CHAR, numérico → CAST).
    const colExpr = isCampoData
      ? `TO_CHAR(${coluna}, 'DD/MM/YYYY')`
      : isCampoNumerico
      ? `CAST(${coluna} AS TEXT)`
      : coluna;

    // Multi-termo estilo Delphi: ESPAÇO = E (todas as palavras), ';' = OU.
    // Ex.: "bosch retentor;melo" = (BOSCH E RETENTOR) OU MELO.
    const ilikeMulti = (valorBruto: string, padrao: (t: string) => string) => {
      const grupos = String(valorBruto)
        .split(';')
        .map((g) =>
          g
            .trim()
            .split(/\s+/)
            .map((t) => t.replace(/^%+|%+$/g, '').trim())
            .filter(Boolean),
        )
        .filter((g) => g.length > 0);
      if (grupos.length === 0) return null;
      const orConds = grupos.map((termos) => {
        const andConds = termos.map((t) => {
          params.push(padrao(t));
          return `${colExpr} ILIKE $${params.length}`;
        });
        return andConds.length > 1 ? `(${andConds.join(' AND ')})` : andConds[0];
      });
      return orConds.length > 1 ? `(${orConds.join(' OR ')})` : orConds[0];
    };

    filtrosDoCampo.forEach((filtro) => {
      let operador = 'ILIKE';
      let valor: any = filtro.valor;

      // Status: traduz o STATUS DERIVADO (Recebida/Em Andamento/Associada/
      // Entrada Gerada/Erro) para a condição real (exec + codent + nprot),
      // igual à derivação da listagem — evita descasar filtro x rótulo.
      if (isCampoStatus) {
        const chave = String(valor).toLowerCase().trim().replace(/\s+/g, '_');
        const cond = STATUS_DERIVADO[chave];
        if (cond) {
          filtrosCampoSQL.push(cond);
        } else {
          const cod = statusParaCodigo[String(valor).toLowerCase().trim()] || String(valor);
          params.push(cod);
          filtrosCampoSQL.push(`n.exec = $${params.length}`);
        }
        return;
      }

      // Converter DD/MM/YYYY para YYYY-MM-DD para campos de data (apenas operadores nao-textuais)
      if (isCampoData && filtro.valor && !operadoresTextuais.includes(filtro.tipo)) {
        const dateValue = String(filtro.valor).trim();
        if (/^\d{2}\/\d{2}\/\d{4}$/.test(dateValue)) {
          const [day, month, year] = dateValue.split('/');
          valor = `${year}-${month}-${day}`;
        } else if (/^\d{2}\/\d{2}$/.test(dateValue)) {
          const currentYear = new Date().getFullYear();
          const [day, month] = dateValue.split('/');
          valor = `${currentYear}-${month}-${day}`;
        }
      }

      switch (filtro.tipo) {
        case 'igual':
          if (isCampoData && !operadoresTextuais.includes('igual')) {
            operador = '=';
            valor = String(valor);
          } else {
            operador = '=';
            valor = String(valor);
          }
          break;
        case 'diferente':
          operador = '<>';
          valor = String(valor);
          break;
        case 'maior':
          operador = '>';
          valor = String(valor);
          break;
        case 'maior_igual':
          operador = '>=';
          valor = String(valor);
          break;
        case 'menor':
          operador = '<';
          valor = String(valor);
          break;
        case 'menor_igual':
          operador = '<=';
          valor = String(valor);
          break;
        case 'contém':
        case 'começa':
        case 'termina':
        default: {
          // Status: comparação exata pelo código (não multi-termo).
          if (isCampoStatus) {
            params.push(valor);
            filtrosCampoSQL.push(`${coluna} = $${params.length}`);
            return;
          }
          const padrao =
            filtro.tipo === 'começa'
              ? (t: string) => `${t}%`
              : filtro.tipo === 'termina'
              ? (t: string) => `%${t}`
              : (t: string) => `%${t}%`; // contém e default
          const cond = ilikeMulti(filtro.valor, padrao);
          if (cond) filtrosCampoSQL.push(cond);
          return;
        }
        case 'nulo':
          filtrosCampoSQL.push(`${coluna} IS NULL`);
          return;
        case 'nao_nulo':
          filtrosCampoSQL.push(`${coluna} IS NOT NULL`);
          return;
      }

      // Tratar operadores especiais que precisam substituir COLUMN
      if (operador.includes('COLUMN')) {
        const queryFinal = operador.replace(/COLUMN/g, coluna);
        filtrosCampoSQL.push(`${queryFinal} $${params.length + 1}`);
      } else {
        filtrosCampoSQL.push(`${coluna} ${operador} $${params.length + 1}`);
      }
      params.push(valor);
    });

    // Junta todos os filtros do mesmo campo com OR
    if (filtrosCampoSQL.length > 0) {
      whereGroups.push(`(${filtrosCampoSQL.join(' OR ')})`);
    }
  });

  const whereString = whereGroups.length > 0 ? `WHERE ${whereGroups.join(' AND ')}` : '';

  // Ordenação dinâmica (whitelist = filtroParaColunaSQL). Sem sort válido, mantém
  // o padrão (mais recentes primeiro).
  const colOrdenacao = filtroParaColunaSQL[String(sortCampo)] ?? filtroColunaLower[String(sortCampo).toLowerCase()];
  const direcaoOrdenacao = String(sortDirecao).toLowerCase() === 'desc' ? 'DESC' : 'ASC';
  const orderByClause = colOrdenacao
    ? `ORDER BY ${colOrdenacao} ${direcaoOrdenacao} NULLS LAST, n.dtimport DESC`
    : `ORDER BY n.dtimport DESC, n.demi DESC`;

  const pool = getPgPool(filial);
  let client;

  try {
    client = await pool.connect();

    // Query principal com JOINs para dados relacionados
    const query = `
      SELECT
        n.codnfe_ent, n.chave, n.versao, n.cuf, n.serie, n.nnf, n.demi,
        n.dtimport, n.vnf, n.vprod, n.vfrete, n.vseg, n.vdesc, n.vipi,
        n.vpis, n.vcofins, n.voutro, n.pesol, n.pesob, n.exec, n.nprot,
        n.natop, n.finnfe, n.qvol, n.vicms, n.vbc, n.vst, n.vbcst, n.vii,
        n.processando_por, n.processando_nome, n.processando_desde,
        COALESCE(n.pagamento_configurado, false) AS pagamento_configurado,
        e.xnome as emitente_nome, e.cpf_cnpj as emitente_cnpj, e.ie as emitente_ie,
        e.xlgr as emitente_logradouro, e.xbairro as emitente_bairro,
        e.xmun as emitente_municipio, e.uf as emitente_uf, e.cep as emitente_cep,
        e.nro as emitente_numero,
        t.xnome as transportadora_nome, t.cpf_cnpj as transportadora_cnpj,
        t.ie as transportadora_ie, t.xender as transportadora_endereco,
        t.xmun as transportadora_municipio, t.uf as transportadora_uf,
        t.placa as transportadora_placa,
        ent.codent
      FROM dbnfe_ent n
      LEFT JOIN dbnfe_ent_emit e ON n.codnfe_ent = e.codnfe_ent
      LEFT JOIN dbnfe_ent_tran t ON n.codnfe_ent = t.codnfe_ent
      LEFT JOIN LATERAL (
        SELECT STRING_AGG(d.codent::text, ', ' ORDER BY d.codent) AS codent
        FROM dbent d WHERE d.chave = n.chave
      ) ent ON true
      ${whereString}
      ${orderByClause}
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}
    `;

    params.push(limit, offset);

    console.log('DEBUG - Query NFes com filtros:', query);
    console.log('DEBUG - Parametros NFes:', params);

    const result = await client.query(query, params);

    // Query para contar total (sem limit/offset)
    const countQuery = `
      SELECT COUNT(*) as total
      FROM dbnfe_ent n
      LEFT JOIN dbnfe_ent_emit e ON n.codnfe_ent = e.codnfe_ent
      LEFT JOIN dbnfe_ent_tran t ON n.codnfe_ent = t.codnfe_ent
      LEFT JOIN LATERAL (
        SELECT STRING_AGG(d.codent::text, ', ' ORDER BY d.codent) AS codent
        FROM dbent d WHERE d.chave = n.chave
      ) ent ON true
      ${whereString}
    `;

    const countResult = await client.query(countQuery, params.slice(0, -2));
    const total = parseInt(countResult.rows[0].total) || 0;

    // Mapear dados para o formato esperado pelo frontend
    const nfesFormatted = result.rows.map((nfe: any) => {
      let status = 'RECEBIDA';
      if (nfe.exec === 'S') {
        // exec='S' SEM entrada (dbent) gerada = estado órfão → "Associada" (pode gerar).
        status = nfe.codent ? 'PROCESSADA' : 'ASSOCIACAO_CONCLUIDA';
      } else if (nfe.exec === 'A') {
        status = 'EM_ANDAMENTO';
      } else if (nfe.exec === 'C') {
        status = 'ASSOCIACAO_CONCLUIDA';
      } else if (nfe.exec === 'R' || nfe.exec === 'N') {
        // 'N' = importada, ainda não processada (grava assim no upload).
        status = 'RECEBIDA';
      } else if (!nfe.nprot) {
        status = 'ERRO';
      }

      return {
        id: nfe.codnfe_ent,
        numeroNF: nfe.nnf ? nfe.nnf.toString() : '',
        serie: nfe.serie ? nfe.serie.toString() : '',
        chaveNFe: nfe.chave || '',
        codent: nfe.codent || null, // nº da entrada gerada (dbent), quando houver
        // selo "Pgto Configurado" da lista (antes não vinha e o selo nunca aparecia)
        pagamentoConfigurado: nfe.pagamento_configurado === true,
        versao: nfe.versao || '4.00',
        cuf: nfe.cuf || 0,
        protocolo: nfe.nprot || '',
        naturezaOperacao: nfe.natop || '',
        finalidadeNFe: nfe.finnfe || 1,
        emitente: nfe.emitente_nome || 'N/A',
        cnpjEmitente: nfe.emitente_cnpj || '',
        emitenteIE: nfe.emitente_ie || '',
        emitenteLogradouro: nfe.emitente_logradouro || '',
        emitenteNumero: nfe.emitente_numero || '',
        emitenteBairro: nfe.emitente_bairro || '',
        emitenteMunicipio: nfe.emitente_municipio || '',
        emitenteUf: nfe.emitente_uf || '',
        emitenteCep: nfe.emitente_cep || '',
        transportadora: nfe.transportadora_nome || '',
        cnpjTransportadora: nfe.transportadora_cnpj || '',
        transportadoraIE: nfe.transportadora_ie || '',
        transportadoraEndereco: nfe.transportadora_endereco || '',
        transportadoraMunicipio: nfe.transportadora_municipio || '',
        transportadoraUf: nfe.transportadora_uf || '',
        transportadoraPlaca: nfe.transportadora_placa || '',
        modalidadeFrete: 0,
        dataEmissao: nfe.demi ? new Date(nfe.demi).toISOString() : '',
        dataUpload: nfe.dtimport ? new Date(nfe.dtimport).toISOString() : '',
        valorTotal: nfe.vnf ? Number(nfe.vnf.toString()) : 0,
        valorProdutos: nfe.vprod ? Number(nfe.vprod.toString()) : 0,
        valorFrete: nfe.vfrete ? Number(nfe.vfrete.toString()) : 0,
        valorSeguro: nfe.vseg ? Number(nfe.vseg.toString()) : 0,
        valorDesconto: nfe.vdesc ? Number(nfe.vdesc.toString()) : 0,
        valorIPI: nfe.vipi ? Number(nfe.vipi.toString()) : 0,
        valorPIS: nfe.vpis ? Number(nfe.vpis.toString()) : 0,
        valorCOFINS: nfe.vcofins ? Number(nfe.vcofins.toString()) : 0,
        valorOutros: nfe.voutro ? Number(nfe.voutro.toString()) : 0,
        valorICMS: nfe.vicms ? Number(nfe.vicms.toString()) : 0,
        valorBaseICMS: nfe.vbc ? Number(nfe.vbc.toString()) : 0,
        valorICMSST: nfe.vst ? Number(nfe.vst.toString()) : 0,
        valorBaseICMSST: nfe.vbcst ? Number(nfe.vbcst.toString()) : 0,
        valorII: nfe.vii ? Number(nfe.vii.toString()) : 0,
        pesoLiquido: nfe.pesol ? Number(nfe.pesol.toString()) : 0,
        pesoBruto: nfe.pesob ? Number(nfe.pesob.toString()) : 0,
        quantidadeVolumes: nfe.qvol ? Number(nfe.qvol.toString()) : 0,
        status,
        itens: [],
        processandoPor: nfe.processando_por || null,
        processandoNome: nfe.processando_nome || null,
        processandoDesde: nfe.processando_desde
          ? new Date(nfe.processando_desde).toISOString()
          : null,
      };
    });

    const meta = {
      total,
      currentPage: Number(page),
      page: Number(page),
      lastPage: Math.ceil(total / Number(perPage)) || 1,
      perPage: Number(perPage),
    };

    console.log('DEBUG - Resultado filtros NFes:', {
      totalItems: nfesFormatted.length,
      totalGeral: total,
      meta
    });

    return res.status(200).json({
      success: true,
      data: nfesFormatted,
      meta,
    });

  } catch (error) {
    console.error('Erro ao buscar NFes com filtros:', error);
    return res.status(500).json({
      success: false,
      error: 'Erro interno do servidor',
      details: error instanceof Error ? error.message : 'Erro desconhecido'
    });
  } finally {
    if (client) {
      client.release();
    }
  }
}
