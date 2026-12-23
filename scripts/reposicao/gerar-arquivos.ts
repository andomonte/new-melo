// Gera os arquivos do e-mail da Reposição (Faltando/Sobrando/Breve/Iminente/Perda) numa pasta, sem enviar nada.
// Uso: npx tsx scripts/reposicao/gerar-arquivos.ts <pasta> [codcomprador]
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { getPgPool } from '../../src/lib/pg';
import { gerarArquivo, TIPOS_ARQUIVO } from '../../src/lib/compras/reposicao/relatorios';

(async () => {
  const pasta = process.argv[2];
  if (!pasta) throw new Error('Informe a pasta de saída.');
  const pool = getPgPool();
  for (const t of TIPOS_ARQUIVO) {
    const ini = Date.now();
    const a = await gerarArquivo(pool, t, { comprador: process.argv[3] || null });
    fs.writeFileSync(path.join(pasta, a.nome), a.conteudo);
    console.log(t, a.nome, a.linhas, 'linhas', Math.round(a.conteudo.length / 1024), 'KB', Date.now() - ini, 'ms');
  }
  await pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
