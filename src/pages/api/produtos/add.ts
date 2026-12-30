import { NextApiRequest, NextApiResponse } from 'next';
import { getPgPoolFilial } from '@/lib/pg';
import { Produto } from '@/data/produtos/produtos';
import { recalcularPrecosProduto } from '@/lib/calcularPrecos';
import { SQL_PROXIMO_COD_REF } from '@/lib/compras/refFabrica';
import { marcarAutorHistorico } from '@/lib/produtos/historico';
import { mensagemDuplicado, produtoMesmaRefMarca } from '@/lib/produtos/duplicidade';

export default async function handle(
  req: NextApiRequest,
  res: NextApiResponse,
): Promise<void> {
  const data: Produto = req.body;

  // Definir valores padrão
  data.qtdreservada = 0;
  data.qtest_filial = 0;
  data.cmercd = '0.00';
  data.margem = 0;
  data.cmercf = '0.00';
  data.margempromo = 0;
  data.cmerczf = '0.00';
  data.excluido = 0;
  data.qtestmax_sugerido = 0;
  data.prmedio = 0;
  data.qtest = data.qtest || 0;
  data.prvenda = data.prvenda || 0;
  data.prcompra = data.prcompra || 0;

  // Validação (Delphi): Compra Direta = SIM exige >= 1 referência de fábrica.
  // No cadastro a lista vem do front (produto novo ainda não tem vínculos).
  if (
    data.compradireta === 'S' &&
    !(
      Array.isArray(data.referenciasFabrica) &&
      data.referenciasFabrica.some((r: any) => r?.referencia)
    )
  ) {
    res.status(400).json({
      error:
        'Compra Direta = SIM exige pelo menos 1 Referência de Fábrica cadastrada.',
    });
    return;
  }

  const pool = await getPgPoolFilial(req);
  const client = await pool.connect();

  try {
    // Iniciar transação
    await client.query('BEGIN');
    await marcarAutorHistorico(client, req, 'Cadastro de produto (incluir)');

    // Referência + marca não pode repetir entre produtos ativos (exceto marca 00000 e ref "*…")
    const duplicado = await produtoMesmaRefMarca(client, data.ref, data.codmarca);
    if (duplicado) {
      await client.query('ROLLBACK');
      res.status(409).json({ error: mensagemDuplicado(duplicado), codprod: duplicado.codprod, produto: duplicado });
      return;
    }

    // Gerar próximo código usando SEQUENCE (thread-safe, sem race condition)
    const sequenceResult = await client.query(`
      SELECT LPAD(nextval('seq_dbprod_codprod')::TEXT, 6, '0') as codprod
    `);

    data.codprod = sequenceResult.rows[0].codprod;

    // Inserir o novo produto — INSERT DINÂMICO com TODAS as colunas enviadas
    // pelo formulário (ref, codmarca, codgpf, codgpp, aplic_extendida, inf,
    // fiscais, etc.). Antes a lista era fixa e perdia esses campos no cadastro.
    // Filtra pelas colunas REAIS de dbprod para evitar "column does not exist".
    const colsRes = await client.query(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'dbprod'`,
    );
    const colunasReais = new Set<string>(
      colsRes.rows.map((r: any) => r.column_name),
    );

    // garante que o produto nasça visível na listagem
    if (data.excluido === undefined || data.excluido === null) {
      (data as any).excluido = 0;
    }

    const CAMPOS_NAO_COLUNA = new Set(['referenciasFabrica', 'marca_nome']);
    const colunas = Object.keys(data).filter(
      (key) =>
        colunasReais.has(key) &&
        !CAMPOS_NAO_COLUNA.has(key) &&
        (data as any)[key] !== undefined,
    );

    const insertCols = colunas.join(', ');
    const placeholders = colunas.map((_, i) => `$${i + 1}`).join(', ');
    const insertValues = colunas.map((key) => (data as any)[key]);

    const insertQuery = `INSERT INTO dbprod (${insertCols}) VALUES (${placeholders}) RETURNING *`;
    const result = await client.query(insertQuery, insertValues);

    // ✅ RECALCULAR PREÇOS AUTOMATICAMENTE (igual ao Delphi)
    await recalcularPrecosProduto(client, {
      codprod: data.codprod,
      prcompra: data.prcompra,
      prcustoatual: data.prcustoatual,
      dolar: data.dolar,
      txdolarcompra: data.txdolarcompra,
    });

    // ✅ SALVAR REFERÊNCIAS DE FÁBRICA (se houver)
    if (data.referenciasFabrica && Array.isArray(data.referenciasFabrica) && data.referenciasFabrica.length > 0) {
      for (const ref of data.referenciasFabrica) {
        if (!ref.referencia) continue;

        // Verificar se já existe em dbref_fabrica
        const checkRef = await client.query(
          `SELECT cod_id FROM dbref_fabrica WHERE referencia = $1 AND codmarca = $2 AND codcredor = $3`,
          [ref.referencia, ref.codmarca || data.codmarca || '', ref.codcredor || '']
        );

        let codId: number;
        if (checkRef.rows.length > 0) {
          codId = checkRef.rows[0].cod_id;
        } else {
          const maxId = await client.query(SQL_PROXIMO_COD_REF);
          codId = maxId.rows[0].next_id;
          await client.query(
            `INSERT INTO dbref_fabrica (cod_id, codmarca, referencia, codcredor) VALUES ($1, $2, $3, $4)`,
            [codId, ref.codmarca || data.codmarca || '', ref.referencia, ref.codcredor || '']
          );
        }

        // Criar vínculo produto <-> referência
        const checkVinculo = await client.query(
          `SELECT 1 FROM dbprod_ref_fabrica WHERE codprod = $1 AND cod_id = $2`,
          [data.codprod, codId]
        );
        if (checkVinculo.rows.length === 0) {
          await client.query(
            `INSERT INTO dbprod_ref_fabrica (codprod, cod_id) VALUES ($1, $2)`,
            [data.codprod, codId]
          );
        }
      }
    }

    // Commit da transação
    await client.query('COMMIT');

    res.status(201).setHeader('Content-Type', 'application/json').json({
      data: result.rows[0],
      message: 'Produto cadastrado e preços recalculados automaticamente!',
    });
  } catch (errors) {
    // Rollback em caso de erro
    await client.query('ROLLBACK');
    console.log(errors);
    res.status(500).json({ error: 'Erro ao criar produto' });
  } finally {
    // Liberar conexão
    client.release();
  }
}
