# Plano: nova tela de Acessos (perfis, permissões e usuários)

Situação: plano para decisão, nada implementado. Base: [Permissoes_Acessos_Levantamento.xlsx](Permissoes_Acessos_Levantamento.xlsx), revisada em 28/11/2026.

## 1. Objetivo

Organizar o acesso de cada usuário com os perfis que vieram do Delphi, e permitir isso tela por tela e ação por ação. Criar usuário e perfil tem que ser simples. Até cada usuário ser ativado, o acesso dele continua exatamente como é hoje.

## 2. Princípio: separado e ativado por usuário

- O modelo novo fica em **tabelas novas**. As tabelas de hoje (`tb_user_perfil`, `tb_login_perfil`, `tb_grupo_Permissao`, `tb_login_access_*`) não são alteradas.
- Cada usuário tem a chave **"usar acesso novo"**.
  - Desligada (padrão): login, menu e permissões funcionam como hoje, inclusive o ADMINISTRAÇÃO de teste.
  - Ligada: o login lê o modelo novo.
- **O modelo novo entrega os dados no mesmo formato de hoje:**
  - `user.permissoes` continua com editar/cadastrar/remover/exportar por tela;
  - `user.funcoes` continua com as siglas DBV, EVF, MPV…
  - Assim, as telas que já conferem permissão continuam funcionando sem mudança.
- **Para voltar atrás, basta desligar a chave** do usuário.

## 3. Modelo de dados (schema db_manaus)

| Tabela | Conteúdo |
|---|---|
| `acs_acao` | Catálogo de ações: tela (CODIGO_TELA de `tb_telas`), chave (`ver`, `incluir`, `editar`, `excluir`, `exportar`, `imprimir` ou específica, ex. `venda.operacao.7`), nome, tipo (padrão/específica), módulo, ordem e **sigla legada** (DBV, EVF…), que liga a ação às funções de hoje |
| `acs_perfil` | Perfis: nome, setor, código do perfil no Delphi, ativo |
| `acs_perfil_acao` | Ações liberadas em cada perfil (a linha existir significa permitido) |
| `acs_usuario` | Usuário (login de `tb_login_user`): "usar acesso novo", código Delphi, bloqueado |
| `acs_usuario_perfil` | Perfil do usuário **por filial**, como no web hoje; a tela terá "aplicar a todas as filiais" |
| `acs_usuario_excecao` | Exceção por usuário: ação, filial (vazia = todas), efeito (**permitir** ou **negar**), motivo, validade opcional, quem criou |
| `acs_auditoria` | Quem mudou o quê e quando (perfil, ação, exceção, chave de ativação) |

`tb_telas` continua sendo o cadastro de telas, porque é só o catálogo do menu. Armazéns por usuário (`tb_login_armazem_user`) também continuam como estão.

**Regra do acesso efetivo:**

    ações dos perfis do usuário na filial
      + exceções "permitir"
      − exceções "negar"          (negar sempre vence)
      ignorando exceções vencidas

## 4. A tela (`Acessos › Perfis e Usuários`, nova, ao lado da atual)

### 4.1 Perfis
- Lista dos perfis, com setor e número de usuários. Comandos: novo, **duplicar perfil**, desativar.
- **Matriz do perfil:**
  - linhas = telas agrupadas por módulo (Compras, Vendas, Financeiro…);
  - colunas = Ver, Incluir, Editar, Excluir, Exportar, Imprimir;
  - cada tela abre as suas ações específicas (ex.: Central de Vendas → Liberar venda, Cancelar venda, Operação: Garantia…).
- **Comandos de marcação:** marcar o módulo inteiro, marcar só "Ver" do módulo, buscar uma tela ou ação.
- **Regras automáticas:** marcar qualquer ação marca o "Ver" da tela; desmarcar o "Ver" desmarca as outras.
- **Comparar dois perfis:** mostra só o que é diferente entre eles.

### 4.2 Usuários
- Lista com filtros: filial, perfil, setor, "no acesso novo / no antigo", bloqueado.
- **Ficha do usuário:**
  - filiais e o perfil em cada uma;
  - exceções, com motivo e validade;
  - código do Delphi;
  - a chave "usar acesso novo".
- **Acesso efetivo:** a matriz final do usuário, colorida assim:
  - verde: vem do perfil;
  - azul: liberada por exceção;
  - vermelha: negada por exceção.
- **Ver como o usuário:** mostra o menu que ele vai ver, antes de ligar a chave.
- **Novo usuário em um passo:** login, nome, código Delphi, filiais e perfil. A senha provisória fica a cargo da tela de usuários atual.

