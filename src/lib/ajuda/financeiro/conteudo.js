// Manual do Financeiro: texto ÚNICO da página de Ajuda (/ajuda/financeiro), do Word e do PDF.
// **negrito**; img(arquivo em ./img, legenda, largura no Word). Depois de mudar, gere o Word e o
// PDF de novo: ver scripts/manuais/gerar.cjs.
export default {
titulo: 'Manual do Financeiro',
resumo: 'Como usar o módulo e quais regras o sistema aplica',
versao: 'Versão 1.0 · Dezembro de 2026',
arquivo: 'Manual-Financeiro',
conteudo({p,h1,h2,ul,ol,img,tab,dica,aten}) {

h1('1. Visão geral');
p('Este manual mostra como usar o módulo **Financeiro** do SysMelo: receber, pagar, operar o caixa, faturar e acompanhar os resultados. Cada capítulo traz o passo a passo e as regras que o sistema aplica.');
p('Os clientes, fornecedores e valores das imagens são exemplos.');
h2('Onde fica cada coisa');
p('Abra o menu lateral e clique em **Financeiro**. Cada pessoa vê somente as telas do seu perfil de acesso.');
tab(['Tela','Para que serve','Capítulo'],[
['Dashboard','Acompanhar recebimentos, pagamentos, caixa e faturamento','2'],
['Contas a Receber','Consultar, lançar, receber e cancelar títulos de clientes','3 a 5'],
['Crédito Temporário','Responder pedidos de crédito das vendas','5'],
['Previsto x Recebido, Relatório de Cartão','Conferir o que entrou e o que falta entrar','5'],
['Remessa de Cobrança','Enviar os boletos para o banco','6'],
['Contas a Pagar','Lançar, pagar e cancelar contas','7'],
['Crédito de Fornecedor, Nota de Conhecimento, Comissão de Vendedor','Usar créditos, gerar a conta dos fretes e conferir comissões','8'],
['Caixa','Abrir, receber, fazer sangria e fechar','9'],
['Fluxo de Caixa, Movimento Diário do Caixa','Ver entradas e saídas, previstas e realizadas','10'],
['Novo Faturamento','Emitir a nota e a cobrança das vendas','11'],
['Consultar Faturas, Histórico de NF','Acompanhar notas, cobranças e cancelamentos','12'],
['Devolução, Notas de Serviço','Devolver compras e tratar as notas de serviço','13'],
['Arquivos','Cadastros usados pelo módulo','14']],[35,52,13]);
h2('O caminho do dinheiro');
ol('O **Novo Faturamento** emite a nota da venda e gera a cobrança.',
'Cada parcela da cobrança vira um **título a receber**.',
'O título é recebido no **Caixa**, em **Contas a Receber** ou na **Conciliação** do extrato.',
'As compras, os fretes e as despesas viram **títulos a pagar**.',
'O **Fluxo de Caixa** junta os dois lados e mostra o saldo de cada dia.');
h2('Situações do título');
tab(['Situação','Onde aparece','O que significa'],[
['Pendente','A receber e a pagar','Em aberto. No Contas a Receber, ainda não venceu'],
['Vencido','A receber','Em aberto e com vencimento anterior a hoje'],
['Recebido Parcial / Pago Parcialmente','A receber / a pagar','Uma parte já foi baixada. Falta o restante'],
['Recebido / Pago','A receber / a pagar','Baixado por completo'],
['Cancelado','A receber e a pagar','Encerrado sem baixa']],[32,24,44]);
p('No Contas a Pagar, o título atrasado continua como Pendente e mostra "Vencido" abaixo da data.');
h2('Situações da nota fiscal');
tab(['Situação','O que significa','Próximo passo'],[
['Autorizada','A SEFAZ aceitou a nota','Enviar ao cliente e seguir com a cobrança'],
['Pendente','A fatura existe, mas a nota ainda não foi emitida','Emitir Nota Fiscal'],
['Rejeitada','A SEFAZ recusou. A mensagem explica o motivo','Corrigir e emitir de novo'],
['Cancelada','A nota foi cancelada na SEFAZ','Encerrada'],
['Denegada','A SEFAZ negou a operação','Conferir o cadastro fiscal do cliente']],[18,44,38]);

h1('2. Dashboard financeiro');
p('Reúne em uma página a posição do Financeiro. Fica em **Financeiro › Dashboard**.');
img('dashboard','Dashboard financeiro, com números de exemplo');
ol('No alto, escolha o período: hoje, 7 dias, 30 dias, 3 meses ou 12 meses.','Desça a página para ver cada setor.','Use **PDF** para gerar o arquivo e **Atualizar** para buscar os números de novo.');
tab(['Indicador','O que mostra'],[
['Recebido / Pago','Total baixado no período, comparado com o período anterior'],
['Geração de caixa','Recebido menos pago'],
['Capital de giro','Títulos a receber em aberto menos títulos a pagar em aberto'],
['Cobertura 30 dias','Quanto o que vence a receber em 30 dias cobre do que vence a pagar'],
['Ciclo financeiro','Prazo médio de recebimento menos prazo médio de pagamento'],
['Fluxo de caixa projetado','Entradas e saídas previstas nas próximas 13 semanas. Os vencidos ficam de fora']],[28,72]);
p('Cada pessoa vê somente as partes liberadas para ela: receber, pagar, caixa ou faturamento. A gerência vê tudo.');

h1('3. Contas a Receber');
p('Lista os títulos dos clientes, vindos das faturas ou lançados na própria tela.');
img('cr-lista','Contas a Receber, com títulos em várias situações');
h2('Encontrar um título');
ol('Escolha o período de vencimento: **Semana**, **Mês**, **Personalizado** ou **Todos**. O sistema lembra a sua última escolha.','Digite o cliente, a nota fiscal ou a duplicata e clique em **Pesquisar**.','Se precisar, use **Opções** para filtrar por coluna e **Colunas** para escolher o que aparece.');
dica('Os filtros em uso aparecem acima da lista. Se um título "sumiu", confira o período e clique em **Limpar tudo**.');
h2('Ações de cada título');
p('Clique na seta da coluna **Ações**. As opções mudam conforme a situação do título e a sua permissão.');
img('cr-menu','Ações de um título vencido',480);
tab(['Ação','Disponível para','O que faz'],[
['Visualizar','Todos','Mostra os dados do título'],
['Histórico de Recebimentos','Todos','Lista cada baixa, com data, forma e valor'],
['Editar','Sem recebimento','Altera vencimento, valor, banco e outros dados'],
['Retirar Baixa','Recebido, total ou parcial','Desfaz o recebimento (capítulo 4)'],
['Baixar Juros','Vencido','Reduz ou isenta os juros (capítulo 4)'],
['Cancelar Título','Ainda não recebido por completo','Cancela, com motivo'],
['Comprovantes','Recebido','Mostra e imprime o comprovante']],[28,26,46]);
h2('Lançar um título avulso');
ol('Clique em **Novo**.','Informe o cliente, a conta financeira, a data de emissão, o valor e o número do documento.','Escolha o banco e a forma de faturamento.','Em **Parcelas**, informe o intervalo de dias e a quantidade e clique em **Gerar parcelas**.','Confira os vencimentos e clique em **Salvar Título**.');
img('cr-novo','Lançamento de um título a receber');
ul('O número do documento é obrigatório.','São permitidas de 1 a 60 parcelas. O prazo conta a partir da **data de emissão** e cai sempre em dia útil.','A diferença de centavos fica na primeira parcela.','Cada parcela recebe uma letra depois do número do documento.','Alguns bancos só aceitam boleto, e outros estão com a emissão suspensa. O sistema avisa.');
h2('Cancelar um título');
ol('Na linha do título, escolha **Cancelar Título**.','Informe o motivo, com pelo menos 5 letras, e confirme.');
aten('Título já recebido ou já enviado ao banco não pode ser cancelado por esta tela.');

h1('4. Receber, estornar e tratar juros');
h2('Dar baixa');
ol('Marque um ou mais títulos **do mesmo cliente**.','Confira o total na barra que aparece e clique em **Dar Baixa**.','Escolha a **Forma de Pagamento** e a **Conta Financeira**.','Informe o valor e clique em **Adicionar pagamento**. Repita se houver mais de uma forma.','Quando a **Falta** zerar, clique em **Confirmar Recebimento**.');
img('cr-baixa','Recebimento de um título vencido, com juros calculados');
ul('A baixa pode ser **parcial**. O título fica como Recebido Parcial e o saldo continua em aberto.','Com vários títulos, o valor recebido é distribuído entre eles, na ordem.','No cartão, informe também o tipo, a operadora e o número de vezes.','Marque **Depósito** quando o dinheiro já caiu na conta e informe a data. Com depósito, não é possível usar dinheiro.','A **Conta (operador)** vem do seu cadastro. Sem ela, o recebimento não é feito.','Título de cartão a receber da operadora é recebido sozinho, sem outros títulos juntos.');
aten('A baixa feita por esta tela não entra no fechamento do caixa do dia. Dinheiro recebido no balcão deve ser lançado na tela **Caixa** (capítulo 9).');
h2('Como os juros são calculados');
ul('Os juros começam depois do primeiro dia útil seguinte ao vencimento. Fim de semana e feriado nacional não contam contra o cliente.','São juros simples, por dia de atraso, sobre o valor que falta pagar. A taxa mensal é a do cadastro do sistema.','No boleto, existe também a tarifa bancária de R$ 7,00. Ela é opcional.','**Os juros são pagos primeiro.** Só o que passar deles diminui o valor do título.');
p('Exemplo: um título de R$ 1.250,00, com 12 dias de atraso e taxa de 8% ao mês, tem R$ 40,00 de juros.');
h2('Reduzir ou isentar juros');
p('Só para quem tem essa permissão.');
ol('Na linha do título vencido, escolha **Baixar Juros**.','Informe a nova taxa ao mês. Use **0** para isentar.','Informe a data prevista do pagamento e o motivo, com pelo menos 15 letras.','Confira a prévia e confirme.');
p('Para vários títulos de uma vez, marque-os e use **Opções › Baixar juros em lote**.');
h2('Desfazer um recebimento');
tab(['Situação','Use'],[
['A baixa de um título está errada','**Retirar Baixa**, nas ações do título'],
['O recebimento juntou vários títulos','**Ações › Comprovantes**, localizar o recebimento e cancelar o comprovante'],
['A baixa veio da conciliação do extrato','Estornar na própria **Conciliação** (capítulo 5)']],[52,48]);
ul('**Retirar Baixa** desfaz todos os recebimentos do título, inclusive os parciais. O título volta a ficar em aberto.',
'Ao cancelar o comprovante, todos os títulos daquele recebimento voltam ao que eram antes.',
'Nos três casos, o valor volta para o **débito do cliente** e ocupa de novo o limite de crédito dele.');
aten('Se o recebimento foi em cartão, as parcelas a receber da operadora não são desfeitas junto. O sistema avisa, e elas precisam ser canceladas à parte.');

h1('5. Conciliação, cartão e relatórios');
h2('Conciliar o extrato do banco');
p('Compara os créditos do extrato com os títulos em aberto. Fica em **Contas a Receber › Ações › Conciliação**.');
ol('Escolha o arquivo do extrato, em OFX ou CSV, e clique em **Importar**.','Veja primeiro o filtro **Com sugestão**: são os créditos em que o sistema achou o cliente e títulos possíveis.','Clique em **Dar Baixa**, confira os títulos e confirme.','Se a sugestão não servir, use **Vincular** e procure o título certo.');
ul('Ao importar o mesmo arquivo de novo, o sistema reabre o anterior. Nada é duplicado.','Os juros são pagos primeiro. O que passar do valor dos títulos é lançado como tarifa.','Se o crédito for menor, a baixa é parcial.','Para desfazer, estorne a linha ou o lote inteiro.');
h2('Créditos sem dono');
p('Em **Ações › A Identificar** ficam os créditos que caíram no banco e ainda não têm cliente. As cores mostram há quantos dias estão parados.');
img('cr-identificar','Recebimentos a identificar, separados por tempo de espera');
ol('Clique em **buscar título** na linha do crédito.','Procure pelo cliente ou documento e escolha o título.','Confirme. A baixa é feita na hora.');
dica('Com **memorizar pagador ao vincular** marcado, o sistema reconhece esse pagador nas próximas importações.');
h2('Cartão');
ol('Em **Ações › Importar Cartão**, escolha a filial e o arquivo da operadora, em CSV ou TXT.','Confira a prévia e importe.','Faça a conciliação para ligar cada venda no cartão ao título.');
p('O resultado fica em **Contas a Receber › Relatório de Cartão**, separado em três grupos: conciliados, não localizados e pendentes ou com erro.');
img('relatorio-cartao','Relatório de conciliação de cartão');
aten('Antes de importar, veja na prévia se o NSU, a data e os valores estão nas colunas certas. Um arquivo de outro formato entra com os dados trocados.');
h2('Previsto x Recebido');
p('Mostra, para cada dia do mês, quanto era esperado e quanto já entrou.');
img('previsto-recebido','Previsto x Recebido do mês');
ul('O dia é o da entrada do dinheiro, ou seja, o primeiro dia útil **depois** do vencimento.','Clique em um valor para ver os títulos daquele dia.','Dia passado aparece como Atrasado mesmo quando tudo foi recebido. Olhe a coluna **Saldo**.');
h2('Outros relatórios');
p('Em **Contas a Receber › Ações › Relatório** há seis modelos: Receber no Período, Receber por Cliente, Em Atraso no Período, Títulos Diário à Vista, Recebimento de Clientes e Geral. Todos saem em PDF, Excel ou impressão. O de Recebimento de Clientes exige escolher o cliente.');
p('A **Consulta Avançada** soma por mês de emissão, vencimento ou pagamento, com filtro de grupo, centro de custo, conta e cliente.');
h2('Crédito Temporário');
p('O vendedor pede crédito quando o limite do cliente não basta. O pedido aparece em **Financeiro › Contas a Receber › Crédito Temporário**, onde o Financeiro libera ou recusa. O crédito liberado vale até o fim do dia escolhido na liberação. O passo a passo está no **Manual de Vendas, capítulo 8**.');

h1('6. Remessa de cobrança');
p('Gera o arquivo que leva os boletos para o banco. Fica em **Contas a Receber › Remessa de Cobrança**.');
h2('Gerar o arquivo');
ol('Clique em **Gerar Remessa de Cobrança** e depois em **Gerar Arquivo de Remessa**.','Informe o período de **vencimento** dos títulos e escolha um banco. Em "Todos os bancos" dá para consultar, mas não gerar.','Clique em **Consultar Dados** e confira os totais.','Mantenha o modo **Download do arquivo** e clique em **Gerar Remessa**.','Envie o arquivo pelo site do banco.');
img('remessa','Títulos encontrados para a remessa');
tab(['Tipo','O que vai para o banco'],[
['Novo','Boleto que ainda não foi enviado'],
['Baixa','Pedido para o banco retirar o boleto da cobrança'],
['Prorrogação','Boleto já enviado que mudou de vencimento']],[25,75]);
ul('Entram somente títulos de boleto, em aberto, sem cancelamento.','Bancos disponíveis: Bradesco e Santander.','Ao gerar, os títulos ficam marcados como enviados e não entram na próxima remessa.');
aten('Gere o arquivo somente quando for enviar ao banco. Se ele se perder, baixe de novo no histórico em vez de gerar outro.');
h2('Histórico');
p('Em **Consultar Arquivos Gerados**, veja as remessas anteriores, os títulos de cada uma em **Ver Detalhes** e baixe o arquivo outra vez em **Download**.');

h2('Importar o retorno do banco');
p('O arquivo de retorno informa os boletos que os clientes pagaram. O sistema lê o arquivo, confere cada boleto e dá baixa no Contas a Receber. Aceita arquivos do Bradesco e do Santander.');
ol('Baixe o arquivo de retorno no site do banco.',
'Em **Remessa de Cobrança**, clique em **Importar Retorno Cobrança**.',
'Escolha o arquivo e clique em **Processar Arquivo**.',
'Clique em **Processar Baixas Automáticas**. Só aqui os títulos são baixados.',
'Se houver títulos manuais, clique em **Exportar Títulos Manuais (CSV)** e trate um por um.');
img('retorno','Resultado da leitura do arquivo de retorno',560);
tab(['O boleto','O que acontece'],[
['Foi pago pelo valor certo, com os juros devidos se houve atraso','**Baixa automática.** O débito do cliente diminui'],
['Foi pago com valor ou juros diferentes','**Manual.** Confira e dê baixa no Contas a Receber'],
['Já foi recebido, total ou em parte, ou está cancelado','**Manual.** Veja se o cliente pagou duas vezes'],
['Não foi encontrado no sistema','**Manual.** Confira o número com o banco']],[50,50]);
ul('O CSV traz o motivo de cada título manual.',
'O mesmo arquivo não é importado duas vezes. Se ficaram baixas por fazer, ele reabre de onde parou.');

h1('7. Contas a Pagar');
p('Reúne os títulos de fornecedores e transportadoras, vindos das compras ou lançados na tela.');
img('cp-lista','Contas a Pagar');
p('A tela abre com os títulos pendentes e pagos em parte. Para ver os pagos ou cancelados, clique em **Limpar filtros**.');
tab(['Filtro','Para que serve'],[
['Origem Compras','Separa o pagamento antecipado do título gerado pelo XML da nota'],
['Recebimento','Mostra se a mercadoria da nota já entrou, entrou em parte ou está pendente']],[25,75]);
h2('Lançar uma conta');
ol('Clique em **Novo** e escolha **Fornecedor** ou **Transportadora**.','Informe o fornecedor, a conta financeira, a data de emissão e o valor.','Para definir o vencimento, marque **Parcelar Título** e informe as parcelas.','Preencha a nota, a duplicata e a observação e salve.');
img('cp-nova','Nova conta a pagar');
aten('Sem marcar **Parcelar Título**, a conta é gravada em uma parcela que vence na própria data de emissão.');
ul('São permitidas de 1 a 48 parcelas.','Compra internacional tem campos próprios: moeda, taxa, valor na moeda, invoice e contrato.','O botão **Pedágio** lança vários títulos de pedágio de uma vez e já abre o pagamento.');
h2('Pagar');
ol('Na linha do título, escolha **Pagar**.','Confira a data, o valor, os juros ou a multa, a forma e a conta.','No cheque, informe o número.','Confirme.');
img('cp-pagar','Pagamento de um título',560);
ul('Valor menor que o saldo é pagamento parcial, e o sistema pede confirmação.','O valor não pode passar do saldo do título.','Para pagar vários, marque os títulos e clique em **Pagar**. No fim, o sistema lista os pagos e os que falharam.');
h2('Corrigir');
tab(['Preciso','Como fazer','Regra'],[
['Desfazer um pagamento','Histórico de Pagamentos, e cancelar o pagamento','O título volta a ter saldo'],
['Mudar dados do título','Editar','Só sem pagamento'],
['Refazer as parcelas','Detalhes da Parcela, Ajustar parcelamento','A soma deve ser igual ao total. Não pode ter parcela paga'],
['Encerrar sem pagar','Cancelar Título','Só sem pagamento']],[26,40,34]);
h2('Conciliação e DDA');
ul('**Ações › Conciliação:** escolha a conta, importe o extrato e o sistema compara as saídas com os títulos de mesmo valor. Confirme em **Dar baixa**.','**Ações › Importar DDA:** lê o arquivo de boletos do banco e mostra quais já estão no Contas a Pagar. Os outros podem ser lançados dali. Se o fornecedor não existir, cadastre na própria tela.');
h2('Relatórios');
p('Em **Ações › Relatório** há os modelos Geral, Por Período, Conta Financeira, Pagas sem NF, Comprador, Centro de Custo e Grupo de Centros.');

h1('8. Crédito de fornecedor, frete e comissão');
h2('Crédito de Fornecedor');
p('Mostra os valores que a empresa tem a favor com cada fornecedor, como um adiantamento. O crédito serve para abater títulos em aberto do fornecedor e das filiais dele.');
img('credito-fornecedor','Crédito de um fornecedor e os títulos que ele pode abater');
ol('Clique no fornecedor.','Na aba **Títulos em aberto**, marque os títulos.','Em **Abater**, informe o valor. Pode ser uma parte.','Confirme a baixa.');
ul('O abatimento não movimenta banco nem caixa.','Para desfazer, abra a aba **Histórico** e estorne, com motivo. O valor volta para o crédito.','As situações são Aberto, Parcial, Consumido e Cancelado.');
h2('Nota de Conhecimento');
p('Lista os conhecimentos de frete (CT-e) e gera a conta a pagar da transportadora.');
img('cte','Conhecimentos de frete sem título');
ol('Deixe o filtro em **Sem título**.','Marque os conhecimentos.','Clique em **Gerar Conta**.','Informe a conta financeira e o vencimento. O sistema sugere 30 dias depois do conhecimento mais recente.','Confirme.');
h2('Comissão de Vendedor');
ol('Escolha o mês, o ano e, se quiser, o vendedor.','Clique em **Gerar**.','Clique em um vendedor para ver o extrato dele.');
img('comissao','Comissão dos vendedores no mês');
p('Depois de conferir, use **Fechar mês**, ou feche um vendedor só. O valor passa de "A pagar" para "Pagos". Se precisar corrigir, reabra o fechamento.');
aten('O fechamento só marca a comissão como paga. Ele não cria um título no Contas a Pagar.');

h1('9. Caixa');
p('É a tela do balcão: recebe títulos, fatura pré-pedidos e controla o dinheiro da gaveta.');
img('caixa','Caixa aberto, com os títulos encontrados de um cliente');
h2('Abrir o caixa');
ol('Clique em **Abrir caixa**.','Informe o fundo de troco. O valor sugerido é R$ 200,00.','Confirme.');
aten('Abra o caixa antes de receber. Com o caixa fechado, o recebimento é aceito, mas não entra no fechamento do dia.');
h2('Receber um título');
ol('Digite o documento, a nota, o nome ou o código do cliente e clique em **Buscar**. Os vencidos aparecem primeiro.','Escolha os títulos.','Informe a forma de pagamento, a conta financeira e o valor e clique em **Adicionar pagamento**.','Clique em **Receber e dar baixa**. Se o valor for menor que o total, o botão muda para **Receber parcial**.','Imprima o comprovante, se o cliente pedir.');
p('Os juros seguem as regras do capítulo 4.');
h2('Faturar um pré-pedido');
ol('Busque o pré-pedido ou abra a lista em **Pré-Pedidos**.','Escolha e clique em **Faturar e emitir nota**.','Depois da nota, receba o título normalmente.');
p('Se aparecer **NOTA PENDENTE**, a nota não foi autorizada. Leia o motivo, corrija e use **Reenviar**. O recebimento não fica impedido.');
h2('Suprimento e sangria');
p('**Suprimento** é a entrada de dinheiro na gaveta, para troco. **Sangria** é a retirada. As duas pedem valor e motivo.');
img('caixa-sangria','Lançamento de uma sangria',460);
p('A sangria não pode passar do dinheiro que está na gaveta. Com o caixa aberto, é possível alterar ou remover um lançamento errado.');
h2('Fechar o caixa');
ol('Clique em **Fechar caixa**.','Conte o dinheiro e informe o valor. Confira também cada forma de pagamento.','Veja a **quebra**, que é a diferença entre o esperado e o contado.','Clique em **Confirmar fechamento**.');
dica('O dinheiro esperado é: fundo de troco + recebido em dinheiro + suprimentos − sangrias.');
p('Em **Movimento**, veja e imprima o resumo de qualquer dia. Em **Minhas Faturas**, encontre as notas que você emitiu.');

h1('10. Fluxo de caixa e movimento diário');
h2('Fluxo de Caixa');
p('Mostra as entradas e as saídas de cada dia e o saldo acumulado.');
img('fluxo-caixa','Fluxo de caixa do mês');
ol('Escolha **Mensal** ou **Período**.','Informe o saldo inicial. Ele é digitado, não vem do banco.','Clique em **Consultar**.','Clique em um valor para ver os títulos que o formam.');
tab(['Mês consultado','O que aparece'],[
['Passado','O que foi realizado e o que ficou atrasado'],
['Atual','O realizado até hoje, os atrasados e a previsão dos próximos dias'],
['Futuro','Somente a previsão']],[25,75]);
p('Na lista de títulos, é possível **reagendar**. No recebimento, muda só a data prevista no fluxo.');
aten('No pagamento, reagendar muda o **vencimento** do título no Contas a Pagar.');
h2('Movimento Diário do Caixa');
p('Mostra tudo o que entrou e saiu em um dia, por conta e por forma.');
img('movimento-diario','Movimento de um dia');
ol('Informe a data. Se quiser, filtre por depósito, crédito de cliente, PIX ou conta.','Clique em **Pesquisar**.','Navegue pelas abas e use **Imprimir** ou **Excel**.');
p('As abas **01** trazem as contas cadastradas como oficiais. As abas **02** trazem as não oficiais. **Caixa Geral** junta tudo.');

h1('11. Novo Faturamento');
p('Transforma vendas em fatura, com nota fiscal e cobrança.');
img('novo-faturamento','Vendas prontas para faturar');
ol('Na lista **A faturar**, marque a venda. Para juntar várias na mesma nota, marque todas do mesmo cliente.','Clique no carrinho.','Passe pelas quatro abas: **Natureza da Nota**, **Dados da Fatura**, **Produtos** e **Cobrança e valores**.','Na cobrança, marque **Gerar cobrança**, escolha o banco, o tipo, o intervalo e a quantidade e clique em **Gerar parcelas**.','Confira os totais e clique em **Emitir e salvar**.');
h2('Regras');
ul('Cliente com CNPJ recebe **NF-e**. Cliente com CPF recebe **NFC-e**. O sistema escolhe sozinho.','As parcelas caem em dia útil e não passam de 12 meses. Pode haver um valor de entrada.','Enquanto alguém fatura uma venda, ela fica **reservada** para essa pessoa.','Desconto, acréscimo, comissão diferenciada e zerar impostos aparecem só para quem tem permissão.');
h2('Se a SEFAZ estiver fora do ar');
p('O sistema avisa e oferece **Emitir em contingência**. A nota é impressa e enviada para autorização depois. Acompanhe em Consultar Faturas até ela ficar autorizada.');
h2('Fechar venda sem nota');
p('Em **Opções › Fechar venda(s)**, a venda é encerrada de forma administrativa, sem nota. Informe o tipo e a data, que não pode ser futura. Para desfazer, abra **Fechadas** e use **Voltar venda(s)**.');

h1('12. Consultar faturas');
p('Acompanha as faturas, as notas e as cobranças. A tela abre no período **Hoje**.');
img('consulta-faturas','Consulta de faturas, com notas em várias situações');
img('fatura-acoes','Ações de uma fatura com nota autorizada',400);
h2('Nota fiscal');
tab(['Ação','Quando usar','Regra'],[
['Emitir Nota Fiscal','Nota pendente ou rejeitada','Corrija antes o que causou a rejeição'],
['Carta de Correção','Erro que não muda valor, imposto ou destinatário','Só NF-e, até 30 dias, com pelo menos 15 letras'],
['Cancelar Nota Fiscal','Nota errada, com a mercadoria ainda na empresa','NF-e em até 24 horas. NFC-e em até 30 minutos. Motivo com 15 letras'],
['Cancelar Fatura','Desfazer a venda inteira','Cancela a nota, a fatura, os títulos e a venda'],
['Estorno de NF-e','Passaram as 24 horas do cancelamento','Emite uma nota de devolução. Motivo com 15 letras'],
['Visualizar Rejeição','Ver por que a nota não foi aceita','Mostra a mensagem da SEFAZ ou o erro da emissão']],[24,38,38]);
p('O mesmo menu tem o espelho da fatura, a impressão da nota, os boletos, o recibo e o envio da nota e da cobrança por e-mail.');
h2('Cobrança');
ul('**Gerar Cobrança:** cria os títulos de uma fatura que ficou sem.','**Alterar Cobrança:** troca o banco ou as parcelas.','**Cancelar Cobrança:** pede motivo e só funciona sem nenhuma parcela paga.');
h2('Juntar faturas em uma cobrança (GP)');
p('O grupo de pagamento reúne faturas do mesmo cliente em um só conjunto de parcelas.');
ol('Marque as faturas. Todas devem ser do mesmo cliente e ter a nota autorizada.','Gere a cobrança agrupada e informe as parcelas.');
ul('Fatura que já tem cobrança própria não pode entrar em um grupo.','Depois de criado, é possível alterar o prazo, remover uma fatura ou desagrupar. O grupo precisa ficar com pelo menos 2 faturas.','Com título recebido, registrado no banco ou vencido, o grupo não pode ser desfeito.');
h2('Histórico de NF');
p('Em **Faturamento › Histórico de NF**, consulte as notas por tipo e situação, abra o PDF e envie por e-mail.');

h1('13. Devolução de compra e notas de serviço');
h2('Devolução ao fornecedor');
p('Registra a mercadoria que volta para o fornecedor. Fica em **Faturamento › Devolução**.');
img('devolucao','Devoluções de compra');
ol('Clique em **Nova Devolução** e procure a nota de entrada.','Informe a quantidade de cada produto e o motivo: Falta, Danificado, Errado, Garantia, Acordo ou Outros.','Use **Salvar** para deixar pronta ou **Salvar e emitir NF** para emitir na hora.');
tab(['Situação','O que significa'],[
['Aguardando emissão','Registrada. Falta emitir a nota'],
['NF pendente','A fatura foi criada, mas a nota ainda não foi autorizada. Use Transmitir NF'],
['NF emitida','Nota autorizada'],
['Cancelada','Devolução encerrada']],[28,72]);
p('Ao emitir, o sistema dá saída no estoque e cria um título a receber para 30 dias. Divergências apontadas no recebimento da mercadoria também entram nesta lista.');
h2('Notas de serviço prestadas');
p('São as notas que a empresa emite para os clientes. Ficam em **Notas de Serviço › Prestadas**.');
ol('Clique em **Nova nota**.','Escolha entre emitir a nota ou apenas lançar uma que já existe.','Informe o cliente, o serviço, a descrição e o valor. Confira o ISS e as retenções.','Confirme e use **Gerar títulos** para criar a cobrança.');
ul('**Buscar no portal** traz as notas emitidas fora do sistema. Escolha quais importar ou ignorar.','A nota não pode ser cancelada se algum título dela já foi recebido.');
h2('Notas de serviço tomadas');
p('São as notas emitidas pelos prestadores contra a empresa.');
img('nfse-tomadas','Notas tomadas que ainda não têm título');
ol('Clique em **Buscar no portal** para trazer as notas novas.','Na linha da nota, clique em **Gerar título**.','Confira o fornecedor, encontrado pelo CNPJ. Se não existir, cadastre na hora.','Informe as parcelas, que devem somar o **valor líquido**, e confirme.');
aten('O título é gerado só pelo valor líquido. Os impostos retidos na nota precisam ser lançados à parte no Contas a Pagar.');

h1('14. Arquivos, avisos e permissões');
h2('Arquivos');
p('São os cadastros de apoio, em **Financeiro › Arquivos**.');
tab(['Cadastro','Para que serve'],[
['Compradores','Pessoas ligadas às compras, usadas no Contas a Pagar'],
['Centro de Custos','Agrupa receitas e despesas nos relatórios'],
['CFOP e UF','Códigos fiscais e dados dos estados'],
['Bancos Centrais e Agências','Bancos e agências usados pelas contas'],
['Contas Bancárias','Contas da empresa. O campo Oficial define a aba do Movimento Diário'],
['Operador Caixa','Liga cada usuário à conta em que recebe. Também bloqueia e desbloqueia'],
['Serviços','Serviços usados na nota de serviço']],[30,70]);
h2('Avisos e o que fazer');
tab(['Aviso','O que fazer'],[
['Você deve sempre amortizar o juros','Lance primeiro os juros, ou peça a isenção a quem tem permissão'],
['Informe a conta do operador','Peça para ligar o seu usuário a uma conta em Arquivos › Operador Caixa'],
['Título de outro cliente','Receba um cliente de cada vez'],
['Emissão de boleto está suspensa para este banco','Escolha outro banco'],
['Sangria maior que o dinheiro em caixa','Confira o saldo da gaveta e diminua o valor'],
['NOTA PENDENTE','Leia o motivo, corrija e reenvie a nota'],
['Fatura já possui cobrança gerada','Use Alterar Cobrança em vez de gerar outra'],
['Só é possível selecionar faturas do mesmo cliente','Agrupe somente faturas do mesmo cliente'],
['Venda ... em uso por ...','Aguarde ou combine com quem está faturando'],
['Devolução de compra aguardando NF','Abra Faturamento › Devolução e emita a nota']],[48,52]);
h2('Atalhos');
tab(['Tecla','Onde','Ação'],[
['Enter','Campos de busca','Pesquisar'],
['Enter','Valor do pagamento, no Caixa e no recebimento','Adicionar o pagamento'],
['Esc','Contas a Pagar','Fechar a janela aberta']],[18,48,34]);
h2('Permissões do módulo, para quem cuida dos acessos',{so:'acessos'});
tab(['Tela','Ações que podem ser liberadas em Perfis e Usuários'],[
['Contas a Receber','Dar Baixa, Retirar Baixa, Baixar Juros, Liberar juros, Cancelar Título, Cancelar comprovante, Importar Cartão, Conciliação, Estornar conciliação, A Identificar, Crédito Temporário'],
['Contas a Pagar','Pagar, Pagar em lote, Cancelar Título, Cancelar pagamento, Ajustar parcelamento, Pedágio, Conciliação, Importar DDA, Cadastrar fornecedor'],
['Caixa','Abrir caixa, Suprimento, Sangria, Editar/Remover movimento, Fechar caixa, Faturar e emitir nota, Reenviar nota, Receber / dar baixa, Liberar juros'],
['Remessa','Gerar Remessa, Processar baixas automáticas'],
['Crédito de Fornecedor','Confirmar baixa (usar crédito), Estornar'],
['Nota de Conhecimento','Gerar Conta'],
['Comissão de Vendedor','Fechar mês / vendedor, Abrir mês / vendedor'],
['Novo Faturamento','Emitir e salvar, Gerar parcelas, Desconto/Acréscimo, Zerar IPI/ICMS/Substituição, Comissão diferenciada, Fechar vendas, Voltar vendas'],
['Consultar Faturas','Emitir Nota Fiscal, Cancelar Nota Fiscal, Cancelar Fatura, Carta de Correção, Gerar, Cancelar e Alterar Cobrança, Estorno de NF-e, ações do GP'],
['Notas de Serviço','Emitir NFS-e, Gerar títulos, Cancelar nota, Importar, Gerar título a pagar']],[26,74],{so:'acessos'});
tab(['Código','Permite'],[
['FDGE','Ver o dashboard financeiro completo'],
['FDCR / FDCP / FDCX / FDFT','Ver só a parte de receber / pagar / caixa / faturamento'],
['LIBERAR_JUROS','Reduzir ou isentar juros no Caixa'],
['REL_DIARIO_AVISTA','Relatório Títulos Diário à Vista, no Caixa'],
['CONSULTA_FATURA_CAIXA','Consultar as próprias faturas pelo Caixa'],
['CLI_FIN / CLI_FIN_RES','Analisar pedidos e liberar crédito temporário']],[34,66],{so:'acessos'});

},
};
