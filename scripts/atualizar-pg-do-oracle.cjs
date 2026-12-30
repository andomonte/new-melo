// Atualiza o Postgres (homologação) com os dados do Oracle: cadastros inteiros e
// movimento (vendas, faturas, compras, títulos) a partir de uma data.
//
// Uso:
//   node scripts/atualizar-pg-do-oracle.cjs --ensaio            (faz tudo numa transação e desfaz no fim)
//   node scripts/atualizar-pg-do-oracle.cjs                     (grava; uma transação por tabela)
//   node scripts/atualizar-pg-do-oracle.cjs --desde=2024-12-01 --schema=db_manaus --tabelas=dbprod,dbvenda
//   node scripts/atualizar-pg-do-oracle.cjs --so-comissao   (recarrega as comissões decimais de todo o dbitvenda)
//
// Origem: DATABASE_URL2 do .env (hoje o Oracle DESENV). Destino: DATABASE_URL, schema --schema.
//
// Regras (decididas em 06/12/2026):
//  - Mesmo código com outro "dono" (ex.: venda de outro cliente, produto de outra referência)
//    = registro criado pelo web que colidiu com o Oracle → fica o do web; o do Oracle (e os itens)
//    vai para <backup>.ignorados.
//  - Cadastros: o Oracle atualiza o que existe e insere o que falta (inclusive preço de venda;
//    --manter-preco preserva preço/margem do web).
//  - Movimento: o Oracle atualiza o registro só se o web não mexeu nele (venda faturada pelo web,
//    título com baixa feita no web...). Entradas e requisições/ordens de compra: só entra o que falta.
//  - Itens/baixas (dbitvenda, dbprodfat, dbfreceb, dbfpgto, dbitent, cmp_it_requisicao) seguem o
//    cabeçalho: cabeçalho do Oracle → itens substituídos pelos do Oracle.
//  - Antes de alterar, a linha antiga vai para o schema de backup (bkp_oracle_AAAAMMDD_HHMM),
//    com a lista de chaves tocadas (<tabela>__chaves, existia = false → foi inserida).

const oracledb = require('oracledb');
const { Client } = require('pg');
require('dotenv').config();

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, v] = a.replace(/^--/, '').split('=');
  return [k, v === undefined ? true : v];
}));
const SCHEMA = String(args.schema || 'db_manaus');
const DESDE = String(args.desde || '2024-12-01');
const ENSAIO = !!args.ensaio;
const MANTER_PRECO = !!args['manter-preco'];
const SO_COMISSAO = !!args['so-comissao'];
const SO = args.tabelas ? new Set(String(args.tabelas).split(',')) : null;
if (!/^\d{4}-\d{2}-\d{2}$/.test(DESDE) || !/^db_[a-z]+$/.test(SCHEMA)) throw new Error('parâmetros inválidos');
const agora = new Date();
const p2 = (n) => String(n).padStart(2, '0');
const BKP = `bkp_oracle_${agora.getFullYear()}${p2(agora.getMonth() + 1)}${p2(agora.getDate())}_${p2(agora.getHours())}${p2(agora.getMinutes())}`;
const J = `DATE '${DESDE}'`;

const doc = (a, c) => `NULLIF(regexp_replace(coalesce(${a}.${c}::text, ''), '\\D', '', 'g'), '')`;
const txt = (a, c) => `NULLIF(upper(trim(${a}.${c}::text)), '')`;

