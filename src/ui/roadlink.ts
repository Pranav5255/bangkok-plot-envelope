// MR33 ข้อ 2 ¶1/¶2 (DECISIONS D-B14): the frontage road of a high-rise or extra-large building must run on, at ROW
// ≥ 10 m (≥ 18 m above 30,000 m²), until it joins ANOTHER public road of that width. This walks the baked OSM road
// ways to find out. Pure: no DOM, no fetch.
//
// Graph rule: two ways connect where they share a vertex (within JOIN_TOL_M). From the frontage way the walk goes on
// through ways of the SAME road (a shared name / name_th / bma_name; an unnamed way counts as the road it was reached
// from) whose ROW ≥ minRowM. It succeeds at a way of a DIFFERENT road (a name of a kind both ways carry differs) whose
// ROW ≥ minRowM.
// Honesty about data:
//  - a way whose ROW is a class default is not a measurement either way: below minRowM it is not a definite break,
//    and at or above it not a definite pass, so a path through it (or ending on it) gives "unknown";
//  - a way whose names cannot be compared with the frontage road's (English only vs Thai only) may be the same road:
//    it is walked on, and taken as the other road only as an "unknown";
//  - a walked way that runs past the baked data boxes may join roads that are not in the data: "unknown";
//  - "not-connected" only when no such path exists: every way out is a measured width below minRowM, or a dead end.
// Motorways, expressways and their links (NO_ACCESS_CLASSES) are never walked. Service ways (driveways, parking
// aisles) are not public roads unless the BMA registry lists them.

import type { LinkStatus } from "../core";
import type { BakeBox, Road } from "./data";
import { NO_ACCESS_CLASSES } from "./frontage";

/** Two ways join where they have vertices this close, metres. */
export const JOIN_TOL_M = 1;

export type { LinkStatus };

type Pt = [number, number];

interface Graph {
  index: Map<Road, number>;
  adj: number[][]; // way index → indices of ways sharing a vertex with it
  len: number[]; // way length, metres
}

const graphs = new WeakMap<Road[], Graph>();

/** Equirectangular metres around a fixed latitude: within 1 mm per metre over Bangkok, ample for a 1 m join test. */
function projector(roads: Road[]): (p: [number, number]) => Pt {
  const lat0 = roads.length ? roads[0].coords[0][1] : 13.7;
  const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180), ky = 110_574;
  return (p) => [p[0] * kx, p[1] * ky];
}

/** Adjacency of the ways, built once per road array (a 1 m grid hash of every vertex). */
function graphOf(roads: Road[]): Graph {
  const hit = graphs.get(roads);
  if (hit) return hit;
  const proj = projector(roads);
  const cells = new Map<string, { way: number; p: Pt }[]>();
  const pts = roads.map((r) => r.coords.map(proj));
  pts.forEach((ps, way) => {
    for (const p of ps) {
      const k = `${Math.floor(p[0] / JOIN_TOL_M)},${Math.floor(p[1] / JOIN_TOL_M)}`;
      let c = cells.get(k);
      if (!c) cells.set(k, (c = []));
      c.push({ way, p });
    }
  });
  const sets = roads.map(() => new Set<number>());
  pts.forEach((ps, way) => {
    for (const p of ps) {
      const cx = Math.floor(p[0] / JOIN_TOL_M), cy = Math.floor(p[1] / JOIN_TOL_M);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        for (const q of cells.get(`${cx + dx},${cy + dy}`) ?? []) {
          if (q.way !== way && Math.hypot(q.p[0] - p[0], q.p[1] - p[1]) <= JOIN_TOL_M) sets[way].add(q.way);
        }
      }
    }
  });
  const len = pts.map((ps) => ps.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - ps[i - 1][0], p[1] - ps[i - 1][1]) : 0), 0));
  const g: Graph = { index: new Map(roads.map((r, i) => [r, i])), adj: sets.map((s) => [...s].sort((a, b) => a - b)), len };
  graphs.set(roads, g);
  return g;
}

