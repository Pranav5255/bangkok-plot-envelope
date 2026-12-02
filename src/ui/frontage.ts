// Which plot edge faces a public road, and which road (D-13). Works in local metres around the plot centroid.
import { pointSegDist, signedArea, toLocal, type Ring } from "../core";
import type { LngLat, Road } from "./data";

export const SEARCH_M = 80; // roads whose segments lie further than this from the plot are ignored
export const PARALLEL_DEG = 25; // "roughly parallel": angle between the edge and the road segment
export const MAX_GAP_M = 30; // edge midpoint to the road boundary (centreline distance − ROW/2)

/** A plot cannot take access from an expressway, so these classes are never a frontage road (roads.geojson has motorway and motorway_link). */
export const NO_ACCESS_CLASSES = new Set(["motorway", "motorway_link", "trunk_link", "expressway"]);

export interface FrontageMatch { edge: number; road: Road; gapM: number }

type Pt = [number, number];
interface Seg { road: Road; a: Pt; b: Pt }

/** Road segments near the plot, in local metres. Roads are pre-filtered by bbox once per call. */
function nearbySegments(plot: Ring, roads: Road[], origin: LngLat, reach: number): Seg[] {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [x, y] of plot) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
  w -= reach; s -= reach; e += reach; n += reach;
  const out: Seg[] = [];
  for (const road of roads) {
    if (NO_ACCESS_CLASSES.has(road.props.class)) continue;
    const [bw, bs] = toLocal(origin, [road.bbox[0], road.bbox[1]]);
    const [be, bn] = toLocal(origin, [road.bbox[2], road.bbox[3]]);
    if (bw > e || be < w || bs > n || bn < s) continue;
    let prev = toLocal(origin, road.coords[0]) as Pt;
    for (let i = 1; i < road.coords.length; i++) {
      const cur = toLocal(origin, road.coords[i]) as Pt;
      const sw = Math.min(prev[0], cur[0]), se = Math.max(prev[0], cur[0]);
      const ss = Math.min(prev[1], cur[1]), sn = Math.max(prev[1], cur[1]);
      if (!(sw > e || se < w || ss > n || sn < s) && (prev[0] !== cur[0] || prev[1] !== cur[1])) out.push({ road, a: prev, b: cur });
      prev = cur;
    }
  }
  return out;
}

/** Angle between two lines (not directions), in degrees, 0…90. */
function lineAngle(a: Pt, b: Pt, c: Pt, d: Pt): number {
  const t1 = Math.atan2(b[1] - a[1], b[0] - a[0]), t2 = Math.atan2(d[1] - c[1], d[0] - c[0]);
  let x = Math.abs(t1 - t2) % Math.PI;
  if (x > Math.PI / 2) x = Math.PI - x;
  return (x * 180) / Math.PI;
}

const halfRow = (r: Road) => (r.props.row_m ?? 0) / 2;

/** Point of segment c–d closest to p. */
function closestOnSeg(p: Pt, c: Pt, d: Pt): Pt {
  const dx = d[0] - c[0], dy = d[1] - c[1], L2 = dx * dx + dy * dy;
  const t = L2 > 0 ? Math.max(0, Math.min(1, ((p[0] - c[0]) * dx + (p[1] - c[1]) * dy) / L2)) : 0;
  return [c[0] + t * dx, c[1] + t * dy];
}

/**
 * Best roughly parallel road for one edge: smallest gap to the road boundary, gap ≤ 30 m, and the road on the
 * OUTSIDE of the edge. Without the side test a back edge or an inner notch edge parallel to the frontage, within
 * 30 m of the road but facing away from it across the plot's own land, was matched to the frontage road (AUDIT-4).
 */
function parallelFor(plot: Ring, i: number, segs: Seg[]): FrontageMatch | null {
  const a = plot[i] as Pt, b = plot[(i + 1) % plot.length] as Pt;
  if (a[0] === b[0] && a[1] === b[1]) return null;
  const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  // Outward normal: right of the edge direction for a counter-clockwise ring, left for a clockwise one.
  const ccw = signedArea(plot) >= 0 ? 1 : -1;
  const out: Pt = [ccw * (b[1] - a[1]), -ccw * (b[0] - a[0])];
  let best: FrontageMatch | null = null;
  for (const sg of segs) {
    if (lineAngle(a, b, sg.a, sg.b) > PARALLEL_DEG) continue;
    const q = closestOnSeg(mid, sg.a, sg.b);
    if ((q[0] - mid[0]) * out[0] + (q[1] - mid[1]) * out[1] <= 0) continue;
    const gap = pointSegDist(mid, sg.a, sg.b) - halfRow(sg.road);
    if (gap > MAX_GAP_M) continue;
    if (!best || gap < best.gapM) best = { edge: i, road: sg.road, gapM: gap };
  }
  return best;
}

/**
 * The plot edge with the smallest gap to the boundary of a roughly parallel public road (D-13), or null.
 * `plot` is the local CCW ring the core sees (ctx.plot), so the returned edge index matches ctx.roadEdge.
 */
export function findFrontage(plot: Ring, roads: Road[], origin: LngLat): FrontageMatch | null {
  if (plot.length < 3) return null;
  const segs = nearbySegments(plot, roads, origin, SEARCH_M);
  let best: FrontageMatch | null = null;
  for (let i = 0; i < plot.length; i++) {
    const m = parallelFor(plot, i, segs);
    if (m && (!best || m.gapM < best.gapM)) best = m;
  }
  return best;
}

/**
 * The road for an edge the user picked: the nearest roughly parallel public road along THAT edge, with the same
 * tolerances as the automatic pick (≤ 25°, gap ≤ 30 m), else null. Never a road found for another edge, and never
 * a road at any angle: a back edge or an inner notch edge does not face the road that runs past the front (D-22).
 */
export function roadForEdge(edge: number, plot: Ring, roads: Road[], origin: LngLat): FrontageMatch | null {
  if (!Number.isInteger(edge) || edge < 0 || edge >= plot.length) return null;
  return parallelFor(plot, edge, nearbySegments(plot, roads, origin, SEARCH_M));
}