### 4.3 Catálogo de ações (só TI)
Cadastro das ações de cada tela. Ao criar uma tela nova, o sistema já gera as 6 ações padrão. As específicas são cadastradas aqui.

### 4.4 Auditoria
Histórico de alterações, filtrável por usuário, perfil e período.

**Quem administra:** a ação "Acessos: administrar" (equivalente ao ADM_PERF do Delphi). Ela só vai no GERENTE DE TI, no SUPORTE e na DIRETORIA.

## 5. Importação do Delphi

1. **Perfis:** os 37 marcados "Sim" na aba Perfis, com o nome do Delphi.
2. **Permissões:**
   - cada permissão S/N do perfil vira ações, conforme a aba "Delphi → Web";
   - só entram as linhas com Decisão "Aceitar" e tela no web;
   - as que ainda não existem no web (Documento Interno, Transferência de Referência, Uso e Consumo) entram no catálogo e passam a valer quando a tela existir.
3. **Ações que o Delphi não tinha:** são as ações específicas novas do web, por exemplo as fiscais de Consultar Faturas.
   - Entram por uma **regra por perfil, revisada por você antes de gravar**;
   - exemplo: SETOR FISCAL recebe as fiscais e FATURAR recebe emitir e reimprimir.
4. **Usuários:**
   - o vínculo com o perfil vem de `DBPERFIL_USUARIO`, pelo código Delphi;
   - 120 dos 154 vínculos do web já têm esse código; os 34 restantes aparecem numa lista para você completar;
   - DEMITIDO não é importado.
5. **Diferenças usuário × perfil:** no Delphi o usuário tem as próprias permissões S/N (DBUSUARIO), que podem diferir das do perfil. **As diferenças viram exceções** com motivo "importado do Delphi", para não liberar nem tirar nada sem querer. Antes de gravar, sai um relatório com quantas são.
6. **Relatórios gerenciais por perfil** (`DBRELATORIOUSUARIO_PERFIL`, 260 linhas): viram ações da tela de relatórios.
7. **Ensaio antes de gravar:** a importação roda primeiro sem gravar e gera um relatório por perfil e por usuário. Só depois de você conferir ela grava de verdade.

## 6. Checagem nas telas

- Um hook `usePode('tela.acao')` e um componente `<SePuder acao="...">` para esconder ou desabilitar botões.
- Para os usuários no acesso antigo, os dois respondem como hoje.
- Ordem de aplicação:
  1. **Críticas:**
     - ações fiscais de Consultar Faturas (emitir e cancelar NF, cancelar fatura, carta de correção, estorno, cobranças);
     - Contas a Pagar;
     - Cancelar venda;
     - desconto à vista;
     - ações de teste ("Resetar NFe (Teste)", "Excluir (somente teste)"), que ficam só para TI.
  2. Compras, Faturamento, Financeiro, Vendas, Cadastros, nessa ordem, conforme a coluna Decisão da planilha.
  3. As 6 ações padrão de todas as telas.

## 7. Segurança no servidor (necessária para valer de verdade)

Hoje a checagem é só na tela. Os problemas confirmados:
- o token é `usuario-cookiesmelo` e qualquer um consegue montar um;
- as APIs de acesso não conferem quem está chamando;
- o middleware não intercepta nenhuma rota.

Plano:
1. **Sessão assinada:** cookie httpOnly assinado pelo servidor, trocado no login. Todos os usuários terão de entrar de novo uma vez.
2. **APIs de acesso:** passam a exigir "Acessos: administrar". Essa é a primeira a proteger, porque hoje qualquer um pode se dar permissão.
3. **Ações críticas do item 6:** um `exigirAcao(req, 'chave')` nas APIs.
   - Vale para quem está no acesso novo.
   - Para quem está no antigo, deixa passar e registra em log. Isso não atrapalha o teste.

## 8. Dependências das decisões de 28/11

Essas funções precisam de uma correção na venda antes de virar permissão. Isso corre em paralelo e não segura a tela de Acessos.

1. **Corrigir a gravação da operação na venda.** Hoje a Nova Venda V2 tira o código da primeira letra do tipo (`novaVendaV2/index.tsx:277`) e grava sempre 1.
2. **Corrigir a venda com movimentação "Entrada"**, que hoje reserva estoque como se fosse saída.
3. **Operação 7, Uso e Consumo:** cliente fixo da Melo, só produtos MC, sem desconto à vista.
4. **Nota avulsa de entrada e de saída** no Novo Faturamento, no lugar do Documento Interno.
5. **Transferência de Referência em Estoque:** saída com a operação 5, nota avulsa de entrada 1949 e entrada, numa só transação.

