// The allowed envelope and the selected design in 3D: one three.js custom layer inside the MapLibre map (D-23).
// fill-extrusion stays for the context buildings only: it cannot draw a translucent solid without its inner faces
// stacking up, and two extrusions with coplanar faces z-fight (brief/research/stack.md, renderer split).
//
// Geometry is built in local metres around the plot centroid (x = east, y = north, z = up), the core's own frame,
// and only when the envelope or the design changes. Each frame only sets the camera matrix and draws.
import ClipperLib, { type Paths } from "clipper-lib";
import { MercatorCoordinate, type CustomLayerInterface, type CustomRenderMethodInput, type Map as MlMap } from "maplibre-gl";
import * as THREE from "three";
import type { LngLat } from "./data";

type Pt = [number, number];
type Ring = Pt[];
type MultiRing = Ring[];

/** One level as the core gives it: bottom z, top z, polygon in local metres. */
export interface Slab { z: number; top: number; polygon: MultiRing }
/** Consecutive levels with the same footprint, merged into one prism. */
export interface Band { z0: number; z1: number; polygon: MultiRing }

export const ENVELOPE_COLOUR = 0x7b4fc9; // violet, as before (D-17)
export const DESIGN_COLOUR = 0xf2711c; // orange, brighter than D-17's burnt orange so it still reads orange under the violet
const ENVELOPE_OPACITY = 0.2;
const ENVELOPE_EDGE = 0x4b2a8f;
const DESIGN_LINE_SHADE = 0.9; // floor lines: the wall's own shade, 10% darker
/** The design is drawn this far inside its real outline, and its roof this far down, so no design face can lie in an envelope face. */
export const DESIGN_INSET_M = 0.25;
const DESIGN_ROOF_DROP_M = 0.1;

const SCALE = 1e4; // clipper works on integers: 0.1 mm
const toPath = (r: Ring) => r.map(([x, y]) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) }));
const fromPaths = (ps: Paths): Ring[] => ps.map((p) => p.map((q) => [q.X / SCALE, q.Y / SCALE] as Pt));

function signedArea(r: Ring): number {
  let a = 0;
  for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}
const ccw = (r: Ring): Ring => (signedArea(r) < 0 ? [...r].reverse() : r);

function pointInRing(p: Pt, r: Ring): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function samePolygon(a: MultiRing, b: MultiRing, tol = 1e-3): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].length !== b[i].length) return false;
    for (let k = 0; k < a[i].length; k++) {
      if (Math.abs(a[i][k][0] - b[i][k][0]) > tol || Math.abs(a[i][k][1] - b[i][k][1]) > tol) return false;
    }
  }
  return true;
}

/** Merges consecutive, touching levels with the same polygon into one band. Rings with < 3 points are dropped. */
export function mergeBands(slabs: Slab[]): Band[] {
  const out: Band[] = [];
  for (const s of slabs) {
    const poly = s.polygon.filter((r) => r.length >= 3 && Math.abs(signedArea(r)) > 1e-6).map(ccw);
    if (!poly.length || !(s.top > s.z)) continue;
    const last = out[out.length - 1];
    if (last && Math.abs(last.z1 - s.z) < 1e-6 && samePolygon(last.polygon, poly)) last.z1 = s.top;
    else out.push({ z0: s.z, z1: s.top, polygon: poly });
  }
  return out;
}

type Part = { outer: Ring; holes: Ring[] };

/** Groups rings into outer rings (CCW) each with its holes (CW). Slivers under 0.01 m² are dropped. */
function toParts(rings: Ring[]): Part[] {
  rings = rings.filter((r) => r.length >= 3 && Math.abs(signedArea(r)) > 0.01);
  const outers = rings.filter((r) => signedArea(r) > 0).map((r) => ({ outer: r, holes: [] as Ring[], area: signedArea(r) }));
  for (const h of rings.filter((r) => signedArea(r) < 0)) {
    const host = outers.filter((o) => pointInRing(h[0], o.outer)).sort((x, y) => x.area - y.area)[0];
    host?.holes.push(h);
  }
  return outers.map(({ outer, holes }) => ({ outer, holes }));
}

