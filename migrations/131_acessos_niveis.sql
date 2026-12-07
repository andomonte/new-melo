-- 131: Acessos — nível de cada ação na tela (Consulta / Uso / Completo) e marca de ação sensível.
--
-- Decisão de 07/12/2026 (protótipo v3 aprovado): no editor de perfis e usuários cada tela recebe um
-- nível — Sem acesso, Consulta, Uso, Completo ou Personalizado. O nível é calculado na tela a partir
-- destas colunas:
--   nivel 1 = Consulta  (ver, exportar, imprimir)
--   nivel 2 = Uso       (incluir, editar e as ações do dia a dia)
--   nivel 3 = Completo  (excluir e as ações sensíveis)
-- Ação planejada (existe_na_tela = false) não entra em nível nenhum: só no Personalizado.
-- A classificação abaixo é o ponto de partida; ajustes futuros entram por migration (no código).
-- Volta: ALTER TABLE db_manaus.acs_acao DROP COLUMN nivel, DROP COLUMN sensivel.

ALTER TABLE db_manaus.acs_acao
  ADD COLUMN IF NOT EXISTS nivel smallint NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS sensivel boolean NOT NULL DEFAULT false;

ALTER TABLE db_manaus.acs_acao DROP CONSTRAINT IF EXISTS ck_acs_acao_nivel;
ALTER TABLE db_manaus.acs_acao ADD CONSTRAINT ck_acs_acao_nivel CHECK (nivel IN (1, 2, 3));

-- Sensível: mexe em dinheiro, preço, margem, estoque já fechado, nota emitida ou acesso de outros.
UPDATE db_manaus.acs_acao a
   SET sensivel = true
 WHERE a.tipo = 'ESPECIFICA'
   AND (
        a.chave ~ '(cancel|estorn|pagar|pagamento|liberar|desbloque|bloquear|aprovar|reprovar|zerar|preco|margem|sangria|transfer|excluir|remover|retirar|reabrir|abrir-mes|desconto|desc-a-vista|abaixo|trocar-vendedor|nao-autorizado|comissao|resetar|funcoes|escolher|ativar|editar-perfis|editar-usuarios|catalogo|substituir|alteracao-em-massa|atualizar-custo|desativar|ver-tudo|ver-custo|ver-todos|baixar-juros|sem-custo|voltar-vendas|alterar-cobranca|alterar-fatura|alterar-prazo|desagrupar|credito-temporario|certificado|mudar-classe|alterar-banco|vincular|armazens|alterar-parametros|editar-venda-finalizada|fechar-mes)'
        OR EXISTS (SELECT 1 FROM db_manaus.acs_sigla_legada s
                    WHERE s.acao_id = a.id AND s.sigla IN ('MPV', 'BPV', 'DBV', 'EV', 'EVF'))
   )
   -- pegas pela palavra, mas são do dia a dia
   AND (a.tela_path, a.chave) NOT IN (
        ('/admin/financeiro/dashboard', 'contas-pagar'),
        ('/admin/financeiro/notasServicoTomadas', 'gerar-titulo-a-pagar'),
        ('/admin/cadastros/produtos', 'exportar-tabela-de-preco'),
        ('/admin/cadastros/vendedores', 'reativar'));

UPDATE db_manaus.acs_acao SET nivel = CASE
    WHEN tipo = 'PADRAO' AND chave IN ('ver', 'exportar', 'imprimir') THEN 1
    WHEN tipo = 'PADRAO' AND chave IN ('incluir', 'editar') THEN 2
    WHEN tipo = 'PADRAO' AND chave = 'excluir' THEN 3
    -- Central de Vendas: o Uso dá só a operação 1 (venda normal); as outras são do Completo.
    WHEN tela_path = '/vendas/centralVendasV2' AND chave = 'operacao-1' THEN 2
    WHEN tela_path = '/vendas/centralVendasV2' AND chave LIKE 'operacao-%' THEN 3
    WHEN sensivel THEN 3
    ELSE 2 END;

COMMENT ON COLUMN db_manaus.acs_acao.nivel IS
  '1 Consulta, 2 Uso, 3 Completo: o nível da tela dá as ações com nivel <= ele (planejadas ficam fora)';
COMMENT ON COLUMN db_manaus.acs_acao.sensivel IS
  'Ação sensível: só no nível Completo; liberar por exceção pede confirmação';

-- Um perfil por usuário e exceções valendo em todas as filiais (decisão de 07/12/2026).
-- Exceção gravada para uma filial passa a valer em todas, se o usuário ainda não tiver a mesma sem filial.
UPDATE db_manaus.acs_usuario_excecao e
   SET codigo_filial = NULL
 WHERE e.codigo_filial IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM db_manaus.acs_usuario_excecao x
                    WHERE x.login = e.login AND x.acao_id = e.acao_id AND x.codigo_filial IS NULL);
