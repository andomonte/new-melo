-- 146: Inventário: só conta quem está marcado; abrir e bloquear restritos (pedido de 18/12/2026).
--
-- Delphi: LOGIN_INVENTARIO confere DBUSUARIO (usuário e senha do sistema) e
--   CONTROLE_USUARIO_INV.NV_INV = 'S'. Os marcados no Oracle de Manaus em 18/12/2026 são os 9 abaixo.
--   Recontar produto já inventariado: 9 nomes fixos no código (UnitModulo_Conferencia.pas); desses, só
--   4 estão marcados para entrar.
-- 1) est_inventario_usuario: quem pode contar e recontar, por filial (login do sistema).
-- 2) est_inventario_item.matricula vira usuario (login de quem contou).
-- 3) Abrir/encerrar e bloquear: só DIRETORIA, DESENVOLVIMENTO e os 9 (exceção por usuário, para quem
--    já tem login no web). Nova ação "usuarios" (marcar quem conta): DIRETORIA e DESENVOLVIMENTO.
-- Idempotente; rodar de novo volta os perfis das três ações para o descrito acima.

DO $mig$
DECLARE
  s text;
  v_tela constant text := '/estoque/inventario';
  v_marcados constant text[] := ARRAY['AMILSON','CESAR','DEUSANGELO','DORIANE','JEAN','KARLA','M4RC0S','MARIO_CPD','SERGINHO'];
  v_recontam constant text[] := ARRAY['AMILSON','CESAR','KARLA','SERGINHO'];
BEGIN
  FOR s IN
    SELECT table_schema FROM information_schema.tables
     WHERE table_name = 'est_inventario_item' AND table_schema LIKE 'db\_%' ORDER BY 1
  LOOP
    IF EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = s AND table_name = 'est_inventario_item' AND column_name = 'matricula') THEN
      EXECUTE format('ALTER TABLE %I.est_inventario_item ALTER COLUMN matricula TYPE varchar(60)', s);
      EXECUTE format('ALTER TABLE %I.est_inventario_item RENAME COLUMN matricula TO usuario', s);
      IF to_regclass(s || '.dbfunc_estoque') IS NOT NULL THEN
        EXECUTE format('UPDATE %1$I.est_inventario_item i SET usuario = btrim(f.nome) FROM %1$I.dbfunc_estoque f WHERE f.matricula = i.usuario', s);
      END IF;
    END IF;
    EXECUTE format($q$
      CREATE TABLE IF NOT EXISTS %I.est_inventario_usuario (
        login          varchar(60) PRIMARY KEY,
        pode_contar    boolean     NOT NULL DEFAULT true,
        pode_recontar  boolean     NOT NULL DEFAULT false,
        origem         varchar(10) NOT NULL DEFAULT 'WEB',
        atualizado_por varchar(60),
        atualizado_em  timestamptz NOT NULL DEFAULT now()
      )$q$, s);
  END LOOP;

  IF to_regclass('db_manaus.est_inventario_usuario') IS NOT NULL THEN
    INSERT INTO db_manaus.est_inventario_usuario (login, pode_contar, pode_recontar, origem, atualizado_por)
    SELECT l, true, l = ANY(v_recontam), 'DELPHI', 'migration 146' FROM unnest(v_marcados) l
    ON CONFLICT (login) DO NOTHING;
  END IF;

  IF to_regclass('db_manaus.acs_acao') IS NOT NULL THEN
    INSERT INTO db_manaus.acs_acao (tela_path, tela_nome, modulo, chave, nome, tipo, descricao, ordem, existe_na_tela, nivel, sensivel)
    VALUES (v_tela, 'Inventário', 'Estoque', 'usuarios', 'Marcar quem pode contar', 'ESPECIFICA',
            'Escolhe os usuários que entram na Estação de Inventário e os que podem recontar', 3, true, 3, true)
    ON CONFLICT (tela_path, chave) DO NOTHING;

    DELETE FROM db_manaus.acs_perfil_acao pa USING db_manaus.acs_acao a, db_manaus.acs_perfil p
     WHERE a.id = pa.acao_id AND p.id = pa.perfil_id AND a.tela_path = v_tela
       AND a.chave IN ('abrir', 'bloquear', 'usuarios') AND p.nome NOT IN ('DIRETORIA', 'DESENVOLVIMENTO');
    INSERT INTO db_manaus.acs_perfil_acao (perfil_id, acao_id)
    SELECT p.id, a.id FROM db_manaus.acs_perfil p, db_manaus.acs_acao a
     WHERE p.nome IN ('DIRETORIA', 'DESENVOLVIMENTO') AND a.tela_path = v_tela
       AND NOT EXISTS (SELECT 1 FROM db_manaus.acs_perfil_acao x WHERE x.perfil_id = p.id AND x.acao_id = a.id);

    INSERT INTO db_manaus.acs_usuario_excecao (login, acao_id, codigo_filial, efeito, motivo, criado_por)
    SELECT u.login, a.id, 1, 'PERMITIR', 'Marcado para inventário no Delphi (CONTROLE_USUARIO_INV)', 'migration 146'
      FROM db_manaus.acs_usuario u, db_manaus.acs_acao a
     WHERE upper(u.login) = ANY(v_marcados) AND a.tela_path = v_tela AND a.chave IN ('ver', 'abrir', 'bloquear')
       AND NOT EXISTS (SELECT 1 FROM db_manaus.acs_usuario_excecao x
                        WHERE x.login = u.login AND x.acao_id = a.id AND (x.codigo_filial IS NULL OR x.codigo_filial = 1));
  END IF;
END
$mig$;
