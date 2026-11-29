"""
Gera migrations/108_acessos_catalogo.sql (catálogo de ações do modelo novo de acessos)
a partir da planilha revisada documentacao/Permissoes_Acessos_Levantamento.xlsx.

    python scripts/acessos/gerar_catalogo_acoes.py <planilha.xlsx> <tb_telas.json> <saida.sql>

tb_telas.json: lista [{CODIGO_TELA, PATH_TELA, NOME_TELA}] de db_manaus.tb_telas (usada para
abrir o grupo "Gerenciais" nos 47 relatórios).

Regras (planilha, aba "Ações por tela"):
- Decisão final = coluna Decisão; em branco, vale a Sugestão.
- Entra no catálogo quem tem decisão final "Sim".
- "Não (planejado)" em "Existe na tela" vira existe_na_tela = false.
- Algumas ações com decisão "Não" já são conferidas hoje por sigla de função; para não
  tirar o acesso de ninguém, a sigla passa a vir do "Ver" da tela (SIGLAS_PELO_VER).
"""
import json
import re
import sys
import unicodedata

import openpyxl

PADRAO = {'Ver': 'ver', 'Incluir': 'incluir', 'Editar': 'editar',
          'Excluir': 'excluir', 'Exportar': 'exportar', 'Imprimir': 'imprimir'}

# sigla de hoje -> [(tela, nome da ação)]: o usuário recebe a sigla se tiver qualquer uma.
SIGLAS = {
    'APROVAR_ORDENS_COMPRA': [('Requisições de Compra', 'Aprovar')],
    'SUBMETER_REQUISICOES_COMPRA': [('Requisições de Compra', 'Submeter')],
    'CANCELAR_REQUISICOES_COMPRA': [('Requisições de Compra', 'Cancelar')],
    'CANCELAR_PROPRIAS_REQUISICOES': [('Requisições de Compra', 'Nova Requisição')],
    'DBV': [('Central de Vendas', 'Desbloquear Venda')],
    'EVF': [('Central de Vendas', 'Editar Venda (finalizada)')],
    'EV': [('Central de Vendas', 'Trocar vendedor')],
    'MPV': [('Central de Vendas', 'Alterar preço do item')],
    'BPV': [('Central de Vendas', 'Vender abaixo da tabela sem bloqueio')],
    'PVO': [('Central de Vendas', 'Salvar Orçamento')],
    'RIV': [('Central de Vendas', 'Renomear descrição do item')],
    'TMO': [('Central de Vendas', 'Tipo de movimentação')],
    'VDM': [('Central de Vendas', 'Não gerar demanda')],
    'CLI_FIN': [('Clientes', 'Exportar Excel (títulos)')],
    'CLI_FIN_RES': [('Clientes', 'Mudar Classe de Pagamento')],
    'LIBERAR_JUROS': [('Caixa', 'Liberar juros'), ('Contas a Receber', 'Liberar juros')],
}
# Decididas como "não é permissão", mas hoje conferidas por sigla: a sigla vem do Ver da tela.
SIGLAS_PELO_VER = {
    'CONSULTA_FATURA_CAIXA': 'Caixa',
    'REL_DIARIO_AVISTA': 'Caixa',
}


def slug(txt):
    t = unicodedata.normalize('NFKD', txt).encode('ascii', 'ignore').decode().lower()
    t = re.sub(r'[^a-z0-9]+', '-', t).strip('-')
    return t[:80]


def q(v):
    return 'NULL' if v is None else "'" + str(v).replace("'", "''") + "'"


