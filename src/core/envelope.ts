// The 3D allowed envelope: per-floor slices of the per-edge setback footprint (CONTRACT "Envelope semantics").
//
// Sources: MR55 ข้อ 41 road setback, ข้อ 44 height plane, ข้อ 50 side setback; MR33 ข้อ 1 (high-rise ≥ 23 m),
// ข้อ 2 gate, ข้อ 4 6 m all round, ข้อ 5 FAR ≤ 10; G56 FAR (zone clause) and ข้อ 19(9)/20(9) condo tier.

import { plotArea } from "./geometry";
import { edgeBuffers, plotPaths, setbackFootprint, subtract, toMultiRing } from "./offset";
import {
  condoTier, condoTierStatus, HIGH_RISE_M, highRiseGate, officeTier, officeTierStatus, roadSetbackM, sideSetbackM,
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

const area = (m: MultiRing) => m.reduce((s, r) => s + plotArea(r), 0);
const segLen = (a: [number, number], b: [number, number]) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** One way to build on the plot: a height class with its side setback, road setback and height limit. */
interface Scheme {
  kind: "high" | "mid" | "low";
  side: number;         // every non-road edge
  road: number;         // road edge before the height plane
  sideId: "side-setback" | "highrise-setback";
  roadId: "road-setback" | "highrise-setback";
  fits: (top: number) => boolean; // may a floor with this top be part of the building?
}

interface Sliced { floors: EnvelopeFloor[]; planeCut: boolean }

function slice(ctx: SiteContext, s: Scheme, f2f: number): Sliced {
  const plot = ctx.plot, n = plot.length;
  const dist = plot.map((_, i) => (i === ctx.roadEdge ? s.road : s.side));
  // Base footprint with the fixed setbacks; each level then only removes a wider road-edge buffer, and the
  // levels shrink monotonically, so level n+1 = level n − buffer(road edge, d_{n+1}).
  let current = subtract(plotPaths(plot), edgeBuffers(plot, dist));
  const roadOnly = (d: number) => {
    const ds = new Array(n).fill(0);
    ds[ctx.roadEdge] = d;
    return edgeBuffers(plot, ds);
  };
  const floors: EnvelopeFloor[] = [];
  let planeCut = false;
  let lastRoad = s.road;
  for (let level = 1; level <= MAX_LEVELS; level++) {
    const top = level * f2f;
    if (!s.fits(top)) break;
    // MR55 ข้อ 44 at the floor's top: top ≤ 2 (W + d)  ⇔  d ≥ top/2 − W.
    const dRoad = Math.max(s.road, top / 2 - ctx.roadRowM);
    if (dRoad > lastRoad) {
      current = subtract(current, roadOnly(dRoad));
      lastRoad = dRoad;
      planeCut = true;
    }
    const polygon = toMultiRing(current);
    const a = area(polygon);
    if (a <= MIN_FLOOR_M2) break;
    floors.push({ level, z: (level - 1) * f2f, polygon, area: a });
  }
  return { floors, planeCut };
}

const emptyEnvelope = (binding: string[]): Envelope => ({ footprint: [], floors: [], maxHeightM: 0, maxGfaM2: 0, geomGfaM2: 0, binding });

/**
 * CONTRACT computeEnvelope. Policy:
 *  - MR33 ข้อ 2 gate passes → high-rise envelope: every edge ≥ 6 m (MR33 ข้อ 4), road edge max(6, ข้อ 41).
 *  - gate fails → floors with top < 23 m, 3 m sides (MR55 ข้อ 50, 9 < H < 23), GFA < 10,000; `highrise-gate` binds.
 *  - If the chosen class leaves no footprint, the next lower class is tried (high → mid → low, where low is
 *    H ≤ 9 m with 2 m sides): a plot too narrow for a tower may still take a smaller building.
 * Unknown zone: returns an empty envelope with binding ["zone"] instead of throwing, so the UI can show a message.
 */
export function computeEnvelope(ctx: SiteContext): Envelope {
  const rules = zoneRules(ctx.plan, ctx.zoneCode);
  if (!rules) return emptyEnvelope(["zone"]);
  // Bad inputs give an empty envelope with binding ["input"], never a throw: the UI must not crash (A01 review note 4).
  const plot: Ring = ctx.plot;
  if (!Array.isArray(plot) || plot.length < 3 || !plot.every((p) => Number.isFinite(p?.[0]) && Number.isFinite(p?.[1]))) {
    return emptyEnvelope(["input"]);
  }
  const n = plot.length;
  if (!Number.isInteger(ctx.roadEdge) || ctx.roadEdge < 0 || ctx.roadEdge >= n) return emptyEnvelope(["input"]);
  if (!Number.isFinite(ctx.roadRowM) || ctx.roadRowM < 0) return emptyEnvelope(["input"]);
  const f2f = ctx.floorToFloorM ?? (ctx.type === "office" ? 3.6 : 3.0);
  if (!Number.isFinite(f2f) || f2f <= 0) return emptyEnvelope(["input"]);
  const W = Math.max(0, ctx.roadRowM);
  const plotM2 = plotArea(plot);
  const frontageM = segLen(plot[ctx.roadEdge], plot[(ctx.roadEdge + 1) % n]);
  const farCap = rules.far * plotM2;

  // MR33 ข้อ 2 has two right-of-way tiers by GFA. Ask with the GFA the zone allows; if only the ≤ 30,000 m²
  // tier passes, a high-rise is still allowed with its GFA held to 30,000 m².
  const gateFull = highRiseGate({ frontageM, rowM: W, gfaM2: Math.min(farCap, 10 * plotM2) });
  const gateSmall = highRiseGate({ frontageM, rowM: W, gfaM2: Math.min(farCap, GATE_TIER_M2) });
  const highAllowed = gateFull.allowed || gateSmall.allowed;
  const gateCapM2 = gateFull.allowed ? Infinity : GATE_TIER_M2;

  const tall = (heightM: number, storeys: number) =>
    roadSetbackM(W, { storeys, heightM, floorAreaM2: storeys * plotM2, isHouse: false });
  const schemes: Scheme[] = [];
  if (highAllowed) {
    schemes.push({
      kind: "high", side: sideSetbackM(HIGH_RISE_M), road: Math.max(sideSetbackM(HIGH_RISE_M), tall(HIGH_RISE_M, 8)),
      sideId: "highrise-setback", roadId: "highrise-setback", fits: () => true,
    });
  }
  const midTop = Math.floor((HIGH_RISE_M - 1e-9) / f2f) * f2f; // highest floor top strictly below 23 m
  const lowTop = Math.floor((9 + 1e-9) / f2f) * f2f;           // highest floor top ≤ 9 m
  if (midTop > 9) {
    schemes.push({
      kind: "mid", side: sideSetbackM(midTop), road: tall(midTop, Math.round(midTop / f2f)),
      sideId: "side-setback", roadId: "road-setback", fits: (t) => t < HIGH_RISE_M,
    });
  }
  if (lowTop > 0) {
    schemes.push({
      kind: "low", side: sideSetbackM(lowTop), road: tall(lowTop, Math.round(lowTop / f2f)),
      sideId: "side-setback", roadId: "road-setback", fits: (t) => t <= 9 + 1e-9,
    });
  }

  let chosen: Scheme | undefined;
  let sliced: Sliced = { floors: [], planeCut: false };
  for (const s of schemes) {
    sliced = slice(ctx, s, f2f);
    chosen = s;
    if (sliced.floors.length > 0) break;
  }

  if (!chosen || sliced.floors.length === 0) {
    // Infeasible: name the setback(s) that empty level 1 on their own; if neither does alone, both together do.
    const s = chosen ?? schemes[schemes.length - 1];
    const binding: string[] = [];
    if (s) {
      const dRoad = Math.max(s.road, f2f / 2 - W);
      const roadAlone = plot.map((_, i) => (i === ctx.roadEdge ? dRoad : 0));
      const sideAlone = plot.map((_, i) => (i === ctx.roadEdge ? 0 : s.side));
      const roadEmpties = area(setbackFootprint(plot, roadAlone)) <= MIN_FLOOR_M2;
      const sideEmpties = area(setbackFootprint(plot, sideAlone)) <= MIN_FLOOR_M2;
      if (sideEmpties) binding.push(s.sideId);
      if (roadEmpties) binding.push(dRoad > s.road ? "height-plane" : s.roadId);
      if (!sideEmpties && !roadEmpties) binding.push(s.sideId, s.roadId);
    }
    if (!highAllowed) binding.push("highrise-gate");
    return emptyEnvelope([...new Set(binding)]);
  }

  const { floors, planeCut } = sliced;
  const geomGfaM2 = floors.reduce((s, f) => s + f.area, 0);
  const isHigh = chosen.kind === "high";

  // Allowed GFA: the smallest of the limits; every limit equal to that minimum is reported as binding.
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
  } else {
    // A mid/low envelope must stay below 10,000 m²: an extra-large building falls under MR33 too.
    // If the gate failed, that is the gate's doing (`highrise-gate`). If the gate passed but the 6 m all-round
    // high-rise footprint was empty (the fallback to a lower class), the cap is kept, because ≥ 10,000 m² would need
    // that 6 m setback (MR33 ข้อ 4); it is labelled `highrise-setback` (A01 review note 2).
    limits.push({ id: highAllowed ? "highrise-setback" : "highrise-gate", value: BELOW_EXTRA_LARGE_M2 });
  }
  const geomId = planeCut ? "height-plane" : chosen.sideId;
  limits.push({ id: geomId, value: geomGfaM2 });
  const maxGfaM2 = Math.min(...limits.map((l) => l.value));
  const binding = new Set(limits.filter((l) => l.value <= maxGfaM2 + 1e-6).map((l) => l.id));
  if (!highAllowed) binding.add("highrise-gate"); // the gate capped the height even if the GFA cap does not bind
  if (planeCut && maxGfaM2 >= geomGfaM2 - 1e-6) binding.add("height-plane");

  const top = floors[floors.length - 1];
  return {
    footprint: floors[0].polygon,
    floors,
    maxHeightM: top.z + f2f,
    maxGfaM2,
    geomGfaM2,
    binding: [...binding],
  };
}
