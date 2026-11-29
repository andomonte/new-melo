"""
Ensaio da importação de acessos do Delphi para o modelo novo (acs_*). NÃO grava no banco.

    python scripts/acessos/ensaio_importacao.py <delphi_acessos.json> <web_acessos.json> \
        <planilha_levantamento.xlsx> <saida_revisao.xlsx> <saida_plano.json>

Entradas: extrair_delphi.cjs, extrair_web.cjs e a planilha revisada (perfis a importar,
permissões aceitas). Tradução: mapa_delphi_acoes.py.

Saídas:
- planilha de revisão (perfis, ações por perfil com a origem, regras propostas, usuários,
  exceções, pendências);
- plano JSON, que a gravação (etapa seguinte) aplica tal como está.

Regras:
- Perfil = permissões S do perfil no Delphi (só as aceitas), + relatórios do perfil
  (DBRELATORIOUSUARIO_PERFIL), + regra proposta do web (REGRAS_PERFIL).
- Usuário: no Delphi vale o que está gravado no próprio usuário (DBUSUARIO e
  DBRELATORIOUSUARIO). O que difere do perfil vira exceção PERMITIR/NEGAR.
- Código Delphi do usuário: só tb_user_perfil.codusr_delphi (tb_login_user.codusr tem códigos
  do próprio web, 1002–1017, de usuários de teste). Sem ele, o ensaio só SUGERE pelo nome e o
  usuário fica fora da gravação.
"""
import collections
import json
import sys

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

sys.path.insert(0, __import__('os').path.dirname(__file__))
from mapa_delphi_acoes import (FLAG_ACOES, REGRAS_PERFIL, RELATORIO_DELPHI, REMOVER_PERFIL, SEM_ACAO,  # noqa: E402
                               TESTE)

CODIGOS_CONFIRMADOS = json.load(open(__import__('os').path.join(__import__('os').path.dirname(__file__),
                                                                 'codigos_confirmados.json'), encoding='utf-8'))

GER = '/relatorios/gerenciais/'
PADRAO_REL = ('ver', 'exportar', 'imprimir')


def carregar(delphi_json, web_json, planilha):
    d = json.load(open(delphi_json, encoding='utf-8'))
    w = json.load(open(web_json, encoding='utf-8'))
    wb = openpyxl.load_workbook(planilha, read_only=True)
    aceitas = {r[0] for r in wb['Delphi → Web'].iter_rows(min_row=2, values_only=True) if r[0] and r[12] == 'Aceitar'}
    perfis_plan = {}
    for r in wb['Perfis Delphi'].iter_rows(min_row=2, values_only=True):
        if r[0]:
            perfis_plan[str(r[0]).zfill(4)] = dict(setor=r[2], importar=r[6], novo_nome=r[7])
    return d, w, aceitas, perfis_plan


class Catalogo:
    def __init__(self, acoes):
        self.acoes = acoes
        self.por_chave = {(a['tela_path'], a['chave']): a for a in acoes}
        self.por_tela = collections.defaultdict(list)
        for a in acoes:
            self.por_tela[a['tela_path']].append(a)
        self.erros = set()

    def expandir(self, specs):
        out = set()
        for s in specs:
            if s == '@tudo':
                out |= {k for k in self.por_chave if k not in TESTE}
            elif s == '@ver-tudo':
                out |= {k for k in self.por_chave if k[1] == 'ver'}
            elif s == '@relatorios-todos':
                out |= {k for k in self.por_chave if k[0].startswith(GER)}
            elif s == '@gerenciais-livres':
                controlados = {GER + v for v in RELATORIO_DELPHI.values() if v}
                out |= {k for k in self.por_chave if k[0].startswith(GER) and k[0] not in controlados
                        and k[1] in PADRAO_REL}
            else:
                path, chaves = s.rsplit(':', 1)
                if path not in self.por_tela:
                    self.erros.add(f'tela não está no catálogo: {s}')
                    continue
                if chaves == '*':
                    out |= {(path, a['chave']) for a in self.por_tela[path] if (path, a['chave']) not in TESTE}
                    continue
                for c in chaves.split(','):
                    if (path, c) in self.por_chave:
                        out.add((path, c))
                    else:
                        self.erros.add(f'ação não está no catálogo: {path}:{c}')
        return out

    def relatorio(self, codrel):
        slug = RELATORIO_DELPHI.get(str(codrel).zfill(2))
        if not slug:
            return set()
        return {(GER + slug, c) for c in PADRAO_REL if (GER + slug, c) in self.por_chave}


