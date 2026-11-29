"""
Tradução das permissões do Delphi (DBPERMISSOES / DBUSUARIO, S/N) para as ações do catálogo
novo (acs_acao: tela_path + chave). Base: aba "Delphi → Web" da planilha revisada
(documentacao/Permissoes_Acessos_Levantamento.xlsx), só as linhas com Decisão "Aceitar".

Formato: 'FLAG': ['<tela_path>:<chave>,<chave>', ...]. '*' = todas as ações da tela,
menos as de teste (TESTE). Uma ação 'planejada' (existe_na_tela = false) pode ser
atribuída: passa a valer quando a tela existir.

REGRAS_PERFIL: proposta para as ações que só existem no web (o Delphi não tinha como
dar). Para revisão do usuário no ensaio; nada disso é do Delphi.
"""

CV = '/vendas/centralVendasV2'
NF = '/faturamento/novoFaturamento'
CF = '/faturamento/consultaFatura'
CR = '/admin/financeiro/contasAReceber'
CP = '/admin/financeiro/contasAPagar'
REQ = '/compras/requisicoes-compra'
OC = '/compras/ordens-compra'
ENT = '/compras/entradas'
XML = '/compras/entrada-xml/importar-nfe'
EMBX = '/compras/entrada-xml/embarque'
PROD = '/admin/cadastros/produtos'
CLI = '/admin/cadastros/clientes'

# Ações de teste: nunca por "*"; só por regra explícita (TI).
TESTE = {(XML, 'resetar-nfe-teste'), ('/compras/importacao', 'excluir')}