def main(planilha, telas_json, saida):
    wb = openpyxl.load_workbook(planilha, read_only=True)
    ws = wb['Ações por tela']
    telas = json.load(open(telas_json, encoding='utf-8'))
    gerenciais = sorted((t for t in telas if t['PATH_TELA'].startswith('/relatorios/gerenciais/')),
                        key=lambda t: t['NOME_TELA'])

    acoes = []          # dicts
    por_nome = {}       # (tela, nome) -> (path, chave)
    ver_da_tela = {}    # tela -> (path, 'ver')
    ordem = 0
    for r in ws.iter_rows(min_row=2, values_only=True):
        modulo, tela, path, tipo, nome, existe, oque, _onde, _arq, sug, _mot, dec = r[:12]
        if not tela:
            continue
        ordem += 1
        final = dec or sug
        if final != 'Sim':
            continue
        if tipo == 'Padrão':
            chave = PADRAO[nome]
        else:
            m = re.match(r'Operação: .*\((\d+)\)$', nome)
            chave = f'operacao-{m.group(1)}' if m else slug(nome)
        base = dict(modulo=modulo, tipo='PADRAO' if tipo == 'Padrão' else 'ESPECIFICA', nome=nome,
                    chave=chave, descricao=oque, ordem=ordem,
                    existe=not str(existe).startswith('Não'))
        if path == '/relatorios/gerenciais/*':
            for i, t in enumerate(gerenciais):
                nome_rel = t['NOME_TELA'].replace('Relatórios - Gerenciais - ', '')
                acoes.append(dict(base, path=t['PATH_TELA'], tela=nome_rel, ordem=ordem * 100 + i))
            continue
        a = dict(base, path=path, tela=tela)
        acoes.append(a)
        por_nome.setdefault((tela, nome), (path, chave))
        if chave == 'ver':
            ver_da_tela[tela] = (path, 'ver')

    # chaves repetidas na mesma tela (Requisições e Ordem de Compra usam o mesmo componente)
    vistos, unicas = set(), []
    for a in acoes:
        k = (a['path'], a['chave'])
        if k in vistos:
            continue
        vistos.add(k)
        unicas.append(a)

    siglas = []
    for sigla, alvos in SIGLAS.items():
        for tela, nome in alvos:
            if (tela, nome) not in por_nome:
                raise SystemExit(f'sigla {sigla}: ação não encontrada no catálogo: {tela} / {nome}')
            siglas.append((sigla,) + por_nome[(tela, nome)])
    for sigla, tela in SIGLAS_PELO_VER.items():
        siglas.append((sigla,) + ver_da_tela[tela])

    out = [
        '-- 108_acessos_catalogo.sql  (28/11/2026)',
        '-- Catálogo de ações do modelo novo de acessos, gerado por',
        '-- scripts/acessos/gerar_catalogo_acoes.py a partir da planilha revisada',
        '-- documentacao/Permissoes_Acessos_Levantamento.xlsx. NÃO editar à mão: gerar de novo.',
        '-- Idempotente (upsert por tela_path + chave). Não desativa ações que saírem da planilha.',
        f'-- {len(unicas)} ações, {len(siglas)} ligações de sigla.',
        '',
        'SET search_path TO db_manaus;',
        '',
        'INSERT INTO acs_acao (tela_path, tela_nome, modulo, chave, nome, tipo, descricao, ordem, existe_na_tela) VALUES',
    ]
    linhas = [
        f"  ({q(a['path'])}, {q(a['tela'])}, {q(a['modulo'])}, {q(a['chave'])}, {q(a['nome'])}, "
        f"{q(a['tipo'])}, {q(a['descricao'])}, {a['ordem']}, {'true' if a['existe'] else 'false'})"
        for a in unicas
    ]
    out.append(',\n'.join(linhas))
    out += [
        'ON CONFLICT (tela_path, chave) DO UPDATE SET',
        '  tela_nome = EXCLUDED.tela_nome, modulo = EXCLUDED.modulo, nome = EXCLUDED.nome,',
        '  tipo = EXCLUDED.tipo, descricao = EXCLUDED.descricao, ordem = EXCLUDED.ordem,',
        '  existe_na_tela = EXCLUDED.existe_na_tela, atualizado_em = now();',
        '',
        'INSERT INTO acs_sigla_legada (sigla, acao_id)',
        'SELECT v.sigla, a.id FROM (VALUES',
        ',\n'.join(f'  ({q(s)}, {q(p)}, {q(c)})' for s, p, c in siglas),
        ') AS v (sigla, tela_path, chave)',
        'JOIN acs_acao a ON a.tela_path = v.tela_path AND a.chave = v.chave',
        'ON CONFLICT DO NOTHING;',
        '',
    ]
    open(saida, 'w', encoding='utf-8', newline='\n').write('\n'.join(out))
    mods = {}
    for a in unicas:
        mods[a['modulo']] = mods.get(a['modulo'], 0) + 1
    print(len(unicas), 'ações;', len({a['path'] for a in unicas}), 'telas;', len(siglas), 'siglas;',
          sum(1 for a in unicas if not a['existe']), 'planejadas')
    print(mods)


if __name__ == '__main__':
    main(*sys.argv[1:4])
