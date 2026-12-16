import type { NextPage } from 'next';

/** O portal é sempre claro, mesmo com o computador no tema escuro (ver _app.tsx). */
export function temaClaro<T extends NextPage>(pagina: T): T & { temaFixo: 'light' } {
  return Object.assign(pagina, { temaFixo: 'light' as const });
}