const norm = (s: string | null) => (s ? s.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase() : "");
/** A way's names by kind (English, Thai, registry); "" = not set. */
type Names = [string, string, string];
const namesOf = (r: Road): Names => [norm(r.props.name), norm(r.props.name_th), norm(r.props.bma_name)];
const unnamed = (n: Names) => n.every((x) => !x);
/**
 * "same": some name matches (any kind against any kind). "different": no match, and at least one kind is set on both
 * (so a mismatch there means another road). "unclear": no match and no kind in common, e.g. one way has only an
 * English name and the other only a Thai one; they may be one road written two ways.
 */
function compareNames(a: Names, b: Names): "same" | "different" | "unclear" {
  if (a.some((x) => x && b.includes(x))) return "same";
  return a.some((x, i) => x && b[i]) ? "different" : "unclear";
}

/** Short label for reasons: English name, else Thai, else the registry name, else the OSM class. */
export function linkLabel(r: Road): string {
  return r.props.name ?? r.props.name_th ?? r.props.bma_name ?? `an unnamed ${r.props.class} road`;
}

/** Not a public road for MR33 ข้อ 2: expressways (no access) and service ways the BMA registry does not list. */
const excluded = (r: Road) => NO_ACCESS_CLASSES.has(r.props.class) || (r.props.class === "service" && r.props.row_source !== "bma");

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/**
 * "yes": a measured (registry / lanes) or typed ROW ≥ min; "maybe": the width is a class default (above or below
 * min) or missing, so the real width is not known; "no": measured below min. `typed` = the user's typed width.
 */
function widthAt(r: Road, rowM: number | null, min: number, typed = false): "yes" | "maybe" | "no" {
  if (rowM == null) return "maybe";
  if (!typed && r.props.row_source === "class_default") return "maybe";
  return rowM >= min ? "yes" : "no";
}

function outsideBoxes(r: Road, boxes: BakeBox[] | null | undefined): boolean {
  if (!boxes?.length) return false;
  return r.coords.some(([x, y]) => !boxes.some((b) => x >= b.west && x <= b.east && y >= b.south && y <= b.north));
}

/**
 * Does `frontage` run on at ROW ≥ minRowM to another public road with ROW ≥ minRowM? `frontageRowOverride` (the
 * typed width) replaces the frontage way's own ROW. `boxes` are the bake boxes (RoadSet.boxes); without them the
 * data is taken as complete. See the file header for the rule.
 */
export function roadLink(
  frontage: Road, roads: Road[], minRowM: number, frontageRowOverride?: number | null, boxes?: BakeBox[] | null,
): LinkStatus {
  // Same inputs, same answer: memoised per road array (a vertex drag recomputes every frame).
  let memo = memos.get(roads);
  if (!memo) memos.set(roads, (memo = new Map()));
  const k = `${frontage.id}|${frontage.props.osm_id}|${minRowM}|${frontageRowOverride ?? ""}|${boxes ? JSON.stringify(boxes) : ""}`;
  const hit = memo.get(k);
  if (hit) return hit;
  const out = walk(frontage, roads, minRowM, frontageRowOverride, boxes);
  memo.set(k, out);
  return out;
}

/** Builds the way graph ahead of the first plot (at road load), so the first recompute does not pay for it. */
export function prepareRoadGraph(roads: Road[]): void { graphOf(roads); }

const memos = new WeakMap<Road[], Map<string, LinkStatus>>();