FLAG_ACOES = {
    # ---------------- Vendas
    # No Delphi quem vende escolhe qualquer operação; decisão de 28/11: só "Venda" (1).
    # As outras vão por perfil, conforme o uso real em 2026 (OPERACOES, abaixo).
    'VEN_NV': [f'{CV}:ver,incluir,editar,finalizar-venda,salvar-orcamento,compartilhar-orcamento,operacao-1',
               '/vendas/dashboard:ver'],
    'VEN_AC': [f'{CV}:cancelar-venda,editar-venda-finalizada,remover-item-venda-finalizada'],
    'VEN_VDO': [f'{CV}:trocar-vendedor'],
    # Delphi: Estoque › Liberar documento / Entrega de pedidos -> painel de recebimento do web.
    'VEN_LIB': ['/vendas/operacional/recebimento:ver,imprimir,dar-baixa'],
    'VEN_IMP': [f'{CV}:imprimir,exportar'],
    'VEN_PCP': [f'{CV}:alterar-preco-do-item'],
    'VEN_BPR': [f'{CV}:alterar-preco-do-item,vender-abaixo-da-tabela-sem-bloqueio'],
    'VEN_BPRBALCAO': [f'{CV}:alterar-preco-do-item'],
    'VEN_DEM': [f'{CV}:nao-gerar-demanda'],
    'VEN_DESB': [f'{CV}:desbloquear-venda,liberar-venda,nao-autorizado'],
    'PRE_AL': [f'{CV}:editar'],
    'ORC_NV': [f'{CV}:ver,incluir,salvar-orcamento'],
    'ORC_IMP': [f'{CV}:imprimir'],
    'ORC_CONS': [f'{CV}:ver,editar,excluir'],
    'SAI_USC': [f'{CV}:operacao-7'],
    'PROD_CUSTO': [f'{CV}:ver-custo-margem-do-item', f'{PROD}:analise-de-margem-de-preco'],
    'GAR_PROD': ['/vendas/garantias:*'],
    # ---------------- Faturamento
    'FAT_NV': [f'{NF}:ver,incluir,emitir-e-salvar,gerar-parcelas,fechar-vendas,voltar-vendas',
               f'{CF}:ver,emitir-nota-fiscal,gerar-cobranca,alterar-cobranca,fechar-fatura,alterar-fatura',
               '/faturamento/historicoNF:ver,imprimir'],
    'FAT_CAN': [f'{CF}:cancelar-nota-fiscal,cancelar-fatura,cancelar-cobranca,estorno-de-nf-e,emitir-nota-di-devolucao'],
    'FAT_CAN_EXT': [f'{CF}:cancelar-nota-fiscal'],
    'FAT_REL': [f'{CF}:ver,imprimir,exportar', '/faturamento/historicoNF:ver,imprimir'],
    'DOC_INT': [f'{NF}:nota-avulsa-de-entrada,nota-avulsa-de-saida'],
    # ---------------- Cadastros
    'CAD_CLI': [f'{CLI}:ver', '/admin/cadastros/creditoTemporario:ver'],
    'CLI_FIN': [f'{CLI}:incluir,editar,exportar,mudar-classe-de-pagamento,alterar-banco-de-cliente,'
                'exportar-excel-titulos,credito-temporario', '/admin/cadastros/creditoTemporario:*'],
    'CLI_FIN_RES': [f'{CLI}:editar,mudar-classe-de-pagamento,alterar-banco-de-cliente'],
    'CLI_COM': [f'{CLI}:incluir,editar'],
    'CLI_LIB': [f'{CLI}:editar'],
    'CAD_PROD': [f'{PROD}:ver,incluir,editar,exportar,imprimir,alteracao-em-massa,alterar-campos-lista,'
                 'substituir-produto,desativar-ativar-selecionados', '/admin/cadastros/refFabrica:ver,incluir,editar'],
    'EXC_PRO': [f'{PROD}:excluir', '/admin/cadastros/refFabrica:excluir'],
    'ALT_PROD_PC': [f'{PROD}:margem-de-preco,alterar-margem-em-lote,atualizar-custo-da-mercadoria,'
                    'analise-de-margem-de-preco,exportar-tabela-de-preco', '/admin/cadastros/preco:*'],
    'ALT_REF': [f'{PROD}:editar'],
    'ALT_CLASS': ['/admin/cadastros/classificacaoFiscal:*'],
    'CAD_MAR': ['/admin/cadastros/marcas:ver,incluir,editar,bloquear-desbloquear-preco'],
    'EXC_MARCA': ['/admin/cadastros/marcas:excluir'],
    'CAD_GPP': ['/admin/cadastros/grupoDeProdutos:ver,incluir,editar'],
    'EXC_GPRO': ['/admin/cadastros/grupoDeProdutos:excluir'],
    'CAD_GPF': ['/admin/cadastros/gruposFuncao:ver,incluir,editar'],
    'EXC_GPROF': ['/admin/cadastros/gruposFuncao:excluir'],
    'CAD_VDO': ['/admin/cadastros/vendedores:*'],
    'CAD_FOR': ['/admin/cadastros/fornecedores:*'],
    'CAD_TRANS': ['/admin/cadastros/transportadora:*'],
    'CAD_OPE': ['/admin/cadastros/operadoras:*'],
    'ARM_NV': ['/admin/cadastros/armazens:*', '/admin/cadastros/locais:*'],
    'LOC_PROD': ['/admin/cadastros/locacoes:*'],
    'CAD_PAR': ['/admin/configuracoes/parametros:ver', '/admin/configuracoes/vendas:ver',
                '/admin/configuracoes/orcamento:*', '/admin/cadastros/dadosEmpresa:ver,editar',
                '/admin/cadastros/smtp:*'],
    'CAD_USR': ['/admin/controleAcesso/usuarios:*', '/admin/controleAcesso/filiais:ver'],
    'ADM_PERF': ['/admin/controleAcesso/perfis:*', '/admin/controleAcesso/telas:*',
                 '/admin/controleAcesso/funcoes:*', '/admin/controleAcesso/filiais:*',
                 '/admin/controleAcesso/usuarios:*'],
    'CAD_CCUS': ['/financeiro/arquivos/centrosCusto:*'],
    'CAD_CBAN': ['/financeiro/arquivos/contasBancarias:*', '/financeiro/arquivos/operadorCaixa:*',
                 '/admin/cadastros/contaFinanceira:*'],
    'CAD_BAN': ['/financeiro/arquivos/bancosCentrais:*', '/financeiro/arquivos/agencias:*',
                '/financeiro/arquivos/cfop:*', '/financeiro/arquivos/uf:*', '/admin/cadastros/bancos:*',
                '/admin/cadastros/cfop:*'],
    # ---------------- Financeiro
    'CON_PG': [f'{CP}:*', '/admin/financeiro/creditoFornecedor:*', '/admin/financeiro/notasServicoTomadas:*',
               '/admin/financeiro/faturar:*', '/admin/financeiro/dashboard:ver'],
    'CON_REC': [f'{CR}:ver,incluir,editar,exportar,imprimir,dar-baixa,retirar-baixa,cancelar-titulo,'
                'cancelar-avulso-em-lote,cancelar-comprovante-estornar,importar-cartao,conciliacao,'
                'estornar-conciliacao,a-identificar,credito-temporario',
                '/admin/fluxoCaixa:*', '/admin/caixaDiario:*', '/admin/previstoRecebido:*',
                '/admin/financeiro/relatorio-cartao:ver', '/admin/financeiro/remessa:*',
                '/admin/financeiro/dashboard:ver'],
    'CON_LIB': [f'{CR}:liberar-juros,baixar-juros,baixar-juros-em-lote'],
    'LIB_SOL_ALT_TITULO': [f'{CR}:editar'],
    'REL_CTRL': [f'{CR}:imprimir,exportar'],
    # ---------------- Compras
    'PED_NV': [f'{REQ}:ver,incluir,editar,exportar,imprimir,nova-requisicao,submeter,submeter-selecionadas',
               f'{OC}:ver,exportar,imprimir', '/comprador/historicoCompra:ver', '/compras/dashBoard:ver',
               '/compras/unidades:ver'],
    'GER_REQ': [f'{REQ}:cancelar', f'{OC}:incluir,editar,substituir-item,fechar-item,baixar-pendencia,cancelar-ordem'],
    'APR_REQ': [f'{REQ}:aprovar,reprovar,aprovar-selecionadas,reprovar-selecionadas'],
    'FIN_REQ': [f'{REQ}:budget', f'{OC}:pagamento-antecipado'],
    'PRE_CHEG': [f'{OC}:ver'],
    'ENT_NV': [f'{ENT}:ver,incluir,exportar,imprimir,gerar-entrada', '/entrada/recebimento:*', '/alocacao:*'],
    'ALT_ENT': [f'{ENT}:reabrir-entrada'],
    'CONF_ENT': [f'{ENT}:confirmar-preco'],
    'CANC_ENT': [f'{ENT}:cancelar-entrada'],
    'ADM_ENTRADA': [f'{ENT}:confirmar-sem-custo,reabrir-entrada,cancelar-entrada'],
    'XML_ENT': [f'{XML}:ver,incluir,exportar,upload-xml,reabrir-associacao,habilitar-rateio',
                f'{EMBX}:ver,incluir,editar,importar-xml',
                '/compras/embarque:ver,incluir,editar,exportar,embarcar,excluir-fatura-s,enviar'],
    'XML_GER_ENT': [f'{XML}:excluir,gerar-entrada,gerar-entrada-linha,gerar-cobranca,gerar-parcelas',
                    f'{EMBX}:excluir,excluir-embarque,gerar-pedido,gerar-entradas', '/compras/embarque:excluir'],
    'TRANSF_ENT': ['/admin/financeiro/transferencia:ver'],
    'ALT_TRANSF': ['/admin/financeiro/transferencia:gerar-transferencia'],
    # ---------------- Estoque
    'ACE_EST': ['/admin/estoque:ver'],
    'TRANSF_ARM': [f'{PROD}:transferir-armazem,transferencia-de-armazem-massa'],
    'CONF_EST': [f'{ENT}:confirmar-estoque', '/alocacao:*'],
    'TRANSF_REF': ['/admin/estoque:ver,transferencia-de-referencia'],
    # ---------------- Relatórios: REL libera os gerenciais que o Delphi não controla por usuário;
    # os 17 controlados vêm de DBRELATORIOUSUARIO(_PERFIL) (RELATORIO_DELPHI abaixo).
    'REL': ['@gerenciais-livres'],
}