## 9. Etapas

| # | Etapa | Efeito para os usuários |
|---|---|---|
| 1 | Migration das tabelas `acs_*` e catálogo de ações gerado da planilha | nenhum |
| 2 | Importação do Delphi: ensaio, sua conferência, gravação | nenhum |
| 3 | Login lê o modelo novo quando a chave está ligada; teste com 1 ou 2 usuários | só para quem for ligado |
| 4 | Tela de Acessos (perfis, usuários, exceções, acesso efetivo, auditoria) | só para quem administra |
| 5 | `usePode` nas ações críticas e depois tela por tela | só para quem está no acesso novo |
| 6 | Sessão assinada e proteção das APIs | todos entram de novo uma vez |
| 7 | Ativação por setor (sugestão: Compras, Faturamento, Financeiro, Vendas, Logística) | por setor |
| 8 | Depois que todos estiverem no modelo novo: decidir quando aposentar o antigo | decisão futura |

O teste é sempre em homologação. As etapas 1 a 4 não mudam nada para quem continua no acesso antigo.

## 10. Decisões (28/11/2026)

1. **Perfil por filial:** sim, com o botão "aplicar a todas".
2. **Exceção com validade:** opcional.
3. **Dois perfis na mesma filial:** não é permitido. O banco garante isso (chave login + filial).
4. **Ações fiscais novas por perfil** (item 5.3): a proposta será apresentada no ensaio da importação.
5. **Troca do token** (item 7.1): o horário ainda será combinado.

## 11. Andamento

- **Etapa 1, feita em 28/11/2026:**
  - **`migrations/107_acessos_novo.sql`:** cria as tabelas `acs_*` e a função `acs_acesso_efetivo(login, filial)`.
  - **`migrations/108_acessos_catalogo.sql`:** grava 600 ações em 136 telas, das quais 11 planejadas. Também liga 19 siglas, de 18 funções de hoje, às ações que as substituem.
  - **Gerador:** a 108 é gerada da planilha por `scripts/acessos/gerar_catalogo_acoes.py`. Se a planilha mudar, gere a 108 de novo e reaplique; ela é idempotente.
  - **Teste:** rodei com dados de teste numa transação desfeita. Negar, exceção vencida, exceção por filial e a recusa de um segundo perfil na mesma filial funcionaram.
  - **Aplicação:** as duas migrations já estão no banco. Nada lê essas tabelas ainda.
- **Siglas sem ação no catálogo:** ADMIN_SISTEMA, APROVAR_REQUISICOES_COMPRA, CRIAR_REQUISICOES_COMPRA, CRIAR_VENDAS, ENF, GERENCIAR_FATURAMENTO, GERENCIAR_VENDAS e VISUALIZAR_RELATORIOS, além das de teste FT29122025 e TESTE0109. Nenhum código confere essas siglas hoje.
- **Etapa 2, ensaio feito em 28/11/2026 (nada gravado):**
  - **Scripts** em `scripts/acessos/`:
    - `extrair_delphi.cjs` e `extrair_web.cjs` (só leitura);
    - `mapa_delphi_acoes.py`, que traduz cada permissão e traz as regras propostas por perfil;
    - `ensaio_importacao.py`, que gera a planilha de revisão e o plano JSON.
  - **Revisão:** [Acessos_Ensaio_Importacao.xlsx](Acessos_Ensaio_Importacao.xlsx).
  - **Resultado:** 38 perfis; 119 usuários prontos; 31 sem código Delphi (18 com sugestão pelo nome); 1 DEMITIDO no Delphi; 223 exceções (193 permitir, 30 negar), em 11 usuários.
  - **Relatórios:** no Delphi, 17 relatórios são liberados por usuário (DBRELATORIOUSUARIO). Os outros saem só com REL.
  - **Código Delphi:** não usar `tb_login_user.codusr`. Os valores ali (1002 a 1017) são códigos do web, de usuários de teste.