/** a (op) b, as parts. Non-zero fill on both sides, so holes (CW) inside outers (CCW) stay holes. */
function clipParts(a: MultiRing, b: MultiRing, op: "difference" | "intersection"): Part[] {
  const c = new ClipperLib.Clipper();
  c.AddPaths(a.map(toPath), ClipperLib.PolyType.ptSubject, true);
  c.AddPaths(b.map(toPath), ClipperLib.PolyType.ptClip, true);
  const sol: Paths = [];
  const type = op === "difference" ? ClipperLib.ClipType.ctDifference : ClipperLib.ClipType.ctIntersection;
  c.Execute(type, sol, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return toParts(fromPaths(sol));
}

/** a − b as outer rings (CCW) each with its holes (CW). */
function difference(a: MultiRing, b: MultiRing | null): Part[] {
  return !b || !b.length ? toParts(a) : clipParts(a, b, "difference");
}

const partRings = (parts: Part[]): MultiRing => parts.flatMap((p) => [p.outer, ...p.holes]);

/** Inset (negative delta) or grow a polygon by delta metres, mitred corners. Empty if nothing is left. */
export function offsetPolygon(poly: MultiRing, delta: number): MultiRing {
  const co = new ClipperLib.ClipperOffset(4, 0.25 * SCALE * 1e-3);
  co.AddPaths(poly.map(toPath), ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
  const sol: Paths = [];
  co.Execute(sol, delta * SCALE);
  return fromPaths(sol).filter((r) => r.length >= 3 && signedArea(r) > 0.01);
}

// Fixed light for baked shading (no scene lights, so nothing depends on the map's matrices): from the south-west, high.
const LIGHT = new THREE.Vector3(-0.45, -0.6, 0.66).normalize();
function shade(nx: number, ny: number, nz: number): number {
  return 0.62 + 0.38 * Math.max(0, nx * LIGHT.x + ny * LIGHT.y + nz * LIGHT.z);
}

/** Collects triangles with baked per-vertex shading into one non-indexed geometry. */
class SolidBuilder {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly base: THREE.Color;
  constructor(colour: number) { this.base = new THREE.Color(colour); }

  tri(a: number[], b: number[], c: number[]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) return; // degenerate (a wall end of zero height): nothing to draw
    nx /= l; ny /= l; nz /= l;
    const k = shade(nx, ny, nz);
    this.pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) this.col.push(this.base.r * k, this.base.g * k, this.base.b * k);
  }

  /** A horizontal or sloped face over `parts`, with z per vertex from `z`. Facing up, or down when `up` is false. */
  face(parts: Part[], z: (x: number, y: number) => number, up: boolean) {
    for (const { outer, holes } of parts) {
      const contour = dedupe(outer).map(([x, y]) => new THREE.Vector2(x, y));
      const hs = holes.map((h) => dedupe(h).map(([x, y]) => new THREE.Vector2(x, y)));
      const all = [...contour, ...hs.flat()];
      const zs = all.map((v) => z(v.x, v.y));
      for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(contour, hs)) {
        const A = [all[i].x, all[i].y, zs[i]], B = [all[j].x, all[j].y, zs[j]], C = [all[k].x, all[k].y, zs[k]];
        // triangulateShape keeps the contour's winding (CCW from above = facing up).
        if (up) this.tri(A, B, C); else this.tri(A, C, B);
      }
    }
  }

  /** A vertical wall on p→q from z0 up to zp at p and zq at q. CCW ring: the outward normal is to the right of p→q. */
  wall(p: Pt, q: Pt, z0: number, zp: number, zq: number) {
    this.tri([p[0], p[1], z0], [q[0], q[1], z0], [q[0], q[1], zq]);
    this.tri([p[0], p[1], z0], [q[0], q[1], zq], [p[0], p[1], zp]);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    return g;
  }
}

/** Drops repeated consecutive points (earcut dislikes them). */
function dedupe(r: Ring): Ring {
  const out = r.filter((p, i) => {
    const q = r[(i + r.length - 1) % r.length];
    return Math.abs(p[0] - q[0]) > 1e-6 || Math.abs(p[1] - q[1]) > 1e-6;
  });
  return out.length >= 3 ? out : r;
}