# Flags aceitas que não têm ação no web (ficam registradas no relatório do ensaio).
SEM_ACAO = {
    'STUSR': 'vira o campo "bloqueado" do usuário',
    'NESTOCADO': 'o web não tem a ação "vender item não estocado"',
    'MAR_GM': 'restrição de dados (marca GM), não de tela',
    'FAT_PROD': 'nenhum perfil usa; sem ação equivalente',
}

# DBRELATORIO.CODREL -> slug do relatório gerencial no web.
RELATORIO_DELPHI = {
    '01': 'cautelasAberto', '02': 'produtosNE', '03': 'listagemVendas', '04': 'produtosPromocao',
    '05': 'rankingVendedores', '06': 'comissaoCliente', '07': 'resumoDocumentos', '08': 'vendasTelemarketing',
    '09': 'analiseFaturamento', '10': 'analiseFaturamentoTele', '11': 'analiseVendas',
    '12': 'analiseCompraVendas', '13': 'cmv', '14': 'faturamento2Vendedor', '15': 'projetarVendas',
    '16': None,  # Inventário de Estoque: não existe no web
    '17': 'pendenciaProdutos',
}

# Proposta para ações que só existem no web. perfil (nome do Delphi) -> lista no mesmo formato.
TI_TUDO = ['@tudo', f'{XML}:resetar-nfe-teste', '/compras/importacao:excluir']
FISCAL = [f'{CF}:emitir-nota-fiscal,cancelar-nota-fiscal,carta-de-correcao,estorno-de-nf-e,emitir-nota-di-devolucao',
          '/faturamento/historicoNF:*', f'{NF}:zerar-ipi-icms-substituicao',
          '/admin/legislacao/legislacaoIcmsst:*', '/admin/legislacao/legislacaoNcm:*',
          '/admin/legislacao/legislacaoSignatario:*', '/admin/cadastros/classificacaoFiscal:*',
          '/admin/cadastros/cfop:*', '/admin/cadastros/tiposOperacaoFiscal:*',
          '/admin/financeiro/notasServico:*', '/admin/financeiro/notasServicoTomadas:*']