// Ordem importa: cadastros antes do movimento (chaves estrangeiras).
const GRUPOS = [
  { t: 'dbmarcas', chave: ['codmarca'], unico: ['descr'] },
  { t: 'dbgpprod', chave: ['codgpp'], unico: ['descr'] },
  { t: 'dbvend', chave: ['codvend'], dono: (a) => txt(a, 'nome') },
  { t: 'dbtransp', chave: ['codtransp'], dono: (a) => doc(a, 'cpfcgc') },
  { t: 'dbcredor', chave: ['cod_credor'], dono: (a) => doc(a, 'cpf_cgc') },
  { t: 'dbclien', chave: ['codcli'], dono: (a) => doc(a, 'cpfcgc') },
  { t: 'dbcompradores', chave: ['codcomprador'] },
  {
    t: 'dbprod', chave: ['codprod'], dono: (a) => txt(a, 'ref'),
    // 06/12/2026: preço vem do Oracle (pedido do usuário); --manter-preco preserva o do web
    preservar: MANTER_PRECO ? ['prvenda', 'dtprvenda', 'margem', 'margempromo', 'margem_min_venda', 'margem_med_venda', 'margem_ide_venda'] : [],
  },
  {
    t: 'cad_armazem_produto', chave: ['arp_arm_id', 'arp_codprod'],
    excluir: (s) => `EXISTS (SELECT 1 FROM ${BKP}.ignorados i WHERE i.tabela = 'dbprod' AND i.chave = ${s}.arp_codprod::text)`,
    motivoExcluir: 'produto ignorado (código do web)',
  },
  {
    t: 'dbvenda', chave: ['codvenda'], where: `data >= ${J}`, dono: (a) => txt(a, 'codcli'),
    protegido: (x) => `EXISTS (SELECT 1 FROM fatura_venda v WHERE v.codvenda = ${x}.codvenda)`,
    motivoProtegido: 'venda faturada pelo web',
    unico: ['tipo', 'nrovenda'],
    filhos: [{ t: 'dbitvenda', fk: { codvenda: 'codvenda' } }],
  },
  {
    t: 'dbfatura', chave: ['codfat'], where: `data >= ${J}`, dono: (a) => txt(a, 'codcli'),
    protegido: (x, s) => `((${x}.dev_id IS NOT NULL AND ${x}.dev_id IS DISTINCT FROM ${s}.dev_id) OR EXISTS (SELECT 1 FROM fatura_venda v WHERE v.codfat = ${x}.codfat))`,
    motivoProtegido: 'fatura emitida pelo web',
    filhos: [{ t: 'dbprodfat', fk: { codfat: 'codfat' } }],
  },
  {
    t: 'dbreceb', chave: ['cod_receb'], where: `(dt_emissao >= ${J} OR nvl(rec, 'N') <> 'S')`, dono: (a) => txt(a, 'codcli'),
    protegido: (x, s) => `((${x}.rec = 'S' AND coalesce(${s}.rec, 'N') <> 'S')
       OR EXISTS (SELECT 1 FROM dbfreceb f WHERE f.cod_receb = ${x}.cod_receb
                    AND NOT EXISTS (SELECT 1 FROM stg_c0 c WHERE c.cod_receb = f.cod_receb AND c.cod_freceb = f.cod_freceb)))`,
    motivoProtegido: 'título com baixa/cancelamento feito no web',
    filhos: [{ t: 'dbfreceb', fk: { cod_receb: 'cod_receb' } }],
  },
  {
    t: 'dbpgto', chave: ['cod_pgto'], where: `(dt_emissao >= ${J} OR nvl(paga, 'N') <> 'S')`, dono: (a) => txt(a, 'cod_credor'),
    protegido: (x, s) => `((${x}.paga = 'S' AND coalesce(${s}.paga, 'N') <> 'S')
       OR EXISTS (SELECT 1 FROM dbfpgto f WHERE f.cod_pgto = ${x}.cod_pgto
                    AND NOT EXISTS (SELECT 1 FROM stg_c0 c WHERE c.cod_pgto = f.cod_pgto AND c.cod_fpgto = f.cod_fpgto)))`,
    motivoProtegido: 'título com pagamento feito no web',
    filhos: [{ t: 'dbfpgto', fk: { cod_pgto: 'cod_pgto' } }],
  },
  {
    t: 'dbent', chave: ['codent'], where: `dtent >= ${J}`, dono: (a) => txt(a, 'cod_credor'), soInserir: true,
    filhos: [{ t: 'dbitent', fk: { codent: 'codent' } }],
  },
  {
    t: 'cmp_requisicao', chave: ['req_id', 'req_versao'], soInserir: true,
    where: `(req_data >= ${J} OR req_id IN (SELECT orc_req_id FROM GERAL.cmp_ordem_compra WHERE orc_data >= ${J}))`,
    dono: (a) => `${a}.req_data::date::text`,
    filhos: [{ t: 'cmp_it_requisicao', fk: { itr_req_id: 'req_id', itr_req_versao: 'req_versao' } }],
  },
  {
    t: 'cmp_ordem_compra', chave: ['orc_id', 'orc_req_id', 'orc_req_versao'], where: `orc_data >= ${J}`, soInserir: true,
    dono: (a) => `${a}.orc_data::date::text`,
  },
];

