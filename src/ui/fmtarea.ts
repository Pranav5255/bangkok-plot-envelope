// D-B27: floor areas that sit just under a legal line are floored, not rounded, so 3,999.96 m² under the EIA's
// 4,000 m² reads "3,999 m²" and never "4,000 m²" next to "< 4,000 m²". Every other number rounds as before.
import { EIA_AREA_M2 } from "../core";

/** Area lines a floor area is compared with: EIA (4,000 m²), city-plan size tiers (5,000 / 10,000 m²), MR33 (30,000 m²). */
export const AREA_LINES: readonly number[] = [EIA_AREA_M2, 5_000, 10_000, 30_000];

/** `x` rounded to `digits` decimals, except that a value under a line that would round onto or past it is floored. */
export function underLine(x: number, digits = 0): number {
  if (!Number.isFinite(x)) return x;
  const k = 10 ** digits;
  const r = Math.round(x * k) / k;
  return AREA_LINES.some((l) => x < l && r >= l) ? Math.floor(x * k) / k : r;
}

const FMT = [0, 1, 2].map((d) => new Intl.NumberFormat("en-US", { maximumFractionDigits: d }));
/** Formats an area with up to `digits` decimals (0..2), floored just under a line (see underLine). */
export const fmtArea = (x: number, digits: 0 | 1 | 2 = 0): string => FMT[digits].format(underLine(x, digits));
