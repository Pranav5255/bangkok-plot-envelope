// Per-edge setback footprint: the set of plot points at distance >= d_i from every edge SEGMENT i
// (a segment buffer, brief/research/building_control.md "segment-buffer reading"). Unlike a mitred polygon
// offset this stays correct on concave plots: near a reflex corner the required clearance is a circle.
//
// Method: plot minus the union of one buffer per edge (boolean ops in Clipper's integer arithmetic, 0.1 µm grid,
// which stays robust where floating-point sweep lines fail on near-collinear strip and cap edges). A buffer is the rectangle of half-width d_i around the
// segment plus a disc at each end. Discs are polygons that CIRCUMSCRIBE the true circle (every edge is tangent to
// it), so the approximation only ever removes a little extra area and never leaves a point closer than d_i.
// Each disc is also tangent to the strip sides of the edges that meet at its vertex, so on straight runs and
// at convex corners it removes nothing the strips do not already remove (the oracle areas stay exact).

import ClipperLib from "clipper-lib";
import type { Path, Paths } from "clipper-lib";
import { pointSegDist, signedArea, validatePlot } from "./geometry";
import type { MultiRing, Ring } from "./types";

type Pt = [number, number];

/** Integer grid: 1 unit = 0.1 µm. */
const SCALE = 1e7;
/** insetPaths works on a grid this many times coarser (0.1 mm). */
const INSET_GRID = 1000;
/** Buffers are widened by this, so rounding to the grid (≤ 0.07 µm per step) never leaves a point closer than d_i. */
const INFLATE_M = 3e-7;

/** Uniform tangent directions per disc (gap 2π/48 → the polygon sits at most 0.21% outside the circle). */
const DISC_SIDES = 48;
/** Results smaller than this are numerical slivers and are dropped. */
export const SLIVER_M2 = 1e-6;

/** Circumscribed polygon of the circle (c, r), tangent at every direction in `angles` plus DISC_SIDES uniform ones. */
function discPolygon(c: Pt, r: number, angles: number[]): Pt[] {
  const all = angles.map(normAngle);
  for (let k = 0; k < DISC_SIDES; k++) all.push((2 * Math.PI * k) / DISC_SIDES);
  all.sort((a, b) => a - b);
  const t: number[] = [];
  for (const a of all) if (t.length === 0 || a - t[t.length - 1] > 1e-9) t.push(a);
  if (t.length > 1 && t[0] + 2 * Math.PI - t[t.length - 1] <= 1e-9) t.pop();
  const out: Pt[] = [];
  for (let k = 0; k < t.length; k++) {
    const a = t[k];
    const b = k + 1 < t.length ? t[k + 1] : t[0] + 2 * Math.PI;
    const mid = (a + b) / 2;
    const rr = r / Math.cos((b - a) / 2); // vertex where tangents at a and b meet
    out.push([c[0] + rr * Math.cos(mid), c[1] + rr * Math.sin(mid)]);
  }
  return out;
}

function normAngle(a: number): number {
  const m = a % (2 * Math.PI);
  return m < 0 ? m + 2 * Math.PI : m;
}

/** Rectangle of half-width d around segment ab (null for a zero-length segment). */
function strip(a: Pt, b: Pt, d: number): Pt[] | null {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len === 0) return null;
  const nx = (-dy / len) * d, ny = (dx / len) * d;
  return [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]];
}

/** Direction angle of the normal of segment ab (undefined for a zero-length segment). */
function normalAngle(a: Pt, b: Pt): number | undefined {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  if (dx === 0 && dy === 0) return undefined;
  return Math.atan2(dx, -dy);
}

/** Ring in metres → CCW integer path. */
function toPath(r: Pt[]): Path {
  const p = r.map(([x, y]) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) }));
  return ClipperLib.Clipper.Area(p) < 0 ? p.reverse() : p;
}

/** Plot outline as an integer path set (the subject of `subtract`). */
export function plotPaths(plot: Ring): Paths {
  return [toPath(plot as Pt[])];
}

/**
 * May the disc at vertex v be left out? Only on a simple plot, at a convex (or straight) vertex whose two edges are
 * not zero-length, when every edge j within 2r of v has d_j ≥ r. Proof sketch: a plot point p with |p − v| < r has
 * its nearest boundary point q within δ < r of p, so |q − v| < 2r. q is not a convex vertex (an inside point's nearest
 * boundary point never is), so q is inside some edge j, and p is in strip j (δ < r ≤ d_j); or q is a reflex vertex w,
 * whose kept disc has radius ≥ d_j ≥ r > δ. So the disc removes nothing inside the plot that the other buffers do not.
 * On a 200-vertex plot this drops most of the 200 discs, which dominated the Clipper time (A04, R32).
 */
