// Extrai do PostgreSQL (db_manaus) o que a importação de acessos precisa. SÓ LEITURA.
//
//   node scripts/acessos/extrair_web.cjs <pasta-saida>
//
// Gera <pasta-saida>/web_acessos.json: usuários, perfil por filial (modelo atual),
// catálogo acs_acao e o que já existe nas tabelas acs_* (para a importação ser reexecutável).
const path = require('path');
const fs = require('fs');
const raiz = path.resolve(__dirname, '..', '..');
require(path.join(raiz, 'node_modules/dotenv')).config({ path: path.join(raiz, '.env') });
const { Pool } = require(path.join(raiz, 'node_modules/pg'));

const saida = process.argv[2];
if (!saida) { console.error('Uso: node scripts/acessos/extrair_web.cjs <pasta-saida>'); process.exit(1); }
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });

(async () => {
  const q = async (s) => (await pool.query(s)).rows;
  const dados = {
    extraidoEm: new Date().toISOString(),
    usuarios: await q(`SELECT login_user_login AS login, login_user_name AS nome, codusr, bloqueado
                         FROM db_manaus.tb_login_user ORDER BY 1`),
    perfisFilial: await q(`SELECT user_login_id AS login, codigo_filial, nome_filial, perfil_name, codusr_delphi
                             FROM db_manaus.tb_user_perfil ORDER BY 1, 2`),
    acoes: await q(`SELECT id, tela_path, tela_nome, modulo, chave, nome, tipo, existe_na_tela
                      FROM db_manaus.acs_acao WHERE ativo ORDER BY modulo, ordem`),
    acsPerfis: await q(`SELECT id, nome FROM db_manaus.acs_perfil`),
    acsUsuarios: await q(`SELECT login, usa_acesso_novo FROM db_manaus.acs_usuario`),
  };
  fs.mkdirSync(saida, { recursive: true });
  const arq = path.join(saida, 'web_acessos.json');
  fs.writeFileSync(arq, JSON.stringify(dados));
  console.log(`${arq}: ${dados.usuarios.length} usuários, ${dados.perfisFilial.length} perfil×filial, ` +
    `${dados.acoes.length} ações, ${dados.acsPerfis.length} perfis acs, ${dados.acsUsuarios.length} usuários acs`);
  await pool.end();
})().catch((e) => { console.error('ERRO', e.message); process.exit(1); });
