// Plane geometry in local metres: plot area, Thai land units, plot validation, ring-to-ring distance.

import type { Ring } from "./types";

type Pt = [number, number];

const EPS = 1e-9;

/** Signed shoelace area (CCW > 0). */
export function signedArea(r: Ring): number {
  let s = 0;
  for (let i = 0; i < r.length; i++) {
    const p = r[i], q = r[(i + 1) % r.length];
    s += p[0] * q[1] - q[0] * p[1];
  }
  return s / 2;
}

/** Plot area in m², either orientation (shoelace, absolute value). */
export function plotArea(plot: Ring): number {
  return Math.abs(signedArea(plot));
}

/**
 * m² → Thai land units. 1 rai = 1,600 m², 1 ngan = 400 m², 1 square wah = 4 m² (zoning.md, "Gotchas").
 * rai and ngan are integers; wah carries the remainder and may be fractional, so
 * rai × 1600 + ngan × 400 + wah × 4 recombines to the input.
 */
export function thaiUnits(m2: number): { rai: number; ngan: number; wah: number } {
  const a = Number.isFinite(m2) && m2 > 0 ? m2 : 0;
  const rai = Math.floor(a / 1600);
  const r1 = a - rai * 1600;
  const ngan = Math.min(3, Math.floor(r1 / 400));
  const wah = Math.max(0, (r1 - ngan * 400) / 4);
  return { rai, ngan, wah };
}

const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const samePt = (a: Pt, b: Pt) => Math.abs(a[0] - b[0]) <= EPS && Math.abs(a[1] - b[1]) <= EPS;

function onSegment(p: Pt, a: Pt, b: Pt): boolean {
  return (
    Math.min(a[0], b[0]) - EPS <= p[0] && p[0] <= Math.max(a[0], b[0]) + EPS &&
    Math.min(a[1], b[1]) - EPS <= p[1] && p[1] <= Math.max(a[1], b[1]) + EPS
  );
}

/** True if closed segments ab and cd share at least one point (touching counts). */
export function segmentsIntersect(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  const s1 = Math.abs(d1) <= EPS ? 0 : Math.sign(d1), s2 = Math.abs(d2) <= EPS ? 0 : Math.sign(d2);
  const s3 = Math.abs(d3) <= EPS ? 0 : Math.sign(d3), s4 = Math.abs(d4) <= EPS ? 0 : Math.sign(d4);
  if (s1 * s2 < 0 && s3 * s4 < 0) return true;
  if (s1 === 0 && onSegment(a, c, d)) return true;
  if (s2 === 0 && onSegment(b, c, d)) return true;
  if (s3 === 0 && onSegment(c, a, b)) return true;
  if (s4 === 0 && onSegment(d, a, b)) return true;
  return false;
}

/** Distance from point p to segment ab (ab may be a single point). */
export function pointSegDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** Minimum distance between closed segments ab and cd; 0 if they intersect. */
export function segSegDist(a: Pt, b: Pt, c: Pt, d: Pt): number {
  if (segmentsIntersect(a, b, c, d)) return 0;
  return Math.min(pointSegDist(a, c, d), pointSegDist(b, c, d), pointSegDist(c, a, b), pointSegDist(d, a, b));
}

/** Even-odd point-in-polygon test (strict interior; boundary points are handled by the distance code). */
export function pointInRing(p: Pt, r: Ring): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Drop consecutive duplicate vertices and a repeated closing vertex. */
export function cleanRing(r: Ring): Ring {
  const out: Ring = [];
  for (const p of r) if (out.length === 0 || !samePt(out[out.length - 1], p)) out.push([p[0], p[1]]);
  while (out.length > 1 && samePt(out[0], out[out.length - 1])) out.pop();
  return out;
}

/** Edges of a ring as point pairs. A 1-point ring is one zero-length edge; a 2-point ring is one segment. */
function edges(r: Ring): [Pt, Pt][] {
  if (r.length === 1) return [[r[0], r[0]]];
  if (r.length === 2) return [[r[0], r[1]]];
  return r.map((p, i) => [p, r[(i + 1) % r.length]] as [Pt, Pt]);
}

export const MIN_PLOT_M2 = 20;

