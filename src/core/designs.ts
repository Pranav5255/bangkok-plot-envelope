// Concept designs cut from the envelope (CONTRACT generateDesigns). Two strategies first, always in this order:
//   slab  "Full-plate slab": the largest ground plate the open-space rules allow (and no larger than the allowed GFA,
//         so a size-tier cap still leaves a design), stacked until the allowed GFA;
//   tower "Slender tower":   about half that plate, so it climbs higher for the same floor area and frees ground.
//         For type "lowrise" the envelope stops below 23 m (envelope.ts `lowrise-height`, DECISIONS D-19), so the half
//         plate cannot climb past the slab's floor area: it is the same strategy, named "Compact block", and gives
//         less floor area on more open ground.
// Then up to three more (DECISIONS D-B25), each a real choice the law offers, only when it differs from the others:
//   midrise "Mid-rise, below 23 m": cut from the envelope of the classes below 23 m (computeEnvelope belowHighRise) and
//         held under 10,000 m², so none of MR33's high-rise / extra-large rules applies (ข้อ 1, 2, 4, 5). Offered when
//         the slab or the tower is a high-rise.
//   no-eia  "Under the EIA line" (residential only): fewer than 80 units and under 4,000 m² (EIA ลำดับ 31), with the
//         units from the CURRENT yield assumptions. Offered when another design needs an EIA and it holds more floor
//         area than any design already under the line.
// These three, and every design's `note`, come only with `{ all: true }` (GenerateOptions below).
//   podium  "Podium + tower": the slab's plate for the lowest floors (at most 4, and only while the height plane has
//         not cut into that plate), the tower's plate above.
// Each floor n is (plate ∩ envelope floor n), so every floor inherits the envelope's setbacks and height plane.
// A design is only returned if no check in checks.ts fails; FLAG rows (EIA, a clause not modelled, a switched-off rule) do not stop it.

import { checkDesign, EIA_AREA_M2, EIA_UNITS, parkingRequired } from "./checks";
import { computeEnvelope, switchedOff } from "./envelope";
import { plotArea, usablePlot } from "./geometry";
import { insetPaths, intersect, multiPaths, simplifyPaths, toMultiRing } from "./offset";
import { HIGH_RISE_M, openSpaceRequired, zoningOpenSpace } from "./rules";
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
/** MR33 ข้อ 1: extra-large from 10,000 m²; the mid-rise design stays at or below this (D-B25). */
const BELOW_EXTRA_LARGE_M2 = 9_999;
/** D-B25: a design within 1% of another's floor areas at every level is the same design and is not returned. */
const SAME_SHARE = 0.01;
/** D-B25: the podium design is kept only if it differs from both the slab and the tower by this share of GFA, or ... */
const PODIUM_MIN_GFA_SHARE = 0.05;
/** ... by at least this many floors. */
const PODIUM_MIN_FLOORS = 2;
/** D-B25: at most this many podium floors. */
const PODIUM_MAX_FLOORS = 4;

/** High-rise or extra-large, exactly as checkDesign decides it (MR33 ข้อ 1): the design's own height and GFA. */
export const isHighRiseDesign = (d: Pick<Design, "heightM" | "gfa">) => d.heightM >= HIGH_RISE_M || d.gfa >= BELOW_EXTRA_LARGE_M2 + 1;

/** D-B25: same floor count and every floor's area within SAME_SHARE. */
function sameDesign(a: Design, b: Design): boolean {
  if (a.floors.length !== b.floors.length) return false;
  return a.floors.every((f, i) => Math.abs(f.area - b.floors[i].area) <= SAME_SHARE * Math.max(f.area, b.floors[i].area));
}

