// Calcula a posição da Reposição de Estoque (módulo 4223 do SAV) e grava em cmp_reposicao_posicao.
//
// Uso:
//   npx tsx scripts/reposicao/calcular-posicao.ts                          (Manaus, agora)
//   npx tsx scripts/reposicao/calcular-posicao.ts --instante "2026-11-23 20:00"   (posição numa data)
//   npx tsx scripts/reposicao/calcular-posicao.ts --produto 422126         (um produto só)
// O instante é hora local de Manaus. Banco: DATABASE_URL do .env.
import 'dotenv/config';
import { Pool } from 'pg';
import { calcularPosicao } from '../../src/lib/compras/reposicao/posicao';
import { instante } from '../../src/lib/compras/reposicao/motor';

function arg(nome: string) {
  const i = process.argv.indexOf(`--${nome}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const txt = arg('instante');
  let quando: Date | undefined;
  if (txt) {
    const [d, h = '00:00'] = txt.trim().split(/[ T]/);
    const [a, me, di] = d.split('-').map(Number);
    const [hh, mm, ss = 0] = h.split(':').map(Number);
    quando = instante(a, me, di, hh, mm, ss);
  }
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
  try {
    const r = await calcularPosicao(pool, {
      filial: arg('filial') || 'MANAUS',
      instante: quando,
      codprod: arg('produto'),
      usuario: 'script',
    });
    console.log(`execução ${r.execucaoId}: ${r.produtos} produtos, ${r.erros} erros, ${(r.duracaoMs / 1000).toFixed(1)} s`);
    console.table(r.resumo);
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
