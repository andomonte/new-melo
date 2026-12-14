/**
 * Fotos do produto (até 4) — ver src/lib/produtos/imagens.ts.
 *
 *   GET    ?codprod=X                    → lista as fotos (ordem 1 = principal)
 *   POST   multipart: codprod, arquivo, miniatura, largura, altura, nome
 *                                        → acrescenta na próxima posição livre,
 *          ou troca a foto da posição "ordem" se ela vier preenchida
 *   PUT    { codprod, ordem }            → torna a foto da posição a principal (ordem 1)
 *   DELETE ?codprod=X&ordem=N            → remove a foto; as seguintes sobem uma posição
 *
 * Grava na hora (não depende do "Salvar" do cadastro). Sempre no db_manaus.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import type { PoolClient } from 'pg';
import formidable from 'formidable';
import fs from 'fs';
import { getPgPool } from '@/lib/pg';
import { getUserFromRequest } from '@/lib/authHelper';
import {
  MAX_BYTES_ENVIO,
  MAX_FOTOS,
  apagarArquivo,
  codprodValido,
  gravarArquivo,
  listarFotos,
} from '@/lib/produtos/imagens';

export const config = { api: { bodyParser: false } };

const erro = (res: NextApiResponse, status: number, msg: string) =>
  res.status(status).json({ error: msg, erro: msg });

/** Banco sem a migration 138 (colunas ordem/arquivo… ou índice único faltando). */
const semMigration = (e: any) =>
  ['42703', '42P10'].includes(e?.code) || /column "(ordem|arquivo|tamanho|largura|altura|criado_por|criado_em)"/.test(String(e?.message));
const MSG_MIGRATION = 'O banco ainda não tem a estrutura de fotos (falta aplicar a migration 138).';

async function lerJson(req: NextApiRequest): Promise<any> {
  const partes: Buffer[] = [];
  for await (const p of req) partes.push(p as Buffer);
  try {
    return JSON.parse(Buffer.concat(partes).toString('utf8') || '{}');
  } catch {
    return {};
  }
}

