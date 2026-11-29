-- 110_perfil_reserva_acesso_novo.sql  (29/11/2026)
-- Perfil de RESERVA no modelo atual para usuários criados pela tela nova (/admin/acessos).
-- tb_user_perfil.perfil_name tem FK para tb_login_perfil, então o usuário novo precisa de um
-- perfil do modelo atual. "ACESSO NOVO" não tem nenhuma tela em tb_grupo_Permissao nem função:
-- se o acesso novo do usuário for desligado, ele fica SEM acesso (e não com acesso indevido).
-- Só db_manaus (dados de acesso centrais). Idempotente.
INSERT INTO db_manaus.tb_login_perfil (login_perfil_name)
VALUES ('ACESSO NOVO')
ON CONFLICT (login_perfil_name) DO NOTHING;
