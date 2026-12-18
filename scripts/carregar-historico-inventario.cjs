// Carrega do Oracle (só leitura) o histórico do inventário para o db_manaus:
//   DBINVENTARIO_MELO, DBREGISTRO_INVENT, CAD_INVENTARIO_ROTATIVO e CAD_INVENTARIO_ROTATIVO_ITEM.
//
//   node scripts/carregar-historico-inventario.cjs            (simula e desfaz)
//   node scripts/carregar-historico-inventario.cjs --gravar
//
// Pode rodar de novo: troca só o que veio do Oracle (inventario_item_id vazio); as contagens
// feitas no web ficam. Exige a migration 144.
require('dotenv').config();
const oracledb = require('oracledb');
const { Client } = require('pg');

const GRAVAR = process.argv.includes('--gravar');
const TABELAS = [
  { ora: 'DBINVENTARIO_MELO', pg: 'dbinventario_melo', web: true, datas: ['DATA'],
    cols: ['CODPROD', 'USUARIO', 'DATA', 'QTD_ANT', 'QTD_CONT', 'OPERACAO', 'QTD_FINAL', 'MET_INVETARIO', 'DESCR', 'REF', 'MARCA', 'C_MERC', 'PR_VENDA', 'AJUSTE', 'ARM_ID'] },
  { ora: 'DBREGISTRO_INVENT', pg: 'dbregistro_invent', web: true, datas: ['DATA'],
    cols: ['DATA', 'USUARIO', 'CODPROD', 'REF', 'DESCR', 'QTD', 'LOCACAO', 'INVENTARIADO', 'REINVENTARIADO', 'ARM_ID'] },
  { ora: 'CAD_INVENTARIO_ROTATIVO', pg: 'cad_inventario_rotativo', datas: ['DATA'], cols: ['ID', 'DATA', 'TIPO', 'DESCRICAO', 'CODUSR'] },
  { ora: 'CAD_INVENTARIO_ROTATIVO_ITEM', pg: 'cad_inventario_rotativo_item', datas: [], cols: ['ID_INVENTARIO', 'CODPROD'] },
];

(async () => {
  oracledb.initOracleClient({ libDir: 'C:/oracle/instantclient/instantclient_23_4' });
  const u = new URL(process.env.DATABASE_URL2.replace('oracle://', 'http://'));
  const ora = await oracledb.getConnection({
    user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), connectString: u.host + u.pathname,
  });
  const pg = new Client({ connectionString: process.env.DATABASE_URL });
  await pg.connect();
  try {
    await pg.query('BEGIN');
    await pg.query('SET LOCAL search_path TO db_manaus');
    for (const t of TABELAS) {
      // datas em texto: sem conversão de fuso
      const sel = t.cols.map((c) => (t.datas.includes(c) ? `TO_CHAR(${c}, 'YYYY-MM-DD HH24:MI:SS') ${c}` : c)).join(', ');
      const { rows } = await ora.execute(`SELECT ${sel} FROM ${t.ora}`, [], { maxRows: 0, fetchArraySize: 5000 });
      await pg.query(`DELETE FROM ${t.pg}${t.web ? ' WHERE inventario_item_id IS NULL' : ''}`);
      const nomes = t.cols.map((c) => c.toLowerCase());
      for (let i = 0; i < rows.length; i += 5000) {
        const lote = rows.slice(i, i + 5000).map((r) => Object.fromEntries(nomes.map((n, k) => [n, r[k]])));
        await pg.query(
          `INSERT INTO ${t.pg} (${nomes.join(', ')})
           SELECT ${nomes.join(', ')} FROM json_populate_recordset(NULL::${t.pg}, $1::json)`,
          [JSON.stringify(lote)],
        );
      }
      const n = (await pg.query(`SELECT count(*)::int AS n FROM ${t.pg}${t.web ? ' WHERE inventario_item_id IS NULL' : ''}`)).rows[0].n;
      console.log(`${t.pg}: Oracle ${rows.length} | Postgres ${n} ${n === rows.length ? 'OK' : 'DIFERENTE'}`);
      if (n !== rows.length) throw new Error('Totais diferentes: nada foi gravado.');
    }
    await pg.query(GRAVAR ? 'COMMIT' : 'ROLLBACK');
    console.log(GRAVAR ? 'Gravado.' : 'Simulação: desfeito. Use --gravar.');
  } catch (e) {
    await pg.query('ROLLBACK').catch(() => {});
    console.error('ERRO:', e.message);
    process.exitCode = 1;
  } finally {
    await pg.end();
    await ora.close();
  }
})();