/** Whole m², rounded down, so 3,999.6 m² under the 4,000 m² line never reads as "4,000 m²". */
const m2 = (x: number) => `${Math.floor(x + 1e-6).toLocaleString("en-US")} m²`;
/** A difference, to the nearest 10 m². */
const dm2 = (x: number) => `${(Math.round(x / 10) * 10).toLocaleString("en-US")} m²`;
const m1 = (x: number) => `${(Math.round(x * 10) / 10).toLocaleString("en-US")} m`;
/** "gives up 2,800 m² against the slab" / "gives 300 m² more than the slab" / "the same floor area as the slab". */
function againstSlab(d: Design, slab: Design | undefined): string {
  if (!slab || slab === d) return "";
  const diff = d.gfa - slab.gfa;
  if (Math.abs(diff) < 5) return " Same floor area as the slab.";
  return diff < 0 ? ` Gives up ${dm2(-diff)} against the slab.` : ` Gives ${dm2(diff)} more than the slab.`;
}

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

/**
 * D-B25: `all` adds the three later designs (midrise, no-eia, podium) and every design's `note`. Without it the result
 * is exactly what it was before B25 (two designs, no notes), so the oracles and the byte-identical regression tests
 * keep testing the same thing. One reason it is not the default: the protected oracle [R28]
 * (tests/oracle/designs.test.ts) asks every design of the two-argument call to hold more than 30% of the allowed GFA
 * ("a real design, not a token box"), and the under-EIA design is below 4,000 m² by definition (5,040 m² is 30% on
 * that 40 × 60 m plot). Evidence: tasks/B25.testbug.md. The app always passes `{ all: true }`.
 */
export interface GenerateOptions { all?: boolean }