function walk(frontage: Road, roads: Road[], minRowM: number, frontageRowOverride: number | null | undefined, boxes: BakeBox[] | null | undefined): LinkStatus {
  const g = graphOf(roads);
  let start = g.index.get(frontage);
  if (start === undefined) start = roads.findIndex((r) => r.id === frontage.id && r.props.osm_id === frontage.props.osm_id);
  const fLabel = linkLabel(frontage);
  if (start === undefined || start < 0) {
    return { status: "unknown", reason: `${fLabel} is not in the road data, so its link to another road was not checked` };
  }
  const startRow = frontageRowOverride ?? frontage.props.row_m;
  if (startRow == null || startRow < minRowM) {
    return { status: "not-connected", reason: `${fLabel} itself has a right-of-way under ${fmt(minRowM)} m` };
  }
  const F = namesOf(frontage);
  const rowOf = (i: number) => (i === start ? startRow : roads[i].props.row_m);

  // Dijkstra on the key (unverified steps, metres walked): unverified steps are a class-default width below min, or
  // a way that leaves the data. The target kept has the fewest unverified steps, then the shortest walk along the
  // ways before it (whole way lengths, a close enough stand-in for the distance to the junction). 0 steps = connected.
  const UNVERIFIED = 1e9; // metres; no walk in a few km box comes near it
  const key = new Map<number, number>([[start, 0]]);
  const note = new Map<number, string | null>([[start, null]]);
  const parent = new Map<number, number>();
  // via = the target way (null when the best "path" is a way leaving the data); at = the walked way it is reached from.
  const best: { key: number; via: number | null; at: number; leaveNote?: string } = { key: Infinity, via: null, at: start };
  const consider = (k: number, via: number | null, at: number, leaveNote?: string): boolean => {
    if (k >= best.key) return false;
    Object.assign(best, { key: k, via, at, leaveNote });
    return true;
  };
  const open = new Set<number>([start]);
  const done = new Set<number>();
  while (open.size) {
    let w = -1, kw = Infinity;
    for (const o of open) { const k = key.get(o)!; if (k < kw) { kw = k; w = o; } }
    open.delete(w);
    if (kw >= best.key) break;
    done.add(w);
    const wr = roads[w];
    if (outsideBoxes(wr, boxes)) consider(kw + UNVERIFIED, null, w, `${linkLabel(wr)} runs past the edge of the mapped area, where the roads it joins are not in the data`);
    const kOut = kw + (w === start ? 0 : g.len[w]);
    for (const v of g.adj[w]) {
      const vr = roads[v];
      if (excluded(vr) || done.has(v)) continue;
      const width = widthAt(vr, rowOf(v), minRowM, v === start && frontageRowOverride != null);
      if (width === "no") continue;
      const step = width === "maybe" ? UNVERIFIED : 0;
      const stepNote = width === "maybe"
        ? `the width of ${linkLabel(vr)} (${vr.props.row_m != null ? `${fmt(vr.props.row_m)} m, ` : ""}${vr.props.class}) is a class default, not a measurement; check it`
        : null;
      const names = namesOf(vr);
      const same = unnamed(names) ? "same" : compareNames(F, names);
      if (same !== "same") {
        // A different public road with ROW ≥ min (or possibly so): a target. When the names cannot be compared it may
        // be the frontage road itself, so it is only an unverified target, and it is also walked on below.
        const unclear = same === "unclear"
          ? `${linkLabel(vr)} may be ${fLabel} under another name (the names are in different languages); check it`
          : null;
        if (consider(kOut + step + (unclear ? UNVERIFIED : 0), v, w)) note.set(-1 - v, [stepNote, unclear].filter(Boolean).join("; ") || null);
        if (!unclear) continue;
      }
      // The same road (or an unnamed way, taken as the road it is reached from): walk on.
      const k = kOut + step;
      if (k < (key.get(v) ?? Infinity)) {
        key.set(v, k);
        parent.set(v, w);
        note.set(v, stepNote);
        open.add(v);
      }
    }
  }

  if (!Number.isFinite(best.key)) {
    return {
      status: "not-connected",
      reason: `${fLabel} does not reach another public road with ROW ≥ ${fmt(minRowM)} m in the road data: every way on is narrower (measured) or ends`,
    };
  }
  const b = best;
  // The unverified steps on the chosen path, nearest first.
  const notes: string[] = [];
  if (b.via !== null) { const n = note.get(-1 - b.via); if (n) notes.push(n); }
  if (b.leaveNote) notes.push(b.leaveNote);
  for (let w: number | undefined = b.at; w !== undefined && w !== start; w = parent.get(w)) {
    const n = note.get(w);
    if (n) notes.push(n);
  }
  notes.reverse();
  if (b.key < UNVERIFIED && b.via !== null) {
    const vr = roads[b.via];
    const rowM = vr.props.row_m!;
    return { status: "connected", via: { name: linkLabel(vr), rowM }, reason: `joins ${linkLabel(vr)}, ROW ${fmt(rowM)} m` };
  }
  return { status: "unknown", reason: [...new Set(notes)].join("; ") };
}
