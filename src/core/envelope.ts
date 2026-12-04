// The 3D allowed envelope: per-floor slices of the per-edge setback footprint (CONTRACT "Envelope semantics").
//
// Sources: MR55 ข้อ 41 road setback, ข้อ 44 height plane, ข้อ 50 side setback; MR33 ข้อ 1 (high-rise ≥ 23 m),
// ข้อ 2 gate, ข้อ 4 6 m all round, ข้อ 5 FAR ≤ 10; G56 FAR (zone clause) and ข้อ 19(9)/20(9) condo tier.

import { plotArea, pointSegDist, usablePlot } from "./geometry";
import { edgeBuffers, plotPaths, setbackFootprint, subtract, toMultiRing } from "./offset";
import {
  BLANK_WALL_LOW_M, blankSideSetbackM, condoTier, condoTierStatus, frontageLinkAt, HIGH_RISE_M, highRiseGate, MAX_ROW_M, lowRiseTopM, minFloorHeightM,
  officeTier, officeTierStatus, roadSetbackM, sideSetbackM,
} from "./rules";
import type { Envelope, EnvelopeFloor, MultiRing, Ring, SiteContext } from "./types";
import { zoneRules } from "./zones";

/** Floors whose slice is at most this are dropped (CONTRACT: "slice area > 0.5 m²"). */
const MIN_FLOOR_M2 = 0.5;
/** Safety stop for the level loop (a 1,000 m tower is far beyond any Bangkok plot). */
const MAX_LEVELS = 400;
/** MR33 ข้อ 1: an "extra-large" building has ≥ 10,000 m² of floor area; below that is 9,999. */
const BELOW_EXTRA_LARGE_M2 = 9_999;
/** MR33 ข้อ 2: the gate's right-of-way tier changes at 30,000 m². */
const GATE_TIER_M2 = 30_000;

/**
 * Envelope rules the user may switch off (SiteContext.disabledRules) to see what each one costs:
 *  - `highrise-setback`: the 6 m all-round strip of MR33 ข้อ 4 is dropped; the MR55 ข้อ 50 side/rear setback
 *    (3 m, its largest class) and the MR55 ข้อ 41 road setback still apply.
 *  - `height-plane`: the 2 × (road width + distance) cap of MR55 ข้อ 44 is dropped; height is then limited only by
 *    the other rules (the allowed-GFA caps and, below 23 m, the height class).
 *  - `road-setback`: the road edge takes the side setback of its height class instead of MR55 ข้อ 41.
 *  - `lowrise-height` (type "lowrise" only): the cap that keeps a low-rise below the 23 m high-rise line is dropped,
 *    and the envelope is the one a condo of the same plot gets (a high-rise where the MR33 ข้อ 2 gate passes).
 * Everything else is mandatory and cannot be switched off: the zone's FAR and OSR are the city plan's own limits
 * (G56 zone clause) and are the point of the tool, so `disabledRules: ["far"]` (or "osr", or any id not listed here)
 * changes nothing. The same goes for the high-rise gate, the size tiers and the MR33 ข้อ 5 FAR ≤ 10 cap.
 */
export const TOGGLEABLE_RULES = ["highrise-setback", "height-plane", "road-setback", "lowrise-height"] as const;
export type ToggleableRule = (typeof TOGGLEABLE_RULES)[number];

/** The toggleable rules switched off in `ctx`; unknown and non-toggleable ids are ignored. */
export function switchedOff(ctx: SiteContext): Set<ToggleableRule> {
  const off = new Set<ToggleableRule>();
  if (!Array.isArray(ctx.disabledRules)) return off;
  for (const id of TOGGLEABLE_RULES) if (ctx.disabledRules.includes(id)) off.add(id);
  return off;
}

const area = (m: MultiRing) => m.reduce((s, r) => s + plotArea(r), 0);

/** Corner plots: at most this many SiteContext.extraRoads are used (DECISIONS D-A07). */
export const MAX_EXTRA_ROADS = 3;

