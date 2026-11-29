// Liga/desliga "usar acesso novo" de um usuário (até a tela de Acessos existir).
//
//   node scripts/acessos/ativar_usuario.cjs <login> on|off <quem-autorizou>
//   node scripts/acessos/ativar_usuario.cjs --listar
//
// Efeito: no próximo carregamento de página (ou login) o usuário passa a usar o modelo
// novo (on) ou volta ao atual (off). Registrado em acs_auditoria.
const path = require('path');
const raiz = path.resolve(__dirname, '..', '..');
require(path.join(raiz, 'node_modules/dotenv')).config({ path: path.join(raiz, '.env') });
const { Pool } = require(path.join(raiz, 'node_modules/pg'));

const [login, modo, quem] = process.argv.slice(2);
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });

(async () => {
  if (login === '--listar') {
    const { rows } = await pool.query(
      `SELECT u.login, p.nome AS perfil, u.ativado_em, u.ativado_por
         FROM db_manaus.acs_usuario u
         LEFT JOIN db_manaus.acs_usuario_perfil up ON up.login = u.login
         LEFT JOIN db_manaus.acs_perfil p ON p.id = up.perfil_id
        WHERE u.usa_acesso_novo ORDER BY 1`);
    console.table(rows);
    return;
  }
  if (!login || !['on', 'off'].includes(modo) || !quem) {
    throw new Error('Uso: node scripts/acessos/ativar_usuario.cjs <login> on|off <quem-autorizou>  |  --listar');
  }
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const { rows } = await c.query(
      `SELECT u.usa_acesso_novo, count(up.*) AS filiais
         FROM db_manaus.acs_usuario u LEFT JOIN db_manaus.acs_usuario_perfil up ON up.login = u.login
        WHERE u.login = $1 GROUP BY u.usa_acesso_novo`, [login]);
    if (!rows[0]) throw new Error(`${login} não está no modelo novo (acs_usuario). Importe antes.`);
    if (modo === 'on' && Number(rows[0].filiais) === 0) throw new Error(`${login} não tem perfil em nenhuma filial no modelo novo.`);
    const ligar = modo === 'on';
    await c.query(
      `UPDATE db_manaus.acs_usuario
          SET usa_acesso_novo = $2, ativado_em = CASE WHEN $2 THEN now() ELSE ativado_em END,
              ativado_por = CASE WHEN $2 THEN $3 ELSE ativado_por END, atualizado_em = now()
        WHERE login = $1`, [login, ligar, quem]);
    await c.query(
      `INSERT INTO db_manaus.acs_auditoria (usuario, entidade, entidade_id, operacao, antes, depois)
       VALUES ($1, 'USUARIO', $2, $3, $4, $5)`,
      [quem, login, ligar ? 'ATIVAR' : 'DESATIVAR',
        JSON.stringify({ usa_acesso_novo: rows[0].usa_acesso_novo }), JSON.stringify({ usa_acesso_novo: ligar })]);
    await c.query('COMMIT');
    console.log(`${login}: usar acesso novo = ${ligar ? 'LIGADO' : 'desligado'} (vale no próximo carregamento de página).`);
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
})().catch((e) => { console.error('ERRO:', e.message); process.exitCode = 1; }).finally(() => pool.end());
