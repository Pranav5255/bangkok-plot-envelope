// Which zone(s) a plot sits in, from the BMA polygons (D-5: the GIS gives the code only).
import { distanceToNearestM, normalizeZoneCode, pointInRing, segSegDist, toLocal, type Plan, type Ring } from "../core";
import { bakeBoxes, zonesLoaded, type LngLat, type LngLatRing } from "./data";

export type SiteResult =
  | { kind: "outside" }
  | { kind: "multi"; codes: string[] }
  | { kind: "one"; code: string };

export const UNNAMED_DRAFT = "unnamed draft zone";

/** Area centroid of a lng/lat ring (vertex mean if the ring has no area). */
export function centroid(r: LngLatRing): LngLat {
  let a = 0, cx = 0, cy = 0;
  const o = r[0];
  for (let i = 0; i < r.length; i++) {
    const p = r[i], q = r[(i + 1) % r.length];
    const px = p[0] - o[0], py = p[1] - o[1], qx = q[0] - o[0], qy = q[1] - o[1];
    const c = px * qy - qx * py;
    a += c; cx += (px + qx) * c; cy += (py + qy) * c;
  }
  if (Math.abs(a) < 1e-18) {
    const n = r.length;
    return [r.reduce((s, p) => s + p[0], 0) / n, r.reduce((s, p) => s + p[1], 0) / n];
  }
  return [o[0] + cx / (3 * a), o[1] + cy / (3 * a)];
}

const inBox = (p: LngLat) => (bakeBoxes() ?? []).some((b) => p[0] >= b.west && p[0] <= b.east && p[1] >= b.south && p[1] <= b.north);

/** True when the plot lies strictly inside a hole of the zone polygon (no shared point with the zone). */
function insideHole(plot: Ring, hole: Ring): boolean {
  if (!plot.every((p) => pointInRing(p, hole))) return false;
  for (let i = 0; i < plot.length; i++) {
    const a = plot[i], b = plot[(i + 1) % plot.length];
    for (let j = 0; j < hole.length; j++) if (segSegDist(a, b, hole[j], hole[(j + 1) % hole.length]) === 0) return false;
  }
  return true;
}

/**
 * Looks the plot up against the plan's zone polygons. Returns "outside" when any vertex lies outside every
 * bake box (or the plan's data is not loaded), "multi" when the plot shares any point with more than one zone.
 */
export function lookupSite(ring: LngLatRing, plan: Plan): SiteResult {
  const zones = zonesLoaded(plan);
  if (!zones || ring.length === 0 || !ring.every(inBox)) return { kind: "outside" };
  const origin = centroid(ring);
  const local = (r: LngLatRing): Ring => r.map((p) => toLocal(origin, p));
  const plot = local(ring);
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [x, y] of ring) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }

  const codes: (string | null)[] = [];
  for (const z of zones.parts) {
    const [zw, zs, ze, zn] = z.bbox;
    if (zw > e || ze < w || zs > n || zn < s) continue;
    if (distanceToNearestM(plot, [local(z.outer)]) !== 0) continue;
    if (z.holes.some((h) => insideHole(plot, local(h)))) continue;
    codes.push(z.code);
  }
  return siteFromCodes(codes);
}

/**
 * The zone verdict from the codes of every polygon the plot shares a point with (D-11: touching a real zone counts).
 * D-B27: a polygon with no code (the draft's roads, water and planned roads, FAR 0) is not a zone, so it never makes a
 * plot "multi"; it is named only when the plot touches nothing else.
 */
export function siteFromCodes(codes: (string | null | undefined)[]): SiteResult {
  const named = new Set<string>();
  let unnamed = false;
  for (const c of codes) {
    const t = typeof c === "string" ? normalizeZoneCode(c) : "";
    if (t) named.add(t); else unnamed = true;
  }
  const list = [...named].sort();
  if (list.length === 0) return unnamed ? { kind: "one", code: UNNAMED_DRAFT } : { kind: "outside" };
  if (list.length > 1) return { kind: "multi", codes: list };
  return { kind: "one", code: list[0] };
}
