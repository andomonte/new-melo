// Manual de Compras: texto ÚNICO da página de Ajuda (/ajuda/compras), do Word e do PDF.
// **negrito**; img(arquivo em ./img, legenda, largura no Word). Depois de mudar, gere o Word e o
// PDF de novo: ver scripts/manuais/gerar.cjs.
export default {
titulo: 'Manual de Compras',
resumo: 'Como usar o módulo e quais regras o sistema aplica',
versao: 'Versão 1.0 · Dezembro de 2026',
arquivo: 'Manual-Compras',
conteudo({p,h1,h2,ul,ol,img,tab,dica,aten}) {

h1('1. Visão geral');
p('Este manual mostra como usar o módulo **Compras** do SysMelo, da decisão de comprar até a entrada da mercadoria com o preço confirmado. Cada capítulo traz o passo a passo e as regras que o sistema aplica.');
p('Os fornecedores, produtos, compradores e valores das imagens são exemplos.');
h2('Onde fica cada coisa');
p('Abra o menu lateral e clique em **Compras**. Cada pessoa vê somente as telas do seu perfil de acesso.');
tab(['Tela','Para que serve','Capítulo'],[
['Dashboard','Acompanhar compras, estoque, fornecedores e falta de produto','2'],
['Reposição de Estoque','Ver o que falta, o que sobra e gerar requisições','3'],
['Requisições de Compra','Montar o pedido de compra e pedir a aprovação','4'],
['Ordem de Compra','Acompanhar o que foi aprovado e ainda vai chegar','5'],
['Entrada por XML de NFe','Receber a nota do fornecedor e ligar os itens às ordens','6'],
['Entradas','Consultar as entradas, fazer o romaneio e confirmar o preço','7'],
['Transferência','Enviar produtos de uma entrada para outra filial','8'],
['Importação e Gerar Entrada','Tratar a Declaração de Importação (DI)','9'],
['Embarque','Enviar mercadoria a outra unidade Melo','10'],
['Entrada por XML de Embarque','Receber a mercadoria enviada por outra unidade Melo','11']],[28,57,15]);
p('O **recebimento** e a **alocação** da mercadoria estão no manual de Estoque. A **devolução de compra** e o **Contas a Pagar** estão no manual do Financeiro.');
h2('O caminho de uma compra');
ol('A pessoa compradora monta a **requisição**, à mão ou pela Reposição de Estoque.',
'A requisição é **submetida** e alguém com permissão **aprova**. A aprovação cria a **ordem de compra**.',
'O fornecedor envia a mercadoria. O XML da nota é carregado e cada item é **associado** a uma ordem de compra.',
'A **cobrança** da nota é configurada e os títulos seguem para o Contas a Pagar.',
'A **entrada** é gerada. As peças entram no estoque reservadas, até o Estoque receber e alocar.',
'O **preço é confirmado**. O custo médio é atualizado e, se você quiser, o preço de venda também.');
h2('Situações da requisição');
tab(['Situação','O que significa','Próximo passo'],[
['Pendente','Em montagem. Pode ser alterada','Submeter, ou cancelar'],
['Submetida','Aguardando aprovação','Aprovar ou reprovar'],
['Aprovada','A ordem de compra já foi criada','Acompanhar em Ordem de Compra'],
['Reprovada','Não foi aprovada','Corrigir e submeter de novo'],
['Cancelada','Compra desistida','Encerrada']],[20,46,34]);
h2('Situações da ordem de compra');
tab(['Situação','O que significa','Próximo passo'],[
['Aberta','Ainda há produto para chegar','Associar a nota quando ela chegar'],
['Bloqueada','Ordem parada','Consultar o histórico da ordem'],
['Fechada','Tudo chegou, ou os itens foram fechados','Encerrada'],
['Cancelada','A compra não será entregue','Encerrada']],[20,46,34]);

h1('2. Dashboard de compras');
p('Mostra os resultados do período. Escolha o período e o comprador no alto da tela. **Atualizar** busca os dados de novo e **PDF** gera o arquivo.');
img('dash','Dashboard de compras, com números de exemplo');
tab(['Indicador','O que mostra'],[
['Compras','Valor comprado no período'],
['Pedidos em aberto','Valor das ordens que ainda vão chegar e quantas passaram da previsão'],
['Estoque a custo','Valor do estoque pelo custo'],
['Cobertura do estoque','Por quantos dias o estoque atual atende às vendas'],
['Ruptura','Produtos das curvas A e B sem estoque'],
['Prazo de entrega','Tempo entre a ordem e a chegada da mercadoria']],[28,72]);
p('Mais abaixo aparecem:');
ul('compras comparadas ao custo das vendas, nos últimos 12 meses;',
'estoque por curva, com a cobertura acima de 180 dias em vermelho;',
'principais fornecedores e compradores, e variação de custo;',
'produtos A e B sem estoque, e pedidos em aberto por idade;',
'sugestão de compra para o que está abaixo do mínimo;',
'estoque parado há mais de 180 dias.');
aten('Se o seu login não estiver ligado a um comprador, o dashboard pode abrir sem dados. Fale com o responsável pelos acessos.');

h1('3. Reposição de Estoque');
p('Calcula, produto a produto, o que está faltando e o que está sobrando. Também transforma a sugestão em requisições de compra. Cada pessoa vê os grupos de produto pelos quais compra.');
img('reposicao','Reposição de Estoque, com produtos marcados para compra');
tab(['Quadro','Quando o produto aparece nele'],[
['Faltando','Estoque abaixo de 80% do necessário'],
['Iminente','Vai faltar em até 3 dias'],
['Comprar em breve','Vai faltar em até 10 dias'],
['Sobrando','Estoque acima de 120% do necessário']],[28,72]);
p('Cada quadro mostra a quantidade de peças, o valor a preço de venda e o valor a preço de custo. Diferenças de até R$ 400 não contam como falta nem sobra.');
h2('Encontrar o que comprar');
ol('Clique em um quadro para ver os produtos dele.',
'Para reduzir a lista, clique em um **segmento**, **marca** ou **grupo**, ou pesquise e tecle **Enter**.',
'Clique na linha do produto para ver o detalhe.');
img('repo-produto','Detalhe do produto: estoque, previsão e como a sugestão foi calculada',480);
p('O detalhe mostra o estoque, o que já está em pedido, a compra sugerida, as vendas de 16 meses, a previsão e os pedidos em aberto. **Recalcular agora** atualiza somente aquele produto.');
h2('Gerar as requisições');
ol('Marque os produtos na lista, ou use **Marcar todos do filtro** (até 3.000).',
'Clique em **Gerar requisições**.',
'Confira o comprador, as quantidades e o fornecedor de cada grupo. A lixeira retira o item.',
'Clique em **Confirmar e gerar**.');
img('repo-gerar','Conferência antes de gerar as requisições',560);
p('O sistema cria **uma requisição por fornecedor**, do tipo Reposição e na situação Pendente. Depois, siga o capítulo 4 para submeter.');
h2('Perda prevista');
p('O quadro **Perda prevista 30 dias** mostra, por grupo, quanto a empresa deixa de vender nos próximos 30 dias por falta de estoque. A barra é proporcional à perda. Clique em um grupo para filtrar a lista por ele.');
h2('Baixar os arquivos');
p('O botão **Baixar** gera, com a posição atual, os mesmos arquivos do e-mail. Quem não vê todos os compradores recebe só os grupos dos quais é comprador.');
tab(['Arquivo','O que traz'],[
['Produtos faltando','Um zip com uma planilha por grupo: produto, o que fazer e quanto a empresa deixa de vender'],
['Produtos sobrando','Um zip com uma planilha por grupo: produto, o que fazer e o valor parado'],
['Comprar em breve','Uma planilha com os produtos e quanto comprar'],
['Reposição iminente','Uma planilha com os produtos e quanto comprar'],
['Perda prevista 30 dias','Um PDF com a demanda, as vendas e as perdas por grupo']],[28,72]);
h2('Envio por e-mail');
ol('Clique em **Envio por e-mail**.',
'Clique em **Novo agendamento** e dê um nome.',
'Escolha os dias da semana e os horários, na hora de Manaus.',
'Digite os e-mails em **Para** e em **Cópia**, um por linha, e marque os arquivos.',
'Marque **Envio ligado** e clique em **Gravar**.');
p('Antes de enviar, o sistema recalcula a reposição da filial, se a opção estiver marcada. Para conferir, digite o seu e-mail em **Enviar teste para**: o teste vai só para esse endereço.');
p('Cada envio fica em **Últimos envios**, com a situação e os anexos para baixar de novo durante 90 dias.');
aten('Um horário que já passou quando o envio é ligado não dispara. Alterar o envio pede a função RPPA.');
h2('Regras');
ul('O fornecedor sugerido é o da última entrada do produto. Se não houver, é o da última requisição.',
'O prazo de reposição é de 45 dias para produto nacional e 150 para importado, salvo mudança nos parâmetros.',
'A quantidade fica destacada quando não respeita o múltiplo de compra.',
'Produto que já está em pedido aberto, sem preço de compra ou de outro comprador não entra na requisição.',
'O triângulo laranja avisa que o produto já está em pedido aberto. O sinal de proibido avisa que ele está bloqueado.',
'A lista esconde os produtos sem estoque, sem pedido, sem venda nos 16 meses e sem compra a fazer. Para vê-los, marque **incluir produtos parados**.',
'O cálculo está disponível para a filial Manaus.');
p('Quem tem permissão pode mudar os **Parâmetros** e usar **Recalcular filial**. O cálculo da filial leva alguns minutos: mantenha a tela aberta até o fim.');

h1('4. Requisições de Compra');
p('É o pedido interno de compra. Nada é comprado antes da aprovação.');
img('requisicoes','Requisições de compra, com o menu de ações aberto');
h2('Criar uma requisição');
ol('Clique em **Nova Requisição**.',
'Escolha o tipo e confira o comprador, o local de entrega e o destino.',
'Digite o código, o nome ou o CNPJ do fornecedor. Escolha com as setas e tecle **Enter**.',
'Informe a previsão de chegada e as condições de pagamento, como 30/60/90.',
'Clique no botão azul do carrinho para adicionar os produtos.',
'Clique em **Salvar**. A requisição fica **Pendente**.');
img('req-nova','Nova requisição preenchida',560);
h2('Adicionar produtos');
ol('Pesquise por código, descrição ou marca. Para mais de um termo, use espaço para "e" e ponto e vírgula para "ou".',
'Marque o quadrado do produto.',
'Ajuste o preço, a quantidade e a observação.',
'Clique em **Adicionar À Compra**.');
img('req-produtos','Escolha dos produtos, com preço e quantidade',560);
ul('**Somente referência** busca a referência exata.',
'**Sugestão Automática** sugere produtos de uma marca ou grupo, pela demanda de 30 ou 60 dias ou pelo estoque mínimo ou máximo.',
'**Importar Planilha** aceita Excel ou CSV com as colunas **REF** e **QUANTIDADE**. O preço vem do cadastro do produto.');
h2('Ações de cada requisição');
p('Clique na seta da coluna **Ações**. As opções mudam conforme a situação e a sua permissão.');
tab(['Ação','Disponível para','O que faz'],[
['Ver','Todas','Mostra os dados e os itens'],
['Duplicar','Todas','Abre uma requisição nova já preenchida com os mesmos dados e itens'],
['Histórico','Todas','Mostra quem fez cada mudança'],
['Exportar Excel','Todas','Gera a planilha da requisição'],
['Editar','Pendente, Submetida e Reprovada','Altera os dados da requisição'],
['Itens','Todas','Mostra os produtos. Só altera se Pendente ou Reprovada'],
['Submeter','Pendente','Envia para aprovação'],
['Aprovar / Reprovar','Submetida','Cria a ordem de compra, ou devolve com o motivo'],
['Cancelar','Pendente e Submetida','Encerra a requisição']],[24,32,44]);
dica('Quem aprova ou submete pode marcar várias requisições de mesma situação e tratar todas de uma vez.');
h2('Regras');
ul('Todo item precisa de quantidade e preço maiores que zero.',
'Se o mesmo produto for incluído duas vezes, as quantidades são somadas.',
'Produto substituído (S), desativado (D) ou sem giro (N) não pode ser incluído.',
'A aprovação cria a ordem de compra na hora, na situação Aberta.',
'O botão **Budget** mostra o orçamento de compras do mês: total, utilizado, pendente e disponível.');

h2('Histórico de Compras');
p('Em **Compras › Pedidos › Histórico de Compras**, acompanhe as mudanças de todas as requisições, da mais recente para a mais antiga.');
img('historico','Histórico de Compras');
ol('Busque pelo número da requisição, pelo fornecedor ou pelo comprador.',
'Clique em **Ver Histórico** para saber quem mudou, quando e de qual situação para qual.',
'Use **Anterior** e **Próxima** para mudar de página. Cada página traz 50 requisições.');

h1('5. Ordens de Compra');
p('A ordem de compra nasce da requisição aprovada. Ela fica aberta até a mercadoria chegar.');
img('ordens','Ordens de compra, com o menu de ações aberto');
tab(['Ação','O que faz'],[
['Ver Itens','Mostra o que foi pedido, o que já chegou e o que falta'],
['Exportar PDF / Excel','Gera o arquivo da ordem'],
['Pagamento Antecipado','Cria um título no Contas a Pagar antes da nota chegar'],
['Verificar Pagamento','Compara o total da ordem com as parcelas e o que já foi pago'],
['Ver Histórico','Mostra as mudanças da ordem'],
['Alterar Previsão','Muda a data prevista de chegada'],
['Substituir Item','Troca um produto por outro, com a mesma quantidade'],
['Baixar Pendência','Reduz parte do que falta chegar'],
['Fechar Item','Encerra o que falta de um item'],
['Cancelar Ordem','Cancela a ordem inteira']],[30,70]);
p('Baixar, fechar e cancelar valem somente para ordem **Aberta**.');
h2('Quando o fornecedor não vai entregar tudo');
ul('Para reduzir parte da quantidade, use **Baixar Pendência**.',
'Para desistir do restante de um item, use **Fechar Item**. Se todos os itens forem fechados, a ordem também fecha.',
'Para desistir de tudo, use **Cancelar Ordem**.');
aten('Fechar Item não pode ser desfeito.');
h2('Pagamento antecipado');
ol('Na ordem, abra **Pagamento Antecipado**.',
'Escolha o tipo de documento, o valor e o vencimento.',
'Clique em **Confirmar Pagamento Antecipado**.');
ul('O valor não pode passar do total da ordem. O vencimento é a partir de amanhã.',
'Depois de confirmado, o pagamento não pode ser mudado por esta tela.',
'Ordem de fornecedor do exterior não aceita pagamento antecipado. Ele é pago pelo processo da importação.',
'Ordem com pagamento já feito não pode ser cancelada.');
h2('Arquivos e relatório');
ul('**Exportar Pedido Fornecedor** gera o arquivo no formato da Bosch, Sabó, Randon, Marelli ou Mahle.',
'**Relatório de Pendências** lista o que falta chegar, por filial, marca ou referência, e exporta para Excel.');

h1('6. Entrada por XML de NFe');
p('Recebe o XML da nota do fornecedor, liga cada item a uma ordem de compra e prepara a cobrança e a entrada.');
img('nfe','Notas recebidas, com o menu de uma nota associada');
tab(['Situação','O que significa','Próximo passo'],[
['Recebida','XML carregado, sem trabalho iniciado','Associar'],
['Em Andamento','Associação começada e não concluída','Continuar'],
['Associada','Todos os itens ligados às ordens','Gerar cobrança e depois a entrada'],
['Entrada Gerada','As peças já entraram no estoque','Seguir em Entradas'],
['Erro','Houve problema com a nota','Ver o histórico da nota']],[20,46,34]);
p('A cor da linha mostra quem está com a nota: azul é sua, verde está livre para continuar, marrom está com outra pessoa e cinza não foi iniciada. O botão **Legenda** mostra as cores.');
h2('1º passo: carregar o XML');
p('Clique em **Upload XML** e arraste ou selecione o arquivo da nota.');
h2('2º passo: confirmar os dados da nota');
ol('No menu da nota, clique em **Associar**. Confira os itens e clique em **Associar** de novo.',
'Escolha a operação e o comprador.',
'Confira o fornecedor e a transportadora. O sistema localiza os dois pelo CNPJ da nota.',
'Se precisar, marque **Cálculo do Custo** para informar custo financeiro, desconto, acréscimo ou verba.',
'Clique em **Avançar**.');
img('nfe-dados','Confirmação dos dados da nota',560);
h2('3º passo: associar os itens');
ol('Clique em **Associar Automaticamente**, para o sistema ligar o que conseguir às ordens abertas.',
'Nos itens que sobrarem, clique em **Associar**, escolha o produto e informe a quantidade em cada ordem.',
'Clique em **Confirmar Associação**.',
'Com todos os itens prontos, conclua as associações. Para parar no meio, use **Salvar Progresso**.');
img('nfe-itens','Itens da nota, com 2 de 4 associados');
img('nfe-ordens','Ordens de compra disponíveis para o item',560);
ul('A ordem precisa estar aberta, ser do mesmo fornecedor e ter saldo do produto.',
'A quantidade inteira de cada item precisa ser associada.',
'Diferença de preço acima de 20% entre a nota e a ordem é recusada. Acima de 5%, fica registrada.',
'Use **Múltiplo** quando a embalagem da nota tem mais de uma peça. Pede a senha de alguém autorizado.',
'**Reeditar** muda a associação de um item e a lixeira a desfaz.');
h2('Meia Nota: quando o preço da nota não é o preço real');
p('Use quando o fornecedor emite a nota com um preço menor do que o combinado na compra.');
ol('No item, clique em **Associar** e informe a quantidade na ordem de compra.',
'Marque **Meia Nota**.',
'Em **Pr. Unit.**, informe o preço real da compra.',
'Clique em **Confirmar Associação**.');
img('nfe-meia','Item com Meia Nota: R$ 48,50 na nota e R$ 97,00 de preço real',560);
ul('O preço real não pode ser menor que o da nota.',
'O **custo** do produto é calculado pelo preço real. O preço da nota fica guardado na entrada.',
'A marcação vale para cada item. Na mesma nota, um item pode ter Meia Nota e outro não.',
'**Salvar Progresso** guarda a marcação e o preço. Eles voltam quando você continuar a nota.');
h2('4º passo: gerar a cobrança');
ol('No menu da nota, clique em **Gerar Cobrança**.',
'Se houver pagamento antecipado, escolha o que será usado nesta nota.',
'Confira as parcelas que vieram no XML, ou informe a quantidade e os dias e clique em **Gerar Parcelas**.',
'Clique em **Confirmar Pagamento**.');
img('nfe-cobranca','Parcelas da nota',520);
ul('A soma das parcelas precisa ser igual ao valor da nota. São até 48 parcelas.',
'Nenhuma parcela pode vencer em data passada.',
'Se o pagamento antecipado ainda não foi pago, a cobrança fica parada. Procure o Financeiro.',
'Se o antecipado cobre a nota toda, não há parcelas. O que sobrar vira crédito do fornecedor.');
h2('5º passo: gerar a entrada');
ol('Clique em **Gerar Entrada** e escolha a nota.',
'Se houver, informe o selo e o conhecimento de transporte (CTe).',
'Confirme a geração.');
aten('A nota só pode gerar entrada depois da associação completa e da cobrança. Para corrigir uma associação, use **Reabrir Associação** antes desses dois passos.');

h1('7. Entradas de Mercadorias');
p('Lista todas as entradas. As peças entram no estoque **reservadas** e só ficam livres para venda depois da alocação, feita pelo Estoque.');
img('entradas','Entradas de mercadorias, com o menu de ações aberto');
tab(['Ação','O que faz'],[
['Visualizar / Ver Itens','Mostra os dados e os produtos da entrada'],
['Consultar Conhecimento','Mostra o transporte ligado à entrada'],
['Consultar Pedidos / Notas Fiscais','Mostra as ordens e as notas de origem'],
['Exportar Itens (Excel / PDF)','Gera o arquivo. Você escolhe as colunas e a ordem delas'],
['Imprimir (Entrada/Romaneio)','Imprime em PDF ou na impressora matricial'],
['Fazer Romaneio','Define em qual armazém ficam as peças'],
['Confirmar Preço','Atualiza o custo e, se marcado, o preço de venda'],
['Confirmar sem Custo','Confirma a entrada sem mudar o custo médio nem o preço de venda'],
['Reabrir Entrada','Desfaz as confirmações, para conferir de novo. Exige que as peças ainda estejam no estoque'],
['Cancelar Entrada','Desfaz a entrada']],[36,64]);
h2('Confirmar o preço');
ol('No menu da entrada, clique em **Confirmar Preço**.',
'Confira o custo de cada produto.',
'Veja se **Atualizar Preço de Venda** deve ficar marcado.',
'Clique em **Confirmar Preços**.');
img('preco','Confirmação dos preços da nota',520);
aten('**Atualizar Preço de Venda** já vem marcado. Nesse caso, o novo preço é o custo vezes a margem cadastrada. Desmarque para manter o preço de venda atual.');
ul('O preço é confirmado uma única vez, salvo se a entrada for reaberta.',
'A confirmação atualiza o custo médio do produto.',
'Ela não depende do recebimento: pode ser feita antes ou depois da alocação.');
h2('Cancelar uma entrada');
p('O sistema retira as peças do estoque, desfaz o romaneio, reabre as ordens de compra e libera a nota para ser usada de novo.');
aten('O cancelamento da entrada não pode ser desfeito.');

h1('8. Transferência entre filiais');
p('Envia para outra filial os produtos de uma entrada, com nota fiscal.');
img('transferencia','Transferência a partir de uma entrada');
ol('Digite o número da entrada e clique em **Buscar**.',
'Confira o armazém de origem.',
'Em cada produto, informe a quantidade e a filial de destino.',
'Se precisar, preencha o pedido, a observação e o frete.',
'Confira o total e clique em **Gerar Transferência**.');
h2('Regras');
ul('A quantidade não pode passar do disponível.',
'Sai **uma nota para cada filial** de destino.',
'Se uma das notas falhar, somente ela é desfeita. As outras continuam valendo.');

h1('9. Importação');
p('Trata a Declaração de Importação (DI), do XML até a entrada no estoque.');
h2('Cadastrar a DI');
ol('Em **Importação**, clique em **Nova Importação** e carregue o XML da DI.',
'Preencha as taxas e despesas e salve.',
'Abra a DI e siga as abas.');
img('importacao','DI aberta na aba Faturas / Pedidos');
tab(['Aba','O que fazer nela'],[
['Dados Gerais','Conferir os dados da declaração, as taxas e as despesas'],
['Contratos de Câmbio','Informar os contratos. Dá para buscar no Contas a Pagar'],
['Faturas / Pedidos','Ligar fornecedores, produtos e ordens de compra'],
['Custos','Conferir o custo calculado']],[28,72]);
h2('Ligar faturas, produtos e ordens');
ol('Clique em **Vincular Fornecedores** e defina o fornecedor de cada fatura e o principal.',
'Clique em **Associar e Vincular**, para o sistema ligar produtos e ordens.',
'Abra cada fatura e, no que faltar, clique em **Associar**.',
'Se um item atende a mais de uma ordem, use a tesoura para dividir. As setas levam itens para outra fatura.');
p('O fornecedor principal é quem aparece na nota de importação.');
h2('Emitir a nota');
ol('Se quiser conferir antes, use **Revisar Custos** e **Gerar Preview**. O preview não tem valor fiscal.',
'Clique em **Emitir Nota** e confirme.',
'Com a nota autorizada, o sistema pergunta se você quer gerar a entrada.');
ul('A nota só é emitida quando todos os itens têm produto e ordem de compra, e todas as faturas têm fornecedor.',
'Se a SEFAZ rejeitar, corrija o que foi apontado e emita de novo.',
'Para refazer uma nota já autorizada, cancele-a antes em **Consulta de Faturas**.');
h2('Gerar a entrada da importação');
p('Abra **Gerar Entrada**, no menu da importação, e clique em **Abrir** na DI.');
img('imp-entrada','Os três passos da entrada de importação',520);
ol('**Calcular Custos**: divide impostos e despesas entre os itens.',
'**Gerar Entrada**: cria uma entrada para cada fatura. O que estiver faltando aparece em vermelho.',
'**Confirmar Preço**: clique na entrada, confira os itens e o novo preço e confirme.');
tab(['Situação da DI','O que significa'],[
['Nova','Em preparação, sem nota'],
['Nota Emitida','Nota autorizada, falta a entrada'],
['Falta confirmar preço','Entrada gerada, com preço ainda não confirmado'],
['Concluída','Entradas geradas e preços confirmados'],
['Cancelada','Processo encerrado']],[32,68]);

h1('10. Embarque');
p('Usado pela unidade que **envia** a mercadoria. Reúne as faturas em um embarque e manda os arquivos por e-mail para a unidade de destino.');
img('embarque','Embarques para outra unidade');
h2('Montar o embarque');
ol('Escolha a **Unidade Melo** de destino e clique em **Novo**.',
'Informe o período e clique em **Consultar**, ou leia a chave da nota com o leitor.',
'Marque as faturas e clique em **Embarcar**.');
h2('Enviar');
ol('Selecione o embarque e clique em **Enviar**.',
'Informe a transportadora, a saída, a data da viagem, a previsão de chegada e o contêiner.',
'Confira os e-mails. Separe mais de um com ponto e vírgula.',
'Confirme. O e-mail segue com o XML e o PDF do embarque.');
h2('Regras');
ul('Só entra fatura com nota autorizada, não cancelada e do mesmo destino.',
'Todos os itens precisam ter **código único** no cadastro.',
'O embarque precisa ter pelo menos uma fatura.',
'Se você mudar um embarque já enviado, envie de novo.',
'Excluir um embarque já enviado não desfaz a entrada feita no destino.');
p('A aba **Relatórios** lista os itens do embarque e os itens por nota, com IPI e NCM. Os dois saem em Excel.');

h1('11. Entrada por XML de Embarque');
p('Usada pela unidade que **recebe**. Lê o XML do embarque, cria o pedido de compra e gera as entradas.');
img('embarque-xml','Embarque recebido, na aba Itens');
ol('Clique em **Importar XML** e escolha o arquivo do embarque.',
'Abra o embarque e clique em **Associar Pelo Código Único**.',
'Nos itens que sobrarem, escolha o produto correspondente.',
'Na aba **Pedido de compra**, confira o fornecedor, a transportadora e o comprador, salve e gere o pedido.',
'Na aba **Entradas**, informe os dados de custo e o conhecimento e gere as entradas.',
'Em **Entradas**, confirme o preço (capítulo 7).');
h2('Regras');
ul('O produto associado uma vez é reconhecido sozinho nos próximos embarques, pelo código único.',
'O pedido só é gerado com todos os itens associados. Depois dele, a associação não muda mais.',
'Sai uma entrada para cada nota do embarque.',
'O mesmo embarque não pode ser importado duas vezes.',
'O XML da nota fiscal não serve aqui. Use o XML do embarque.');

h1('12. Unidades Melo');
p('É o cadastro dos locais da empresa usados em **Entrega em** e **Destinado para**, na requisição, e como destino do embarque. Fica em **Cadastro › Empresa**.');
ul('Informe o nome (até 30 letras), a sigla (até 5), o CNPJ, a filial do sistema e a situação.',
'A unidade ligada à sua filial já vem escolhida na nova requisição.',
'Unidade não é excluída. Se não for mais usada, deixe-a inativa.');

h1('13. Avisos, atalhos e permissões');
h2('Avisos e o que fazer');
tab(['Mensagem','O que fazer'],[
['Campos obrigatórios não preenchidos','Complete os campos da lista. No fornecedor, escolha com as setas e tecle Enter'],
['Preço de compra não cadastrado','Informe o preço no item'],
['Seu usuário não está ligado a um comprador nesta filial.','Fale com o responsável pelos acessos'],
['Fornecedor do exterior: a ordem não pode ter pagamento antecipado','Faça o pagamento pelo processo da importação'],
['Não é possível cancelar esta ordem pois existe financeiro pago vinculado a ela','Trate com o Financeiro'],
['Divergência de preço crítica','Confira o preço da nota e o da ordem com o fornecedor'],
['Não foi possível carregar os itens desta nota','Clique em Tentar de novo. Se continuar, avise o suporte'],
['Descartar alterações?','Volte e salve, ou confirme para sair sem salvar']],[52,48]);
h2('Atalhos das listas');
p('Use as setas para andar na lista, **Enter** para abrir e **Esc** para fechar. As letras valem para a linha escolhida e aparecem ao lado de cada opção do menu.');
tab(['Tecla','Requisições','Tecla','Ordens'],[
['V','Ver','I','Ver Itens'],['D','Duplicar','P / X','Exportar PDF / Excel'],['H','Histórico','G / V','Antecipado / Verificar'],
['E','Editar','H / R','Histórico / Previsão'],['I','Itens','S / F','Substituir / Fechar'],['S','Submeter','B','Baixar Pendência'],
['A','Aprovar','Del','Cancelar Ordem'],['Del','Cancelar','','']],[16,34,16,34]);
tab(['Tecla','Notas (XML)','Tecla','Entradas'],[
['V / H','Ver / Histórico','V / I','Visualizar / Ver Itens'],['P','Associar ou continuar','C / D / N','Conhecimento / Pedidos / Notas'],
['G','Gerar Cobrança','X / P','Exportar Excel / PDF'],['R','Reabrir Associação','R','Fazer Romaneio'],
['E','Gerar Entrada','F / U','Confirmar Preço / sem Custo'],['L','Liberar a nota','A','Reabrir Entrada'],
['Del','Excluir','Del','Cancelar Entrada']],[16,34,16,34]);
h2('Permissões do módulo, para quem cuida dos acessos',{so:'acessos'});
tab(['Código ou tela','Permite'],[
['APROVAR_ORDENS_COMPRA','Aprovar, reprovar e cancelar requisições'],
['SUBMETER_REQUISICOES_COMPRA','Submeter requisições'],
['RPTD','Ver todos os compradores na Reposição de Estoque'],
['RPPA','Mudar os parâmetros, recalcular a filial e agendar o e-mail na Reposição'],
['Requisições (ações)','Nova requisição, submeter, aprovar, reprovar, cancelar e budget'],
['Ordens (ações)','Pagamento antecipado, substituir, fechar, baixar pendência e cancelar'],
['Entrada por XML de NFe (ações)','Upload, cobrança, reabrir associação e gerar entrada'],
['Entradas (ações)','Confirmar preço, confirmar sem custo, reabrir e cancelar'],
['Importação (ações)','Revisar custos, emitir nota, gerar entrada e confirmar preço'],
['Embarque e XML de Embarque (ações)','Embarcar, enviar, excluir, importar, gerar pedido e entradas'],
['Transferência (ação)','Gerar transferência']],[38,62],{so:'acessos'});
p('As ações de cada tela são marcadas em **Perfis e Usuários**.',{so:'acessos'});

},
};
