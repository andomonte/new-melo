// Manual de Vendas: texto ÚNICO da página de Ajuda (/ajuda/vendas), do Word e do PDF.
// **negrito**; img(arquivo em ./img, legenda, largura no Word). Depois de mudar, gere o Word e o
// PDF de novo: ver scripts/manuais/gerar.cjs.
export default {
titulo: 'Manual de Vendas',
resumo: 'Como usar o módulo e quais regras o sistema aplica',
versao: 'Versão 1.1 · Dezembro de 2026',
arquivo: 'Manual-Vendas',
conteudo({p,h1,h2,ul,ol,img,tab,dica,aten}) {

h1('1. Visão geral');
p('Este manual mostra como usar o módulo **Vendas** do SysMelo, da montagem da venda até ela seguir para a separação. Cada capítulo traz o passo a passo e as regras que o sistema aplica.');
p('Os clientes, vendedores e valores das imagens são exemplos.');
h2('Onde fica cada coisa');
p('Abra o menu lateral e clique em **Vendas**. Cada pessoa vê somente as telas do seu perfil de acesso.');
tab(['Tela','Para que serve','Capítulo'],[
['Central de Vendas','Consultar, criar, editar, copiar, cancelar e desbloquear vendas e orçamentos','2 a 7'],
['Promoções','Cadastrar e acompanhar promoções','9'],
['Garantias de Produtos','Registrar peças enviadas em garantia','10'],
['Dashboard','Acompanhar resultados, metas e comissão','11']],[25,60,15]);
p('O crédito temporário do cliente fica em **Financeiro › Contas a Receber › Crédito Temporário** (capítulo 8).');
h2('O caminho de uma venda');
ol('O vendedor monta a venda na **Nova Venda** e escolhe salvar como orçamento ou finalizar.',
'Ao **finalizar**, o sistema reserva as peças no estoque e gera o número da venda.',
'Se algum preço ficou abaixo da tabela sem permissão para isso, a venda fica **Bloqueada** até ser analisada.',
'A venda sem bloqueio, ou já liberada, entra na **fila de impressão** do pré-pedido e pode ser separada.',
'Depois da conferência, o Faturamento emite a nota e a venda passa a **Faturada**.');
h2('Situações da venda');
tab(['Situação','O que significa','Próximo passo'],[
['Orçada','Orçamento salvo. Não reserva estoque','Editar e finalizar, ou excluir'],
['Aguardando crédito','Orçamento com pedido de crédito no Financeiro','Aguardar a resposta'],
['Crédito aprovado','O Financeiro liberou','Abrir o orçamento e finalizar'],
['Crédito recusado','O Financeiro não liberou','Ver a resposta e combinar outra forma com o cliente'],
['Orçada Vencida','Orçamento retirado dos ativos pela opção Excluir','Se precisar, usar Copiar para refazer'],
['Bloqueada','Preço abaixo da tabela, aguardando análise. O estoque já está reservado','Liberar ou não autorizar'],
['Não Faturada','Venda confirmada, com estoque reservado','Separar, conferir e faturar'],
['Faturada','Nota emitida','Não pode mais ser editada nem cancelada por esta tela'],
['Cancelada','Venda cancelada ou não autorizada','Encerrada']],[20,46,34]);

h1('2. Central de Vendas');
p('É a tela principal do módulo. Reúne orçamentos e vendas em uma única lista.');
img('central','Central de Vendas, com vendas em várias situações');
h2('Encontrar uma venda');
ol('Escolha o **Status**. Ao abrir, a tela mostra "Não Faturadas + Orçadas".','No campo de pesquisa, digite ao menos 3 letras ou números e tecle **Enter**.','Para ordenar, clique no título da coluna.');
aten('A opção "Todas" não mostra as canceladas. Para vê-las, escolha o status "Canceladas".');
p('O vendedor vê as próprias vendas. Quem tem permissão para ver todas tem também o filtro **Vendedor**.');
h2('Ações de cada venda');
p('Clique na seta da coluna **Ações**. As opções mudam conforme a situação da venda e a sua permissão.');
img('menu-n','Ações de uma venda não faturada');
tab(['Ação','Disponível para','O que faz'],[
['Detalhes da Venda','Todas','Mostra cliente, pagamento, transporte e itens'],
['Gerar PDF / Gerar Excel','Orçada','Cria o arquivo do orçamento para enviar ao cliente'],
['Editar','Orçada','Reabre o orçamento para alterar ou finalizar'],
['Excluir','Orçada','Retira o orçamento dos ativos'],
['Copiar','Todas, menos Orçada','Abre uma venda nova com os mesmos itens e os preços de hoje'],
['Analisar e Desbloquear Venda','Bloqueada','Abre a análise para liberação (capítulo 6)'],
['Editar Venda','Não Faturada','Reduz quantidades ou retira itens (capítulo 7)'],
['Cancelar Venda','Não Faturada','Cancela e devolve o estoque (capítulo 7)']],[28,24,48]);
dica('Pelo teclado, use as setas para andar na lista, **Enter** para abrir as ações e **Esc** para fechar.');

h1('3. Nova Venda');
p('Na Central de Vendas, clique em **Nova Venda**. A venda inteira é feita em uma tela: cliente no alto, itens no meio, pagamento e entrega embaixo.');
img('pronta','Nova Venda preenchida e pronta para finalizar');
h2('Passo 1. Escolher o cliente');
ol('No campo **Cliente**, digite o código, o nome, o nome fantasia ou o CNPJ/CPF e tecle **Enter**.','Com o código, o cliente é selecionado direto. Com o nome, escolha na lista.','Confira a linha logo abaixo: **Saldo**, **Limite** e o aviso de crédito.');
img('cli-busca','Busca de cliente pelo começo do nome');
ul('A busca usa o **começo** do nome, com pelo menos 3 letras.','O **Vendedor** vem do cadastro do cliente. Só troca quem tem permissão.','O **Armazém** já vem preenchido com o seu. É dele que sai o estoque.');
h2('Passo 2. Adicionar os produtos');
ol('Clique em **Adicionar Item**.','Digite a referência ou palavras da aplicação e tecle **Enter**.','Ande com as setas até o produto e tecle **Enter**.','Informe a quantidade e confirme em **OK**. Repita para os outros itens.','Tecle **Esc** para voltar à venda.');
img('add2','Busca de produto, com os equivalentes na parte de baixo');
tab(['Na tela','Significado'],[
['Equivalentes','Produtos que substituem o item marcado. Um clique já coloca 1 unidade na venda'],
['P verde','O produto tem promoção para este cliente'],
['S/ EST.','Sem saldo para vender'],
['EM INVENTÁRIO','Produto em contagem. Não pode ser vendido até a contagem terminar'],
['Na venda','O produto já está nesta venda']],[25,75]);
dica('Para limitar a marca, use a barra: "retentor | sabo". O botão **Filtros** (Ctrl+F) combina outros campos.');
p('**Quando falta estoque:** se a quantidade pedida for maior que o saldo, o sistema vende o que existe e registra o restante como **pendência** do produto.');
h2('Passo 3. Conferir os itens');
img('promo-on','Itens da venda, com a promoção ativa no segundo produto');
ul('Clique uma vez na **Qtd** ou no **Preço** para alterar e confirme com **Enter**.','Passe o mouse em **Total c/ Imp.** para ver os impostos do item.','A lixeira da linha retira o item.');
dica('O preço é digitado em centavos, sem vírgula: para R$ 22,90, digite 2290.');
h2('Passo 4. Informar o pagamento');
ol('Escolha a **Forma Pagamento**.','No boleto, escolha o **Prazo**. A lista mostra as opções permitidas para o valor da venda.','No cartão de crédito, escolha o número de **Parcelas**.');
img('prazo','Opções de prazo do boleto');
p('Em **Personalizar...** você informa o intervalo de dias e a quantidade de parcelas.');
h2('Passo 5. Entrega e observações');
tab(['Campo','Como usar'],[
['Transportadora','Vem com "CARRO (MELO)". Troque quando a entrega for por outra'],
['Valor Transporte','Valor do frete. Fica registrado na venda, mas não entra no total da tela'],
['Pedido','Número do pedido de compra do cliente, quando houver'],
['Local de Entrega','Outro cliente cadastrado que receberá a mercadoria. Só para clientes habilitados no cadastro, na aba Comercial'],
['Observação','Texto livre'],
['Obs. Faturamento','Preenchido pelo sistema']],[25,75]);
aten('Com Local de Entrega informado, os impostos são calculados para o endereço de entrega.');
h2('Passo 6. Finalizar');
p('Enquanto faltar algo, um aviso acima dos botões diz o que é. Quando ele some, a venda pode ser finalizada.');
ol('Clique em **Finalizar Venda**.','Confira o número que aparece e clique em **OK**.');
img('final','Confirmação com o número da venda',330);
p('Ao finalizar, o sistema reserva as peças e coloca o pré-pedido na fila de impressão. Não é preciso mandar imprimir. Para começar outra venda do zero, use **Limpar Venda**.');

h1('4. Regras de preço, desconto e pagamento');
h2('Preço');
p('O sistema usa a **tabela de preço do cliente**. Aumentar o preço é sempre permitido. Reduzir depende da sua permissão e da tabela:');
tab(['Situação','Até onde pode reduzir','A venda fica bloqueada?'],[
['Permissão de preço livre (MPV)','Sem limite','Não'],
['Permissão até a margem (BPV)','Até a margem mínima','Não'],
['Sem permissão, em tabela que permite editar','Até a margem mínima','Sim, vai para análise'],
['Sem permissão, em tabela que não permite editar','Não reduz','Não se aplica'],
['Produto sem custo cadastrado','Não reduz, exceto com preço livre','Não se aplica']],[42,33,25]);
p('O preço na **margem mínima** é o custo do produto mais o percentual definido na tabela, que pode ser diferente para nacional e importado. Se você digitar menos que isso, o sistema volta para o mínimo e avisa.');
img('b-aviso','Preço abaixo da tabela: o botão muda para Solicitar Desbloqueio');
h2('Desconto à vista');
p('Só aplica quem tem a permissão **% Desc. à Vista**. Sem ela, o botão não aparece e o sistema recusa o desconto.');
ul('Vai de 0% a 2%, por item. Clique na coluna **Desc. à Vista** para ligar ou desligar em um item, ou no botão **% Desc. à Vista** para a venda inteira.','O desconto para na margem mínima do produto, exceto para quem tem preço livre.','Com desconto em algum item, a venda não pode ser no boleto.','Não vale junto com promoção no mesmo item. Ao aplicar o desconto, a promoção é desligada.');
h2('Promoção');
ul('O item entra com a promoção desligada. Clique no **P** para aplicar: verde está valendo, cinza está desligada.','Existe quantidade mínima e máxima. O sistema avisa quando a quantidade sai desses limites.','Digitar o preço manualmente desliga a promoção.');
h2('Limites da venda');
tab(['Regra','Valor'],[
['Venda mínima','R$ 30,00'],['Cliente balcão','Até R$ 10.000,00, somente à vista ou cartão'],
['Cartão de crédito','Até 10 parcelas, com mínimo de R$ 100,00 por parcela']],[35,65]);
p('A venda no cartão de crédito não tem acréscimo: o total é a soma dos itens.');
h2('Estoque');
ul('O saldo mostrado já desconta o que está reservado para outras vendas.','**Orçamento não reserva** estoque. A reserva acontece ao finalizar, inclusive na venda que fica bloqueada.','Se o saldo acabar antes de você finalizar, o sistema recusa a venda e informa a referência.');

h1('5. Orçamento');
h2('Salvar');
ol('Monte a venda normalmente.','Clique em **Salvar Orçamento**.','Informe a validade em dias e clique em **Salvar**.');
img('orc','Validade do orçamento',330);
p('O prazo máximo é definido nas configurações do sistema. O padrão é 7 dias. Só escolhe a validade quem tem permissão para isso.');
h2('Enviar ao cliente');
ol('Na Central, abra as **Ações** do orçamento e clique em **Gerar PDF**.','Escolha **Copiar Link**, **WhatsApp**, **Email**, **Download** ou **Nova Aba**.');
dica('O link é temporário. Se o cliente for consultar depois, envie o arquivo PDF.');
h2('Transformar em venda');
ol('Na Central, abra as **Ações** do orçamento e clique em **Editar**.','Confira a validade, os preços, as promoções, o saldo e o pagamento.','Clique em **Finalizar Venda**. O orçamento sai da lista e a venda aparece no lugar dele.');

h1('6. Venda bloqueada por preço');
p('A venda fica **Bloqueada** quando tem preço abaixo da tabela e o vendedor não tem permissão para reduzir. O estoque já fica reservado, mas o pré-pedido **não é impresso nem separado** antes da liberação.');
h2('Para o vendedor');
ol('Ao reduzir o preço, aparece o aviso "PREÇO ABAIXO DA TABELA — SERÁ ENVIADA PARA ANÁLISE".','Clique em **Solicitar Desbloqueio**.','Acompanhe na Central. Quando a situação mudar para **Não Faturada**, a venda foi liberada.');
h2('Para quem libera');
p('Quem pode desbloquear vê um **cadeado** no alto da tela, com o número de vendas bloqueadas. Ao clicar, a Central mostra só elas.');
ol('Abra as **Ações** da venda e clique em **Analisar e Desbloquear Venda**.','Confira os cartões do alto: total do desconto, valor da venda e margem obtida.','Confira cada item: preço vendido, desconto e margem.','Clique em **Liberar Venda** ou em **Não Autorizado**.');
img('analise','Análise para liberação, com valores de exemplo',540);
tab(['Tecla','Mostra','Tecla','Mostra'],[['F2','Dados do cliente','F5','Alertas'],['F3','Situação financeira','F6','Histórico de descontos'],['F4','Histórico de compras','F9 / F10','Equivalentes / histórico do produto']],[12,36,14,38]);
aten('**Liberar Venda** vale na hora, sem pedir confirmação. **Não Autorizado** pede confirmação, cancela a venda e devolve o estoque, sem como desfazer.');

h1('7. Editar ou cancelar uma venda finalizada');
h2('Editar');
p('Vale para venda **Não Faturada**. Só é possível **reduzir a quantidade** ou **retirar itens**. Preço, cliente e pagamento não mudam.');
ol('Nas **Ações** da venda, clique em **Editar Venda**.','Altere a coluna **Qtd** ou use a lixeira para retirar um item.','Clique em **Salvar Alterações** (Ctrl+S) e depois em **Confirmar e Salvar**.');
img('editar','Edição de venda finalizada',560);
p('A quantidade mínima é 1. Para retirar tudo, cancele a venda.');
h2('Cancelar');
ol('Nas **Ações** da venda, clique em **Cancelar Venda**.','Leia o aviso e confirme.');
img('cancelar','Confirmação do cancelamento',360);
tab(['Quando foi cancelada','O que acontece com as peças'],[
['Antes da separação','A reserva é liberada e o saldo volta a ficar disponível'],
['Depois de separada ou conferida','As peças ficam na expedição e voltam à prateleira pela Estação de Devolução'],
['Depois de faturada','Não é possível cancelar por esta tela']],[35,65]);
aten('O cancelamento não pode ser desfeito. Para refazer, use **Copiar** na venda cancelada.');

h1('8. Crédito do cliente');
p('Ao escolher o cliente, o sistema confere a situação financeira dele:');
tab(['Situação do cliente','O que pode fazer'],[
['Sem atraso e com saldo','Vender em qualquer forma'],
['Com título em atraso','Vender à vista ou no cartão, ou pedir crédito ao Financeiro'],
['Sem saldo para a venda','Vender à vista ou no cartão, ou pedir crédito ao Financeiro'],
['Inativo, bloqueado ou em cobrança judicial','Não vende. Procure o setor de Cobrança'],
['Pessoa física de outro estado','Não vende']],[35,65]);
h2('Pedir crédito (vendedor)');
ol('Monte a venda. Com o bloqueio, aparece o botão **Solicitar Crédito**.','Confira o valor e escreva uma observação que ajude na análise.','Clique em **Salvar orçamento e solicitar**. A venda fica salva como orçamento.','Acompanhe na Central: "Aguardando crédito", "Crédito aprovado" ou "Crédito recusado".','Aprovado, abra o orçamento em **Editar** e clique em **Finalizar Venda**.');
img('a-credito','Pedido de crédito ao Financeiro',360);
h2('Analisar o pedido (Financeiro)');
p('Os pedidos aparecem no ícone de **carteira**, no alto da tela, e em **Crédito Temporário**, aba **Solicitações da venda**.');
ol('Clique em **Analisar** e confira a situação do cliente.','Escolha o tipo de liberação, o valor e até que dia vale.','Clique em **Aprovar**. Para negar, escreva o motivo e clique em **Recusar**.');
img('cred-an','Análise do pedido de crédito',560);
tab(['Tipo de liberação','Quando usar'],[
['Valor total da venda','O crédito aprovado cobre a venda inteira'],
['Só o que falta','O crédito aprovado completa o saldo que o cliente já tem']],[30,70]);
ul('O crédito vale até o **fim do dia** escolhido, por no máximo 90 dias.','Cada cliente tem um crédito temporário válido por vez.');

h1('9. Promoções');
p('Em **Vendas › Promoções** ficam as promoções **Agendadas**, **Ativas**, **Expiradas** e **Esgotadas**.');
img('promo','Lista de promoções');
h2('Cadastrar');
ol('Clique em **Nova** (Ctrl+N).','Preencha o nome, o desconto, o início e o fim.','Se quiser, informe os limites de quantidade e os clientes.','Clique em **Adicionar Item** e escolha os produtos.','Ajuste o desconto por item, se necessário, e salve (Ctrl+S).');
img('promo-edit','Promoção com produtos e descontos por item');
tab(['Campo','O que controla'],[
['% Desc','Desconto da promoção. No alto da tela, use número inteiro'],
['Mín Ativ / Qtd Mín','Quantidade mínima para a promoção valer'],
['Qtd','Máximo do item na promoção'],
['Qtd Tot','Máximo da promoção, somando todos os itens e clientes'],
['Qtd/Cli','Máximo por cliente'],
['Início / Fim','Quando começa e quando termina'],
['Clientes','Vazio vale para todos. Preenchido, só para os escolhidos']],[25,75]);
dica('Para um desconto com vírgula, como 7,5%, altere a coluna % Desc de cada item.');
h2('Regras');
ul('A promoção é sempre um **percentual** sobre a tabela de preço do cliente. Se você digitar o valor, o sistema converte em percentual.','Se o produto estiver em mais de uma promoção, vale a mais recente.','Cancelar a venda devolve a quantidade para a promoção.');

h1('10. Garantias de Produtos');
p('Registra a peça que sai do estoque por garantia. Fica em **Vendas › Garantias de Produtos**.');
img('gar','Lista de garantias');
h2('Registrar');
ol('Clique em **Nova Garantia**.','Informe o cliente, o número do documento e a situação: **Provisório** ou **Melo**.','Informe a referência, o armazém, a quantidade e o preço e clique em **Incluir item**.','Clique em **Confirmar** e anote o número da garantia.');
img('gar-nova','Cadastro de garantia',540);
aten('Ao confirmar, as peças **saem do estoque**. Ao cancelar a garantia, elas voltam.');
h2('Acompanhar');
p('As situações são Provisório, Atendido, Não Atendido, Melo e Cobrado do Cliente. Garantias canceladas deixam de aparecer na lista.');
p('O sistema não controla o prazo da garantia nem liga o registro à venda original. Anote essa informação na observação.');

h1('11. Dashboard de vendas');
p('Mostra os resultados do período. O vendedor vê os próprios números. Quem tem permissão vê todos os vendedores.');
img('dash','Dashboard de vendas, com números de exemplo');
tab(['Indicador','O que mostra'],[
['Vendas','Valor vendido no período'],
['Ticket médio','Valor vendido dividido pelo número de vendas'],
['Margem bruta','Quanto sobra da venda depois do custo, em percentual'],
['Meta','Quanto já foi vendido em relação à meta do mês'],
['Positivação','Clientes que compraram no mês'],
['Comissão','Comissão do vendedor. Disponível para a filial Manaus']],[25,75]);
p('A tela mostra também os principais clientes e produtos, clientes sem comprar há mais de 60 dias e vendas ainda não faturadas. Margem e comissão aparecem só para quem tem permissão. As metas são cadastradas no botão **Metas**.');

h1('12. Avisos, atalhos e permissões');
h2('Avisos e o que fazer');
tab(['Mensagem','O que fazer'],[
['INFORME O CLIENTE / ESCOLHA PRODUTOS!','Complete a venda'],
['VENDA MÍNIMA DE R$ 30,00','Aumente a quantidade ou inclua outro item'],
['INFORME A FORMA DE PAGAMENTO / INFORME O PRAZO DO BOLETO','Preencha o campo indicado'],
['CLIENTE COM TÍTULO EM ATRASO — SOLICITE CRÉDITO...','Peça crédito ou venda à vista ou no cartão'],
['CRÉDITO INSUFICIENTE PARA PRAZO','Peça crédito ou venda à vista ou no cartão'],
['CLIENTE BLOQUEADO — CONSULTE O SETOR DE COBRANÇA','Procure a Cobrança'],
['PREÇO ABAIXO DA TABELA — SERÁ ENVIADA PARA ANÁLISE','Clique em Solicitar Desbloqueio ou volte ao preço de tabela'],
['Preço ajustado para R$ ...','O preço digitado passou do limite. O sistema usou o mínimo'],
['A tabela ... não permite reduzir o preço','Mantenha o preço de tabela ou fale com quem tem permissão'],
['ESTOQUE INSUFICIENTE - REF: ...','O saldo acabou antes de finalizar. Ajuste ou retire o item'],
['PRODUTO EM INVENTÁRIO: VENDA BLOQUEADA...','Aguarde o fim da contagem ou ofereça um equivalente'],
['A promoção vale a partir de ... un.','Aumente a quantidade ou siga com o preço de tabela'],
['O limite de quantidade da promoção já foi usado','Siga com o preço de tabela'],
['O PDF do orçamento expirou','Gere o PDF novamente'],
['Venda já faturada — não pode ser cancelada','Trate com o Faturamento'],
['Sem permissão para ...','Fale com o responsável pelos acessos']],[52,48]);
h2('Atalhos da Nova Venda');
tab(['Tecla','Ação','Tecla','Ação'],[
['Ctrl + +','Adicionar item','F9','Equivalentes'],['Ctrl + D','Desconto à vista em todos','F10','Histórico do produto'],
['Ctrl + Z','Detalhes do produto','F3 / F4','Vendedor / Operador'],['Ctrl + F','Filtros, na busca de produto','Esc','Voltar ou fechar']],[16,34,16,34]);
h2('Permissões do módulo, para quem cuida dos acessos',{so:'acessos'});
tab(['Código','Permite'],[
['DBV','Ver vendas de todos e desbloquear vendas'],['BPV','Reduzir o preço até a margem mínima, sem bloquear'],['MPV','Reduzir o preço sem limite'],
['EV','Trocar o vendedor da venda'],['EVF','Editar venda finalizada'],['PVO','Escolher a validade do orçamento'],
['CLI_FIN e CLI_FIN_RES','Analisar pedidos e liberar crédito temporário'],
['VTDV','Ver todos os vendedores no dashboard'],['VCOM / VMRG','Ver comissão / ver margem no dashboard'],['VMET','Cadastrar metas'],
['% Desc. à Vista','Aplicar o desconto à vista (ação da Central de Vendas, em Perfis e Usuários)']],[30,70],{so:'acessos'});

},
};