const q = (c) => `"${c}"`;
const on = (cols, a, b) => cols.map((c) => `${a}.${q(c)} = ${b}.${q(c)}`).join(' AND ');
const fmt = (n) => Number(n || 0).toLocaleString('pt-BR');

let ora;
let pg;

async function colunasComuns(tabela) {
  const o = await ora.execute(`SELECT LOWER(column_name) FROM all_tab_columns WHERE owner = 'GERAL' AND table_name = :t`, [tabela.toUpperCase()]);
  const set = new Set(o.rows.map((r) => r[0]));
  const p = await pg.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 ORDER BY ordinal_position`, [SCHEMA, tabela]);
  if (!p.rows.length) throw new Error(`${SCHEMA}.${tabela} não existe`);
  return p.rows.map((r) => r.column_name).filter((c) => set.has(c));
}

/** Copia do Oracle para uma tabela temporária com as colunas (e tipos) do destino. */
async function preparar(tabela, cols, where, stg) {
  await pg.query(`DROP TABLE IF EXISTS ${stg}`);
  await pg.query(`CREATE TEMP TABLE ${stg} AS SELECT ${cols.map(q).join(', ')} FROM ${tabela} LIMIT 0`);
  const r = await ora.execute(
    `SELECT ${cols.map((c) => q(c.toUpperCase())).join(', ')} FROM GERAL.${tabela} WHERE ${where}`,
    [], { resultSet: true, fetchArraySize: 5000 },
  );
  const rs = r.resultSet;
  // coluna inteira no web com decimal no Oracle (ex.: dbitvenda.comissaovend 5.5) → arredonda
  const inteiras = new Set((await pg.query(
    `SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 AND data_type IN ('bigint', 'integer', 'smallint')`,
    [SCHEMA, tabela],
  )).rows.map((x) => x.column_name));
  const idxInt = cols.map((c, i) => (inteiras.has(c) ? i : -1)).filter((i) => i >= 0);
  const porInsert = Math.max(1, Math.floor(60000 / cols.length));
  let n = 0;
  for (;;) {
    const linhas = await rs.getRows(5000);
    if (!linhas.length) break;
    for (const l of linhas) for (const i of idxInt) if (typeof l[i] === 'string' && l[i].includes('.')) l[i] = String(Math.round(Number(l[i])));
    for (let i = 0; i < linhas.length; i += porInsert) {
      const fatia = linhas.slice(i, i + porInsert);
      const params = [];
      const vals = fatia.map((l, k) => {
        for (const v of l) params.push(typeof v === 'string' ? v.replace(/\u0000/g, '') : v);
        return '(' + cols.map((_, j) => `$${k * cols.length + j + 1}`).join(',') + ')';
      });
      await pg.query(`INSERT INTO ${stg} (${cols.map(q).join(', ')}) VALUES ${vals.join(',')}`, params);
    }
    n += linhas.length;
    process.stdout.write(`\r    ${tabela}: ${fmt(n)} lidas do Oracle`);
  }
  await rs.close();
  process.stdout.write('\n');
  return n;
}

/** Chaves estrangeiras da tabela cujas colunas vêm do Oracle. */
async function fksDe(tabela, cols) {
  return (await pg.query(
    `SELECT c.conname, c.confrelid::regclass::text ref,
            array_agg(a.attname::text ORDER BY k.i) cols, array_agg(af.attname::text ORDER BY k.i) refcols
       FROM pg_constraint c
       JOIN unnest(c.conkey, c.confkey) WITH ORDINALITY k(a1, a2, i) ON true
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.a1
       JOIN pg_attribute af ON af.attrelid = c.confrelid AND af.attnum = k.a2
      WHERE c.contype = 'f' AND c.conrelid = $1::regclass
      GROUP BY c.conname, c.confrelid`, [`${SCHEMA}.${tabela}`],
  )).rows.filter((f) => f.cols.every((c) => cols.includes(c)));
}

/**
 * dbitvenda.comissaovend / comissao_operador eram bigint (migration 122): recarrega do Oracle, em todo
 * o histórico, só os itens cujo valor no PG é exatamente o arredondamento do Oracle.
 */
async function soComissao() {
  await pg.query(`CREATE TEMP TABLE stg_com (codvenda text, codprod text, comissaovend numeric, comissao_operador numeric)`);
  const r = await ora.execute(
    `SELECT codvenda, codprod, comissaovend, comissao_operador FROM GERAL.dbitvenda
      WHERE comissaovend <> TRUNC(comissaovend) OR comissao_operador <> TRUNC(comissao_operador)`,
    [], { resultSet: true, fetchArraySize: 10000 },
  );
  let n = 0;
  for (;;) {
    const linhas = await r.resultSet.getRows(10000);
    if (!linhas.length) break;
    const params = [];
    const vals = linhas.map((l, i) => { params.push(...l); return `($${i * 4 + 1},$${i * 4 + 2},$${i * 4 + 3},$${i * 4 + 4})`; });
    await pg.query(`INSERT INTO stg_com VALUES ${vals.join(',')}`, params);
    n += linhas.length;
    process.stdout.write(`\r    dbitvenda: ${fmt(n)} itens com comissão decimal no Oracle`);
  }
  await r.resultSet.close();
  process.stdout.write('\n');
  await pg.query('CREATE INDEX ON stg_com (codvenda, codprod)');
  await pg.query('ANALYZE stg_com');
  const u = await pg.query(`UPDATE dbitvenda i SET comissaovend = s.comissaovend, comissao_operador = s.comissao_operador
                              FROM stg_com s
                             WHERE i.codvenda = s.codvenda AND i.codprod = s.codprod
                               AND i.comissaovend IS NOT DISTINCT FROM round(s.comissaovend)
                               AND i.comissao_operador IS NOT DISTINCT FROM round(s.comissao_operador)
                               AND (i.comissaovend, i.comissao_operador) IS DISTINCT FROM (s.comissaovend, s.comissao_operador)`);
  console.log(`    atualizados ${fmt(u.rowCount)} itens`);
}

async function grupo(g) {
  const t0 = Date.now();
  const cols = await colunasComuns(g.t);
  const K = g.chave;
  const where = g.where || '1=1';
  console.log(`\n== ${g.t} (${cols.length} colunas em comum)`);
  const lidas = await preparar(g.t, cols, where, 'stg_p');
  await pg.query(`CREATE INDEX ON stg_p (${K.map(q).join(', ')})`);
  await pg.query('ANALYZE stg_p');

  const filhos = [];
  for (const [i, f] of (g.filhos || []).entries()) {
    const fc = await colunasComuns(f.t);
    const fkC = Object.keys(f.fk);
    const fkP = Object.values(f.fk);
    const w = `(${fkC.map((c) => q(c.toUpperCase())).join(', ')}) IN (SELECT ${fkP.map((c) => q(c.toUpperCase())).join(', ')} FROM GERAL.${g.t} WHERE ${where})`;
    const n = await preparar(f.t, fc, w, `stg_c${i}`);
    await pg.query(`CREATE INDEX ON stg_c${i} (${fkC.map(q).join(', ')})`);
    await pg.query(`ANALYZE stg_c${i}`);
    filhos.push({ ...f, cols: fc, fkC, fkP, stg: `stg_c${i}`, lidas: n });
  }

  // Chaves que o Oracle não pode tocar.
  await pg.query('DROP TABLE IF EXISTS prot');
  await pg.query(`CREATE TEMP TABLE prot AS SELECT ${K.map((c) => `s.${q(c)}`).join(', ')}, ''::text motivo, ''::text dono_pg, ''::text dono_oracle FROM stg_p s LIMIT 0`);
  if (g.dono) {
    await pg.query(`INSERT INTO prot SELECT ${K.map((c) => `s.${q(c)}`).join(', ')}, 'mesmo código, outro registro (fica o do web)', ${g.dono('x')}, ${g.dono('s')}
                      FROM stg_p s JOIN ${g.t} x ON ${on(K, 'x', 's')} WHERE ${g.dono('x')} IS DISTINCT FROM ${g.dono('s')}`);
  }
  if (g.protegido) {
    await pg.query(`INSERT INTO prot SELECT ${K.map((c) => `s.${q(c)}`).join(', ')}, $1, NULL, NULL
                      FROM stg_p s JOIN ${g.t} x ON ${on(K, 'x', 's')} WHERE ${g.protegido('x', 's')}`, [g.motivoProtegido]);
  }
  if (g.excluir) {
    await pg.query(`INSERT INTO prot SELECT ${K.map((c) => `s.${q(c)}`).join(', ')}, $1, NULL, NULL FROM stg_p s WHERE ${g.excluir('s')}`, [g.motivoExcluir]);
  }
  if (g.unico) {
    // índice único além da chave (ex.: tipo + nrovenda, descrição da marca) já usado por outro código
    await pg.query(`INSERT INTO prot SELECT ${K.map((c) => `s.${q(c)}`).join(', ')}, $1, NULL, NULL
                      FROM stg_p s WHERE EXISTS (SELECT 1 FROM ${g.t} x WHERE ${on(g.unico, 'x', 's')} AND NOT (${on(K, 'x', 's')}))`,
    [`${g.unico.join(' + ')} já usado por outro código no web`]);
  }
  // campo obrigatório no web vazio no Oracle
  const nn = (await pg.query(`SELECT column_name FROM information_schema.columns
                               WHERE table_schema = $1 AND table_name = $2 AND is_nullable = 'NO' AND column_default IS NULL`, [SCHEMA, g.t]))
    .rows.map((r) => r.column_name).filter((c) => cols.includes(c) && !K.includes(c));
  if (nn.length) {
    await pg.query(`INSERT INTO prot SELECT ${K.map((c) => `s.${q(c)}`).join(', ')}, $1, NULL, NULL
                      FROM stg_p s WHERE ${nn.map((c) => `s.${q(c)} IS NULL`).join(' OR ')}`, [`campo obrigatório vazio (${nn.join(', ')})`]);
  }
  // chave estrangeira do web sem o registro de origem (ex.: venda de cliente que não existe)
  const fks = await fksDe(g.t, cols);
  for (const f of fks) {
    await pg.query(`INSERT INTO prot SELECT ${K.map((c) => `s.${q(c)}`).join(', ')}, $1, NULL, NULL FROM stg_p s
                     WHERE ${f.cols.map((c) => `s.${q(c)} IS NOT NULL`).join(' AND ')}
                       AND NOT EXISTS (SELECT 1 FROM ${f.ref} r WHERE ${f.cols.map((c, i) => `r.${q(f.refcols[i])} = s.${q(c)}`).join(' AND ')})`,
    [`${f.cols.join(', ')} não existe em ${f.ref.replace(/^.*\./, '')}`]);
  }
  if (g.soInserir) {
    await pg.query(`INSERT INTO prot SELECT ${K.map((c) => `s.${q(c)}`).join(', ')}, 'existente', NULL, NULL
                      FROM stg_p s WHERE EXISTS (SELECT 1 FROM ${g.t} x WHERE ${on(K, 'x', 's')})`);
  }
  await pg.query(`CREATE INDEX ON prot (${K.map(q).join(', ')})`);
  await pg.query('ANALYZE prot');

  const chaveTxt = (a) => K.map((c) => `${a}.${q(c)}::text`).join(` || '|' || `);
  await pg.query(`DELETE FROM ${BKP}.ignorados WHERE tabela = $1`, [g.t]);
  await pg.query(`INSERT INTO ${BKP}.ignorados (tabela, chave, motivo, dono_pg, dono_oracle)
                  SELECT DISTINCT ON (${chaveTxt('p')}) $1, ${chaveTxt('p')}, motivo, dono_pg, dono_oracle FROM prot p WHERE motivo <> 'existente'`, [g.t]);

  const livre = `NOT EXISTS (SELECT 1 FROM prot p WHERE ${on(K, 'p', 's')})`;
  // backup: linhas que serão alteradas + lista de chaves tocadas
  await pg.query(`CREATE TABLE IF NOT EXISTS ${BKP}.${g.t} AS SELECT * FROM ${g.t} LIMIT 0`);
  await pg.query(`INSERT INTO ${BKP}.${g.t} SELECT x.* FROM ${g.t} x JOIN (SELECT DISTINCT ${K.map(q).join(', ')} FROM stg_p s WHERE ${livre}) s ON ${on(K, 'x', 's')}`);
  await pg.query(`CREATE TABLE IF NOT EXISTS ${BKP}.${g.t}__chaves AS SELECT ${K.map((c) => `s.${q(c)}`).join(', ')}, true existia FROM stg_p s LIMIT 0`);
  await pg.query(`INSERT INTO ${BKP}.${g.t}__chaves SELECT DISTINCT ${K.map((c) => `s.${q(c)}`).join(', ')},
                    EXISTS (SELECT 1 FROM ${g.t} x WHERE ${on(K, 'x', 's')}) FROM stg_p s WHERE ${livre}`);

  const upd = cols.filter((c) => !K.includes(c) && !(g.preservar || []).includes(c));
  let atualizadas = 0;
  if (upd.length && !g.soInserir) {
    const r = await pg.query(`UPDATE ${g.t} x SET ${upd.map((c) => `${q(c)} = s.${q(c)}`).join(', ')}
                                FROM stg_p s
                               WHERE ${on(K, 'x', 's')} AND ${livre}
                                 AND (${upd.map((c) => `x.${q(c)}`).join(', ')}) IS DISTINCT FROM (${upd.map((c) => `s.${q(c)}`).join(', ')})`);
    atualizadas = r.rowCount;
  }
  const ins = await pg.query(`INSERT INTO ${g.t} (${cols.map(q).join(', ')})
                              SELECT DISTINCT ON (${K.map((c) => `s.${q(c)}`).join(', ')}) ${cols.map((c) => `s.${q(c)}`).join(', ')}
                                FROM stg_p s
                               WHERE ${livre} AND NOT EXISTS (SELECT 1 FROM ${g.t} x WHERE ${on(K, 'x', 's')})`);

  const ign = (await pg.query(`SELECT motivo, count(*) n FROM prot WHERE motivo <> 'existente' GROUP BY 1 ORDER BY 2 DESC`)).rows;
  const exist = (await pg.query(`SELECT count(*) n FROM prot WHERE motivo = 'existente'`)).rows[0].n;
  console.log(`    Oracle ${fmt(lidas)} | atualizadas ${fmt(atualizadas)} | inseridas ${fmt(ins.rowCount)}` +
    (g.soInserir ? ` | já existiam (mantidas) ${fmt(exist)}` : ''));
  for (const i of ign) console.log(`    ignoradas ${fmt(i.n)}: ${i.motivo}`);

  // itens: os cabeçalhos do Oracle (não protegidos) ficam com os itens do Oracle
  for (const f of filhos) {
    const pai = `SELECT DISTINCT ${f.fkP.map((c) => `s.${q(c)}`).join(', ')} FROM stg_p s WHERE ${livre}`;
    const casa = (a) => f.fkC.map((c, i) => `${a}.${q(c)} = k.${q(f.fkP[i])}`).join(' AND ');
    await pg.query(`DROP TABLE IF EXISTS pais_ok`);
    await pg.query(`CREATE TEMP TABLE pais_ok AS ${pai}`);
    await pg.query(`CREATE INDEX ON pais_ok (${f.fkP.map(q).join(', ')})`);
    await pg.query(`CREATE TABLE IF NOT EXISTS ${BKP}.${f.t} AS SELECT * FROM ${f.t} LIMIT 0`);
    await pg.query(`INSERT INTO ${BKP}.${f.t} SELECT c.* FROM ${f.t} c WHERE EXISTS (SELECT 1 FROM pais_ok k WHERE ${casa('c')})`);
    const del = await pg.query(`DELETE FROM ${f.t} c WHERE EXISTS (SELECT 1 FROM pais_ok k WHERE ${casa('c')})`);
    const pk = (await pg.query(`SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
                                 WHERE i.indrelid = $1::regclass AND i.indisunique ORDER BY a.attnum`, [`${SCHEMA}.${f.t}`])).rows.map((r) => r.attname);
    const dist = pk.length ? `DISTINCT ON (${pk.map((c) => `c.${q(c)}`).join(', ')})` : '';
    // item com campo obrigatório vazio ou referência inexistente fica de fora (contado abaixo)
    const nnF = (await pg.query(`SELECT column_name FROM information_schema.columns
                                  WHERE table_schema = $1 AND table_name = $2 AND is_nullable = 'NO' AND column_default IS NULL`, [SCHEMA, f.t]))
      .rows.map((r) => r.column_name).filter((c) => f.cols.includes(c));
    const filtros = [
      ...nnF.map((c) => `c.${q(c)} IS NOT NULL`),
      ...(await fksDe(f.t, f.cols)).map((k) => `(${k.cols.map((c) => `c.${q(c)} IS NULL`).join(' OR ')} OR EXISTS (SELECT 1 FROM ${k.ref} r WHERE ${k.cols.map((c, i) => `r.${q(k.refcols[i])} = c.${q(c)}`).join(' AND ')}))`),
    ];
    const fins = await pg.query(`INSERT INTO ${f.t} (${f.cols.map(q).join(', ')})
                                 SELECT ${dist} ${f.cols.map((c) => `c.${q(c)}`).join(', ')} FROM ${f.stg} c
                                  WHERE EXISTS (SELECT 1 FROM pais_ok k WHERE ${casa('c')})${filtros.map((x) => ` AND ${x}`).join('')}`);
    console.log(`    ${f.t}: Oracle ${fmt(f.lidas)} | substituídas ${fmt(del.rowCount)} → ${fmt(fins.rowCount)}`);
  }
  console.log(`    (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
}

(async () => {
  for (const dir of ['C:/oracle/instantclient/instantclient_23_4', 'C:/instantclient_12_2']) {
    try { oracledb.initOracleClient({ libDir: dir }); break; } catch { /* próximo */ }
  }
  // tudo como texto: evita arredondamento de NUMBER e fuso horário em DATE
  oracledb.fetchTypeHandler = (m) => {
    if ([oracledb.DB_TYPE_NUMBER, oracledb.DB_TYPE_DATE, oracledb.DB_TYPE_TIMESTAMP, oracledb.DB_TYPE_CLOB,
      oracledb.DB_TYPE_NCLOB, oracledb.DB_TYPE_BINARY_DOUBLE, oracledb.DB_TYPE_BINARY_FLOAT].includes(m.dbType)) {
      return { type: oracledb.STRING };
    }
    return undefined;
  };
  const u = new URL(process.env.DATABASE_URL2.replace(/^oracle:/, 'http:'));
  ora = await oracledb.getConnection({
    user: decodeURIComponent(u.username), password: decodeURIComponent(u.password),
    connectString: `${u.hostname}:${u.port}${u.pathname}`,
  });
  await ora.execute(`ALTER SESSION SET NLS_DATE_FORMAT = 'YYYY-MM-DD HH24:MI:SS' NLS_TIMESTAMP_FORMAT = 'YYYY-MM-DD HH24:MI:SS.FF' NLS_NUMERIC_CHARACTERS = '.,'`);
  pg = new Client({ connectionString: process.env.DATABASE_URL });
  await pg.connect();
  await pg.query(`SET search_path TO ${SCHEMA}, public`);
  // carga em massa não entra no histórico do produto (migration 161)
  await pg.query(`SET sysmelo.sem_historico = 'S'`);
  await pg.query(`SET statement_timeout = 0`);

  console.log(`Oracle ${u.hostname}${u.pathname} → ${SCHEMA} | movimento desde ${DESDE} | ${ENSAIO ? 'ENSAIO (desfaz no fim)' : `GRAVANDO (backup em ${BKP})`}`);
  if (ENSAIO) await pg.query('BEGIN');
  await pg.query(`CREATE SCHEMA IF NOT EXISTS ${BKP}`);
  await pg.query(`CREATE TABLE IF NOT EXISTS ${BKP}.ignorados (tabela text, chave text, motivo text, dono_pg text, dono_oracle text)`);

  if (SO_COMISSAO) {
    if (!ENSAIO) await pg.query('BEGIN');
    await soComissao();
    await pg.query(ENSAIO ? 'ROLLBACK' : 'COMMIT');
    console.log(ENSAIO ? 'ENSAIO: nada foi gravado.' : 'Concluído.');
    await ora.close();
    await pg.end();
    return;
  }

  for (const g of GRUPOS) {
    if (SO && !SO.has(g.t)) continue;
    if (!ENSAIO) await pg.query('BEGIN');
    try {
      await grupo(g);
      if (!ENSAIO) await pg.query('COMMIT');
    } catch (e) {
      console.log(`\n    FALHOU ${g.t}: ${e.message}`);
      if (ENSAIO) { await pg.query('ROLLBACK'); throw e; }
      await pg.query('ROLLBACK');
    }
  }

  if (!SO || SO.has('dbprod') || SO.has('dbreceb')) {
    // o web numera produto e título a receber por sequência: passa para uma faixa alta para não
    // colidir com os códigos que o Oracle ainda vai usar
    await pg.query(`SELECT setval('seq_dbprod_codprod', GREATEST((SELECT last_value FROM seq_dbprod_codprod), 900000))`);
    await pg.query(`SELECT setval('seq_cod_receb', GREATEST((SELECT last_value FROM seq_cod_receb), 150000000))`);
  }

  if (ENSAIO) {
    await pg.query('ROLLBACK');
    console.log('\nENSAIO: nada foi gravado.');
  } else {
    for (const g of GRUPOS) if (!SO || SO.has(g.t)) for (const t of [g.t, ...(g.filhos || []).map((f) => f.t)]) await pg.query(`ANALYZE ${t}`);
    console.log(`\nConcluído. Backup e ignorados em ${BKP}.`);
  }
  await ora.close();
  await pg.end();
})().catch((e) => { console.error('\nFALHOU:', e.message); process.exit(1); });