function discRedundant(plot: Ring, d: (i: number) => number, v: number, r: number, orient: number): boolean {
  const n = plot.length;
  const a = plot[(v - 1 + n) % n], b = plot[v], c = plot[(v + 1) % n];
  const ux = b[0] - a[0], uy = b[1] - a[1], wx = c[0] - b[0], wy = c[1] - b[1];
  const lu = Math.hypot(ux, uy), lw = Math.hypot(wx, wy);
  if (lu === 0 || lw === 0) return false;
  const turn = (orient * (ux * wy - uy * wx)) / (lu * lw); // sin of the turn: > 0 convex, < 0 reflex
  if (turn < -1e-12 || (Math.abs(turn) <= 1e-12 && ux * wx + uy * wy < 0)) return false;
  const reach = 2 * r * 1.01;
  for (let j = 0; j < n; j++) {
    if (d(j) >= r) continue;
    if (pointSegDist(b, plot[j], plot[(j + 1) % n]) <= reach) return false;
  }
  return true;
}

/**
 * Buffers (as paths) of the edges with d_i > 0: one strip per edge, one disc per vertex with radius max(d_prev, d_next).
 * `simple`: the caller has checked that the plot is a simple polygon (validatePlot), so discs that remove nothing
 * (discRedundant) are left out. The result is the same set of plot points, faster.
 */
export function edgeBuffers(plot: Ring, distances: number[], simple = false): Paths {
  const n = plot.length;
  const d = (i: number) => {
    const v = distances[((i % n) + n) % n];
    return Number.isFinite(v) && v > 0 ? v + INFLATE_M : 0;
  };
  const orient = Math.sign(signedArea(plot));
  const out: Paths = [];
  for (let i = 0; i < n; i++) {
    const s = strip(plot[i], plot[(i + 1) % n], d(i));
    if (s && d(i) > 0) out.push(toPath(s));
  }
  for (let v = 0; v < n; v++) {
    const prev = v - 1, next = v; // edges (v-1) and v meet at vertex v
    const r = Math.max(d(prev), d(next));
    if (r <= 0) continue;
    if (simple && orient !== 0 && discRedundant(plot, d, v, r, orient)) continue;
    const tang: number[] = [];
    for (const [a, b] of [[plot[(v - 1 + n) % n], plot[v]], [plot[v], plot[(v + 1) % n]]] as [Pt, Pt][]) {
      const t = normalAngle(a, b);
      if (t !== undefined) tang.push(t, t + Math.PI, t + Math.PI / 2, t - Math.PI / 2);
    }
    out.push(toPath(discPolygon(plot[v], r, tang)));
  }
  return out;
}

/** Integer paths → MultiRing: outer rings only, CCW, slivers dropped. */
export function toMultiRing(paths: Paths): MultiRing {
  const out: MultiRing = [];
  for (const path of paths) {
    const ring: Ring = path.map((p) => [p.X / SCALE, p.Y / SCALE] as Pt);
    const a = signedArea(ring);
    // Holes (CW) cannot occur: every removed region touches the plot boundary. A numerical one is negligible.
    if (a < SLIVER_M2) continue;
    out.push(ring);
  }
  return out;
}

