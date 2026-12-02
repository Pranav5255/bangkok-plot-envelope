// Concept designs cut from the envelope (CONTRACT generateDesigns). Two strategies:
//   slab  "Full-plate slab": the largest ground plate the open-space rules allow (and no larger than the allowed GFA,
//         so a size-tier cap still leaves a design), stacked until the allowed GFA;
//   tower "Slender tower":   about half that plate, so it climbs higher for the same floor area and frees ground.
//         For type "lowrise" the envelope stops below 23 m (envelope.ts `lowrise-height`, DECISIONS D-19), so the half
//         plate cannot climb past the slab's floor area: it is the same strategy, named "Compact block", and gives
//         less floor area on more open ground.
// Each floor n is (plate ∩ envelope floor n), so every floor inherits the envelope's setbacks and height plane.
// A design is only returned if no check in checks.ts fails; FLAG rows (EIA, a clause not modelled, a switched-off rule) do not stop it.

import { checkDesign, parkingRequired } from "./checks";
import { switchedOff } from "./envelope";
import { plotArea, usablePlot } from "./geometry";
import { insetPaths, intersect, multiPaths, simplifyPaths, toMultiRing } from "./offset";
import { openSpaceRequired, zoningOpenSpace } from "./rules";
import type { Design, DesignFloor, Envelope, MultiRing, Ring, SiteContext } from "./types";
import { assumptionsOf, designYield } from "./yield";
import { zoneRules } from "./zones";

import type { Paths } from "clipper-lib";

/** No floor plate thinner than this: 2 × area ÷ perimeter (A01 review note 6: no 2 m-wide slivers). */
export const MIN_PLATE_THICKNESS_M = 3;
/** Rings smaller than this are not a usable floor plate. */
const MIN_RING_M2 = 20;
/** The tower's plate is this share of the slab's. */
const TOWER_SHARE = 0.5;
/** Share of the open space laid as permeable planting ground (the rule asks for ≥ 50%, G56 zone clause). */
const PERMEABLE_SHARE = 0.6;
/** Binary-search steps on the inset distance (≈ 1 mm on a 60 m plate). */
const SEARCH_STEPS = 16;
/**
 * The plate search insets a copy of the level-1 envelope simplified to this tolerance (offset.ts simplifyPaths), so a
 * curved 200-vertex plot does not cost seconds (R32). Floors are still cut from the exact envelope floors.
 */
const PLATE_SIMPLIFY_M = 0.05;

const ringPerimeter = (r: Ring) => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + Math.hypot(q[0] - p[0], q[1] - p[1]); }, 0);
const multiArea = (m: MultiRing) => m.reduce((s, r) => s + plotArea(r), 0);

/** Keep only rings that are big and thick enough to be a floor plate. */
function usable(m: MultiRing): MultiRing {
  return m.filter((r) => {
    const a = plotArea(r);
    return a >= MIN_RING_M2 && (2 * a) / ringPerimeter(r) >= MIN_PLATE_THICKNESS_M;
  });
}

/** Smallest inset t in [lo, hi] with ok(t), assuming ok is monotone (false → true); null if ok(hi) is false. */
function searchInset(lo: number, hi: number, ok: (t: number) => boolean): number | null {
  if (ok(lo)) return lo;
  if (!ok(hi)) return null;
  for (let k = 0; k < SEARCH_STEPS; k++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) hi = mid; else lo = mid;
  }
  return hi;
}