/** One plot edge that faces a public road, with that road's right-of-way. */
export interface RoadEdge { edge: number; rowM: number }

/**
 * The plot's road edges for an `n`-edge plot: the main road (ctx.roadEdge, ctx.roadRowM) first, then the first
 * MAX_EXTRA_ROADS usable ctx.extraRoads. An extra entry is skipped if it is not an object, its edge is not an integer
 * in [0, n), it is the main road edge or an edge already listed, or its rowM is not a finite number in [0, MAX_ROW_M] (D-A09). Never throws.
 */
export function roadEdges(ctx: SiteContext, n: number): RoadEdge[] {
  const out: RoadEdge[] = [{ edge: ctx.roadEdge, rowM: ctx.roadRowM }];
  if (!Array.isArray(ctx.extraRoads)) return out;
  for (const r of ctx.extraRoads as unknown[]) {
    if (out.length > MAX_EXTRA_ROADS) break;
    if (!r || typeof r !== "object") continue;
    const { edge, rowM } = r as Partial<RoadEdge>;
    if (typeof edge !== "number" || !Number.isInteger(edge) || edge < 0 || edge >= n) continue;
    if (typeof rowM !== "number" || !Number.isFinite(rowM) || rowM < 0 || rowM > MAX_ROW_M) continue;
    if (out.some((o) => o.edge === edge)) continue;
    out.push({ edge, rowM });
  }
  return out;
}

/**
 * Blank side walls (DECISIONS D-A10): the usable ctx.blankWallEdges of an `n`-edge plot, ascending. An entry is
 * skipped if it is not an integer in [0, n), is a road edge (`roads`, from roadEdges), or repeats. Never throws.
 */
export function blankEdges(ctx: SiteContext, n: number, roads: RoadEdge[] = roadEdges(ctx, n)): number[] {
  if (!Array.isArray(ctx.blankWallEdges)) return [];
  const out = new Set<number>();
  for (const e of ctx.blankWallEdges as unknown[]) {
    if (typeof e !== "number" || !Number.isInteger(e) || e < 0 || e >= n) continue;
    if (roads.some((r) => r.edge === e)) continue;
    out.add(e);
  }
  return [...out].sort((a, b) => a - b);
}
const segLen = (a: [number, number], b: [number, number]) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** One way to build on the plot: a height class with its side setback, road setback and height limit. */
interface Scheme {
  // "mid15": 9 m < H ≤ 15 m, offered only when the plot has blank side walls (D-A10): their setback is 1 m up to
  // 15 m (BKK ข้อ 55) but 2 m in the "mid" class above it.
  kind: "high" | "mid" | "mid15" | "low";
  side: number;         // every non-road edge with openings
  blank: number;        // every blank-wall edge (ctx.blankWallEdges, D-A10); = side for the high class
  roads: number[];      // each road edge (same order as roadEdges) before the height plane
  sideId: "side-setback" | "highrise-setback";
  roadId: "road-setback" | "side-setback" | "highrise-setback";
  fits: (top: number) => boolean; // may a floor with this top be part of the building?
}

// heightCut: the levels stopped because the next floor's top left the scheme's height class (s.fits), not because
// the footprint emptied.
interface Sliced { floors: EnvelopeFloor[]; planeCut: boolean; heightCut: boolean }

/**
 * With the height plane on, the levels end where the plane empties the footprint. With it off nothing in the
 * geometry ends them, so the column is cut once both hold: (a) the floor top is above the height the plane would
 * have allowed anywhere on the plot, 2 × (W + farthest plot point from the road edge), so every level of the
 * plane-on envelope is still there; and (b) the levels so far hold `capM2`, the allowed GFA from the other rules.
 */
interface PlaneOff { topM: number; capM2: number }

