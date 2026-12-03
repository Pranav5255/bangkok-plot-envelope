// Pass/fail checklist for one design (CONTRACT "Fixed ids"). Every check reports the required and the actual value
// in the units CONTRACT fixes: far = ratio; osr, permeable, open-space-bc = m²; setbacks and heights = m;
// parking = spaces. highrise-gate and eia have two conditions each, so they report text.

import { plotArea, pointInRing, pointSegDist, segSegDist, usablePlot } from "./geometry";
import { unionArea } from "./offset";
import {
  blankSideSetbackM, condoTier, condoTierStatus, frontageLinkAt, HIGH_RISE_M, highRiseGate, isLargeBuilding, minFloorHeightM, officeTier, officeTierStatus,
  openSpaceRequired, roadSetbackM, sideSetbackM, zoningOpenSpace,
} from "./rules";
import { blankEdges, roadEdges, switchedOff } from "./envelope";
import { EIA_ARTICLE, SRC, zoneSource } from "./sources";
import type { BuildingType, Check, Design, MultiRing, Ring, SiteContext } from "./types";
import { assumptionsOf } from "./yield";
import { zoneRules } from "./zones";

type Pt = [number, number];

/** Geometric comparisons allow this much (Clipper's grid and the buffers' 0.3 µm inflation are far below it). */
const EPS = 1e-6;
/**
 * Ground covered by upper floors beyond the footprint below this is rounding, m². Clipper works on a 1e-7 m grid
 * (offset.ts), so a rounded boundary moves by ~1e-7 m: on a 1,000 m outline that is 1e-4 m² (1 cm²).
 */
const OVERHANG_NOISE_M2 = 1e-4;
/** EIA ลำดับ 31 (residential): ≥ 80 units or ≥ 4,000 m² usable area. */
export const EIA_UNITS = 80;
export const EIA_AREA_M2 = 4_000;
/** BKK ข้อ 83(3): the per-unit parking rule applies to units of 60 m² or more. */
export const PARKING_UNIT_MIN_M2 = 60;
/** MR33 ข้อ 1: extra-large = ≥ 10,000 m² of floor area. */
const EXTRA_LARGE_M2 = 10_000;

/** Where the 23 m line is defined (building_control.md:46, 61-64); the low-rise rule and check cite it. */
export const LOWRISE_ARTICLE = "ข้อ 1 (high-rise = height ≥ 23 m, as in Building Control Act s.4)";

// MR55 ข้อ 22 minimum floor-to-floor; defined in rules.ts so the envelope can name it too (DECISIONS D-25).
export { minFloorHeightM };

/**
 * Parking spaces required (BKK ข้อ 83-85, building_control.md:300-327), Bangkok inner-area rates:
 *   condo / low-rise: 1 per unit, only when the average unit is ≥ 60 m² (ข้อ 83(3), 84(3));
 *   office: 1 per 60 m² of floor area once work rooms reach 300 m² (ข้อ 83(6), 84(6));
 *   large building (MR55 ข้อ 1): at least 1 per 120 m² of floor area (ข้อ 84(16)); the larger number governs.
 * Fractions round up (ข้อ 85). GFA stands in for "floor area" (whether parking floors count is UNVERIFIED).
 */
export function parkingRequired(type: BuildingType, gfaM2: number, heightM: number, units: number, avgUnitM2: number): number {
  const g = Math.max(0, gfaM2);
  const large = isLargeBuilding({ heightM, floorAreaM2: g }) ? Math.ceil(g / 120 - 1e-9) : 0;
  const perUse = type === "office"
    ? (g >= 300 ? Math.ceil(g / 60 - 1e-9) : 0)
    : (avgUnitM2 >= PARKING_UNIT_MIN_M2 ? Math.max(0, units) : 0);
  return Math.max(large, perUse);
}

/** Signed clearance of a point from the plot boundary: distance if inside (or on it), minus the distance if outside. */
function clearance(p: Pt, plot: Ring, edges: number[]): number {
  const n = plot.length;
  let d = Infinity;
  for (const i of edges) d = Math.min(d, pointSegDist(p, plot[i], plot[(i + 1) % n]));
  return d;
}