/**
 * Rejects plots that cannot be a real parcel: fewer than 3 distinct vertices, collinear / zero area,
 * an edge that crosses or touches a non-adjacent edge (or folds back on its neighbour), or area < 20 m².
 * Exactly 20 m² is valid. Accepts either orientation.
 */
export function validatePlot(plot: Ring): { ok: true } | { ok: false; reason: string } {
  if (!Array.isArray(plot) || plot.some((p) => !Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) {
    return { ok: false, reason: "The plot has a corner with an invalid coordinate." };
  }
  const r = cleanRing(plot);
  const distinct = new Set(r.map((p) => `${p[0]},${p[1]}`)).size;
  if (distinct < 3) return { ok: false, reason: `A plot needs at least 3 distinct corners (this one has ${distinct}).` };

  const area = plotArea(r);
  if (area <= EPS) return { ok: false, reason: "All corners lie on one line, so the plot has no area." };

  const n = r.length;
  for (let i = 0; i < n; i++) {
    const a = r[i], b = r[(i + 1) % n], c = r[(i + 2) % n];
    // Adjacent edges a→b and b→c fold back onto each other (a spike).
    const dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
    if (Math.abs(cross(a, b, c)) <= EPS && dot < 0) {
      return { ok: false, reason: `The outline doubles back on itself at corner ${((i + 1) % n) + 1}.` };
    }
  }
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // adjacent through the closing vertex
      if (segmentsIntersect(r[i], r[(i + 1) % n], r[j], r[(j + 1) % n])) {
        return { ok: false, reason: `The outline crosses itself (edge ${i + 1} meets edge ${j + 1}). Redraw it without crossing lines.` };
      }
    }
  }
  if (area < MIN_PLOT_M2) {
    return { ok: false, reason: `The plot is ${area.toFixed(1)} m², below the ${MIN_PLOT_M2} m² minimum.` };
  }
  return { ok: true };
}

/**
 * Largest plot coordinate the pipeline accepts, metres from the local origin. Clipper's integer range on the 0.1 µm
 * grid (offset.ts) is about ±4.5e8 m and it fails beyond that; a real plot sits a few metres from its own centroid,
 * and 1e8 m is already more than twice the Earth's circumference.
 */
export const MAX_COORD_M = 1e8;

const usableCache = new WeakMap<object, { key: string; ok: boolean }>();

/**
 * True when computeEnvelope, generateDesigns and checkDesign may work on `plot`: validatePlot passes and every
 * coordinate is within MAX_COORD_M. Cached per ring (and re-checked if its coordinates change), because the design
 * generator checks the same plot many times and validatePlot is O(n²).
 */
export function usablePlot(plot: Ring): boolean {
  if (!Array.isArray(plot)) return false;
  const key = plot.map((p) => (Array.isArray(p) ? `${p[0]},${p[1]}` : "x")).join(";");
  const hit = usableCache.get(plot);
  if (hit && hit.key === key) return hit.ok;
  const ok = validatePlot(plot).ok && plot.every((p) => Math.abs(p[0]) <= MAX_COORD_M && Math.abs(p[1]) <= MAX_COORD_M);
  usableCache.set(plot, { key, ok });
  return ok;
}

function ringDistance(a: Ring, b: Ring): number {
  if (a.length >= 3 && b.some((p) => pointInRing(p, a))) return 0;
  if (b.length >= 3 && a.some((p) => pointInRing(p, b))) return 0;
  let best = Infinity;
  for (const [p, q] of edges(a)) for (const [s, t] of edges(b)) {
    const d = segSegDist(p, q, s, t);
    if (d < best) best = d;
    if (best === 0) return 0;
  }
  return best;
}

/**
 * Minimum distance (m) from the plot to any target ring (a 1-point ring is a point).
 * 0 if the plot and a target overlap or touch; null if there are no targets.
 */
export function distanceToNearestM(plot: Ring, targets: Ring[]): number | null {
  const p = cleanRing(plot);
  let best = Infinity;
  for (const t of targets) {
    const r = cleanRing(t);
    if (p.length === 0 || r.length === 0) continue;
    best = Math.min(best, ringDistance(p, r));
  }
  return Number.isFinite(best) ? best : null;
}