function slice(ctx: SiteContext, roads: RoadEdge[], blanks: number[], s: Scheme, f2f: number, planeOff: PlaneOff | null): Sliced {
  const plot = ctx.plot, n = plot.length;
  const dist = plot.map(() => s.side);
  for (const i of blanks) dist[i] = s.blank;
  roads.forEach((r, k) => { dist[r.edge] = s.roads[k]; });
  // Base footprint with the fixed setbacks; each level then only removes wider road-edge buffers, and the
  // levels shrink monotonically, so level n+1 = level n − ∪ buffer(road edge k, d_k,{n+1}).
  // The plot passed validatePlot (computeEnvelope), so redundant discs may be skipped (offset.ts discRedundant).
  let current = subtract(plotPaths(plot), edgeBuffers(plot, dist, true));
  const floors: EnvelopeFloor[] = [];
  let planeCut = false;
  let heightCut = false;
  const lastRoad = s.roads.slice();
  let sum = 0;
  for (let level = 1; level <= MAX_LEVELS; level++) {
    const top = level * f2f;
    if (!s.fits(top)) { heightCut = true; break; }
    if (planeOff && top > planeOff.topM && sum >= planeOff.capM2) break;
    // MR55 ข้อ 44 at the floor's top, for each road k: top ≤ 2 (W_k + d_k)  ⇔  d_k ≥ top/2 − W_k. Meeting every
    // road's plane is the same as keeping the lowest plane at each point (corner plots, DECISIONS D-A07).
    let ds: number[] | null = null;
    roads.forEach((r, k) => {
      const dRoad = planeOff ? s.roads[k] : Math.max(s.roads[k], top / 2 - r.rowM);
      if (dRoad > lastRoad[k]) {
        ds ??= new Array(n).fill(0);
        ds[r.edge] = dRoad;
        lastRoad[k] = dRoad;
      }
    });
    if (ds) {
      current = subtract(current, edgeBuffers(plot, ds, true));
      planeCut = true;
    }
    const polygon = toMultiRing(current);
    const a = area(polygon);
    if (a <= MIN_FLOOR_M2) break;
    floors.push({ level, z: (level - 1) * f2f, polygon, area: a });
    sum += a;
  }
  return { floors, planeCut, heightCut };
}

/**
 * D-B25: `belowHighRise` drops the high class, so the envelope is the best class below 23 m (mid, the blank-wall
 * ≤ 15 m class, or low), with their MR55 ข้อ 50 sides, ข้อ 41 road setbacks, the same height plane and size tiers, and
 * (where the gate passes) the 9,999 m² cap that keeps it out of MR33's extra-large class. This is the envelope a
 * condo or office gets if it chooses to stay a mid-rise (designs.ts "midrise"). Omitted: the result is as before.
 */
export interface EnvelopeOptions { belowHighRise?: boolean }

const emptyEnvelope = (binding: string[]): Envelope => ({ footprint: [], floors: [], maxHeightM: 0, maxGfaM2: 0, geomGfaM2: 0, binding });

/**
 * CONTRACT computeEnvelope. Policy:
 *  - MR33 ข้อ 2 gate passes → high-rise envelope: every edge ≥ 6 m (MR33 ข้อ 4), road edge max(6, ข้อ 41).
 *  - gate fails → floors with top < 23 m, 3 m sides (MR55 ข้อ 50, 9 < H < 23), GFA < 10,000; `highrise-gate` binds.
 *  - Every class that applies is tried (high → mid → low, where low is H ≤ 9 m with 2 m sides) and the one with the
 *    largest allowed GFA is the envelope (ties keep the taller class): a plot too narrow for a useful tower still
 *    gets the smaller building the law allows there (DECISIONS D-25).
 *  - type "lowrise" never gets the high class (rule `lowrise-height`, DECISIONS D-19): its floors stop at the tallest
 *    whole floor below 23 m, so none of the high-rise rules (6 m all round, the gate) applies to it.
 * Unknown zone: returns an empty envelope with binding ["zone"] instead of throwing, so the UI can show a message.
 * ctx.disabledRules switches off the rules in TOGGLEABLE_RULES (see there); with none of them off the result is
 * the same as with no disabledRules at all.
 * Corner plots (ctx.extraRoads, DECISIONS D-A07): every road edge (roadEdges) takes its own ข้อ 41 setback and its own
 * ข้อ 44 plane from its own ROW, exactly as the main road; a switched-off road-setback or height-plane covers them
 * all. The high-rise gate, frontage and size tiers still use the main road. No extra road = the one-road envelope.
 * Blank side walls (ctx.blankWallEdges, DECISIONS D-A10): in the mid and low classes a blank edge takes 2 m / 1 m
 * (blankSideSetbackM) instead of 3 m / 2 m, and a ≤ 15 m class (1 m on blank edges) is tried between them. The
 * high class keeps 6 m on every side. No blank edge = the envelope as before.
 */