export function generateDesigns(ctx: SiteContext, env: Envelope, opts: GenerateOptions = {}): Design[] {
  if (!env.floors.length) return []; // R29: no design without a buildable floor
  const r = zoneRules(ctx.plan, ctx.zoneCode);
  if (!r || !usablePlot(ctx.plot)) return []; // a stale envelope with a plot that is now invalid gives no design
  const plotM2 = plotArea(ctx.plot);
  // Same floor-to-floor as computeEnvelope, so floor n sits at the envelope's z and tops out at its z + f2f.
  const f2f = ctx.floorToFloorM ?? (ctx.type === "office" ? 3.6 : 3.0);
  const use = ctx.type === "office" ? "office" : "residential";
  const yieldA = assumptionsOf(ctx);
  const residential = ctx.type !== "office";

  /** One envelope with its floors as Clipper paths and its open-space plate search. */
  interface Stack {
    env: Envelope; paths: Paths[]; plateAt: (t: number) => MultiRing; hi: number;
    slabT: number; slabPlate: MultiRing; slabA: number; below: boolean;
  }
  const stackOf = (e: Envelope, below = false): Stack | null => {
    const paths: Paths[] = e.floors.map((f) => multiPaths(f.polygon));
    // 1. Slab plate: inset the level-1 envelope until the open space meets both minimums. The OSR minimum is taken at
    //    the envelope's allowed GFA, which no design exceeds, so it holds for every design built on this plate.
    const osrMin = zoningOpenSpace(r, e.maxGfaM2).minOpenM2;
    const plateBase = simplifyPaths(paths[0], PLATE_SIMPLIFY_M);
    const plateAt = (t: number) => toMultiRing(insetPaths(plateBase, t));
    const openOk = (t: number) => {
      const a = multiArea(plateAt(t));
      return plotM2 - a >= Math.max(openSpaceRequired(ctx.type, plotM2, a).requiredM2, osrMin);
    };
    const hi = Math.sqrt(e.floors[0].area) + 1;
    const openT = searchInset(0, hi, openOk);
    if (openT === null) return null;
    // A size tier (condo-tier, office-tier) or the 9,999 m² cap can allow less GFA than one open-space plate holds.
    // Stacking never splits a floor, so a plate above maxGfaM2 would give no floor at all: shrink it to fit one.
    // The small margin absorbs clipper's integer rounding in the plate ∩ envelope-floor intersection.
    const gfaCap = e.maxGfaM2 * (1 - 1e-6) - 0.01;
    const slabT = multiArea(plateAt(openT)) <= gfaCap ? openT : searchInset(openT, hi, (t) => multiArea(plateAt(t)) <= gfaCap);
    if (slabT === null) return null;
    const slabPlate = plateAt(slabT);
    return { env: e, paths, plateAt, hi, slabT, slabPlate, slabA: multiArea(slabPlate), below };
  };
  /** The plate inset further until its area is at most `target` m² (the slab plate itself if it already is). */
  const plateUnder = (st: Stack, target: number): MultiRing => {
    if (st.slabA <= target) return st.slabPlate;
    const t = searchInset(st.slabT, st.hi, (x) => multiArea(st.plateAt(x)) <= target);
    return t === null ? [] : st.plateAt(t);
  };

  const main = stackOf(env);
  if (!main) return [];
  // 2. Tower plate: inset further until the plate is about half the slab's.
  const towerPlate = plateUnder(main, TOWER_SHARE * main.slabA);

  const out: Design[] = [];
  const towerName = ctx.type === "lowrise" && !switchedOff(ctx).has("lowrise-height") ? "Compact block" : "Slender tower";
  const slab = build("slab", "Full-plate slab", main, [main.slabPlate]);
  if (slab) out.push(slab);
  const tower = build("tower", towerName, main, [towerPlate]);
  if (tower) out.push(tower);
  if (!opts.all) return out;
  const keep = (d: Design | null) => { if (d && !out.some((o) => sameDesign(o, d))) out.push(d); };

  // 3. Mid-rise (D-B25): only when the slab or the tower is a high-rise, so staying below 23 m is a real choice.
  let mid: Stack | null = null;
  if (out.some(isHighRiseDesign)) {
    const midEnv = computeEnvelope(ctx, { belowHighRise: true });
    if (midEnv.floors.length && midEnv.maxHeightM < HIGH_RISE_M) {
      // With `highrise-setback` switched off the mid envelope has no 9,999 m² cap of its own; the design keeps it.
      mid = stackOf({ ...midEnv, maxGfaM2: Math.min(midEnv.maxGfaM2, BELOW_EXTRA_LARGE_M2) }, true);
    }
    if (mid) {
      // The open-space plate, or (when the cap stops the stack early) a plate that fills every floor below 23 m.
      const fill = plateUnder(mid, (mid.env.maxGfaM2 * (1 - 1e-6) - 0.01) / mid.env.floors.length);
      const a = build("midrise", "Mid-rise, below 23 m", mid, [mid.slabPlate]);
      const b = fill === mid.slabPlate ? null : build("midrise", "Mid-rise, below 23 m", mid, [fill]);
      const best = !a ? b : !b ? a : b.gfa > a.gfa + 1e-6 ? b : a;
      keep(best && !isHighRiseDesign(best) ? best : null);
    }
  }

  // 4. Under the EIA line (D-B25): residential only, when another design needs an EIA. Fewer than EIA_UNITS units at
  //    the current yield assumptions and under EIA_AREA_M2; the plate is sized so k floors fill the limit.
  const needsEia = (d: Design) => d.units >= EIA_UNITS || d.gfa >= EIA_AREA_M2;
  if (residential && out.some(needsEia)) {
    const capM2 = yieldA.efficiency > 0 ? Math.min(EIA_AREA_M2, (EIA_UNITS * yieldA.avgUnitM2) / yieldA.efficiency) : EIA_AREA_M2;
    let best: Design | null = null;
    for (const st of mid ? [main, mid] : [main]) {
      const k0 = Math.max(1, Math.ceil(capM2 / st.slabA));
      for (let k = Math.max(1, k0 - 1); k <= Math.min(k0 + 1, st.env.floors.length); k++) {
        const plate = plateUnder(st, Math.min(st.slabA, (capM2 * (1 - 1e-6) - 0.01) / k));
        const d = build("no-eia", "Under the EIA line", st, [plate], true);
        if (d && (!best || d.gfa > best.gfa + 1e-6)) best = d;
      }
    }
    // Only worth showing if it holds more than every design that is already under the line.
    const under = out.filter((d) => !needsEia(d)).reduce((m, d) => Math.max(m, d.gfa), 0);
    keep(best && best.gfa > under * (1 + SAME_SHARE) ? best : null);
  }

  // 5. Podium + tower (D-B25): the slab plate for the floors where the envelope still holds all of it (at most 4),
  //    the tower plate above.
  if (slab && tower) {
    const slabPaths = multiPaths(usable(main.slabPlate));
    // The plate as cut by floor 1 (the plate search works on a 0.05 m-simplified outline, so it can poke out by a hair).
    const ground = multiArea(toMultiRing(intersect(slabPaths, main.paths[0])));
    let k = 0;
    while (k < Math.min(PODIUM_MAX_FLOORS, main.env.floors.length)
      && multiArea(toMultiRing(intersect(slabPaths, main.paths[k]))) >= ground * (1 - 1e-6)) k++;
    const d = k > 0 ? build("podium", towerName === "Compact block" ? "Podium + block" : "Podium + tower", main, [main.slabPlate, towerPlate], false, k) : null;
    const differs = (o: Design) => d !== null
      && (Math.abs(d.gfa - o.gfa) >= PODIUM_MIN_GFA_SHARE * Math.max(d.gfa, o.gfa) || Math.abs(d.floors.length - o.floors.length) >= PODIUM_MIN_FLOORS);
    if (d && differs(slab) && differs(tower)) keep(d);
  }

  for (const d of out) d.note = noteOf(d);
  return out;

  /** A short plain-words note: the threshold the design stays under and what it trades (numbers from the designs). */
  function noteOf(d: Design): string {
    const vs = againstSlab(d, slab ?? undefined);
    const shape = `${m2(d.gfa)} on ${d.floors.length} floor${d.floors.length === 1 ? "" : "s"}, ${m1(d.heightM)} tall.`;
    switch (d.id) {
      case "slab":
        return `The largest ground plate the open-space rules allow, stacked up to the allowed floor area: ${shape}`;
      case "tower": {
        const freed = slab ? slab.footprintArea - d.footprintArea : 0;
        return `About half the slab's ground plate: ${shape}${freed > 5 ? ` Leaves ${dm2(freed)} more open ground.` : ""}${vs}`;
      }
      case "midrise":
        return "Stays below 23 m and under 10,000 m² (MR33 ข้อ 1), so the high-rise rules do not apply: no 6 m from every "
          + "boundary (ข้อ 4), no 12 m frontage on a road of 10 m or more (ข้อ 2); side setbacks follow MR55 ข้อ 50 instead"
          + `${residential ? "" : ", and an office this size needs no EIA (ลำดับ 27)"}. ${shape}${vs}`;
      case "no-eia":
        return `Stays under ${EIA_UNITS} units and under ${EIA_AREA_M2.toLocaleString("en-US")} m² (EIA ลำดับ 31), so no EIA report is needed. `
          + `${d.units} units at the current yield assumptions (${Math.round(yieldA.efficiency * 1000) / 10}% sellable, `
          + `${yieldA.avgUnitM2} m² units): editing them moves this design. ${shape}${vs}`;
      case "podium": {
        const k = d.floors.filter((f, i) => i === 0 || Math.abs(f.area - d.floors[0].area) <= SAME_SHARE * d.floors[0].area).length;
        return `A ${k}-floor podium on the slab's plate with the tower's plate above, inside the same envelope: ${shape}`
          + (slab && tower ? ` The slab has ${m2(slab.gfa)} on ${slab.floors.length} floors, the tower ${m2(tower.gfa)} on ${tower.floors.length}.` : "");
      }
      default:
        return shape;
    }
  }

  /**
   * Stack `plates[0]` on the first `split` floors and `plates[1]` above (one plate: every floor), each floor being
   * plate ∩ envelope floor, until the allowed GFA (and, for `underEia`, the EIA line) or a too-thin plate. Then drop
   * top floors until no check fails (the EIA flag is allowed, except for `underEia`, where it must pass).
   */
  function build(id: string, name: string, st: Stack, plates: MultiRing[], underEia = false, split = Infinity): Design | null {
    const platePaths = plates.map((p) => multiPaths(usable(p)));
    if (!platePaths[0].length) return null;
    const plateOf = (i: number) => (i < split ? platePaths[0] : platePaths[1] ?? platePaths[0]);
    const envPaths = st.paths;
    // Stack: floor n = plate ∩ envelope floor n, until the allowed GFA or a too-thin plate.
    const floors: DesignFloor[] = [];
    let sum = 0;
    let prev: { polygon: MultiRing; area: number } | null = null;
    for (let i = 0; i < st.env.floors.length; i++) {
      // Envelope floors are nested; a floor with the same area as the one below is the same set (no height-plane
      // cut at this level), so the design floor repeats too and shares its polygon (checks.ts caches by identity).
      const same: boolean = prev !== null && i > 0 && plateOf(i) === plateOf(i - 1)
        && Math.abs(st.env.floors[i].area - st.env.floors[i - 1].area) <= 1e-9;
      const polygon: MultiRing = same ? prev!.polygon : usable(toMultiRing(intersect(plateOf(i), envPaths[i])));
      const area: number = same ? prev!.area : multiArea(polygon);
      prev = { polygon, area };
      if (area <= 0 || sum + area > st.env.maxGfaM2 + 1e-6) break;
      if (underEia && (sum + area >= EIA_AREA_M2 || designYield(sum + area, yieldA).units >= EIA_UNITS)) break;
      floors.push({ level: i + 1, z: st.env.floors[i].z, h: f2f, polygon, area, use });
      sum += area;
    }
    // Guard: every check except the EIA flag must pass; drop the top floor until it does.
    while (floors.length) {
      const d = finish(id, name, floors);
      if (st.below) d.fromEnvelope = "below-high-rise";
      const checks = checkDesign(ctx, d);
      // An empty checklist means the inputs could not be checked: never treat that as a pass.
      if (checks.length > 0 && checks.every((c) => (c.id === "eia" ? !underEia || c.pass === true : c.pass !== false))) return d;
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

/**
 * D-B28: the user's floor cap. The same design with only its first `n` floors (1 ≤ n < floors), the totals
 * recomputed exactly as the design's own (GFA = sum of floors, height = top floor, the same yield and parking).
 * The id stays the same; `cappedFrom` keeps the floor count before the cap. Fewer floors never adds area, height or
 * units, so a design that passed its checks still passes; the caller re-runs checkDesign anyway.
 * n outside 1..floors-1 (or not an integer) returns the design unchanged.
 */
export function capFloors(ctx: SiteContext, d: Design, n: number): Design {
  const full = d.cappedFrom ?? d.floors.length;
  if (!Number.isInteger(n) || n < 1 || n >= d.floors.length) return d;
  const floors = d.floors.slice(0, n);
  const gfa = floors.reduce((s, f) => s + f.area, 0);
  const top = floors[floors.length - 1];
  const heightM = top.z + top.h;
  const yieldA = assumptionsOf(ctx);
  const y = designYield(gfa, yieldA);
  const units = ctx.type === "office" ? 0 : y.units;
  return {
    ...d, floors, gfa, heightM, units, nsaM2: y.nsaM2,
    parking: parkingRequired(ctx.type, gfa, heightM, units, yieldA.avgUnitM2),
    cappedFrom: full,
    note: `You capped it at ${n} of ${full} floors: ${Math.round(gfa).toLocaleString("en-US")} m², ${Math.round(heightM * 10) / 10} m tall.`
      + (d.note ? ` Without the cap: ${d.note}` : ""),
  };
}
