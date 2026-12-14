/**
 * Fotos do produto (até 4), tabela db_manaus.dbprod_imagem — migration 138.
 *
 * O arquivo fica numa pasta do servidor (FOTOS_PRODUTO_DIR; padrão ./storage/fotos-produto)
 * e no banco só o caminho relativo: "<codprod>/<arquivo>.<webp|jpg|png>".
 * A tela já reduz a foto no navegador (até 1600 px) e gera a miniatura (400 px), então o
 * servidor só confere se é mesmo imagem (assinatura do arquivo) e grava os dois:
 * "<nome>.<ext>" e "<nome>_p.<ext>". (O sharp do package.json não tem o binário instalado
 * e não é usado em outro lugar — por isso não dependemos dele.)
 * O nome leva a data/hora, então o navegador pode guardar a imagem em cache sem risco.
 *
 * As linhas antigas vindas do Oracle têm em path_folder uma URL (http://…): continuam
 * aparecendo, como link externo, e podem ser trocadas ou removidas.
 *
 * Sempre no pool CENTRAL (db_manaus): a foto é do produto, vale para todas as filiais.
 */
import fs from 'fs';
import path from 'path';
import type { PoolClient } from 'pg';

export const MAX_FOTOS = 4;
/** limite da foto já reduzida pela tela (1600 px) */
export const MAX_BYTES_ENVIO = 4 * 1024 * 1024;

export const TIPOS_POR_EXT: Record<string, string> = {
  webp: 'image/webp',
  jpg: 'image/jpeg',
  png: 'image/png',
};

export interface FotoProduto {
  ordem: number;
  /** URL para exibir a foto (rota /api/produtos/imagens/arquivo ou URL externa antiga). */
  url: string;
  miniatura: string;
  externa: boolean;
  arquivo: string | null;
  tamanho: number | null;
  largura: number | null;
  altura: number | null;
  criado_por: string | null;
  criado_em: string | null;
}

export function pastaFotos(): string {
  const p = process.env.FOTOS_PRODUTO_DIR?.trim();
  return path.resolve(p || path.join(process.cwd(), 'storage', 'fotos-produto'));
}

/** codprod só com letras/números (vira nome de pasta). */
export function codprodValido(codprod: unknown): string | null {
  const c = String(codprod ?? '').trim();
  return /^[0-9A-Za-z]{1,20}$/.test(c) ? c : null;
}

/**
 * Caminho absoluto de um arquivo dentro da pasta de fotos, ou null se o caminho
 * relativo for inválido ou tentar sair da pasta.
 */
export function caminhoSeguro(relativo: string): string | null {
  if (!/^[0-9A-Za-z]{1,20}\/[0-9A-Za-z_\-]{1,120}\.(webp|jpg|png)$/.test(relativo)) return null;
  const base = pastaFotos();
  const abs = path.resolve(base, relativo);
  return abs.startsWith(base + path.sep) ? abs : null;
}

export const extensaoDe = (rel: string) => rel.slice(rel.lastIndexOf('.') + 1).toLowerCase();
const miniaturaDe = (rel: string) => rel.replace(/\.(webp|jpg|png)$/, '_p.$1');

function urlDe(rel: string, mini: boolean): string {
  return `/api/produtos/imagens/arquivo?f=${encodeURIComponent(mini ? miniaturaDe(rel) : rel)}`;
}

function paraFoto(r: any): FotoProduto {
  const pf = String(r.path_folder || '');
  const externa = /^https?:\/\//i.test(pf);
  return {
    ordem: Number(r.ordem),
    url: externa ? pf : urlDe(pf, false),
    miniatura: externa ? pf : urlDe(pf, true),
    externa,
    arquivo: r.arquivo ?? null,
    tamanho: r.tamanho ?? null,
    largura: r.largura ?? null,
    altura: r.altura ?? null,
    criado_por: r.criado_por ?? null,
    criado_em: r.criado_em ? String(r.criado_em) : null,
  };
}

export async function listarFotos(client: PoolClient, codprod: string): Promise<FotoProduto[]> {
  const r = await client.query(
    `SELECT ordem, path_folder, arquivo, tamanho, largura, altura, criado_por,
            to_char(criado_em, 'DD/MM/YYYY HH24:MI') AS criado_em
       FROM db_manaus.dbprod_imagem
      WHERE codprod = $1
      ORDER BY ordem`,
    [codprod],
  );
  return r.rows.map(paraFoto);
}

/** Apaga do disco a foto (e a miniatura) de um path_folder local; URL externa é ignorada. */
export async function apagarArquivo(pathFolder: string | null | undefined): Promise<void> {
  if (!pathFolder || /^https?:\/\//i.test(pathFolder)) return;
  for (const rel of [pathFolder, miniaturaDe(pathFolder)]) {
    const abs = caminhoSeguro(rel);
    if (abs) await fs.promises.unlink(abs).catch(() => undefined);
  }
}

/** Tipo da imagem pela assinatura (primeiros bytes), ou null se não for webp/jpg/png. */
async function tipoPelaAssinatura(arquivo: string): Promise<'webp' | 'jpg' | 'png' | null> {
  const fh = await fs.promises.open(arquivo, 'r');
  try {
    const b = Buffer.alloc(12);
    await fh.read(b, 0, 12, 0);
    if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'webp';
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
    if (b.toString('hex', 0, 8) === '89504e470d0a1a0a') return 'png';
    return null;
  } finally {
    await fh.close();
  }
}

/**
 * Grava foto + miniatura (arquivos temporários do upload) na pasta do produto.
 * Lança erro "imagem válida" se algum dos dois não for imagem ou forem de tipos diferentes.
 */
export async function gravarArquivo(codprod: string, ordem: number, foto: string, miniatura: string) {
  const tipo = await tipoPelaAssinatura(foto);
  const tipoMini = await tipoPelaAssinatura(miniatura);
  if (!tipo || tipo !== tipoMini) throw new Error('O arquivo enviado não é uma imagem válida.');

  const pasta = path.join(pastaFotos(), codprod);
  await fs.promises.mkdir(pasta, { recursive: true });

  const carimbo = new Date().toISOString().replace(/\D/g, '').slice(0, 17);
  const rel = `${codprod}/${codprod}_${ordem}_${carimbo}.${tipo}`;
  const abs = caminhoSeguro(rel);
  const absMini = caminhoSeguro(miniaturaDe(rel));
  if (!abs || !absMini) throw new Error('Nome de arquivo inválido.');

  await fs.promises.copyFile(foto, abs);
  await fs.promises.copyFile(miniatura, absMini);
  const st = await fs.promises.stat(abs);
  return { rel, tamanho: st.size };
}