/** Minimum distance between a floor polygon and the given plot edges; negative if the polygon leaves the plot. */
function polyToEdges(poly: MultiRing, plot: Ring, edges: number[]): number {
  const n = plot.length;
  let d = Infinity;
  for (const ring of poly) {
    for (let k = 0; k < ring.length; k++) {
      const a = ring[k], b = ring[(k + 1) % ring.length];
      for (const i of edges) d = Math.min(d, segSegDist(a, b, plot[i], plot[(i + 1) % n]));
    }
  }
  // A vertex outside the plot means the building crosses the boundary: report how far out it goes, as a negative.
  for (const ring of poly) for (const v of ring) {
    if (!pointInRing(v, plot)) {
      const out = clearance(v, plot, plot.map((_, i) => i));
      if (out > EPS) d = Math.min(d, -out);
    }
  }
  return d;
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const fmtM2 = (x: number) => (Number.isFinite(x) ? Math.round(x).toLocaleString("en-US") : "no limit");

/** "edge 2", "edges 2 and 4", "edges 1, 2 and 4": 1-based, as the panel numbers edges. */
function edgeList(edges: number[]): string {
  const k = edges.map((e) => String(e + 1));
  return k.length === 1 ? `edge ${k[0]}` : `edges ${k.slice(0, -1).join(", ")} and ${k[k.length - 1]}`;
}

/** What a blank wall is and what is not modelled; part of the side-setback label when a blank edge is set (D-A10). */
export const BLANK_WALL_NOTE = "A blank wall has no windows, doors, vents or light openings (glass block only as MR55 ข้อ 1, "
  + "amended by MR68, allows: ≥ 1.80 m above the floor, ≤ 10% of the wall). A wall on the boundary (0 m, with the "
  + "neighbour's written consent, MR55 ข้อ 50 ¶2) and BKK ข้อ 56 (houses ≤ 300 m²) are not modelled.";

/**
 * Side and rear check of a building below 23 m with blank side walls (DECISIONS D-A10), one row reporting per edge:
 * a blank edge needs blankSideSetbackM(H) (BKK ข้อ 55; MR55 ข้อ 50 ¶2), an edge with openings sideSetbackM(H)
 * (MR55 ข้อ 50). It passes only if every edge meets its own value; required and actual are those of the edge with the
 * least margin. No rule toggle relaxes these (the switchable rules only touch the high class), so there is no flag.
 */
function blankSideCheck(floors: Design["floors"], plot: Ring, sideEdges: number[], blanks: Set<number>, heightM: number): Check {
  const parts: string[] = [];
  let worst = { req: 0, act: Infinity, margin: Infinity };
  for (const i of sideEdges) {
    const blank = blanks.has(i);
    const req = blank ? blankSideSetbackM(heightM) : sideSetbackM(heightM);
    const cache = new Map<MultiRing, number>();
    const act = floors.reduce((m, f) => {
      let v = cache.get(f.polygon);
      if (v === undefined) cache.set(f.polygon, (v = polyToEdges(f.polygon, plot, [i])));
      return Math.min(m, v);
    }, Infinity);
    if (act - req < worst.margin) worst = { req, act, margin: act - req };
    parts.push(`edge ${i + 1} ${blank ? `blank wall, ≥ ${req} m (BKK ข้อ 55; MR55 ข้อ 50 ¶2)` : `openings, ≥ ${req} m (MR55 ข้อ 50)`}: `
      + `${Number.isFinite(act) ? r2(act).toFixed(2) : "no floor"} m`);
  }
  return {
    id: "side-setback", label: `Distance from side and rear boundaries, per edge: ${parts.join("; ")}. ${BLANK_WALL_NOTE}`,
    required: worst.req, actual: worst.act, pass: worst.margin >= -EPS,
    source: SRC.mr55("ข้อ 50; BKK Ordinance ข้อ 55 (blank walls)"),
  };
}

/**
 * CONTRACT checkDesign. Returns [] when the zone is unknown (nothing can be checked) or the inputs are not usable
 * (a plot validatePlot rejects, a bad road edge or road width): an empty list is never a pass (designs.ts).
 */
export function checkDesign(ctx: SiteContext, d: Design): Check[] {
  const r = zoneRules(ctx.plan, ctx.zoneCode);
  const plot = ctx.plot;
  const n = plot?.length ?? 0;
  if (!r || !usablePlot(plot) || !Number.isInteger(ctx.roadEdge) || ctx.roadEdge < 0 || ctx.roadEdge >= n) return [];
  if (!Number.isFinite(ctx.roadRowM) || ctx.roadRowM < 0) return [];
  const W = ctx.roadRowM;
  const floors = d.floors ?? [];
  const plotM2 = plotArea(plot);
  const gfa = d.gfa;
  const heightM = d.heightM;
  const isHigh = heightM >= HIGH_RISE_M || gfa >= EXTRA_LARGE_M2;
  // The main road first, then a corner plot's extra roads (DECISIONS D-A07); each road edge is checked on its own.
  const roads = roadEdges(ctx, n);
  const corner = roads.length > 1;
  const otherEdges = plot.map((_, i) => i).filter((i) => !roads.some((r) => r.edge === i));
  const residential = ctx.type !== "office";
  // Floors often share one polygon object (designs.ts), so distances are cached per polygon.
  const distTo = (edges: number[]) => {
    const cache = new Map<MultiRing, number>();
    return (m: MultiRing) => { let v = cache.get(m); if (v === undefined) cache.set(m, (v = polyToEdges(m, plot, edges))); return v; };
  };
  const roadDists = roads.map((r) => distTo([r.edge]));
  const sideDist = distTo(otherEdges);
  // With more than one road, each per-road check names its edge; with one road the labels are as before.
  const edgeTag = (k: number) => (corner ? `, edge ${roads[k].edge}${k === 0 ? " (main road)" : ""}` : "");
  const edgeId = (id: string, k: number) => (k === 0 ? id : `${id}-edge-${roads[k].edge}`);
  const zoneSrc = zoneSource(ctx.plan, r.zone);
  const checks: Check[] = [];

  // FAR (G56 zone clause; MR33 ข้อ 5 caps high-rise / extra-large at 10).
  const farMax = isHigh ? Math.min(r.far, 10) : r.far;
  const far = gfa / plotM2;
  checks.push({
    id: "far", label: `Floor area ratio ≤ ${farMax}`, required: farMax, actual: far, pass: far <= farMax + 1e-9, source: zoneSrc,
  });

  // Open space = land not covered by any floor (G56 ข้อ 4: "ที่ว่างอันปราศจากสิ่งปกคลุม").
  // An upper floor that overhangs the footprint covers more land. Overhang below OVERHANG_NOISE_M2 is Clipper's grid
  // rounding (the generator's floors are plate ∩ nested envelope floors), not a cantilever: counting it made the open
  // space differ from plot − footprint by ~1e-6 m² (R28; property.test.ts, DECISIONS D-25).
  const foot = d.footprintArea ?? 0;
  const overhang = unionArea([...new Set(floors.map((f) => f.polygon))]) - foot;
  const covered = overhang > OVERHANG_NOISE_M2 ? foot + overhang : foot;
  const open = plotM2 - covered;
  const osr = zoningOpenSpace(r, gfa);
  checks.push({
    id: "osr", label: `Open space ≥ ${r.osrPct}% of GFA (m²)`, required: osr.minOpenM2, actual: open,
    pass: open >= osr.minOpenM2 - EPS, source: zoneSrc,
  });

  // Permeable planting ground ≥ 50% of the open space actually left (G56 "ร้อยละห้าสิบของพื้นที่ว่าง").
  const permeableReq = (r.permeablePctOfOpen / 100) * Math.max(0, open);
  const permeable = Math.min(Math.max(0, d.permeableM2), Math.max(0, open)); // cannot exceed the open space
  checks.push({
    id: "permeable", label: `Permeable ground ≥ ${r.permeablePctOfOpen}% of the open space (m²)`, required: permeableReq,
    actual: permeable, pass: permeable >= permeableReq - EPS, source: zoneSrc,
  });

  // Building-control open space: the stricter of MR55 ข้อ 33 (largest floor) and BKK ข้อ 52 (land), DECISIONS D-6.
  const largest = floors.reduce((m, f) => Math.max(m, f.area), 0);
  const bc = openSpaceRequired(ctx.type, plotM2, largest);
  checks.push({
    id: "open-space-bc", label: `Open space ≥ ${residential ? 30 : 10}% (${bc.binding} binds) (m²)`, required: bc.requiredM2,
    actual: open, pass: open >= bc.requiredM2 - EPS, source: bc.binding === "BKK ข้อ 52" ? SRC.bkk("ข้อ 52") : SRC.mr55("ข้อ 33"),
  });

  // Switched-off rules (envelope.ts TOGGLEABLE_RULES, DECISIONS D-16): the setback checks use the same relaxed
  // requirement as the envelope, but a design that meets only the relaxed one is a "flag", never a pass, and the
  // label gives the legal value. With no rule switched off the relaxed and legal requirements are the same.
  const off = switchedOff(ctx);
  const graded = (act: number, legal: number, relaxed: number): boolean | "flag" =>
    act >= legal - EPS ? true : act >= relaxed - EPS ? "flag" : false;
  const offNote = (pass: boolean | "flag", legal: number) => (pass === "flag" ? ` (rule switched off; the law asks ${r2(legal)} m)` : "");

  // Road setback (MR55 ข้อ 41 / BKK ข้อ 50); a high-rise needs 6 m from every boundary (MR33 ข้อ 4). One check per
  // road edge, each with its own road's width (a corner plot's extra roads get ids `road-setback-edge-<i>`).
  const size = { storeys: floors.length, heightM, floorAreaM2: gfa, isHouse: false };
  const sideRelaxed = isHigh ? (off.has("highrise-setback") ? sideSetbackM(HIGH_RISE_M - 1) : sideSetbackM(HIGH_RISE_M)) : sideSetbackM(heightM);
  roads.forEach(({ rowM }, k) => {
    const w = k === 0 ? W : rowM;
    const roadReq = Math.max(roadSetbackM(w, size), isHigh ? sideSetbackM(HIGH_RISE_M) : 0);
    const roadRelaxed = off.has("road-setback") ? sideRelaxed
      : Math.max(roadSetbackM(w, size), isHigh && !off.has("highrise-setback") ? sideSetbackM(HIGH_RISE_M) : 0);
    const roadAct = floors.reduce((m, f) => Math.min(m, roadDists[k](f.polygon)), Infinity);
    const roadPass = graded(roadAct, roadReq, Math.min(roadReq, roadRelaxed));
    checks.push({
      id: edgeId("road-setback", k),
      label: `Distance from the road boundary ≥ ${r2(roadPass === "flag" ? roadRelaxed : roadReq)} m${edgeTag(k)}${offNote(roadPass, roadReq)}`,
      required: roadPass === "flag" ? roadRelaxed : roadReq, actual: roadAct,
      pass: roadPass, source: isHigh && roadReq === 6 ? SRC.mr33("ข้อ 4") : SRC.mr55("ข้อ 41"),
    });
  });

  // Side and rear setbacks for walls with openings (MR55 ข้อ 50; MR33 ข้อ 4 for H ≥ 23 m or extra-large).
  const sideReq = isHigh ? sideSetbackM(HIGH_RISE_M) : sideSetbackM(heightM);
  const blanks = blankEdges(ctx, n, roads);
  if (blanks.length > 0 && !isHigh) {
    checks.push(blankSideCheck(floors, plot, otherEdges, new Set(blanks), heightM));
  } else {
    const sideAct = otherEdges.length
      ? floors.reduce((m, f) => Math.min(m, sideDist(f.polygon)), Infinity) : Infinity;
    const sidePass = graded(sideAct, sideReq, sideRelaxed);
    // D-A10: a high-rise or extra-large building keeps MR33 ข้อ 4's 6 m on every side, blank wall or not.
    const blankNote = blanks.length > 0 ? `; blank walls on ${edgeList(blanks)} change nothing here (MR33 ข้อ 4: 6 m on every side, openings or not)` : "";
    checks.push({
      id: "side-setback", label: `Distance from side and rear boundaries ≥ ${sidePass === "flag" ? sideRelaxed : sideReq} m${offNote(sidePass, sideReq)}${blankNote}`,
      required: sidePass === "flag" ? sideRelaxed : sideReq, actual: sideAct,
      pass: sidePass, source: sideReq === 6 ? SRC.mr33("ข้อ 4") : SRC.mr55("ข้อ 50"),
    });
  }

  // Height plane (MR55 ข้อ 44): every floor's top ≤ 2 × (ROW + its distance to the road edge). Report the worst floor.
  // One check per road edge with that road's width; meeting all of them is meeting the lowest plane (D-A07).
  roads.forEach(({ rowM }, k) => {
    const w = k === 0 ? W : rowM;
    let worst = { top: 0, limit: Infinity, margin: Infinity };
    for (const f of floors) {
      const top = f.z + f.h;
      const limit = 2 * (w + roadDists[k](f.polygon));
      if (limit - top < worst.margin) worst = { top, limit, margin: limit - top };
    }
    const planeOk = worst.margin >= -EPS;
    const planeOff = !planeOk && off.has("height-plane");
    checks.push({
      id: edgeId("height-plane", k), label: `Height ≤ 2 × (road width + distance from the road) at every floor${edgeTag(k)} (m)`
        + (planeOff ? " (rule switched off; this design breaks it)" : ""),
      required: Number.isFinite(worst.limit) ? worst.limit : 0, actual: worst.top, pass: planeOk ? true : planeOff ? "flag" : false,
      source: SRC.mr55("ข้อ 44"),
    });
  });

  // High-rise / extra-large land gate (MR33 ข้อ 2).
  const frontageM = Math.hypot(plot[(ctx.roadEdge + 1) % n][0] - plot[ctx.roadEdge][0], plot[(ctx.roadEdge + 1) % n][1] - plot[ctx.roadEdge][1]);
  if (isHigh) {
    const needRow = gfa > 30_000 ? 18 : 10;
    // D-B14: the road must also run on at that width to another public road; an unverified link is a flag, not a pass.
    const link = frontageLinkAt(ctx.frontageLink, needRow);
    const g = highRiseGate({ frontageM, rowM: W, gfaM2: gfa, link });
    checks.push({
      id: "highrise-gate", label: g.reason,
      required: `frontage ≥ 12 m on a road with ROW ≥ ${needRow} m` + (link ? ` that joins another public road ≥ ${needRow} m` : ""),
      actual: `frontage ${r2(frontageM)} m, ROW ${r2(W)} m` + (link ? `, link ${link.status}${link.via ? ` (${link.via.name})` : ""}` : ""),
      pass: !g.allowed ? false : g.unverified ? "flag" : true,
      source: SRC.mr33(link ? "ข้อ 2 ¶1/¶2" : "ข้อ 2"),
    });
  } else {
    checks.push({
      id: "highrise-gate", label: "Below 23 m and under 10,000 m², so the high-rise land rule does not apply",
      required: "not high-rise or extra-large", actual: `${r2(heightM)} m, ${fmtM2(gfa)} m²`, pass: true, source: SRC.mr33("ข้อ 1-2"),
    });
  }

  // Low-rise residential stays below the 23 m high-rise line (ACT s.4, MR33 ข้อ 1; envelope.ts `lowrise-height`).
  // With the rule switched off a taller design is a "flag", never a pass.
  if (ctx.type === "lowrise") {
    const below = heightM < HIGH_RISE_M;
    const lrPass: boolean | "flag" = below ? true : off.has("lowrise-height") ? "flag" : false;
    checks.push({
      id: "lowrise-height",
      label: `Low-rise residential: height below ${HIGH_RISE_M} m, so no high-rise rules (m)`
        + (lrPass === "flag" ? " (rule switched off; this design is a high-rise)" : ""),
      required: HIGH_RISE_M, actual: heightM, pass: lrPass, source: SRC.mr33(LOWRISE_ARTICLE),
    });
  }

  // Floor-to-floor height (MR55 ข้อ 22).
  const minH = floors.length ? floors.reduce((m, f) => Math.min(m, f.h), Infinity) : d.floorToFloorM;
  const needH = minFloorHeightM(ctx.type);
  checks.push({
    id: "floor-height", label: `Floor-to-floor ≥ ${needH.toFixed(2)} m (${residential ? "dwelling" : "office"})`,
    required: needH, actual: minH, pass: minH >= needH - 1e-9, source: SRC.mr55("ข้อ 22"),
  });

  // Parking (BKK ข้อ 83-85).
  const avgUnitM2 = assumptionsOf(ctx).avgUnitM2;
  const parkReq = parkingRequired(ctx.type, gfa, heightM, d.units, avgUnitM2);
  checks.push({
    id: "parking", label: residential
      ? `Parking spaces: 1 per 120 m² for a large building; 1 per unit only for units ≥ 60 m² (assumed ${avgUnitM2} m²)`
      : "Parking spaces: 1 per 60 m² of office floor area (1 per 120 m² floor for a large building)",
    required: parkReq, actual: d.parking, pass: d.parking >= parkReq, source: SRC.bkk(residential ? "ข้อ 83(3), 84(3), 84(16), 85" : "ข้อ 83(6), 84(6), 84(16), 85"),
  });

  // EIA: a flag, not a failure. Residential: ลำดับ 31 (≥ 80 units or ≥ 4,000 m²). Office: ลำดับ 27.3 (a private
  // office that is high-rise or extra-large). GFA stands in for "usable area" (พื้นที่ใช้สอย), which is conservative.
  if (residential) {
    const hit = d.units >= EIA_UNITS || gfa >= EIA_AREA_M2;
    checks.push({
      id: "eia", label: hit ? "EIA report required (≥ 80 units or ≥ 4,000 m²)" : "No EIA (under 80 units and under 4,000 m²)",
      required: "< 80 units and < 4,000 m² to avoid an EIA", actual: `${d.units} units, ${fmtM2(gfa)} m²`,
      pass: hit ? "flag" : true, source: SRC.eia(EIA_ARTICLE.residential),
    });
  } else {
    checks.push({
      id: "eia", label: isHigh ? "EIA report required (private office, high-rise or extra-large)" : "No EIA (office below 23 m and under 10,000 m²)",
      required: "< 23 m and < 10,000 m² to avoid an EIA", actual: `${r2(heightM)} m, ${fmtM2(gfa)} m²`,
      pass: isHigh ? "flag" : true, source: SRC.eia(EIA_ARTICLE.office),
    });
  }

  // City-plan size tiers by road width and station distance.
  if (ctx.type === "condo") {
    const st = condoTierStatus(ctx.plan, ctx.zoneCode);
    if (st === "modelled") {
      const t = condoTier(gfa, W, ctx.stationDistanceM);
      checks.push({
        id: "condo-tier", label: `Condo GFA ≤ ${fmtM2(t.maxGfaM2)} m² for this road and station distance`,
        required: t.maxGfaM2, actual: gfa, pass: t.allowed, source: zoneSource(ctx.plan, r.zone, "(9)"),
      });
    } else {
      checks.push({
        id: "condo-tier", label: st === "none" ? "No condo size clause in this zone" : "This zone's condo size clause is not modelled: check the plan",
        required: st === "none" ? Infinity : "not modelled", actual: gfa, pass: st === "none" ? true : "flag", source: zoneSrc,
      });
    }
  }
  if (ctx.type === "office") {
    const st = officeTierStatus(ctx.plan, ctx.zoneCode);
    if (st === "modelled") {
      const t = officeTier(gfa, W, ctx.stationDistanceM);
      checks.push({
        id: "office-tier",
        label: `Office operating area ≤ ${fmtM2(t.maxOperatingAreaM2)} m² (GFA used as a conservative stand-in for operating area)`,
        required: t.maxOperatingAreaM2, actual: gfa, pass: t.allowed, source: zoneSrc,
      });
    } else {
      checks.push({
        id: "office-tier", label: "This zone's office size clause is not modelled: check the plan",
        required: "not modelled", actual: gfa, pass: "flag", source: zoneSrc,
      });
    }
  }
  return checks;
}