FATURAR = [f'{CF}:carta-de-correcao,gerar-cobranca-agrupada-gp,alterar-prazo-gp,remover-fatura-gp,desagrupar-gp',
           f'{NF}:desconto-acrescimo-na-fatura', '/compras/devolucao:ver,imprimir,emitir-nf-de-devolucao,transmitir-nf']
COMPRAS = ['/compras/importacao:ver,incluir,editar,imprimir,revisar-custos',
           '/compras/importacao/gerar-entrada:ver,calcular-custos', '/compras/devolucao:ver,incluir,gerar-pre-pedido']
COMPRAS_GER = ['/compras/importacao:ver,incluir,editar,imprimir,revisar-custos,emitir-nota,gerar-entrada-confirmar-preco',
               '/compras/importacao/gerar-entrada:*', '/compras/devolucao:*', '/gerenciamento/produtos/kickback:ver']
LOGISTICA = ['/vendas/conferencia:ver', '/vendas/separacao:ver', '/vendas/operacional/tv:ver',
             '/vendas/conferidos:ver', '/vendas/operacional/recebimento:ver']
LOGISTICA_SUP = LOGISTICA + ['/vendas/operacional/recebimento:*']
CAIXA = ['/admin/financeiro/caixa:ver,exportar,imprimir,abrir-caixa,suprimento,sangria,editar-remover-movimento,'
         'fechar-caixa,faturar-e-emitir-nota,reenviar-nota,receber-dar-baixa', '/admin/financeiro/relatorio-cartao:ver']
COMERCIAL_GER = ['/vendas/promocoes:*', '/admin/financeiro/comissao:ver,exportar,imprimir', '/vendas/dashboard:ver',
                 f'{CV}:desc-a-vista,tipo-de-movimentacao,renomear-descricao-do-item']
VENDEDOR = [f'{CV}:desc-a-vista', '/vendas/promocoes:ver']

# Operações de venda além da 1, por perfil (uso real no Delphi em 2026: 2/3 VENDEDOR INTERNO;
# 4 SUPERVISOR 2.441 e DIRETORIA; 5 DIRETORIA 1.943, COMPRADOR(ES) 1.804, SUPERVISOR 130,
# GERENTE DE COMPRAS 81; 8 COMPRADOR 2). A 7 vem de SAI_USC.
OP = lambda *n: [f'{CV}:' + ','.join(f'operacao-{i}' for i in n)]
OPERACOES = {
    'VENDEDOR INTERNO': OP(2, 3),
    'SUPERVISOR VENDAS': OP(2, 3),
    'GERENTE COMERCIAL': OP(2, 3),
    'SUPERVISOR': OP(4, 5),
    'GERENTE LOGISTICA': OP(4, 5),
    'GARANTIA': OP(4),
    'VENDEDOR GARANTIA': OP(4),
    'COMPRADOR': OP(5, 6, 8),
    'COMPRADOR 2': OP(5, 6, 8),
    'GRUPO MBB': OP(5, 6, 8),
    'GERENTE DE COMPRAS': OP(5, 6, 8),
    'DIRETORIA': OP(2, 3, 4, 5, 6, 8),
    'GERENTE': OP(2, 3, 4, 5, 6, 8),
}