/**
 * One closed solid for a stack of bands, with no inner faces: walls per band, the full floor under the lowest
 * band, and at each step only the part of a band's roof that the band above does not cover (and the part of a
 * band's underside that hangs over the band below). Non-indexed, with baked per-vertex shading.
 */
export function solidGeometry(bands: Band[], colour: number): THREE.BufferGeometry {
  const sb = new SolidBuilder(colour);
  bands.forEach((b, i) => {
    const below = i > 0 && Math.abs(bands[i - 1].z1 - b.z0) < 1e-6 ? bands[i - 1] : null;
    const above = i < bands.length - 1 && Math.abs(bands[i + 1].z0 - b.z1) < 1e-6 ? bands[i + 1] : null;
    for (const r of b.polygon) {
      for (let k = 0; k < r.length; k++) sb.wall(r[k], r[(k + 1) % r.length], b.z0, b.z1, b.z1);
    }
    sb.face(difference(b.polygon, above?.polygon ?? null), () => b.z1, true);
    sb.face(difference(b.polygon, below?.polygon ?? null), () => b.z0, false);
  });
  return sb.geometry();
}

/**
 * MR55 ข้อ 44's height plane for the envelope drawing: H(p) = 2 × (rowM + distance from p to the road edge a→b),
 * local metres. The core cuts each level with a buffer of that edge (a strip plus discs at its ends, offset.ts
 * edgeBuffers), so the distance is to the segment: a plane beside the edge, a cone beyond each end.
 */
export interface HeightPlane { a: Pt; b: Pt; rowM: number }

const PLANE_ARC_STEPS = 48; // per half circle, for the cap contour beyond the road edge's ends
const CONE_WEDGE_DEG = 6;   // the cone beyond an end is drawn as planar wedges this wide (< 1 cm off over 30 m)

/**
 * The allowed envelope as one continuous solid (not floor slabs): the footprint `F` (the setback footprint, the
 * lowest level) up to min(cap, H(x, y)). Where H < cap the roof is the sloped height plane, elsewhere it is flat at
 * `cap` (the top floor, or the class / GFA limit that ends the levels). Walls run up the footprint boundary to the
 * roof edge. The roof is split along the line H = cap, so the only creases are real ones: the plane meets the flat
 * cap, the roof meets the walls, the walls meet each other. With `plane` null the solid is a prism.
 * The core's stepped levels lie inside this solid: level n keeps the points where H ≥ its top (envelope.ts slice).
 */
