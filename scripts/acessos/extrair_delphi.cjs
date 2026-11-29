// Extrai do Oracle (Delphi) tudo o que a importação de acessos precisa. SÓ LEITURA.
//
//   node scripts/acessos/extrair_delphi.cjs <pasta-saida>
//
// Gera <pasta-saida>/delphi_acessos.json com:
//   flags      : nomes das permissões S/N (colunas de DBPERMISSOES que também existem em DBUSUARIO)
//   perfis     : DBPERMISSOES (cod_perfil, nome_perfil, setor e as flags)
//   usuarios   : DBUSUARIO (codusr, nomeusr, stusr e as flags próprias do usuário)
//   vinculos   : DBPERFIL_USUARIO (codusr, codperfil)
//   relatorios : DBRELATORIO (codrel, descr)
//   relPerfil  : DBRELATORIOUSUARIO_PERFIL (cod_perfil, codrel)
//   relUsuario : DBRELATORIOUSUARIO (codusr, codrel)
//
// Conexão: DATABASE_URL2 do .env (oracle://USER:SENHA@host:porta/servico), modo thick.
const path = require('path');
const fs = require('fs');
const raiz = path.resolve(__dirname, '..', '..');
require(path.join(raiz, 'node_modules/dotenv')).config({ path: path.join(raiz, '.env') });
const oracledb = require(path.join(raiz, 'node_modules/oracledb'));

oracledb.initOracleClient({ libDir: process.env.ORACLE_CLIENT_DIR || 'C:/oracle/instantclient/instantclient_23_4' });
const m = String(process.env.DATABASE_URL2 || '').match(/oracle:\/\/([^:]+):(.*)@([^/]+)\/(.+)$/);
if (!m) { console.error('DATABASE_URL2 ausente ou fora do formato oracle://'); process.exit(1); }
const saida = process.argv[2];
if (!saida) { console.error('Uso: node scripts/acessos/extrair_delphi.cjs <pasta-saida>'); process.exit(1); }

(async () => {
  const o = await oracledb.getConnection({
    user: decodeURIComponent(m[1]), password: decodeURIComponent(m[2]), connectString: `${m[3]}/${m[4]}`,
  });
  const q = async (sql) => (await o.execute(sql, [], { outFormat: oracledb.OUT_FORMAT_OBJECT, maxRows: 0 })).rows;
  try {
    const colsPerfil = (await q(`select column_name c, data_type t from all_tab_columns where owner='GERAL' and table_name='DBPERMISSOES' order by column_id`));
    const colsUsr = new Set((await q(`select column_name c from all_tab_columns where owner='GERAL' and table_name='DBUSUARIO'`)).map((r) => r.C));
    const fixos = new Set(['COD_PERFIL', 'NOME_PERFIL', 'COD_SETOR', 'CODSETOR', 'SETOR']);
    const flags = colsPerfil.filter((c) => !fixos.has(c.C) && c.T.startsWith('VARCHAR') || c.T === 'CHAR')
      .map((c) => c.C).filter((c) => !fixos.has(c) && colsUsr.has(c));

    const temSetor = colsPerfil.some((c) => c.C === 'COD_SETOR');
    const perfis = await q(`select p.* ${temSetor ? ', s.descr setor_descr' : ''} from GERAL.DBPERMISSOES p
      ${temSetor ? 'left join GERAL.DBSETOR s on s.cod_setor = p.cod_setor' : ''} order by p.cod_perfil`)
      .catch(async () => q(`select * from GERAL.DBPERMISSOES order by cod_perfil`));
    const usuarios = await q(`select codusr, nomeusr, ${flags.map((f) => `u.${f}`).join(', ')} from GERAL.DBUSUARIO u order by codusr`);
    const vinculos = await q(`select codusr, nomeusr, codperfil from GERAL.DBPERFIL_USUARIO order by codusr`);
    const relatorios = await q(`select codrel, descr from GERAL.DBRELATORIO order by codrel`);
    const relPerfil = await q(`select cod_perfil, codrel from GERAL.DBRELATORIOUSUARIO_PERFIL`);
    const relUsuario = await q(`select codusr, codrel from GERAL.DBRELATORIOUSUARIO`);

    fs.mkdirSync(saida, { recursive: true });
    const arq = path.join(saida, 'delphi_acessos.json');
    fs.writeFileSync(arq, JSON.stringify({ extraidoEm: new Date().toISOString(), flags, perfis, usuarios, vinculos, relatorios, relPerfil, relUsuario }));
    console.log(`${arq}: ${flags.length} flags, ${perfis.length} perfis, ${usuarios.length} usuários, ${vinculos.length} vínculos, ` +
      `${relatorios.length} relatórios, ${relPerfil.length} rel×perfil, ${relUsuario.length} rel×usuário`);
  } finally {
    await o.close();
  }
})().catch((e) => { console.error('ERRO', e.message); process.exit(1); });
