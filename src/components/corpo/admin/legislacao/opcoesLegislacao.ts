import type { CampoOpcao } from '@/components/common/CrudSimplesPage';

/** Legislações de ICMS-ST para os selects das telas de NCM e Signatários. */
export async function opcoesLegislacao(): Promise<CampoOpcao[]> {
  const r = await fetch('/api/legislacao/icmsst?page=1&perPage=500');
  const j = r.ok ? await r.json() : { data: [] };
  return (j.data || []).map((l: any) => ({
    value: String(Number(l.LEI_ID)),
    label: `${Number(l.LEI_ID)} - ${[l.LEI_TIPO, l.LEI_PROTOCOLO].filter(Boolean).join(' ')}${l.LEI_STATUS === 'REVOGADO' ? ' (revogado)' : ''}`,
  }));
}