def main(delphi_json, web_json, planilha, saida_xlsx, saida_plano):
    d, w, aceitas, perfis_plan = carregar(delphi_json, web_json, planilha)
    cat = Catalogo(w['acoes'])
    flags = [f for f in d['flags'] if f in aceitas]
    pend = []
    for f in sorted(aceitas):
        if f not in FLAG_ACOES and f not in SEM_ACAO:
            pend.append(('Permissão aceita sem tradução', f, 'incluir em mapa_delphi_acoes.py'))
    for f, motivo in SEM_ACAO.items():
        pend.append(('Permissão aceita sem ação no web', f, motivo))

    flag_set = {f: cat.expandir(FLAG_ACOES.get(f, [])) for f in flags}
    rel_por_perfil = collections.defaultdict(set)
    for r in d['relPerfil']:
        rel_por_perfil[str(r['COD_PERFIL']).zfill(4)].add(str(r['CODREL']).zfill(2))
    rel_por_usuario = collections.defaultdict(set)
    for r in d['relUsuario']:
        rel_por_usuario[str(r['CODUSR']).zfill(4)].add(str(r['CODREL']).zfill(2))

    def origem_flags(registro):
        """{acao: [origens]} a partir das flags S + relatórios."""
        o = collections.defaultdict(list)
        for f in flags:
            if registro.get(f) == 'S':
                for k in flag_set[f]:
                    o[k].append(f)
        return o

    # ---------------- perfis
    perfis = {}
    for p in d['perfis']:
        cod = str(p['COD_PERFIL']).zfill(4)
        plan = perfis_plan.get(cod, {})
        if plan.get('importar') != 'Sim':
            continue
        nome = (plan.get('novo_nome') or p['NOME_PERFIL']).strip()
        o = origem_flags(p)
        for rel in rel_por_perfil[cod]:
            for k in cat.relatorio(rel):
                o[k].append(f'relatório {rel}')
        regra = cat.expandir(REGRAS_PERFIL.get(p['NOME_PERFIL'].strip(), []))
        for k in regra:
            o[k].append('regra proposta (web)')
        remover = cat.expandir(REMOVER_PERFIL.get(p['NOME_PERFIL'].strip(), []) +
                               REMOVER_PERFIL.get(f"setor:{plan.get('setor')}", []))
        for k in remover:
            o.pop(k, None)
        perfis[cod] = dict(cod=cod, nome=nome, setor=plan.get('setor'), origem=o, regra=regra - remover,
                           remover=remover,
                           flags_s=[f for f in flags if p.get(f) == 'S'])
    for nome_regra in list(REGRAS_PERFIL) + [k for k in REMOVER_PERFIL if not k.startswith('setor:')]:
        if nome_regra not in {p['NOME_PERFIL'].strip() for p in d['perfis']}:
            pend.append(('Regra para perfil inexistente', nome_regra, 'conferir o nome em REGRAS_PERFIL'))

    # ---------------- usuários
    nome_perfil = {str(p['COD_PERFIL']).zfill(4): p['NOME_PERFIL'].strip() for p in d['perfis']}
    vinc = {str(v['CODUSR']).zfill(4): str(v['CODPERFIL']).zfill(4) for v in d['vinculos']}
    usr_delphi = {str(u['CODUSR']).zfill(4): u for u in d['usuarios']}
    por_nome = collections.defaultdict(list)
    for u in d['usuarios']:
        por_nome[str(u['NOMEUSR'] or '').strip().upper()].append(str(u['CODUSR']).zfill(4))
    filiais = collections.defaultdict(list)
    for r in w['perfisFilial']:
        filiais[r['login']].append(r)

    usuarios, excecoes = [], []
    for u in w['usuarios']:
        login = u['login']
        rows = filiais.get(login, [])
        cod = next((r['codusr_delphi'] for r in rows if r['codusr_delphi']), None)
        fonte = 'tb_user_perfil' if cod else None
        if not cod and login in CODIGOS_CONFIRMADOS:
            cod, fonte = CODIGOS_CONFIRMADOS[login], 'sugestão pelo nome aprovada (28/11)'
        cod = str(cod).zfill(4) if cod else None
        linha = dict(login=login, nome=u['nome'], filiais=', '.join(f"{r['codigo_filial']} {r['nome_filial'] or ''}".strip() for r in rows),
                     perfil_web_hoje=', '.join(sorted({r['perfil_name'] or '' for r in rows})),
                     codusr=cod, fonte_codigo=fonte, sugestao='', perfil_delphi='', perfil_novo='',
                     situacao='', n_permitir=0, n_negar=0)
        if not cod:
            sug = por_nome.get(login.strip().upper()) or por_nome.get(str(u['nome'] or '').strip().upper())
            if sug:
                linha['sugestao'] = ', '.join(f"{c} ({usr_delphi[c]['NOMEUSR']}, {nome_perfil.get(vinc.get(c, ''), 'sem perfil')})" for c in sug)
            linha['situacao'] = 'SEM CÓDIGO DELPHI: fica fora até informar'
            usuarios.append(linha)
            continue
        cp = vinc.get(cod)
        linha['perfil_delphi'] = nome_perfil.get(cp, 'sem perfil no Delphi') if cp else 'sem perfil no Delphi'
        if cod not in usr_delphi:
            linha['situacao'] = 'CÓDIGO NÃO EXISTE NO DELPHI'
        elif not cp:
            linha['situacao'] = 'SEM PERFIL NO DELPHI: fica fora'
        elif cp not in perfis:
            linha['situacao'] = f'PERFIL "{linha["perfil_delphi"]}" NÃO IMPORTADO: fica fora'
        else:
            p = perfis[cp]
            linha['perfil_novo'] = p['nome']
            o_usr = origem_flags(usr_delphi[cod])
            for rel in rel_por_usuario[cod]:
                for k in cat.relatorio(rel):
                    o_usr[k].append(f'relatório {rel}')
            set_usr = (set(o_usr) | p['regra']) - p['remover']
            set_perf = set(p['origem'])
            perm = sorted(set_usr - set_perf)
            neg = sorted(set_perf - set_usr)
            for k in perm:
                excecoes.append(dict(login=login, acao=k, efeito='PERMITIR',
                                     motivo='Delphi: usuário tem ' + ', '.join(sorted(set(o_usr[k]))) + ' (o perfil não)'))
            for k in neg:
                faltam = sorted(set(x for x in p['origem'][k] if not x.startswith('regra')))
                excecoes.append(dict(login=login, acao=k, efeito='NEGAR',
                                     motivo='Delphi: usuário não tem ' + ', '.join(faltam) + ' (o perfil tem)'))
            linha['n_permitir'], linha['n_negar'] = len(perm), len(neg)
            linha['situacao'] = 'OK'
            linha['_filiais'] = [r['codigo_filial'] for r in rows]
            linha['_perfil_cod'] = cp
        usuarios.append(linha)
    for e in sorted(cat.erros):
        pend.append(('Tradução aponta ação inexistente', e, 'corrigir mapa_delphi_acoes.py'))

    escrever_planilha(saida_xlsx, cat, perfis, usuarios, excecoes, pend)
    plano = dict(
        perfis=[dict(cod=p['cod'], nome=p['nome'], setor=p['setor'], acoes=sorted(map(list, p['origem'])))
                for p in sorted(perfis.values(), key=lambda x: x['nome'])],
        usuarios=[dict(login=u['login'], codusr_delphi=u['codusr'], perfil=perfis[u['_perfil_cod']]['nome'],
                       filiais=u['_filiais'],
                       excecoes=[dict(tela_path=e['acao'][0], chave=e['acao'][1], efeito=e['efeito'], motivo=e['motivo'])
                                 for e in excecoes if e['login'] == u['login']])
                  for u in usuarios if u['situacao'] == 'OK'],
    )
    json.dump(plano, open(saida_plano, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    sit = collections.Counter(u['situacao'].split(':')[0] for u in usuarios)
    print(f"{len(perfis)} perfis; {len(usuarios)} usuários {dict(sit)}; {len(excecoes)} exceções "
          f"({sum(1 for e in excecoes if e['efeito'] == 'PERMITIR')} permitir); {len(pend)} pendências")


def escrever_planilha(arq, cat, perfis, usuarios, excecoes, pend):
    wb = openpyxl.Workbook()
    cab = Font(name='Arial', bold=True, color='FFFFFF')
    fundo = PatternFill('solid', fgColor='305496')
    base = Font(name='Arial', size=10)

    def aba(titulo, colunas, linhas, larguras):
        ws = wb.create_sheet(titulo)
        ws.append(colunas)
        for c in ws[1]:
            c.font, c.fill = cab, fundo
            c.alignment = Alignment(wrap_text=True, vertical='center')
        for l in linhas:
            ws.append(list(l))
        for row in ws.iter_rows(min_row=2):
            for c in row:
                c.font = base
                c.alignment = Alignment(vertical='top', wrap_text=True)
        for i, lg in enumerate(larguras, 1):
            ws.column_dimensions[get_column_letter(i)].width = lg
        ws.freeze_panes = 'A2'
        ws.auto_filter.ref = ws.dimensions
        return ws

    def desc(k):
        a = cat.por_chave[k]
        return a['modulo'], a['tela_nome'], a['nome'] + ('' if a['existe_na_tela'] else ' (planejada)')

    ws = wb.active
    ws.title = 'Leia-me'
    texto = [
        'Ensaio da importação de acessos do Delphi (nada foi gravado no banco)',
        '',
        'Perfis: os perfis marcados "Importar? = Sim" na planilha de levantamento, com o total de ações.',
        'Ações por perfil: cada ação do perfil e de onde veio (permissão do Delphi, relatório do Delphi ou regra proposta).',
        'Regras propostas: só as ações que vêm da proposta do web (o Delphi não tinha como dar). É o que precisa da sua revisão.',
        'Usuários: cada usuário do web, o código e o perfil do Delphi, o perfil novo e quantas exceções vai ter.',
        '   Situação OK = entra na gravação. As outras ficam fora até resolver (ex.: informar o código Delphi).',
        'Exceções: diferenças entre o que o usuário tem no Delphi e o que o perfil dá. PERMITIR acrescenta, NEGAR tira.',
        'Pendências: traduções que faltam ou apontam ação inexistente.',
        '',
        'Gravar só depois da sua conferência: nenhum usuário muda de acesso até ligar "usar acesso novo".',
    ]
    for t in texto:
        ws.append([t])
    ws['A1'].font = Font(name='Arial', bold=True, size=12)
    ws.column_dimensions['A'].width = 120

    aba('Perfis', ['Código Delphi', 'Perfil', 'Setor', 'Usuários do web', 'Ações', 'Do Delphi', 'Da regra proposta',
                   'Permissões do Delphi (S)'],
        [(p['cod'], p['nome'], p['setor'], sum(1 for u in usuarios if u['perfil_novo'] == p['nome']), len(p['origem']),
          sum(1 for v in p['origem'].values() if any(not x.startswith('regra') for x in v)),
          sum(1 for v in p['origem'].values() if all(x.startswith('regra') for x in v)), ', '.join(p['flags_s']))
         for p in sorted(perfis.values(), key=lambda x: x['nome'])],
        [10, 26, 16, 10, 8, 10, 12, 80])
    linhas = []
    for p in sorted(perfis.values(), key=lambda x: x['nome']):
        for k in sorted(p['origem'], key=lambda k: (cat.por_chave[k]['modulo'], cat.por_chave[k]['tela_nome'])):
            linhas.append((p['nome'],) + desc(k) + (', '.join(sorted(set(p['origem'][k]))),))
    aba('Ações por perfil', ['Perfil', 'Módulo', 'Tela', 'Ação', 'Origem'], linhas, [24, 14, 30, 36, 50])
    regras = [r for r in linhas if r[4] == 'regra proposta (web)']
    aba('Regras propostas', ['Perfil', 'Módulo', 'Tela', 'Ação', 'Origem'], regras, [24, 14, 30, 36, 24])
    aba('Usuários', ['Login', 'Nome', 'Filiais', 'Perfil web hoje', 'Código Delphi', 'De onde veio o código',
                     'Sugestão pelo nome', 'Perfil no Delphi', 'Perfil novo', 'Exceções PERMITIR', 'Exceções NEGAR', 'Situação'],
        [(u['login'], u['nome'], u['filiais'], u['perfil_web_hoje'], u['codusr'], u['fonte_codigo'], u['sugestao'],
          u['perfil_delphi'], u['perfil_novo'], u['n_permitir'], u['n_negar'], u['situacao'])
         for u in sorted(usuarios, key=lambda x: (x['situacao'] != 'OK', x['login']))],
        [16, 22, 16, 18, 10, 18, 40, 22, 22, 10, 10, 40])
    aba('Exceções', ['Login', 'Efeito', 'Módulo', 'Tela', 'Ação', 'Motivo'],
        [(e['login'], e['efeito']) + desc(e['acao']) + (e['motivo'],) for e in excecoes],
        [16, 10, 14, 30, 36, 60])
    aba('Pendências', ['Tipo', 'Item', 'O que fazer'], pend, [34, 60, 50])
    wb.save(arq)


if __name__ == '__main__':
    main(*sys.argv[1:6])