export function computeEnvelope(ctx: SiteContext, opts: EnvelopeOptions = {}): Envelope {
  const rules = zoneRules(ctx.plan, ctx.zoneCode);
  if (!rules) return emptyEnvelope(["zone"]);
  // Bad inputs give an empty envelope with binding ["input"], never a throw: the UI must not crash (A01 review note 4).
  const plot: Ring = ctx.plot;
  if (!Array.isArray(plot) || plot.length < 3 || !plot.every((p) => Number.isFinite(p?.[0]) && Number.isFinite(p?.[1]))) {
    return emptyEnvelope(["input"]);
  }
  // A plot validatePlot rejects (self-intersecting, a spike, < 3 distinct corners, under 20 m²) or one beyond
  // MAX_COORD_M gets no envelope (R29): a bow-tie used to give one, and 1e12 m coordinates made Clipper throw.
  if (!usablePlot(plot)) return emptyEnvelope(["input"]);
  const n = plot.length;
  if (!Number.isInteger(ctx.roadEdge) || ctx.roadEdge < 0 || ctx.roadEdge >= n) return emptyEnvelope(["input"]);
  if (!Number.isFinite(ctx.roadRowM) || ctx.roadRowM < 0 || ctx.roadRowM > MAX_ROW_M) return emptyEnvelope(["input"]);
  const f2f = ctx.floorToFloorM ?? (ctx.type === "office" ? 3.6 : 3.0);
  if (!Number.isFinite(f2f) || f2f <= 0) return emptyEnvelope(["input"]);
  const W = Math.max(0, ctx.roadRowM);
  // The main road first; corner plots add up to MAX_EXTRA_ROADS more, each with its own ROW (types.ts extraRoads).
  const roads = roadEdges(ctx, n);
  // Blank side walls (D-A10): never a road edge. With none, every scheme below is exactly what it was before.
  const blanks = blankEdges(ctx, n, roads);
  const plotM2 = plotArea(plot);
  const frontageM = segLen(plot[ctx.roadEdge], plot[(ctx.roadEdge + 1) % n]);
  const farCap = rules.far * plotM2;
  const off = switchedOff(ctx);

  // MR33 ข้อ 2 has two right-of-way tiers by GFA. Ask with the GFA the zone allows; if only the ≤ 30,000 m²
  // tier passes, a high-rise is still allowed with its GFA held to 30,000 m².
  // Each tier also needs its road link (ctx.frontageLink, D-B14): "not-connected" fails that tier like a narrow road.
  const fullGfa = Math.min(farCap, 10 * plotM2);
  const gateFull = highRiseGate({ frontageM, rowM: W, gfaM2: fullGfa, link: frontageLinkAt(ctx.frontageLink, fullGfa > GATE_TIER_M2 ? 18 : 10) });
  const gateSmall = highRiseGate({ frontageM, rowM: W, gfaM2: Math.min(farCap, GATE_TIER_M2), link: frontageLinkAt(ctx.frontageLink, 10) });
  const highAllowed = gateFull.allowed || gateSmall.allowed;
  // Low-rise residential means below the 23 m high-rise line (ACT s.4, MR33 ข้อ 1), so the high class is not offered.
  const lowRiseCap = ctx.type === "lowrise" && !off.has("lowrise-height");
  const gateCapM2 = gateFull.allowed ? Infinity : GATE_TIER_M2;

  // MR55 ข้อ 41 for a building of this height and storeys, on each road edge's own right-of-way.
  const tall = (heightM: number, storeys: number) =>
    roads.map((r) => roadSetbackM(Math.max(0, r.rowM), { storeys, heightM, floorAreaM2: storeys * plotM2, isHouse: false }));
  const schemes: Scheme[] = [];
  // Road edges: the MR55 ข้อ 41 setback, or with `road-setback` off the side setback of the class.
  const roadOf = (side: number, sideId: Scheme["sideId"], row41: number[]): Pick<Scheme, "roads" | "roadId"> =>
    off.has("road-setback") ? { roads: row41.map(() => side), roadId: sideId } : { roads: row41, roadId: "road-setback" };
  if (highAllowed && !lowRiseCap && !opts.belowHighRise) {
    if (off.has("highrise-setback")) {
      // MR33 ข้อ 4 off: the MR55 ข้อ 50 side setback (3 m, its class above 9 m) and the ข้อ 41 road setback.
      // A blank wall makes no difference here (D-A10): the what-if keeps one side value for the high class.
      const side = sideSetbackM(HIGH_RISE_M - 1);
      schemes.push({ kind: "high", side, blank: side, sideId: "side-setback", ...roadOf(side, "side-setback", tall(HIGH_RISE_M, 8)), fits: () => true });
    } else {
      // MR33 ข้อ 4: 6 m from every boundary, the road edges included (more if ข้อ 41 asks for more).
      // Blank walls too (D-A10): MR33 ข้อ 4 does not depend on openings.
      const side = sideSetbackM(HIGH_RISE_M);
      schemes.push({
        kind: "high", side, blank: side, roads: tall(HIGH_RISE_M, 8).map((d) => (off.has("road-setback") ? side : Math.max(side, d))),
        sideId: "highrise-setback", roadId: "highrise-setback", fits: () => true,
      });
    }
  }
  const midTop = lowRiseTopM(f2f); // highest floor top strictly below 23 m
  const lowTop = Math.floor((9 + 1e-9) / f2f) * f2f;           // highest floor top ≤ 9 m
  if (midTop > 9) {
    const side = sideSetbackM(midTop);
    schemes.push({
      kind: "mid", side, blank: blankSideSetbackM(midTop), sideId: "side-setback",
      ...roadOf(side, "side-setback", tall(midTop, Math.round(midTop / f2f))),
      fits: (t) => t < HIGH_RISE_M,
    });
  }
  // D-A10: a blank wall's setback depends on the building's TOTAL height (1 m up to 15 m, 2 m above, BKK ข้อ 55), so
  // with blank edges a class that stops at 15 m can beat the taller "mid" class on a narrow plot. Its wall-with-
  // openings sides are the mid class's (3 m above 9 m), so without blank edges it could never beat "mid": not offered.
  const top15 = Math.floor((BLANK_WALL_LOW_M + 1e-9) / f2f) * f2f; // highest floor top ≤ 15 m
  if (blanks.length > 0 && top15 > 9 && top15 < midTop && blankSideSetbackM(midTop) !== blankSideSetbackM(top15)) {
    const side = sideSetbackM(top15);
    schemes.push({
      kind: "mid15", side, blank: blankSideSetbackM(top15), sideId: "side-setback",
      ...roadOf(side, "side-setback", tall(top15, Math.round(top15 / f2f))),
      fits: (t) => t <= BLANK_WALL_LOW_M + 1e-9,
    });
  }
  if (lowTop > 0) {
    const side = sideSetbackM(lowTop);
    schemes.push({
      kind: "low", side, blank: blankSideSetbackM(lowTop), sideId: "side-setback",
      ...roadOf(side, "side-setback", tall(lowTop, Math.round(lowTop / f2f))),
      fits: (t) => t <= 9 + 1e-9,
    });
  }

  // Allowed-GFA limits other than the envelope's own floor area, for a building of this class.
  const capLimits = (isHigh: boolean): { id: string; value: number }[] => {
    const limits: { id: string; value: number }[] = [{ id: "far", value: farCap }];
    // Size tiers only where the zone clause has them and they are encoded (rules.ts condoTierStatus / officeTierStatus).
    if (ctx.type === "condo" && condoTierStatus(ctx.plan, ctx.zoneCode) === "modelled") {
      limits.push({ id: "condo-tier", value: condoTier(0, W, ctx.stationDistanceM).maxGfaM2 });
    }
    // G56 ข้อ 20 office tier is by operating area; GFA is used as a conservative stand-in (operating area ≤ GFA).
    if (ctx.type === "office" && officeTierStatus(ctx.plan, ctx.zoneCode) === "modelled") {
      limits.push({ id: "office-tier", value: officeTier(0, W, ctx.stationDistanceM).maxOperatingAreaM2 });
    }
    if (isHigh) {
      limits.push({ id: "far", value: 10 * plotM2 }); // MR33 ข้อ 5: FAR ≤ 10 for high-rise / extra-large
      limits.push({ id: "highrise-gate", value: gateCapM2 });
    } else if (!highAllowed) {
      // A mid/low envelope must stay below 10,000 m²: an extra-large building falls under MR33 too.
      limits.push({ id: "highrise-gate", value: BELOW_EXTRA_LARGE_M2 });
    } else {
      // ≥ 10,000 m² is extra-large whatever the height, so the MR33 ข้อ 2 gate's GFA tier holds for a lower class too
      // (> 30,000 m² needs an 18 m road). It is not toggleable; without it a mid-rise with `highrise-setback` off (or
      // a low-rise) on a 10-17 m road was allowed 63,894 m² (DECISIONS D-25).
      if (gateCapM2 < Infinity) limits.push({ id: "highrise-gate", value: gateCapM2 });
      if (off.has("highrise-setback")) return limits;
      // The gate passed but the 6 m all-round high-rise footprint was empty (the fallback to a lower class), or the
      // type is low-rise: the cap is kept, because ≥ 10,000 m² is extra-large whatever the height and would need that
      // 6 m setback (MR33 ข้อ 1, ข้อ 4); it is labelled `highrise-setback` (A01 review note 2). With that rule
      // switched off the cap has no reason left and is dropped.
      limits.push({ id: "highrise-setback", value: BELOW_EXTRA_LARGE_M2 });
    }
    return limits;
  };
  // Main road only: a corner plot's extra roads only lower the plane, so this is still an upper bound (PlaneOff).
  const planeOffTop = () => {
    const a = plot[ctx.roadEdge], b = plot[(ctx.roadEdge + 1) % n];
    return 2 * (W + Math.max(...plot.map((p) => pointSegDist(p, a, b))));
  };

  // Allowed GFA of one class's sliced envelope: the smallest of the limits; every limit equal to that minimum is
  // reported as binding.
  const evaluate = (s: Scheme, sliced: Sliced): Envelope => {
    const { floors, planeCut, heightCut } = sliced;
    const geomGfaM2 = floors.reduce((sum, f) => sum + f.area, 0);
    const limits = capLimits(s.kind === "high");
    const geomId = planeCut ? "height-plane" : s.sideId;
    limits.push({ id: geomId, value: geomGfaM2 });
    const maxGfaM2 = Math.min(...limits.map((l) => l.value));
    const binding = new Set(limits.filter((l) => l.value <= maxGfaM2 + 1e-6).map((l) => l.id));
    if (!highAllowed) binding.add("highrise-gate"); // the gate capped the height even if the GFA cap does not bind
    if (planeCut && maxGfaM2 >= geomGfaM2 - 1e-6) binding.add("height-plane");
    // The low-rise cap stopped the floors below 23 m (not the ≤ 9 m class, whose 2 m sides end it at 9 m).
    if (lowRiseCap && heightCut && s.kind === "mid") binding.add("lowrise-height");
    // The ≤ 15 m class stopped at 15 m: a taller building would need 2 m from the blank walls, not 1 m (D-A10).
    if (heightCut && s.kind === "mid15") binding.add("blank-side-setback");
    const top = floors[floors.length - 1];
    return { footprint: floors[0].polygon, floors, maxHeightM: top.z + f2f, maxGfaM2, geomGfaM2, binding: [...binding] };
  };
  // Upper bound on a class's allowed GFA before slicing it: its caps, and every floor it may have at full plot area.
  const bound = (s: Scheme): number => {
    const caps = Math.min(...capLimits(s.kind === "high").map((l) => l.value));
    if (s.kind === "high") return caps;
    let levels = 0;
    while (levels < MAX_LEVELS && s.fits((levels + 1) * f2f)) levels++;
    return Math.min(caps, levels * plotM2);
  };

  // A smaller building is always allowed where a taller one is, so the envelope is the class with the largest allowed
  // GFA (ties keep the taller class, which is tried first). Taking the first non-empty class instead gave a 12.3 m
  // deep plot a 0.3 m-wide high-rise strip of 356 m² where the mid-rise class allows 3,125 m² (DECISIONS D-25).
  // A class whose upper bound cannot beat the best so far is not sliced, so the usual case (the high class reaches
  // its FAR cap) costs no more than before.
  let tried: Scheme | undefined;
  let best: Envelope | null = null;
  for (const s of schemes) {
    if (best && best.maxGfaM2 >= bound(s) - 1e-9) continue;
    const planeOff = off.has("height-plane")
      ? { topM: planeOffTop(), capM2: Math.min(...capLimits(s.kind === "high").map((l) => l.value)) }
      : null;
    const sliced = slice(ctx, roads, blanks, s, f2f, planeOff);
    tried = s;
    if (sliced.floors.length === 0) continue;
    const env = evaluate(s, sliced);
    if (!best || env.maxGfaM2 > best.maxGfaM2 + 1e-9) best = env;
  }
  // A floor-to-floor height below MR55 ข้อ 22 (3.00 m office, 2.60 m dwelling) fails every design's checklist, so no
  // design is offered; name it here, or the "no design fits" message blamed the setbacks (DECISIONS D-25).
  const lowFloors = f2f < minFloorHeightM(ctx.type) - 1e-9 ? ["floor-height"] : [];
  if (best) return lowFloors.length ? { ...best, binding: [...best.binding, ...lowFloors] } : best;

  // Infeasible: name the setback(s) that empty level 1 on their own; if neither does alone, both together do.
  // Every road edge (corner plots, DECISIONS D-A07) counts as road, never as side.
  const s = tried ?? schemes[schemes.length - 1];
  const binding: string[] = [];
  if (s) {
    const dRoads = roads.map((r, k) => (off.has("height-plane") ? s.roads[k] : Math.max(s.roads[k], f2f / 2 - r.rowM)));
    const roadAlone = plot.map(() => 0);
    const sideAlone = plot.map(() => s.side);
    for (const i of blanks) sideAlone[i] = s.blank;
    roads.forEach((r, k) => { roadAlone[r.edge] = dRoads[k]; sideAlone[r.edge] = 0; });
    const roadEmpties = area(setbackFootprint(plot, roadAlone)) <= MIN_FLOOR_M2;
    const sideEmpties = area(setbackFootprint(plot, sideAlone)) <= MIN_FLOOR_M2;
    if (sideEmpties) binding.push(s.sideId);
    if (roadEmpties) binding.push(dRoads.some((d, k) => d > s.roads[k]) ? "height-plane" : s.roadId);
    if (!sideEmpties && !roadEmpties) binding.push(s.sideId, s.roadId);
  }
  if (!highAllowed) binding.push("highrise-gate");
  return emptyEnvelope([...new Set([...binding, ...lowFloors])]);
}
