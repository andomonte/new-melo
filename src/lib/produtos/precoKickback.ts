/**
 * Preços Kickback Bosch (dbprecokb). Três preços base — balcão (dscbalcao), revenda (dscrev30) e
 * fora do estado / BV (dscbv30) — e, para cada um, as versões "18" (−1,8%) e "45" (−4,5%),
 * calculadas a partir do base (conferido nos 3.037 produtos da tabela, 06/12/2026).
 */
export const FATOR_18 = 0.982;
export const FATOR_45 = 0.955;

const r2 = (n: number) => Math.round(n * 100) / 100;

export interface PrecosKickback {
  dscbalcao: number; dscbalcao18: number; dscbalcao45: number;
  dscrev30: number; dscrev3018: number; dscrev3045: number;
  dscbv30: number; dscbv3018: number; dscbv3045: number;
}

export function precosDerivados(balcao: number, revenda: number, foraEstado: number): PrecosKickback {
  return {
    dscbalcao: r2(balcao),
    dscbalcao18: r2(balcao * FATOR_18),
    dscbalcao45: r2(balcao * FATOR_45),
    dscrev30: r2(revenda),
    dscrev3018: r2(revenda * FATOR_18),
    dscrev3045: r2(revenda * FATOR_45),
    dscbv30: r2(foraEstado),
    dscbv3018: r2(foraEstado * FATOR_18),
    dscbv3045: r2(foraEstado * FATOR_45),
  };
}
