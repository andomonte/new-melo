// Manual de Estoque: texto ÚNICO da página de Ajuda (/ajuda/estoque), do Word e do PDF.
// **negrito**; img(arquivo em ./img, legenda, largura no Word). Depois de mudar, gere o Word e o
// PDF de novo: ver scripts/manuais/gerar.cjs.
export default {
  titulo: 'Manual de Estoque',
  resumo: 'Como usar o módulo e quais regras o sistema aplica',
  versao: 'Versão 1.0 · Dezembro de 2026',
  arquivo: 'Manual-Estoque',
  conteudo({p,h1,h2,ul,ol,img,tab,dica,aten}) {

h1('1. Visão geral');
p('Este manual mostra como usar o módulo **Estoque** do SysMelo: a chegada da mercadoria, a separação dos pedidos, a devolução de peças à prateleira e o inventário. Cada capítulo traz o passo a passo e as regras que o sistema aplica.');
p('Os clientes, fornecedores, funcionários, produtos e valores das imagens são exemplos.');
h2('Onde fica cada coisa');
p('Abra o menu lateral e clique em **Estoque**. Cada pessoa vê somente as telas do seu perfil de acesso.');
tab(['Tela','Para que serve','Capítulo'],[
['Estoque','Ver quantas peças livres esperam na expedição','2'],
['Chegada de Mercadoria › Recebimento de Nota','Conferir as peças que chegaram com a nota','4'],
['Chegada de Mercadoria › Alocação','Guardar as peças na prateleira e liberar para venda','5'],
['Expedição de Vendas › Recebimento de Pedidos','Acompanhar pedidos, reimprimir e dar baixa','6'],
['Expedição de Vendas › Tela TV','Mostrar os pedidos em andamento em um monitor','6'],
['Expedição de Vendas › Separação','Registrar quem separa cada pedido','7'],
['Expedição de Vendas › Conferência','Registrar quem confere cada pedido','8'],
['Expedição de Vendas › Pedidos Conferidos','Consultar os pedidos já conferidos','8'],
['Expedição de Vendas › Devolver à Prateleira','Guardar de volta a peça que não vai mais sair','9'],
['Inventário','Contar, corrigir o estoque e tirar relatórios','10 e 11'],
['Transferência por Referência','Passar peças de um produto para outro','12']],[42,45,13]);
p('A **entrada da nota** e a confirmação do preço são feitas no módulo **Compras**. O estoque começa no Recebimento de Nota. A nota de venda é emitida no **Faturamento**.');

h1('2. O caminho da peça');
p('Cada peça está sempre em um destes lugares. Entender isso explica quase todas as regras do módulo.');
tab(['Etapa','Onde a peça está','Pode vender?'],[
['Entrada gerada em Compras','Na chegada, reservada para a entrada','Não'],
['Alocação finalizada','Na prateleira','Sim'],
['Venda finalizada','Na prateleira, reservada para o pedido','Não, já tem dono'],
['Separação finalizada','Na expedição, com o pedido','Não'],
['Conferência finalizada','Na expedição, conferida','Não'],
['Nota de venda emitida','Saiu do estoque','Não'],
['Venda cancelada depois da separação','Livre na expedição','Sim, e deve voltar à prateleira']],[34,38,28]);
p('O **disponível** para venda é o que está na prateleira, menos o que ainda não foi alocado, menos o que já está reservado, mais as peças livres na expedição.');
h2('Quando a venda é cancelada ou reduzida');
ul('**Antes da separação:** a reserva é desfeita e a peça volta a ficar disponível. Ela nem saiu da prateleira.',
'**Depois da separação:** a peça fica **livre na expedição**. Já pode ser vendida de novo, mas alguém precisa levá-la à prateleira pela tela **Devolver à Prateleira** (capítulo 9).',
'**Depois da nota:** quando a nota é cancelada junto com a venda, as peças também ficam livres na expedição.');
p('Uma venda nova usa primeiro as peças da prateleira. Só usa as livres na expedição quando a prateleira não tem o suficiente.');
dica('Vendas antigas, feitas antes deste controle, já baixaram o estoque ao serem salvas. Se uma delas for cancelada, a quantidade volta direto para a prateleira no sistema.');
h2('Tela Estoque');
p('Mostra o resumo das peças livres na expedição: quantas são, de quantas vendas e se há alguma parada há mais de 3 dias. O link **Abrir a Estação de Devolução** aparece para quem tem acesso a ela.');
img('inicial','Peças livres aguardando a devolução à prateleira',560);

h1('3. As estações de trabalho');
p('Recebimento de Nota, Alocação, Separação, Conferência e Devolver à Prateleira são **estações**. Elas abrem em uma nova aba do navegador, em tela própria, e podem ficar abertas no computador do setor. A pessoa se identifica pela matrícula, e não pelo usuário do sistema.');
h2('Escolher a filial');
p('Pelo menu, a estação já abre na filial em que você entrou. Cada filial tem também um **link próprio**, com um número no final do endereço: 1 para Manaus, 2 para Roraima e 3 para Rondônia. Salve o link da sua filial nos favoritos do computador.');
p('Separação, Conferência, Devolução e Tela TV, quando abertas sem o número, pedem a **filial** e o **código da filial**. Esse código é do setor, não é o da pessoa.');
img('estacao','Escolha da filial quando o link não tem o número',380);
h2('Matrícula e código de acesso');
ol('Digite a sua **matrícula**.','Digite o seu **código de acesso** e tecle **Enter**.','No **primeiro acesso**, o sistema pede que você crie um código pessoal. Use pelo menos 4 números, diferentes da matrícula.');
ul('O mesmo código vale em todas as estações.','O que você inicia fica registrado no seu nome, com o horário. Não empreste o código.','Nas estações de pedidos, o botão ◐ troca entre tela clara e escura.');
aten('Na Separação, na Conferência e na Devolução, só quem iniciou pode finalizar, e cada pessoa faz um pedido por vez.');

h1('4. Recebimento de Nota');
p('Aqui o funcionário confere se o que chegou é o que está na nota. A entrada precisa ter sido gerada antes em **Compras**.');
img('nota','Entradas aguardando o recebimento');
h2('Passo a passo');
ol('Entre com a matrícula e o código de acesso.','Encontre a nota em **Entradas para receber**. A busca aceita número da nota, chave, fornecedor ou CNPJ.','Clique em **Receber**. Também é possível clicar em **Escanear / Digitar Chave** e ler o código de barras da nota.','No cartão do recebimento, clique em **Conferir Itens**.','Confira peça por peça. Corrija somente o que estiver diferente.','Clique em **Salvar Alteracoes** e depois em **Finalizar Recebimento**.');
img('nota-itens','Conferência dos itens, com uma falta registrada');
h2('Como preencher os itens');
p('Os itens já vêm como **OK**, com a quantidade da nota. Ao mudar a **Qtd Recebida**, o sistema troca a situação para Falta ou Excesso.');
tab(['Status','Quando usar','O que acontece depois'],[
['OK','Chegou a quantidade da nota','Segue para a alocação'],
['Falta','Chegou menos','A diferença vai para devolução'],
['Excesso','Chegou mais','Fica registrado, mas o que passa da nota não entra no estoque'],
['Danificado','Há peça com defeito','Informe só as peças boas. O restante vai para devolução'],
['Errado','Veio outra peça','Informe só as peças certas. O restante vai para devolução']],[17,33,50]);
ul('O **Armazem** pode ser escolhido no alto, para todos os itens, ou em cada item.','A **Observacao** ajuda Compras a tratar a diferença com o fornecedor.','Cada pessoa recebe uma nota por vez.');
dica('A etiqueta **preço pendente** não impede o recebimento. O preço precisa estar confirmado para a alocação.');

h1('5. Alocação');
p('É o momento de guardar as peças. Ao finalizar, elas ficam **disponíveis para venda**.');
img('alocacao','Entradas recebidas, aguardando a alocação');
h2('Passo a passo');
ol('Entre com a matrícula e o código de acesso.','Em **Entradas para Alocar**, encontre a nota e clique em **Iniciar Alocacao**.','Clique em **Alocar Itens**.','Em cada item, confira o **Armazem**, digite a **Localizacao** e clique em **Confirmar**.','Com todos os itens confirmados, clique em **Finalizar Alocacao**.');
img('alocar-itens','Itens da entrada, com a sugestão de armazém e localização',560);
ul('**Sugestao** mostra o armazém planejado e a localização onde o produto já fica.','A localização digitada é **acrescentada** às que o produto já tem. Nenhuma é apagada.','Para dividir um item, clique em **Armazem unico**, que muda para **Multiplos armazens**, informe as quantidades e clique em **Confirmar Distribuicao**.','**Alocar Todos (Romaneio)** confirma todos os itens conforme o planejado.');
aten('Se o cartão avisar "Preço não confirmado", peça a confirmação em **Compras › Entradas**. Sem ela, a alocação não começa.');
h2('Quando houve diferença no recebimento');
p('As peças que faltaram, vieram com defeito ou erradas não ficam à venda. Ao finalizar, elas vão para o armazém **DEVOLUCAO/FALTA** e o sistema inicia uma devolução ao fornecedor. A nota dessa devolução é tratada no Faturamento, em **Devolução**.');

h1('6. Recebimento de Pedidos e Tela TV');
h2('Recebimento de Pedidos');
p('Acompanha os pedidos desde a venda até o faturamento. Usa o seu usuário normal do sistema.');
img('pedidos','Pedidos aguardando a separação');
ul('A tela abre nos pedidos **Aguardando**. Troque o **Status** para ver os outros.','A pesquisa por pedido, cliente ou vendedor procura em **todos** os status.');
tab(['Status','O que significa'],[
['Aguardando','Venda finalizada. Ninguém começou a separar'],
['Em Separação','Alguém está pegando as peças'],
['Separado','Peças na expedição, aguardando a conferência'],
['Em Conferência','Alguém está conferindo'],
['Conferido','Pronto para o Faturamento'],
['Faturado','Nota emitida']],[25,75]);
h2('Imprimir de novo o pré-pedido');
p('O pré-pedido vai sozinho para a fila de impressão quando a venda é finalizada ou liberada. Use **Imprimir** só quando o papel se perdeu ou saiu com defeito.');
ol('Clique em **Imprimir** na linha do pedido.','Escreva o motivo, com pelo menos 15 letras.','Clique em **Confirmar**. O pedido passa a mostrar **Na fila** até ser impresso.');
p('Venda bloqueada ou cancelada não é impressa nem avança. A venda cancelada sai das listas de separação e de conferência.');
h2('Dar baixa no lugar do funcionário');
p('Se a pessoa que iniciou a separação ou a conferência não puder finalizar, use **Dar baixa**. O botão aparece nos pedidos Em Separação e Em Conferência. O pedido avança e a ação fica registrada no seu nome. Na separação, as peças passam da prateleira para a expedição, como na estação.');
aten('Use a baixa só como exceção e depois de confirmar que as peças estão mesmo separadas. O caminho normal é finalizar na estação.');
h2('Tela TV');
p('Feita para um monitor no setor. Mostra os pedidos que ainda não terminaram a conferência e se atualiza sozinha a cada 10 segundos.');
img('tv','Monitor de pedidos');
tab(['Coluna','O que mostra'],[
['Previsão','Tempo estimado: 2 minutos por item do pedido'],
['Cronômetro','Tempo que resta desde o início da separação. Em vermelho, passou do previsto'],
['Responsável','Quem está separando ou conferindo']],[25,75]);

h1('7. Separação');
p('Registra quem está com cada pedido e, no final, leva as peças da prateleira para a expedição.');
img('separacao','Estação de Separação');
h2('Iniciar');
ol('Pegue o pré-pedido impresso.','No quadro **1 Iniciar Separação**, informe matrícula, código de acesso e número do pedido. **Enter** passa ao próximo campo.','Clique em **Iniciar Separação** e busque as peças.');
h2('Finalizar');
ol('Leve as peças para a expedição.','No quadro **2 Finalizar Separação**, informe matrícula e código e clique em **Buscar minha separação**.','Confira o número do pedido e clique em **Finalizar**.');
p('Ao lado ficam os pedidos em separação, com o tempo de cada um. Embaixo, as separações finalizadas hoje.');
h2('Regras');
ul('O pedido precisa estar **Aguardando**.','Venda **bloqueada** ou **cancelada** não pode ser separada, mesmo que o papel já tenha sido impresso.','Enquanto a separação não é finalizada, para o sistema as peças continuam na prateleira.');
aten('Se a venda for cancelada enquanto você separa, deixe as peças de volta no lugar. Elas não chegaram à expedição no sistema.');

h1('8. Conferência e Pedidos Conferidos');
p('A estação de Conferência funciona como a de Separação, com os quadros **Iniciar Conferência** e **Finalizar Conferência**.');
ol('Informe matrícula, código de acesso e número do pedido e clique em **Iniciar Conferência**.','Compare as peças com o pré-pedido: referência, quantidade e estado.','No quadro 2, informe matrícula e código, clique em **Buscar minha conferência** e depois em **Finalizar**.');
ul('O pedido só pode ser conferido depois que a separação for **finalizada**.','A comparação é feita no papel. A tela registra quem conferiu, o início e o fim.','Se faltar ou sobrar peça, resolva com a separação antes de finalizar.');
h2('Pedidos Conferidos');
p('Lista os pedidos prontos para o Faturamento, com cliente, vendedor e quem conferiu. É só consulta.');
img('conferidos','Pedidos conferidos');
p('A pesquisa encontra por número da venda, cliente, vendedor ou conferente. Depois da nota emitida, o pedido sai desta lista.');

h1('9. Devolver à Prateleira');
p('Quando uma venda já separada é cancelada ou reduzida, as peças ficam **livres na expedição**. Esta estação registra a volta de cada uma à prateleira.');
img('devolucao','Estação de Devolução, com os pedidos que têm peças a devolver');
h2('Passo a passo');
ol('Em **Aguardando devolução**, clique no número do pedido. Ele preenche o campo do quadro 1.','Informe matrícula e código e clique em **Iniciar Devolução**.','O sistema mostra as peças a devolver. Confira, clique em **Entendi** e guarde-as.','No quadro 2, informe matrícula e código e clique em **Buscar minha devolução**.','Em cada peça, confirme a quantidade e a **localização onde guardou**. Os botões abaixo do campo trazem os locais já cadastrados.','Clique em **Finalizar**.');
img('devolucao-fim','Quantidade e localização de cada peça devolvida',330);
h2('Regras');
ul('Use **0** na quantidade para deixar a peça na expedição. Ela continua na lista.','Uma localização nova é acrescentada ao produto.','Se a peça já estiver reservada por outro pedido, a tela avisa. Guarde do mesmo jeito: a reserva continua, agora na prateleira.','Pedido com peça parada há mais de 3 dias aparece em destaque.');

h1('10. Inventário: abrir e contar');
p('O inventário compara a prateleira com o sistema e corrige o estoque. Pode ser de alguns produtos, de um corredor, de uma marca ou do armazém inteiro. Usa o seu usuário normal do sistema.');
tab(['Aba','Para que serve'],[
['Contar','Fazer a contagem. Só aparece para quem foi liberado'],
['Inventários','Acompanhar, bloquear para venda e encerrar'],
['Bloqueados para venda','Ver e liberar produtos bloqueados'],
['Contagens','Ver o que está sendo contado e o que já foi'],
['Relatórios','Tirar os relatórios, com Excel e PDF'],
['Quem pode contar','Liberar as pessoas que contam']],[28,72]);
h2('Abrir um inventário');
ol('Clique em **Abrir inventário**.','Use um ou mais filtros: produto, marca, grupo, localização, última contagem ou curva ABC.','Marque os produtos ou clique em **Marcar todos do filtro**.','Se quiser, mude o filtro e marque mais. As marcas se somam.','Dê um nome, se quiser, e escolha se o produto fica **bloqueado para venda até contar**.','Clique em **Abrir e contar**.');
img('inv-abrir','Escolha dos produtos do inventário');
ul('Para contar tudo, use **Inventário geral: armazém inteiro**.','Um produto só pode estar em um inventário aberto por vez em cada armazém.','Produto com estoque zero só aparece se você marcar a opção.');
p('**Com o bloqueio**, o produto aparece na venda como Em inventário, com saldo zero, e não pode ser vendido nem transferido. Volta a vender assim que a contagem dele termina. Vendas já finalizadas continuam valendo.');
h2('Contar em lista');
p('Na aba **Contar**, clique no inventário aberto. A lista segue a ordem das localizações.');
img('inv-contar','Aba Contar, com os inventários abertos');
ol('Escolha o setor, se quiser.','Digite a quantidade encontrada e tecle **Enter**. Se não houver peça, digite **0**.','O sistema mostra se **bateu**, **faltou** ou **sobrou**.','Se houver diferença, conte outra vez. Estando certo, clique em **Confirmar**.','Para os que bateram, use **Confirmar os que bateram**.');
img('inv-grade','Contagem em lista, com um produto que bateu e outro com falta');
p('A quantidade do sistema só aparece **depois** que você digita a sua. Assim, a contagem não é influenciada.');
aten('**Confirmar ajusta o estoque na hora.** Hoje não existe uma etapa de aprovação entre a contagem e o ajuste. Confirme só quando tiver certeza.');
h2('Contar um produto só');
p('Também dá para contar um produto fora de qualquer inventário. Na aba Contar, leia o código de barras ou digite a referência e tecle **Enter**.');
img('inv-um','Contagem de um produto que fica em dois lugares');
ol('Informe a quantidade de cada localização. O leitor de código de barras soma 1 a cada leitura, no local marcado.','Clique em **Conferir** e veja a comparação.','Clique em **Contar de novo** ou em **Finalizar e ajustar o estoque**.');
img('inv-conferir','Comparação entre o contado e o esperado',560);
h2('O que contar');
tab(['Situação da peça','Conta?'],[
['Na prateleira, sem pedido','Sim'],
['Na prateleira, de pedido ainda não separado','Sim. O sistema mostra quantas são'],
['Na expedição, já separada ou livre','Não'],
['De nota que chegou e ainda não foi alocada','Não'],
['Na prateleira, de venda antiga que já baixou o estoque','Não']],[62,38]);
p('Se o estoque mudar enquanto você conta, o sistema pergunta se a sua contagem foi **antes** ou **depois** do movimento.');
h2('Corrigir ou desfazer');
ul('**Corrigir** troca a quantidade de uma contagem já finalizada. Nos itens de um inventário, só enquanto ele estiver aberto.','**Desfazer** retira o ajuste e devolve o produto para a lista a contar. Não é permitido se já saiu estoque dele depois da contagem.','Produto contado há menos de 30 dias pede confirmação para contar de novo. Nem todos têm essa permissão, mas cada pessoa pode corrigir a própria contagem do dia.');

h1('11. Inventário: acompanhar e relatórios');
h2('Acompanhar');
img('inv-lista','Inventários e o andamento de cada um');
tab(['Botão','O que faz'],[
['Resultado','Abre o relatório com os produtos do inventário'],
['Bloquear venda','Bloqueia os produtos que ainda faltam contar'],
['Liberar venda','Libera os produtos bloqueados, sem parar o inventário'],
['Encerrar','Termina o inventário. O que não foi contado sai da lista e volta a vender, sem ajuste']],[25,75]);
ul('O inventário se **encerra sozinho** quando o último produto é contado.','Não é possível encerrar enquanto alguém está contando. Peça para finalizar ou use **Soltar** na aba Contagens.','Um inventário encerrado sem nenhuma contagem fica como **Cancelado**.');
h2('Relatórios');
tab(['Relatório','O que mostra'],[
['Inventariados','Tudo o que foi contado no período'],
['Não inventariados','Produtos sem contagem no prazo escolhido'],
['Divergências','Sobras e faltas, com o valor'],
['Resultado do inventário','Os produtos de um inventário ou os totais por setor, marca, grupo ou pessoa'],
['Folha de contagem','Lista para imprimir e anotar na prateleira, sem a quantidade do sistema']],[28,72]);
img('inv-resultado','Resultado do inventário, produto a produto');
ol('Escolha o relatório e preencha os filtros.','Clique em **Gerar relatório**.','Se precisar do arquivo, clique em **Excel** ou em **PDF / Imprimir**.');
ul('Nos totais, clique em uma linha para ver os produtos dela.','Com um inventário escolhido, o período não é considerado.','Os valores usam o custo do produto no dia da contagem.');

h1('12. Transferência por Referência');
p('Passa peças de um produto para outro no mesmo armazém. Use quando a mesma peça está cadastrada com duas referências e o estoque ficou no produto errado.');
img('transferencia','Transferência preenchida e as últimas realizadas');
h2('Passo a passo');
ol('Confira o **Armazém**.','Em **Origem**, busque o produto de onde as peças saem.','Em **Destino**, busque o produto que vai recebê-las.','Informe a **Quantidade** e clique em **Transferir**.','Leia o resumo e clique em **Sim, transferir**.');
aten('Cada transferência emite **duas notas fiscais**: uma de saída e uma de entrada. Confira os produtos antes de confirmar.');
h2('Regras');
ul('Origem e destino precisam ser produtos diferentes.','A quantidade deve ser inteira e não pode passar do disponível.','Os dois produtos precisam ter preço de custo.','Produto bloqueado para inventário não pode ser transferido.','O custo do produto de destino não muda.','Disponível apenas para a filial Manaus.');
h2('Situações');
tab(['Situação','O que fazer'],[
['Aguardando NF de saída / de entrada','A nota ainda não foi autorizada. Clique em **Retomar**'],
['Aguardando entrada','As notas saíram, mas falta o estoque entrar no destino. Clique em **Retomar**'],
['Concluída','Nada a fazer'],
['Estornada','A nota de saída foi recusada e tudo voltou à origem. Corrija e faça outra'],
['Desfeita','Alguém desfez a transferência. O motivo fica registrado']],[37,63]);
h2('Desfazer');
p('Clique em **Desfazer** na linha, escreva o motivo com pelo menos 15 letras e confirme. O sistema cancela as notas e devolve as peças à origem. O prazo é de 24 horas depois da autorização da nota.');

h1('13. Avisos, atalhos e permissões');
h2('Avisos e o que fazer');
tab(['Mensagem','O que fazer'],[
['Matrícula não encontrada / Código de acesso incorreto','Confira os números. Se esqueceu o código, fale com o responsável pelo setor'],
['Link de filial inválido','Abra a estação pelo menu ou confira o número no fim do endereço'],
['Pedido ... não encontrado','Confira o número no pré-pedido e a filial da estação'],
['A venda está bloqueada, aguardando a liberação do Financeiro','Não separe. Aguarde a liberação'],
['A venda foi cancelada','Não separe. Descarte o pré-pedido'],
['... já está em separação / em conferência','Veja no painel quem está com o pedido'],
['... já está conferindo o pedido ... Finalize antes de iniciar outro','Finalize o pedido anterior'],
['... ainda não teve a separação finalizada','Peça ao separador para finalizar'],
['Apenas o separador que iniciou pode finalizar este pedido','Chame quem iniciou ou peça a baixa (capítulo 6)'],
['Você já possui um recebimento em andamento','Finalize a nota que está aberta com você'],
['Ainda existem ... item(ns) pendente(s) de conferência','Defina o status de todos os itens'],
['Preço não confirmado','Peça a confirmação em Compras › Entradas'],
['A peça ... não está mais livre na expedição','Atualize a lista. Outra pessoa já a devolveu ou ela foi vendida'],
['Você não está liberado para contar','Peça a liberação na aba Quem pode contar'],
['Não dá para desfazer: já saiu estoque ... depois da contagem','Use Corrigir'],
['Este inventário já foi encerrado','Conte o produto de novo, fora do inventário'],
['Quantidade maior que o disponível no armazém','Reduza a quantidade da transferência'],
['Produto bloqueado para inventário','Aguarde a contagem ou peça a liberação']],[52,48]);
h2('Teclado e leitor de código de barras');
tab(['Onde','Como usar'],[
['Separação, Conferência e Devolução','**Enter** passa ao próximo campo'],
['Recebimento de Nota','O leitor ou a câmera lê a chave de 44 números da nota e já inicia'],
['Contagem em lista','**Enter** confere a linha. As setas para cima e para baixo mudam de linha'],
['Contagem com leitor','Cada leitura soma 1 peça. O som muda quando o código não é do produto'],
['Código de barras desconhecido','Escolha entre ignorar a peça e gravar o código no produto'],
['Buscas da Transferência','**Enter** busca, as setas andam na lista e **Enter** escolhe']],[36,64]);
h2('Permissões do módulo, para quem cuida dos acessos',{so:'acessos'});
tab(['Tela','Ação','Permite'],[
['Recebimento de Pedidos','Imprimir','Mandar o pré-pedido para a impressora'],
['Recebimento de Pedidos','Dar baixa','Finalizar a separação ou a conferência de outra pessoa'],
['Inventário','Abrir e encerrar inventário','Abrir, encerrar e soltar a contagem de outra pessoa'],
['Inventário','Bloquear e liberar para venda','Bloquear ou liberar produtos'],
['Inventário','Marcar quem pode contar','Liberar pessoas para contar e recontar'],
['Inventário, aba Quem pode contar','Pode contar / Pode recontar','Contar produtos. Não vem do perfil: é marcado pessoa por pessoa'],
['Transferência por Referência','Desfazer transferência','Cancelar as notas e voltar as peças à origem']],[30,30,40],{so:'acessos'});

  },
};