/** Reescreve a ordem das fotos do produto (lista de ordens antigas na nova sequência). */
async function reordenar(client: PoolClient, codprod: string, novaSequencia: number[]) {
  const atuais = await client.query(
    `SELECT * FROM db_manaus.dbprod_imagem WHERE codprod = $1 ORDER BY ordem FOR UPDATE`,
    [codprod],
  );
  const porOrdem = new Map(atuais.rows.map((r: any) => [Number(r.ordem), r]));
  // apaga e regrava: o índice único (codprod, ordem) não permite trocar posições no lugar
  await client.query(`DELETE FROM db_manaus.dbprod_imagem WHERE codprod = $1`, [codprod]);
  let n = 0;
  for (const antiga of novaSequencia) {
    const r: any = porOrdem.get(antiga);
    if (!r) continue;
    n += 1;
    await client.query(
      `INSERT INTO db_manaus.dbprod_imagem
         (codprod, codunico, path_folder, ordem, arquivo, tamanho, largura, altura, criado_por, criado_em)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [codprod, r.codunico, r.path_folder, n, r.arquivo, r.tamanho, r.largura, r.altura, r.criado_por, r.criado_em],
    );
  }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const usuario = getUserFromRequest(req)?.login_user_login?.trim() || '';
  if (req.method !== 'GET' && !usuario) return erro(res, 401, 'Sessão expirada. Entre de novo no sistema.');

  const pool = getPgPool();

  if (req.method === 'GET') {
    const codprod = codprodValido(req.query.codprod);
    if (!codprod) return erro(res, 400, 'Código do produto inválido.');
    const client = await pool.connect();
    try {
      return res.status(200).json({ fotos: await listarFotos(client, codprod), max: MAX_FOTOS });
    } catch (e: any) {
      console.error('[produtos/imagens] GET', e?.message);
      return erro(res, 500, semMigration(e) ? MSG_MIGRATION : 'Não foi possível carregar as fotos do produto.');
    } finally {
      client.release();
    }
  }

  if (req.method === 'POST') {
    const form = formidable({
      maxFiles: 2,
      maxFileSize: MAX_BYTES_ENVIO,
      maxTotalFileSize: MAX_BYTES_ENVIO * 2,
      allowEmptyFiles: false,
    });
    let fields: formidable.Fields;
    let files: formidable.Files;
    try {
      [fields, files] = await form.parse(req);
    } catch (e: any) {
      const grande = /maxFileSize|larger than/i.test(String(e?.message));
      return erro(res, grande ? 413 : 400, grande ? 'A foto passa de 4 MB mesmo depois de reduzida.' : 'Não foi possível ler o arquivo enviado.');
    }
    const arq = (files.arquivo || [])[0];
    const mini = (files.miniatura || [])[0];
    const inteiro = (v: unknown) => {
      const n = Math.round(Number(v));
      return n > 0 && n < 100000 ? n : null;
    };
    const largura = inteiro((fields.largura || [])[0]);
    const altura = inteiro((fields.altura || [])[0]);
    const nome = String((fields.nome || [])[0] || arq?.originalFilename || '').slice(0, 200) || null;
    const codprod = codprodValido((fields.codprod || [])[0]);
    const ordemPedida = Number((fields.ordem || [])[0] || 0);
    if (!codprod) return erro(res, 400, 'Código do produto inválido.');
    if (!arq || !mini) return erro(res, 400, 'Nenhuma foto enviada.');

    const client = await pool.connect();
    let novo: string | null = null;
    try {
      await client.query('BEGIN');
      const prod = await client.query(`SELECT 1 FROM db_manaus.dbprod WHERE codprod = $1`, [codprod]);
      if (!prod.rowCount) {
        await client.query('ROLLBACK');
        return erro(res, 404, 'Produto não encontrado.');
      }
      // trava as fotos do produto (dois envios ao mesmo tempo não pegam a mesma posição)
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('dbprod_imagem:' || $1))`, [codprod]);
      const atuais = await client.query(
        `SELECT ordem, path_folder FROM db_manaus.dbprod_imagem WHERE codprod = $1 ORDER BY ordem`,
        [codprod],
      );
      const trocar = atuais.rows.find((r: any) => Number(r.ordem) === ordemPedida);
      const ordem = trocar ? ordemPedida : atuais.rowCount! + 1;
      if (!trocar && ordem > MAX_FOTOS) {
        await client.query('ROLLBACK');
        return erro(res, 400, `O produto já tem ${MAX_FOTOS} fotos. Remova ou troque uma delas.`);
      }

      const g = await gravarArquivo(codprod, ordem, arq.filepath, mini.filepath);
      novo = g.rel;
      await client.query(
        `INSERT INTO db_manaus.dbprod_imagem
           (codprod, codunico, path_folder, ordem, arquivo, tamanho, largura, altura, criado_por, criado_em)
         VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, $8, LOCALTIMESTAMP)
         ON CONFLICT (codprod, ordem) DO UPDATE SET
           codunico = NULL, path_folder = EXCLUDED.path_folder, arquivo = EXCLUDED.arquivo,
           tamanho = EXCLUDED.tamanho, largura = EXCLUDED.largura, altura = EXCLUDED.altura,
           criado_por = EXCLUDED.criado_por, criado_em = EXCLUDED.criado_em`,
        [codprod, g.rel, ordem, nome, g.tamanho, largura, altura, usuario.slice(0, 60)],
      );
      await client.query('COMMIT');
      novo = null;
      if (trocar) await apagarArquivo(trocar.path_folder);
      return res.status(200).json({ fotos: await listarFotos(client, codprod), max: MAX_FOTOS });
    } catch (e: any) {
      await client.query('ROLLBACK').catch(() => undefined);
      if (novo) await apagarArquivo(novo);
      console.error('[produtos/imagens] POST', e?.message);
      const msg = /imagem válida/.test(String(e?.message))
        ? e.message
        : semMigration(e)
          ? MSG_MIGRATION
          : 'Não foi possível gravar a foto.';
      return erro(res, /imagem válida/.test(String(e?.message)) ? 400 : 500, msg);
    } finally {
      client.release();
      for (const t of [arq, mini]) fs.promises.unlink(t.filepath).catch(() => undefined);
    }
  }

  if (req.method === 'PUT' || req.method === 'DELETE') {
    const corpo = req.method === 'PUT' ? await lerJson(req) : req.query;
    const codprod = codprodValido(corpo.codprod);
    const ordem = Number(corpo.ordem || 0);
    if (!codprod || !(ordem >= 1 && ordem <= MAX_FOTOS)) return erro(res, 400, 'Produto ou posição inválidos.');

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('dbprod_imagem:' || $1))`, [codprod]);
      const atuais = await client.query(
        `SELECT ordem, path_folder FROM db_manaus.dbprod_imagem WHERE codprod = $1 ORDER BY ordem`,
        [codprod],
      );
      const ordens = atuais.rows.map((r: any) => Number(r.ordem));
      const alvo = atuais.rows.find((r: any) => Number(r.ordem) === ordem);
      if (!alvo) {
        await client.query('ROLLBACK');
        return erro(res, 404, 'Foto não encontrada (a tela pode estar desatualizada).');
      }
      if (req.method === 'PUT') {
        await reordenar(client, codprod, [ordem, ...ordens.filter((o) => o !== ordem)]);
      } else {
        await reordenar(client, codprod, ordens.filter((o) => o !== ordem));
      }
      await client.query('COMMIT');
      if (req.method === 'DELETE') await apagarArquivo(alvo.path_folder);
      return res.status(200).json({ fotos: await listarFotos(client, codprod), max: MAX_FOTOS });
    } catch (e: any) {
      await client.query('ROLLBACK').catch(() => undefined);
      console.error('[produtos/imagens]', req.method, e?.message);
      return erro(res, 500, semMigration(e) ? MSG_MIGRATION : 'Não foi possível alterar as fotos do produto.');
    } finally {
      client.release();
    }
  }

  res.setHeader('Allow', 'GET, POST, PUT, DELETE');
  return erro(res, 405, 'Método não permitido');
}