export function envelopeGeometry(
  footprint: MultiRing, cap: number, plane: HeightPlane | null, colour: number, base = 0,
): THREE.BufferGeometry {
  const F = footprint.filter((r) => r.length >= 3 && Math.abs(signedArea(r)) > 1e-6).map(ccw);
  const sb = new SolidBuilder(colour);
  if (!F.length || !(cap > base)) return sb.geometry();

  let flat: Part[] = toParts(F);
  const sloped: Part[] = [];
  let zTop = (_x: number, _y: number) => cap;
  const L = plane ? Math.hypot(plane.b[0] - plane.a[0], plane.b[1] - plane.a[1]) : 0;
  const dCap = plane ? cap / 2 - Math.max(0, plane.rowM) : 0; // distance from the road edge at which H = cap
  if (plane && L > 1e-6 && dCap > 0) {
    const { a, b } = plane, W = Math.max(0, plane.rowM);
    const u: Pt = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n: Pt = [-u[1], u[0]];
    const at = (o: Pt, dir: Pt, r: number): Pt => [o[0] + dir[0] * r, o[1] + dir[1] * r];
    const polar = (o: Pt, ang: number, r: number): Pt => [o[0] + Math.cos(ang) * r, o[1] + Math.sin(ang) * r];
    const dist = (x: number, y: number) => {
      const t = (x - a[0]) * u[0] + (y - a[1]) * u[1];
      if (t <= 0) return Math.hypot(x - a[0], y - a[1]);
      if (t >= L) return Math.hypot(x - b[0], y - b[1]);
      return Math.abs((x - a[0]) * n[0] + (y - a[1]) * n[1]);
    };
    zTop = (x, y) => {
      const h = 2 * (W + dist(x, y));
      return h >= cap - 1e-3 ? cap : Math.max(base, h);
    };
    // The cap contour H = cap: a stadium of radius dCap round the road edge. Its arcs are drawn circumscribed (chords
    // tangent to the circle), so every point on or outside the polygon has H ≥ cap: zTop is the same function on
    // both sides of the contour, and the flat and sloped roof parts meet without a crack.
    const thN = Math.atan2(n[1], n[0]), step = Math.PI / PLANE_ARC_STEPS, rArc = dCap / Math.cos(step / 2);
    const stadium: Ring = [at(a, n, dCap), at(b, n, dCap)];
    for (let k = 0; k < PLANE_ARC_STEPS; k++) stadium.push(polar(b, thN - (k + 0.5) * step, rArc));
    stadium.push(at(b, n, -dCap), at(a, n, -dCap));
    for (let k = 0; k < PLANE_ARC_STEPS; k++) stadium.push(polar(a, thN + Math.PI - (k + 0.5) * step, rArc));
    // Partition the footprint the same way for the flat and the sloped roof, so both sides of every seam have the
    // same vertices: the strip beside the edge (one plane) and thin wedges beyond each end (the cone, drawn planar).
    const R = Math.max(dCap, ...F.flat().map(([x, y]) => dist(x, y))) + 1;
    const cells: Ring[] = [[at(a, n, R), at(b, n, R), at(b, n, -R), at(a, n, -R)]];
    const m = Math.ceil(180 / CONE_WEDGE_DEG), d = Math.PI / m, Rw = R / Math.cos(d / 2);
    for (const [o, th0] of [[b, thN], [a, thN + Math.PI]] as [Pt, number][]) {
      for (let k = 0; k < m; k++) cells.push([o, polar(o, th0 - k * d, Rw), polar(o, th0 - (k + 1) * d, Rw)]);
    }
    const S = [ccw(stadium)];
    flat = [];
    for (const cell of cells) {
      const inCell = partRings(clipParts(F, [ccw(cell)], "intersection"));
      if (!inCell.length) continue;
      flat.push(...clipParts(inCell, S, "difference"));
      sloped.push(...clipParts(inCell, S, "intersection"));
    }
  }

  sb.face(flat, zTop, true);
  sb.face(sloped, zTop, true);
  // The floor uses the same parts as the roof, so its outline has the same vertices as the walls' feet (no T-joins).
  sb.face([...flat, ...sloped], () => base, false);
  // Walls on every roof-part edge that lies on the footprint boundary, so their tops meet the roof vertex for vertex.
  const edges: [Pt, Pt][] = F.flatMap((r) => r.map((p, i) => [p, r[(i + 1) % r.length]] as [Pt, Pt]));
  const onEdge = (p: Pt, e: [Pt, Pt]) => segDist(p, e[0], e[1]) < 2e-3;
  for (const part of [...flat, ...sloped]) {
    for (const r of [part.outer, ...part.holes]) {
      for (let i = 0; i < r.length; i++) {
        const p = r[i], q = r[(i + 1) % r.length];
        if (edges.some((e) => onEdge(p, e) && onEdge(q, e))) sb.wall(p, q, base, zTop(p[0], p[1]), zTop(q[0], q[1]));
      }
    }
  }
  return sb.geometry();
}

function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/**
 * Thin lines round the design at every floor level between its bottom and its roof. Each segment takes the colour
 * of the wall it lies on, a little darker (DESIGN_LINE_SHADE), so the floors read up close but the many near-parallel
 * one-pixel lines do not alias into hatching from afar.
 */
