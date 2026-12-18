/**
 * Atende um relatório (GET → definição; POST { filtros } → executa em transação SOMENTE LEITURA,
 * limite de 120 s). Usado pelas APIs de Relatórios › Gerenciais e Estoque › Inventário › Relatórios.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import type { Pool } from 'pg';
import { RelatorioValidacaoError, type Consultavel, type FiltroDef, type Relatorio } from '@/lib/relatorios/tipos';

const LIMITE_LINHAS = 50000;

/** Confere os filtros obrigatórios e normaliza tipos (datas, números, listas). */
function normalizar(filtros: FiltroDef[], entrada: Record<string, any>): Record<string, any> {
  const p: Record<string, any> = {};
  const iso = (v: any) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
  for (const f of filtros) {
    if (f.tipo === 'periodo') {
      p.de = iso(entrada.de);
      p.ate = iso(entrada.ate);
      if (f.obrigatorio && (!p.de || !p.ate)) throw new RelatorioValidacaoError(`Informe o período (${f.rotulo}).`);
      if (p.de && p.ate && p.de > p.ate) throw new RelatorioValidacaoError('A data inicial é maior que a final.');
      continue;
    }
    let v = entrada[f.campo];
    if (f.tipo === 'data') v = iso(v);
    else if (f.tipo === 'mes') v = /^\d{4}-\d{2}$/.test(String(v || '')) ? String(v) : null;
    else if (f.tipo === 'numero') v = v === '' || v == null || isNaN(Number(v)) ? null : Number(v);
    else if (f.tipo === 'checkbox') v = v === true || v === 'true' || v === 'S';
    else if (f.tipo === 'lookup' && f.multiplo) {
      v = (Array.isArray(v) ? v : v ? [v] : []).map((x: any) => String(x).trim()).filter(Boolean);
      if (!v.length) v = null;
    } else if (f.tipo === 'select') {
      v = v == null || v === '' ? null : String(v);
      if (v && f.opcoes && !f.opcoes.some((o) => o.valor === v)) throw new RelatorioValidacaoError(`Opção inválida em ${f.rotulo}.`);
    } else v = v == null || String(v).trim() === '' ? null : String(v).trim();
    if (v == null && f.padrao != null && f.tipo === 'select') v = String(f.padrao);
    if (f.obrigatorio && (v == null || v === '')) throw new RelatorioValidacaoError(`Informe ${f.rotulo}.`);
    p[f.campo] = v;
  }
  return p;
}

export async function atenderRelatorio(req: NextApiRequest, res: NextApiResponse, rel: Relatorio, pool: Pool) {
  if (req.method === 'GET') {
    const { executar: _executar, opcoes, ...def } = rel;
    if (!opcoes) return res.status(200).json(def);
    const o = await opcoes(pool);
    return res.status(200).json({ ...def, filtros: def.filtros.map((f) => (o[f.campo] ? { ...f, opcoes: o[f.campo] } : f)) });
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['GET', 'POST']);
    return res.status(405).json({ erro: 'Método não permitido' });
  }
  if (rel.pendente || !rel.executar) return res.status(409).json({ erro: rel.pendente || 'Relatório indisponível.' });

  let params: Record<string, any>;
  try {
    params = normalizar(rel.filtros, req.body?.filtros || {});
  } catch (e: any) {
    return res.status(400).json({ erro: e.message });
  }

  const inicio = Date.now();
  const db = await pool.connect();
  try {
    await db.query('BEGIN READ ONLY');
    await db.query(`SET LOCAL statement_timeout = '120s'`);
    const r = await rel.executar(db, params);
    await db.query('COMMIT');
    const avisos = [...(r.avisos || [])];
    let linhas = r.linhas || [];
    if (linhas.length > LIMITE_LINHAS) {
      avisos.push(`Mostrando ${LIMITE_LINHAS.toLocaleString('pt-BR')} de ${linhas.length.toLocaleString('pt-BR')} linhas — refine os filtros.`);
      linhas = linhas.slice(0, LIMITE_LINHAS);
    }
    return res.status(200).json({ ...r, linhas, avisos, ms: Date.now() - inicio });
  } catch (e: any) {
    await db.query('ROLLBACK').catch(() => undefined);
    if (e instanceof RelatorioValidacaoError) return res.status(400).json({ erro: e.message });
    if (e?.code === '57014') return res.status(504).json({ erro: 'O relatório demorou demais (mais de 2 minutos). Reduza o período ou use mais filtros.' });
    console.error(`Erro no relatório ${rel.slug}:`, e);
    return res.status(500).json({ erro: 'Erro ao gerar o relatório.', detalhes: e?.message });
  } finally {
    db.release();
  }
}

const FONTES: Record<string, { tabela: string; cod: string; nome: string; extra?: string }> = {
  vendedor: { tabela: 'dbvend', cod: 'codvend', nome: 'nome' },
  marca: { tabela: 'dbmarcas', cod: 'codmarca', nome: 'descr' },
  grupo: { tabela: 'dbgpprod', cod: 'codgpp', nome: 'descr' },
  cliente: { tabela: 'dbclien', cod: 'codcli', nome: 'nome', extra: 'cpfcgc' },
  fornecedor: { tabela: 'dbcredor', cod: 'cod_credor', nome: 'nome', extra: 'cpf_cgc' },
  comprador: { tabela: 'dbcompradores', cod: 'codcomprador', nome: 'nome' },
  produto: { tabela: 'dbprod', cod: 'codprod', nome: 'descr', extra: 'ref' },
  segmento: { tabela: 'dbsegmento', cod: 'codseg', nome: 'descricao' },
  grupofunc: { tabela: 'dbgpfunc', cod: 'codgpf', nome: 'descr' },
};

/** Busca de cadastro para os filtros; null se o tipo não existe. Formato do Autocomplete. */
export async function buscarCadastro(db: Consultavel, tipo: string, texto: unknown) {
  const f = Object.hasOwn(FONTES, tipo) ? FONTES[tipo] : null;
  if (!f) return null;
  const q = String(texto || '').trim();
  const params: any[] = [];
  let onde = '';
  if (q) {
    params.push(`%${q}%`, q);
    onde = `WHERE ${f.nome} ILIKE $1 OR ${f.cod}::text = $2 OR ${f.cod}::text ILIKE $2 || '%'${f.extra ? ` OR ${f.extra}::text ILIKE $1` : ''}`;
  }
  const r = await db.query(
    `SELECT ${f.cod}::text AS cod, ${f.nome} AS nome${f.extra ? `, ${f.extra}::text AS extra` : ''}
       FROM ${f.tabela} ${onde} ORDER BY ${q ? `(${f.cod}::text = $2) DESC, ` : ''}${f.nome} LIMIT 30`, params);
  return r.rows.map((x) => ({
    value: x.cod as string,
    label: `${x.cod} - ${x.nome || ''}${x.extra ? ` (${x.extra})` : ''}`.trim(),
  }));
}
