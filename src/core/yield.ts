// Sellable area and unit count per design (R49). Formula: NSA = GFA × efficiency; units = floor(NSA ÷ unit size).

export interface YieldAssumptions { efficiency: number; avgUnitM2: number }

/**
 * The app's own labelled assumptions, NOT sourced facts: 70% of GFA sellable and a 35 m² average unit are
 * typical of Bangkok mid-market condos. The user can change both (SiteContext.assumptions).
 */
export const DEFAULT_ASSUMPTIONS: YieldAssumptions = { efficiency: 0.7, avgUnitM2: 35 };

/** Throws RangeError if efficiency is outside [0, 1] or avgUnitM2 ≤ 0 (or either is not finite). */
export function designYield(gfaM2: number, a: YieldAssumptions): { nsaM2: number; units: number } {
  const { efficiency, avgUnitM2 } = a;
  if (!Number.isFinite(efficiency) || efficiency < 0 || efficiency > 1) {
    throw new RangeError(`designYield: efficiency ${efficiency} is outside [0, 1]`);
  }
  if (!Number.isFinite(avgUnitM2) || avgUnitM2 <= 0) {
    throw new RangeError(`designYield: average unit size ${avgUnitM2} m² must be positive`);
  }
  const nsaM2 = Math.max(0, gfaM2) * efficiency;
  // + 1e-9: 10,000 × 0.57 is 5,699.999999999999 in doubles, which must still give 190 units of 30 m².
  const units = Math.floor(nsaM2 / avgUnitM2 + 1e-9);
  return { nsaM2, units };
}

/** Yield assumptions from the context, or the defaults when absent or impossible (designYield would throw on them). */
export function assumptionsOf(ctx: { assumptions?: YieldAssumptions }): YieldAssumptions {
  const a = ctx.assumptions;
  if (a && Number.isFinite(a.efficiency) && a.efficiency >= 0 && a.efficiency <= 1 && Number.isFinite(a.avgUnitM2) && a.avgUnitM2 > 0) return a;
  return DEFAULT_ASSUMPTIONS;
}
