// Grava o plano do ensaio (ensaio_importacao.py) nas tabelas acs_* do db_manaus.
//
//   node scripts/acessos/gravar_importacao.cjs <plano.json> <login-de-quem-grava> [--dry-run]
//
// - Uma transação só; --dry-run executa e desfaz.
// - Reexecutável: perfil por nome (upsert) com as ações substituídas; usuário criado se não
//   existir (usa_acesso_novo NÃO é alterado: quem já foi ativado continua, quem não foi
//   continua desligado); perfil por filial substituído; exceções "importadas do Delphi"
//   (motivo começando por "Delphi:") substituídas. Exceções criadas à mão são mantidas.
// - Tudo registrado em acs_auditoria (operacao IMPORTAR).
const path = require('path');
const fs = require('fs');
const raiz = path.resolve(__dirname, '..', '..');
require(path.join(raiz, 'node_modules/dotenv')).config({ path: path.join(raiz, '.env') });
const { Pool } = require(path.join(raiz, 'node_modules/pg'));

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const [arqPlano, quem] = args.filter((a) => !a.startsWith('--'));
if (!arqPlano || !quem) {
  console.error('Uso: node scripts/acessos/gravar_importacao.cjs <plano.json> <login-de-quem-grava> [--dry-run]');
  process.exit(1);
}
const plano = JSON.parse(fs.readFileSync(arqPlano, 'utf8'));
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });

(async () => {
  const c = await pool.connect();
  const q = async (s, p) => (await c.query(s, p)).rows;
  const audit = (entidade, id, depois) => c.query(
    `INSERT INTO db_manaus.acs_auditoria (usuario, entidade, entidade_id, operacao, depois) VALUES ($1,$2,$3,'IMPORTAR',$4)`,
    [quem, entidade, String(id), JSON.stringify(depois)]);
  try {
    await c.query('BEGIN');
    const acoes = new Map((await q(`SELECT id, tela_path, chave FROM db_manaus.acs_acao`))
      .map((a) => [`${a.tela_path}|${a.chave}`, a.id]));
    const idAcao = (p, ch) => {
      const id = acoes.get(`${p}|${ch}`);
      if (!id) throw new Error(`ação não encontrada no catálogo: ${p}:${ch}`);
      return id;
    };
    const logins = new Set((await q(`SELECT login_user_login l FROM db_manaus.tb_login_user`)).map((r) => r.l));

    // ---- perfis
    const idPerfil = {};
    let nPerfilAcao = 0;
    for (const p of plano.perfis) {
      const [{ id }] = await q(
        `INSERT INTO db_manaus.acs_perfil (nome, setor, cod_perfil_delphi) VALUES ($1,$2,$3)
         ON CONFLICT (nome) DO UPDATE SET setor = EXCLUDED.setor, cod_perfil_delphi = EXCLUDED.cod_perfil_delphi,
           atualizado_em = now()
         RETURNING id`, [p.nome, p.setor, p.cod]);
      idPerfil[p.nome] = id;
      const ids = p.acoes.map(([tp, ch]) => idAcao(tp, ch));
      await q(`DELETE FROM db_manaus.acs_perfil_acao WHERE perfil_id = $1`, [id]);
      await q(`INSERT INTO db_manaus.acs_perfil_acao (perfil_id, acao_id) SELECT $1, unnest($2::int[])`, [id, ids]);
      nPerfilAcao += ids.length;
      await audit('PERFIL', id, { nome: p.nome, setor: p.setor, cod_perfil_delphi: p.cod, acoes: ids.length });
    }

    // ---- usuários
    let nUsr = 0, nFil = 0, nExc = 0;
    for (const u of plano.usuarios) {
      if (!logins.has(u.login)) throw new Error(`login não existe em tb_login_user: ${u.login}`);
      await q(`INSERT INTO db_manaus.acs_usuario (login, codusr_delphi) VALUES ($1,$2)
               ON CONFLICT (login) DO UPDATE SET codusr_delphi = EXCLUDED.codusr_delphi, atualizado_em = now()`,
        [u.login, u.codusr_delphi]);
      // o código que faturamento/caixa/tela usam é o da filial (tb_user_perfil); o plano é de Manaus (Oracle de Manaus)
      if (u.codusr_delphi) {
        await q(`UPDATE db_manaus.tb_user_perfil SET codusr_delphi = $2
                  WHERE user_login_id = $1 AND codigo_filial = 1 AND NULLIF(btrim(codusr_delphi), '') IS NULL`,
          [u.login, u.codusr_delphi]);
      }
      const pid = idPerfil[u.perfil];
      if (!pid) throw new Error(`perfil do usuário ${u.login} não está no plano: ${u.perfil}`);
      const filiais = [...new Set(u.filiais)];
      await q(`DELETE FROM db_manaus.acs_usuario_perfil WHERE login = $1`, [u.login]);
      for (const f of filiais) {
        await q(`INSERT INTO db_manaus.acs_usuario_perfil (login, codigo_filial, perfil_id) VALUES ($1,$2,$3)`, [u.login, f, pid]);
      }
      await q(`DELETE FROM db_manaus.acs_usuario_excecao WHERE login = $1 AND motivo LIKE 'Delphi:%'`, [u.login]);
      for (const e of u.excecoes) {
        await q(`INSERT INTO db_manaus.acs_usuario_excecao (login, acao_id, codigo_filial, efeito, motivo, criado_por)
                 VALUES ($1,$2,NULL,$3,$4,$5)
                 ON CONFLICT (login, acao_id, COALESCE(codigo_filial, -1)) DO NOTHING`,
          [u.login, idAcao(e.tela_path, e.chave), e.efeito, e.motivo, quem]);
      }
      await audit('USUARIO', u.login, { codusr_delphi: u.codusr_delphi, perfil: u.perfil, filiais, excecoes: u.excecoes.length });
      nUsr += 1; nFil += filiais.length; nExc += u.excecoes.length;
    }

    const conf = (await q(`SELECT
        (SELECT count(*) FROM db_manaus.acs_perfil) perfis,
        (SELECT count(*) FROM db_manaus.acs_perfil_acao) perfil_acao,
        (SELECT count(*) FROM db_manaus.acs_usuario) usuarios,
        (SELECT count(*) FROM db_manaus.acs_usuario WHERE usa_acesso_novo) ativos_no_novo,
        (SELECT count(*) FROM db_manaus.acs_usuario_perfil) usuario_filial,
        (SELECT count(*) FROM db_manaus.acs_usuario_excecao) excecoes,
        (SELECT count(*) FROM db_manaus.acs_auditoria WHERE operacao = 'IMPORTAR') auditoria`))[0];
    console.log(`plano: ${plano.perfis.length} perfis (${nPerfilAcao} ações), ${nUsr} usuários, ${nFil} usuário×filial, ${nExc} exceções`);
    console.log('banco:', conf);
    if (dryRun) {
      await c.query('ROLLBACK');
      console.log('DRY-RUN: desfeito, nada gravado.');
    } else {
      await c.query('COMMIT');
      console.log('GRAVADO.');
    }
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    console.error('ERRO (nada gravado):', e.message);
    process.exitCode = 1;
  } finally {
    c.release();
    await pool.end();
  }
})();