- **Revisão do ensaio (28/11/2026):**
  - As regras propostas ficam como estão.
  - As sugestões de código pelo nome foram aprovadas e estão em `scripts/acessos/codigos_confirmados.json`. 4 delas apontam para DEMITIDO no Delphi e ficam fora. "compras" é usuário de teste e foi retirado.
  - Pontos herdados do Delphi que NÃO ficam (`REMOVER_PERFIL`), tirados do perfil e do usuário, sem virar exceção:
    - os perfis COMERCIAL e FERRAMENTAS só veem Locações do Produto;
    - ESTOQUE NIVEL 1, ESTOQUE NIVEL 2 e CONSULTA2 só veem, exportam e imprimem Produtos e Referência de Fábrica.
  - **Operações de venda:** quem vende recebe só a 1. As outras seguem o uso real de 2026 (`OPERACOES`):
    - 2/3 para VENDEDOR INTERNO, SUPERVISOR VENDAS e GERENTE COMERCIAL;
    - 4/5 para SUPERVISOR e GERENTE LOGISTICA;
    - 4 para GARANTIA;
    - 5/6/8 para compras;
    - todas para DIRETORIA e GERENTE;
    - a 7 vem de SAI_USC.
  - **Ensaio 2:** [Acessos_Ensaio_Importacao_v2.xlsx](Acessos_Ensaio_Importacao_v2.xlsx). 132 usuários prontos, 14 sem código Delphi (todos de teste ou genéricos), 5 DEMITIDO, 271 exceções em 12 usuários.
- **Etapa 2, gravada em 28/11/2026:** `scripts/acessos/gravar_importacao.cjs`, com o plano em `scripts/acessos/importacao/plano_2026-11-28.json`.
  - **Gravado:** 38 perfis (7.671 ações), 132 usuários, 132 vínculos usuário×filial, 271 exceções e 170 registros de auditoria.
  - **Ninguém está com "usar acesso novo" ligado.** O modelo atual não foi tocado: 470 permissões e 131 usuários em ADMINISTRAÇÃO.
  - **Reexecução:** rodar o script de novo não duplica nada. Mantém as exceções feitas à mão e não mexe na chave de ativação.
- **Etapa 3, código pronto em 28/11/2026 (sem commit):**
  - **`src/lib/acessos/acessoNovo.ts`:** calcula o acesso efetivo no formato atual (`permissoes`, `funcoes`) e acrescenta `acoes`.
  - **`/api/acessos/efetivo`:** responde `{ativo:false}` para quem está no modelo atual.
  - **`authContexts.tsx`:** os 4 pontos de carga (montagem, login, troca de filial, recarregar) usam `carregarAcesso`.
    - Para quem está no acesso novo, `user.perfil` passa a ser o nome do perfil novo. Assim os atalhos `perfil === 'ADMINISTRAÇÃO'` deixam de valer para essa pessoa.
    - `user.perfilLegado` guarda o perfil atual, para a chave poder ser desligada.
  - **`lib/permissoes.ts`:** as checagens do servidor (função e tela) também leem o modelo novo para esses usuários.
  - **`withAuth`:** no acesso novo, vale a tela liberada, não o nome do perfil.
  - **Teste:** rodei por jiti, com conexão em transação e foto do banco igual antes e depois. ANTONIO (VENDEDOR INTERNO) e BRENDA (CAIXA) deram o esperado; ADRIANE, no modelo atual, ficou igual.
  - **Ativação, até a tela existir:** `node scripts/acessos/ativar_usuario.cjs <login> on|off <quem>`; `--listar` mostra quem está ligado.
  - **Na homologação, só passa a valer depois do deploy.** Ligar a chave antes não muda nada.
  - **Teste local, 28/11:** ANTONIO e BRENDA foram ligados.
    - Correções feitas: Locações do Produto passou a conferir editar/incluir/excluir, e Clientes ganhou "Ver cadastro", só leitura.
    - Tudo entrou no commit d3a540d1.
- **Etapa 4, tela feita em 29/11/2026 (sem commit):** "Acessos › Perfis e Usuários (novo)", em `/admin/acessos`.
  - **Migration 109**, já aplicada:
    - cadastra a tela, visível no modelo atual para quem já vê "Perfis";
    - cria as ações ver, editar-perfis, editar-usuarios, ativar-acesso-novo e catalogo;
    - dá a tela a TI e DESENVOLVIMENTO (tudo), DIRETORIA (tudo menos o catálogo) e SUPORTE (ver, editar usuários, ligar/desligar).
  - **Servidor:** `src/lib/acessos/admin.ts`. Cada gravação roda numa transação e vai para a auditoria.
  - **APIs:** `/api/acessos/{catalogo,perfis,usuarios,auditoria}`. Todas conferem a permissão: no modelo novo, pela ação; no atual, pela tela.
  - **Interface:** `components/corpo/admin/acessosNovo`, com 4 abas.
    - **Usuários:** filtros; ficha com perfil por filial ("aplicar a todas"); exceções com motivo e validade; botão ligar/desligar (não vale para si mesmo); acesso efetivo colorido com o "ver como".
    - **Perfis:** criar, duplicar, desativar (bloqueado se houver usuário ligado), matriz editável e comparação com outro perfil.
    - **Auditoria.**
    - **Catálogo:** só TI.
  - **Teste dos fluxos:** feito por jiti, em transação desfeita; a foto do banco ficou igual.
  - **Commit:** 5b9483ec.