export function generateDesigns(ctx: SiteContext, env: Envelope): Design[] {
  if (!env.floors.length) return []; // R29: no design without a buildable floor
  const r = zoneRules(ctx.plan, ctx.zoneCode);
  if (!r || !usablePlot(ctx.plot)) return []; // a stale envelope with a plot that is now invalid gives no design
  const plotM2 = plotArea(ctx.plot);
  // Same floor-to-floor as computeEnvelope, so floor n sits at the envelope's z and tops out at its z + f2f.
  const f2f = ctx.floorToFloorM ?? (ctx.type === "office" ? 3.6 : 3.0);
  const envPaths: Paths[] = env.floors.map((f) => multiPaths(f.polygon));
  const base = envPaths[0];
  const use = ctx.type === "office" ? "office" : "residential";
  const yieldA = assumptionsOf(ctx);

  // 1. Slab plate: inset the level-1 envelope until the open space meets both minimums. The OSR minimum is taken at
  //    the envelope's allowed GFA, which no design exceeds, so it holds for every design built on this plate.
  const osrMin = zoningOpenSpace(r, env.maxGfaM2).minOpenM2;
  const plateBase = simplifyPaths(base, PLATE_SIMPLIFY_M);
  const plateAt = (t: number) => toMultiRing(insetPaths(plateBase, t));
  const openOk = (t: number) => {
    const a = multiArea(plateAt(t));
    return plotM2 - a >= Math.max(openSpaceRequired(ctx.type, plotM2, a).requiredM2, osrMin);
  };
  const hi = Math.sqrt(env.floors[0].area) + 1;
  const openT = searchInset(0, hi, openOk);
  if (openT === null) return [];
  // A size tier (condo-tier, office-tier) or the 9,999 m² cap can allow less GFA than one open-space plate holds.
  // Stacking never splits a floor, so a plate above maxGfaM2 would give no floor at all: shrink it to fit one.
  // The small margin absorbs clipper's integer rounding in the plate ∩ envelope-floor intersection.
  const gfaCap = env.maxGfaM2 * (1 - 1e-6) - 0.01;
  const slabT = multiArea(plateAt(openT)) <= gfaCap ? openT : searchInset(openT, hi, (t) => multiArea(plateAt(t)) <= gfaCap);
  if (slabT === null) return [];
  const slabPlate = plateAt(slabT);
  const slabA = multiArea(slabPlate);

  // 2. Tower plate: inset further until the plate is about half the slab's.
  const towerT = searchInset(slabT, hi, (t) => multiArea(plateAt(t)) <= TOWER_SHARE * slabA);
  const towerPlate = towerT === null ? [] : plateAt(towerT);

  const out: Design[] = [];
  const towerName = ctx.type === "lowrise" && !switchedOff(ctx).has("lowrise-height") ? "Compact block" : "Slender tower";
  for (const [id, name, plate] of [["slab", "Full-plate slab", slabPlate], ["tower", towerName, towerPlate]] as const) {
    const d = build(id, name, plate);
    if (d) out.push(d);
  }
  return out;

  function build(id: string, name: string, plate: MultiRing): Design | null {
    const platePaths = multiPaths(usable(plate));
    if (!platePaths.length) return null;
    // 3. Stack: floor n = plate ∩ envelope floor n, until the allowed GFA or a too-thin plate.
    const floors: DesignFloor[] = [];
    let sum = 0;
    let prev: { polygon: MultiRing; area: number } | null = null;
    for (let i = 0; i < env.floors.length; i++) {
      // Envelope floors are nested; a floor with the same area as the one below is the same set (no height-plane
      // cut at this level), so the design floor repeats too and shares its polygon (checks.ts caches by identity).
      const same: boolean = prev !== null && i > 0 && Math.abs(env.floors[i].area - env.floors[i - 1].area) <= 1e-9;
      const polygon: MultiRing = same ? prev!.polygon : usable(toMultiRing(intersect(platePaths, envPaths[i])));
      const area: number = same ? prev!.area : multiArea(polygon);
      prev = { polygon, area };
      if (area <= 0 || sum + area > env.maxGfaM2 + 1e-6) break;
      floors.push({ level: i + 1, z: env.floors[i].z, h: f2f, polygon, area, use });
      sum += area;
    }
    // 4. Guard: every check except the EIA flag must pass; drop the top floor until it does.
    while (floors.length) {
      const d = finish(id, name, floors);
      const checks = checkDesign(ctx, d);
      // An empty checklist means the inputs could not be checked: never treat that as a pass.
      if (checks.length > 0 && checks.every((c) => c.id === "eia" || c.pass !== false)) return d;
      floors.pop();
    }
    return null;
  }

  function finish(id: string, name: string, floors: DesignFloor[]): Design {
    const gfa = floors.reduce((s, f) => s + f.area, 0);
    const footprintArea = floors[0].area;
    const heightM = floors[floors.length - 1].z + floors[floors.length - 1].h;
    const y = designYield(gfa, yieldA);
    const units = ctx.type === "office" ? 0 : y.units;
    return {
      id, name, floors: floors.slice(), gfa, footprintArea, heightM, units, nsaM2: y.nsaM2,
      parking: parkingRequired(ctx.type, gfa, heightM, units, yieldA.avgUnitM2),
      permeableM2: PERMEABLE_SHARE * Math.max(0, plotM2 - footprintArea),
      floorToFloorM: f2f,
    };
  }
}