# Decisão de 28/11: NÃO manter estes pontos herdados do Delphi. Sai do perfil E do usuário
# (não vira exceção). Chave: nome do perfil ou 'setor:<SETOR>'.
LOC_SO_VER = ['/admin/cadastros/locacoes:incluir,editar,excluir']
PROD_SO_VER = [f'{PROD}:incluir,editar,excluir,alterar-campos-lista,substituir-produto,alteracao-em-massa,'
               'desativar-ativar-selecionados', '/admin/cadastros/refFabrica:incluir,editar,excluir']
REMOVER_PERFIL = {
    'setor:COMERCIAL': LOC_SO_VER,      # vendedor não mexe em locação de produto
    'setor:FERRAMENTAS': LOC_SO_VER,
    'ESTOQUE NIVEL 1': PROD_SO_VER,      # estoque não cadastra/altera produto
    'ESTOQUE NIVEL 2': PROD_SO_VER,
    'CONSULTA2': PROD_SO_VER,
}

REGRAS_PERFIL = {
    'GERENTE DE TI': TI_TUDO,
    'DESENVOLVIMENTO': TI_TUDO,
    'SUPORTE': ['@ver-tudo'],
    'DIRETORIA': ['@ver-tudo', '@relatorios-todos'] + COMERCIAL_GER + COMPRAS_GER,
    'GERENTE': ['@ver-tudo', '@relatorios-todos'],
    'SETOR FISCAL': FISCAL,
    'CONTABILIDADE': FISCAL,
    'FATURAR': FATURAR,
    'FATURAR2': FATURAR,
    'CAIXA': CAIXA,
    'GERENTE FINANCEIRO': CAIXA + ['/admin/financeiro/caixa:liberar-juros', '/admin/financeiro/comissao:*',
                                   '/admin/financeiro/notasServico:*'],
    'CONTAS A RECEBER 2': ['/admin/financeiro/notasServico:ver,imprimir'],
    'ANALISE DE CREDITO': ['/admin/cadastros/creditoTemporario:*'],
    'COMPRADOR': COMPRAS,
    'COMPRADOR 2': COMPRAS,
    'GRUPO MBB': COMPRAS,
    'GERENTE DE COMPRAS': COMPRAS_GER,
    'SUPERVISOR VENDAS': COMERCIAL_GER,
    'GERENTE COMERCIAL': COMERCIAL_GER,
    'G MBB VENDA': COMERCIAL_GER,
    'VENDEDOR INTERNO': VENDEDOR,
    'VENDEDOR EXTERNO': VENDEDOR,
    'VENDEDOR': VENDEDOR,
    'ASSISTENTE COMERCIAL': VENDEDOR,
    'ESTOQUE NIVEL 1': LOGISTICA,
    'ESTOQUE NIVEL 2': LOGISTICA,
    'ENTRADA': LOGISTICA,
    'CONSULTA2': LOGISTICA,
    'GARANTIA': LOGISTICA,
    'SUPERVISOR': LOGISTICA_SUP,
    'GERENTE LOGISTICA': LOGISTICA_SUP,
}

# Tela /admin/acessos (migration 109): administração do modelo novo. TI recebe por @tudo.
ACESSOS_ADM = ['/admin/acessos:ver,editar-perfis,editar-usuarios,ativar-acesso-novo']
REGRAS_PERFIL['DIRETORIA'] = REGRAS_PERFIL['DIRETORIA'] + ACESSOS_ADM
REGRAS_PERFIL['SUPORTE'] = REGRAS_PERFIL['SUPORTE'] + ['/admin/acessos:ver,editar-usuarios,ativar-acesso-novo']

for _p, _ops in OPERACOES.items():
    REGRAS_PERFIL[_p] = REGRAS_PERFIL.get(_p, []) + _ops