- **Etapa 5, primeira leva em 29/11/2026 (sem commit):** checagem das ações críticas. Só vale para quem está com o acesso novo ligado.
  - **Tela:** `usePode(tela)` em `src/hooks/usePode.ts`. A ação some ou fica bloqueada; o 2º argumento é a regra de hoje.
  - **Servidor:** `semAcao` e `semNenhumaAcao` em `src/lib/acessos/exigirAcao.ts`. Respondem 403 só para métodos diferentes de GET.
  - **Telas cobertas:**
    - **Consultar Faturas:** 11 ações do menu e 4 da barra GP. 10 APIs protegidas: cancelar-nfe, cancelar-fatura, carta-correcao, estornar-nfe, emitir-devolucao, cancelar-cobranca, fechar-fatura, alterar-prazo-gp, desagrupar-grupo e remover-fatura-grupo.
    - **Contas a Pagar:**
      - na tela: Pagar, Editar, Cancelar título, Exportar, Pagar em lote, Pedágio, Conciliação, Importar DDA, Novo, Ajustar parcelamento, Cancelar pagamento, Pagar esta parcela, e Lançar/Cadastrar fornecedor no DDA;
      - no servidor, 8 APIs: criar, cancelar-pagamento, conciliacao/importar, dda/importar, marcar-pago, cancelar, editar e ajustar-parcelamento.
    - **Central de Vendas:** Cancelar venda (menu e API) e o desconto à vista (botão, coluna e Ctrl+D).
    - **Ações de teste:** Resetar NFe (Teste) e Excluir da Importação (tela e API).
  - **Ainda sem conferência no servidor**, porque a mesma API serve mais de uma tela: emitir-faturado, salvar-cobranca, [codfat] e grupo-pagamento.
- **Etapa 5, segunda leva em 29/11/2026 (sem commit):** Compras, Faturamento e Financeiro.
  - **Telas cobertas:** Requisições (Nova, Duplicar, Budget), Ordem de Compra, Entradas, Entrada por XML de NFe e de Embarque, Embarque, Importação, Gerar Entrada (Importação), Devolução, Novo Faturamento (V2), Contas a Receber, Caixa, Crédito de Fornecedor, Notas de Serviço (Prestadas e Tomadas), Comissão, Nota de Conhecimento, Transferência, Remessa e Operador de Caixa.
  - **Conferências:**
    - As 232 combinações de tela e ação usadas no código existem no catálogo.
    - Os erros de tipo são os mesmos 290 antes e depois, e o lint não tem erros novos.
    - Uma amostra de 13 rotas respondeu 403 para usuários do acesso novo sem a ação.
  - **Rotas sem conferência no servidor**, por serem usadas por mais de uma tela:
    - `caixa/receber`;
    - `contas-receber/liberar-juros`, já protegida pela sigla LIBERAR_JUROS;
    - `entradas/[id]/confirmar-preco`, `entradas/gerar-por-chave`, `entrada-xml/configurar-pagamento-nfe` e `entrada-xml/salvar-conhecimento-selo`;
    - `importacao/[id]/calcular-custos`, `nfse/adn/sincronizar` e as rotas de Crédito Temporário.
  - **Pendências conhecidas:**
    - "Ignorar" no portal da NFS-e não tem ação no catálogo.
    - Em Operador de Caixa, a edição (PUT) ainda pode mudar o bloqueio no servidor.
- **Novo usuário na tela nova, feito em 29/11/2026 (sem commit):**
  - **Formulário:** login, nome, perfil, filiais, código Delphi, código de vendedor e "já ligar o acesso novo".
  - **Senha inicial:** o próprio login, em maiúsculas.
  - **Migration 110**, já aplicada: cria o perfil de reserva "ACESSO NOVO" no modelo atual, sem nenhuma tela. É o perfil gravado em `tb_user_perfil` para quem é criado pela tela nova; se o acesso novo for desligado, a pessoa fica sem acesso.
  - **Fica na tela de hoje:** armazéns e vínculos de comprador e operador de caixa.