function floorLines(slabs: { z: number; polygon: MultiRing }[], bottom: number, roof: number, colour: number): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [];
  const base = new THREE.Color(colour);
  for (const s of slabs) {
    if (s.z <= bottom + 1e-6 || s.z >= roof - 1e-6) continue;
    for (const r of s.polygon) {
      for (let k = 0; k < r.length; k++) {
        const p = r[k], q = r[(k + 1) % r.length];
        const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1;
        const c = shade(dy / l, -dx / l, 0) * DESIGN_LINE_SHADE; // CCW ring: the wall faces right of p→q
        pos.push(p[0], p[1], s.z, q[0], q[1], s.z);
        for (let i = 0; i < 2; i++) col.push(base.r * c, base.g * c, base.b * c);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g;
}

const key = (o: unknown) => JSON.stringify(o);

/**
 * Local metres around `origin` (x east, y north, z up) → MapLibre's mercator frame (y south), as a matrix for the
 * camera side, never the scene graph (D-B18). The y flip is a mirror; MapLibre's projection matrix carries the
 * matching mirror of its own (determinant > 0, measured in the browser), so geometry wound CCW-outward in local metres
 * reaches the screen CCW. Put on a scene group instead, three sees the negative determinant, flips its front face to
 * CW and culls every outward face: each solid drawn inside out (that was the half-washed design).
 */
export function localToMercator(origin: LngLat, out = new THREE.Matrix4()): THREE.Matrix4 {
  const mc = MercatorCoordinate.fromLngLat(origin, 0);
  const s = mc.meterInMercatorCoordinateUnits();
  return out.makeScale(s, -s, s).setPosition(mc.x, mc.y, mc.z);
}

/**
 * The custom layer. Draw order inside it:
 *  1. the opaque design (writes depth, pushed back with polygonOffset so its floor lines sit on it), its floor lines;
 *  2. the envelope into the depth buffer only (no colour), pushed back a little with polygonOffset;
 *  3. the envelope's colour, translucent, depth test LEQUAL against step 2, so only its nearest surface is tinted:
 *     where an L's two arms overlap on screen the tint does not double, and no inner face shows;
 *  4. the envelope's edges: they lie on the faces, which step 2 pushed back, so edges on visible faces pass and edges
 *     behind the solid fail. Only the visible silhouette and creases are drawn, never a back edge seen through it.
 * The design is pushed back further than the envelope and stands 0.25 m inside it, so the envelope always wins over
 * it. MapLibre's context buildings share the depth buffer ("3d" rendering mode), so they hide what stands behind
 * them and nothing on the plot is drawn through.
 */
export class MassingLayer implements CustomLayerInterface {
  readonly id = "massing";
  readonly type = "custom" as const;
  readonly renderingMode = "3d" as const;

  private map: MlMap;
  private renderer: THREE.WebGLRenderer | null = null;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  /** Holds both groups. No transform: the y mirror to MapLibre's frame lives in the camera matrix (localToMercator). */
  private readonly root = new THREE.Group();
  private readonly envelopeGroup = new THREE.Group();
  private readonly designGroup = new THREE.Group();
  private origin: LngLat | null = null;
  private envelopeKey = "";
  private designKey = "";
  private readonly local = new THREE.Matrix4();

  private readonly envelopeDepthMat = new THREE.MeshBasicMaterial({
    colorWrite: false, depthWrite: true, side: THREE.FrontSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
  });
  private readonly envelopeMat = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, opacity: ENVELOPE_OPACITY, depthWrite: false, depthFunc: THREE.LessEqualDepth,
    side: THREE.FrontSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
  });
  private readonly envelopeEdgeMat = new THREE.LineBasicMaterial({ color: ENVELOPE_EDGE, transparent: true, opacity: 0.8, depthWrite: false });
  private readonly designMat = new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.FrontSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4,
  });
  private readonly designLineMat = new THREE.LineBasicMaterial({ vertexColors: true });

  constructor(map: MlMap) {
    this.map = map;
    this.root.add(this.designGroup, this.envelopeGroup);
    this.scene.add(this.root);
    this.scene.matrixWorldAutoUpdate = true;
  }

  onAdd(map: MlMap, gl: WebGLRenderingContext | WebGL2RenderingContext) {
    this.map = map;
    this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl as WebGL2RenderingContext, antialias: true });
    this.renderer.autoClear = false;
  }

  /**
   * A style swap removes the layer. Free its GPU side while the renderer that uploaded it still exists: disposing a
   * geometry or material makes that renderer delete its buffers, VAOs and programs. The CPU-side geometry is kept,
   * so a re-add after the swap uploads it again on the first frame. The GL context itself belongs to MapLibre.
   */
  onRemove() {
    if (!this.renderer) return;
    for (const g of [this.envelopeGroup, this.designGroup]) {
      for (const c of g.children) (c as THREE.Mesh | THREE.LineSegments).geometry.dispose();
    }
    for (const m of [this.envelopeDepthMat, this.envelopeMat, this.envelopeEdgeMat, this.designMat, this.designLineMat]) m.dispose();
    this.renderer.dispose();
    this.renderer = null;
  }

  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, args: CustomRenderMethodInput) {
    if (!this.renderer || !this.origin || (!this.envelopeGroup.children.length && !this.designGroup.children.length)) return;
    localToMercator(this.origin, this.local);
    this.camera.projectionMatrix.fromArray(args.defaultProjectionData.mainMatrix as unknown as number[]).multiply(this.local);
    this.renderer.resetState();
    this.renderer.render(this.scene, this.camera);
  }

  private clear(group: THREE.Group) {
    for (const c of [...group.children]) {
      group.remove(c);
      (c as THREE.Mesh | THREE.LineSegments).geometry.dispose();
    }
  }

  /**
   * Envelope levels in local metres around `origin` (the plot centroid), and the height plane that shapes them
   * (null when it is switched off). Drawn as one continuous solid (envelopeGeometry), never one slab per level.
   * Rebuilt only when they change.
   */
  setEnvelope(origin: LngLat | null, slabs: Slab[], plane: HeightPlane | null = null) {
    const k = key([origin, slabs, plane]);
    if (k === this.envelopeKey) return;
    this.envelopeKey = k;
    const t0 = performance.now();
    if (origin) this.origin = origin;
    this.clear(this.envelopeGroup);
    const bands = mergeBands(slabs);
    if (bands.length) {
      // The core's levels differ only where the height plane cuts them (envelope.ts slice), so the solid is the
      // lowest level's footprint up to min(top, plane). Without the plane they are all equal: one prism.
      const top = bands[bands.length - 1].z1;
      const g = plane || bands.length === 1
        ? envelopeGeometry(bands[0].polygon, top, plane, ENVELOPE_COLOUR, bands[0].z0)
        : solidGeometry(bands, ENVELOPE_COLOUR);
      const depth = new THREE.Mesh(g, this.envelopeDepthMat);
      depth.renderOrder = 2;
      const mesh = new THREE.Mesh(g, this.envelopeMat);
      mesh.renderOrder = 3;
      // Edges only where the faces meet at more than 20°: the silhouette and real creases, never a seam inside a face.
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(g, 20), this.envelopeEdgeMat);
      edges.renderOrder = 4;
      this.envelopeGroup.add(depth, mesh, edges);
    }
    performance.measure("massing:envelope", { start: t0 }); // timing only, read by perf checks
    this.map.triggerRepaint();
  }

  /** The selected design's floors in local metres around `origin`, or [] to clear. Rebuilt only when they change. */
  setDesign(origin: LngLat | null, slabs: Slab[]) {
    const k = key([origin, slabs]);
    if (k === this.designKey) return;
    this.designKey = k;
    if (origin) this.origin = origin;
    this.clear(this.designGroup);
    // Inset every floor and drop the roof a little, so no design face coincides with an envelope face.
    const inset = slabs.map((s) => ({ z: s.z, top: s.top, polygon: offsetPolygon(s.polygon, -DESIGN_INSET_M) }));
    const bands = mergeBands(inset);
    if (bands.length) {
      const roof = bands[bands.length - 1];
      roof.z1 = Math.max(roof.z0 + 0.01, roof.z1 - DESIGN_ROOF_DROP_M);
      const mesh = new THREE.Mesh(solidGeometry(bands, DESIGN_COLOUR), this.designMat);
      mesh.renderOrder = 0;
      const lines = new THREE.LineSegments(floorLines(inset, bands[0].z0, roof.z1, DESIGN_COLOUR), this.designLineMat);
      lines.renderOrder = 1;
      this.designGroup.add(mesh, lines);
    }
    this.map.triggerRepaint();
  }
}