/** Subject minus the union of the clip paths (non-zero fill; every path is CCW). */
export function subtract(subject: Paths, clips: Paths): Paths {
  const c = new ClipperLib.Clipper();
  c.AddPaths(subject, ClipperLib.PolyType.ptSubject, true);
  if (clips.length) c.AddPaths(clips, ClipperLib.PolyType.ptClip, true);
  const out: Paths = [];
  c.Execute(ClipperLib.ClipType.ctDifference, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return out;
}

/**
 * CONTRACT: points of `plot` at distance >= distances[i] from every edge segment i (edge i = plot[i] → plot[i+1]).
 * Either orientation; buffers are symmetric, so edge i stays paired with distances[i] without reorienting.
 * Edges with d_i <= 0 (or missing) are not buffered. Returns [] when nothing is left.
 */
export function setbackFootprint(plot: Ring, distances: number[]): MultiRing {
  if (plot.length < 3) return [];
  return toMultiRing(subtract(plotPaths(plot), edgeBuffers(plot, distances, validatePlot(plot).ok)));
}

// --- Helpers for the design generator (designs.ts) and checks (checks.ts). ---

/** MultiRing in metres → CCW integer paths. */
export function multiPaths(m: MultiRing): Paths {
  return m.filter((r) => r.length >= 3).map((r) => toPath(r as Pt[]));
}

/**
 * Inward offset by d metres (mitred joins). Used only to shrink a design's floor plate inside the envelope, where
 * any shape inside is legal; a mitre is the tighter fit at the convex corners a plate has. d ≤ 0 returns a copy.
 */
export function insetPaths(paths: Paths, d: number): Paths {
  if (!(d > 0)) return paths.map((p) => p.slice());
  // Offset on a 0.1 mm grid: coordinates then stay inside Clipper's fast 53-bit range for plots up to ±4.7 km, where
  // the 0.1 µm grid forces 128-bit arithmetic, about 10× slower (A04, R32). A plate is only a cutting tool: every
  // design floor is plate ∩ envelope floor on the fine grid, so the coarser plate never moves a floor outside the law.
  const k = INSET_GRID;
  const coarse = paths.map((p) => p.map((q) => ({ X: Math.round(q.X / k), Y: Math.round(q.Y / k) })));
  const co = new ClipperLib.ClipperOffset(4, 0.25 * (SCALE / k) * 1e-3);
  co.AddPaths(coarse, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
  const out: Paths = [];
  co.Execute(out, (-d * SCALE) / k);
  return out.map((p) => p.map((q) => ({ X: q.X * k, Y: q.Y * k })));
}

/**
 * Ramer–Douglas–Peucker on each closed path: drops vertices within `tolM` metres of the simplified outline. For the
 * design plate search only (designs.ts), where a ring with hundreds of short edges (a curved plot) makes every inset
 * self-intersect O(n²) times; floors are cut from the exact envelope afterwards.
 */
export function simplifyPaths(paths: Paths, tolM: number): Paths {
  const tol = tolM * SCALE;
  return paths.map((p) => {
    const n = p.length;
    if (n <= 4) return p.slice();
    // Split the ring at vertex 0 and the vertex farthest from it, then simplify both chains.
    let far = 1, best = -1;
    for (let i = 1; i < n; i++) {
      const dd = (p[i].X - p[0].X) ** 2 + (p[i].Y - p[0].Y) ** 2;
      if (dd > best) { best = dd; far = i; }
    }
    const keep = new Uint8Array(n);
    keep[0] = keep[far] = 1;
    const stack: [number, number][] = [[0, far], [far, n]];
    while (stack.length) {
      const [a, b] = stack.pop()!;
      const A = p[a], B = p[b % n];
      const dx = B.X - A.X, dy = B.Y - A.Y, len = Math.hypot(dx, dy);
      let idx = -1, dmax = tol;
      for (let i = a + 1; i < b; i++) {
        const d = len === 0 ? Math.hypot(p[i].X - A.X, p[i].Y - A.Y) : Math.abs(dx * (p[i].Y - A.Y) - dy * (p[i].X - A.X)) / len;
        if (d > dmax) { dmax = d; idx = i; }
      }
      if (idx >= 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
    }
    const out = p.filter((_, i) => keep[i]);
    return out.length >= 3 ? out : p.slice();
  });
}

/** Intersection of two path sets (non-zero fill). */
export function intersect(a: Paths, b: Paths): Paths {
  if (!a.length || !b.length) return [];
  const c = new ClipperLib.Clipper();
  c.AddPaths(a, ClipperLib.PolyType.ptSubject, true);
  c.AddPaths(b, ClipperLib.PolyType.ptClip, true);
  const out: Paths = [];
  c.Execute(ClipperLib.ClipType.ctIntersection, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return out;
}

/** Area (m²) of the union of several MultiRings: e.g. the ground covered by any floor of a building. */
export function unionArea(parts: MultiRing[]): number {
  const all = parts.flatMap(multiPaths);
  if (!all.length) return 0;
  const c = new ClipperLib.Clipper();
  c.AddPaths(all, ClipperLib.PolyType.ptSubject, true);
  const out: Paths = [];
  c.Execute(ClipperLib.ClipType.ctUnion, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return out.reduce((s, p) => s + ClipperLib.Clipper.Area(p), 0) / (SCALE * SCALE);
}
