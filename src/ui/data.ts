// Baked site data (D-7): zones, roads, platforms and the surrounding buildings.
import type * as GeoJSON from "geojson"; // ships with maplibre-gl (its own types depend on it)
import type { Plan } from "../core";

export type LngLat = [number, number];
export type LngLatRing = LngLat[];

/** One polygon of a zone feature (a MultiPolygon becomes several parts with the same code). */
export interface ZonePart {
  code: string | null; // draft roads/water have no code
  outer: LngLatRing;
  holes: LngLatRing[];
  bbox: [number, number, number, number]; // west, south, east, north
}

export interface BakeBox { name: string; west: number; south: number; east: number; north: number }

export interface ZoneSet { plan: Plan; parts: ZonePart[]; geojson: GeoJSON.FeatureCollection; fetched: string }

const base = `${import.meta.env.BASE_URL}data/`;
const FILES: Record<Plan, string> = { "2556": "zones-2556.geojson", draft: "zones-draft.geojson" };

const cache: Partial<Record<Plan, Promise<ZoneSet>>> = {};
const loaded: Partial<Record<Plan, ZoneSet>> = {};
let boxes: BakeBox[] | null = null;

/** Drops a repeated closing point. */
function openRing(r: number[][]): LngLatRing {
  const out = r.map((p) => [p[0], p[1]] as LngLat);
  if (out.length > 1) {
    const a = out[0], b = out[out.length - 1];
    if (a[0] === b[0] && a[1] === b[1]) out.pop();
  }
  return out;
}

function bboxOf(r: LngLatRing): [number, number, number, number] {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [x, y] of r) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
  return [w, s, e, n];
}

function toParts(fc: GeoJSON.FeatureCollection): ZonePart[] {
  const parts: ZonePart[] = [];
  for (const f of fc.features) {
    const code = (f.properties?.code as string | null | undefined) ?? null;
    const g = f.geometry;
    const polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
    for (const poly of polys) {
      if (!poly.length) continue;
      const outer = openRing(poly[0]);
      parts.push({ code, outer, holes: poly.slice(1).map(openRing), bbox: bboxOf(outer) });
    }
  }
  return parts;
}

async function fetchZones(plan: Plan): Promise<ZoneSet> {
  const res = await fetch(base + FILES[plan]);
  if (!res.ok) throw new Error(`${FILES[plan]}: HTTP ${res.status}`);
  const fc = (await res.json()) as GeoJSON.FeatureCollection & { meta?: { boxes?: BakeBox[]; fetched?: string } };
  if (plan === "2556") {
    const b = fc.meta?.boxes;
    if (!Array.isArray(b) || !b.length) throw new Error(`${FILES[plan]}: meta.boxes is missing`);
    boxes = b;
  }
  const set: ZoneSet = { plan, parts: toParts(fc), geojson: fc, fetched: fc.meta?.fetched ?? "" };
  loaded[plan] = set;
  return set;
}

/** Loads a plan's zones once; later calls share the same promise. A failed load can be retried. */
export function loadZones(plan: Plan): Promise<ZoneSet> {
  let p = cache[plan];
  if (!p) {
    p = fetchZones(plan);
    p.catch(() => { delete cache[plan]; });
    cache[plan] = p;
  }
  return p;
}

/** The raw GIS FAR / OSR attributes of a zone code (audit values, D-5). null when absent. */
export function gisValues(plan: Plan, code: string): { far: number; osr: number } | null {
  const set = loaded[plan];
  if (!set) return null;
  for (const f of set.geojson.features) {
    if (f.properties?.code !== code) continue;
    const far = Number(f.properties.gis_far), osr = Number(f.properties.gis_osr);
    if (Number.isFinite(far) && Number.isFinite(osr)) return { far, osr };
  }
  return null;
}

export const zonesLoaded = (plan: Plan): ZoneSet | null => loaded[plan] ?? null;
export const bakeBoxes = (): BakeBox[] | null => boxes;

// --- Roads and platforms (B02). Loaded once at boot, next to the 2556 zones. ---

export type RowSource = "bma" | "osm_lanes" | "class_default";

export interface RoadProps {
  name: string | null;
  name_th: string | null;
  class: string;
  row_m: number | null;
  row_source: RowSource;
  osm_id: number | string | null;
  bma_name: string | null;
}

export interface Road {
  id: number; // index in the file, used to highlight the feature
  props: RoadProps;
  coords: LngLatRing; // LineString vertices
  bbox: [number, number, number, number];
  feature: GeoJSON.Feature<GeoJSON.LineString>;
}

export interface Platform { name: string; nameTh: string | null; kind: string; ref: string | null; ring: LngLatRing }

export interface RoadSet {
  roads: Road[];
  geojson: GeoJSON.FeatureCollection;
  /** BMA registry names whose rows disagree (meta.registry_conflicts): name → every width listed. */
  conflicts: Map<string, number[]>;
  /** meta.boxes: the areas the roads were fetched for; null if the file has none. Ways extend past them, but the ways that join them there are not in the data. */
  boxes: BakeBox[] | null;
  /** D-B27: meta.fetched, the snapshot date of the road file; null when absent. */
  fetched: string | null;
}

let roadsP: Promise<RoadSet> | null = null;
let platformsP: Promise<Platform[]> | null = null;

async function getJson(file: string): Promise<GeoJSON.FeatureCollection> {
  const res = await fetch(base + file);
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  return (await res.json()) as GeoJSON.FeatureCollection;
}

/** Parses roads.geojson into Road objects (pure; also used by unit tests on the baked file). */
export function parseRoads(fc: GeoJSON.FeatureCollection): RoadSet {
  const roads: Road[] = [];
  fc.features.forEach((f, id) => {
    if (f.geometry?.type !== "LineString" || f.geometry.coordinates.length < 2) return;
    const coords = f.geometry.coordinates.map((p) => [p[0], p[1]] as LngLat);
    const p = (f.properties ?? {}) as Partial<RoadProps>;
    const props: RoadProps = {
      name: p.name ?? null, name_th: p.name_th ?? null, class: p.class ?? "road",
      row_m: typeof p.row_m === "number" && Number.isFinite(p.row_m) && p.row_m > 0 ? p.row_m : null,
      row_source: p.row_source ?? "class_default", osm_id: p.osm_id ?? null, bma_name: p.bma_name ?? null,
    };
    f.properties = { ...f.properties, _i: id };
    roads.push({ id, props, coords, bbox: bboxOf(coords), feature: f as GeoJSON.Feature<GeoJSON.LineString> });
  });
  const conflicts = new Map<string, number[]>();
  const meta = (fc as { meta?: { registry_conflicts?: { entries?: { name?: string; row?: number }[] }[]; boxes?: BakeBox[]; fetched?: string } }).meta;
  for (const c of meta?.registry_conflicts ?? []) {
    const rows = [...new Set((c.entries ?? []).map((e) => e.row).filter((r): r is number => typeof r === "number"))].sort((a, b) => a - b);
    for (const e of c.entries ?? []) if (e.name) conflicts.set(e.name, rows);
  }
  // The bake boxes the roads were fetched for (D-B14: a road-link walk that leaves them is "unknown").
  const boxes = Array.isArray(meta?.boxes) && meta.boxes.length ? meta.boxes : null;
  const fetched = typeof meta?.fetched === "string" && meta.fetched ? meta.fetched : null;
  return { roads, geojson: fc, conflicts, boxes, fetched };
}

/** Public roads (LineStrings) with right-of-way and its source (D-3). Shared promise; a failed load can be retried. */
export function loadRoads(): Promise<RoadSet> {
  if (!roadsP) {
    roadsP = getJson("roads.geojson").then(parseRoads);
    roadsP.catch(() => { roadsP = null; });
  }
  return roadsP;
}

/** BTS/MRT platforms. Polygons are platform outlines; a Point becomes a 1-point ring (CONTRACT distanceToNearestM). */
export function loadPlatforms(): Promise<Platform[]> {
  if (!platformsP) {
    platformsP = getJson("platforms.geojson").then((fc) => {
      const all: Platform[] = [];
      for (const f of fc.features) {
        const p = f.properties ?? {};
        const g = f.geometry;
        const base = { name: String(p.name ?? "unnamed station"), nameTh: p.name_th ?? null, kind: String(p.kind ?? "platform"), ref: p.ref ?? null };
        if (g?.type === "Polygon" && g.coordinates[0]?.length) all.push({ ...base, ring: openRing(g.coordinates[0]) });
        else if (g?.type === "MultiPolygon") {
          for (const poly of g.coordinates) if (poly[0]?.length) all.push({ ...base, ring: openRing(poly[0]) });
        } else if (g?.type === "Point") all.push({ ...base, ring: [[g.coordinates[0], g.coordinates[1]]] });
      }
      // A station node stands in only for a station whose platform outline is not in the data.
      const outlined = new Set(all.filter((x) => x.kind === "platform").map((x) => x.ref ?? x.name));
      return all.filter((x) => x.kind === "platform" || !outlined.has(x.ref ?? x.name));
    });
    platformsP.catch(() => { platformsP = null; });
  }
  return platformsP;
}

// --- Surrounding buildings (B03, D-8). Loaded once, after the zones and the first map paint. ---

export type HeightSource = "recorded" | "levels" | "gob25d" | "estimate";

/** Footprint index: one entry per building, built once after the load. Outer rings only. */
export interface BuildingIndex {
  ids: string[];
  /** west, south, east, north per building, 4 numbers each. */
  bbox: Float64Array;
  rings: LngLatRing[][];
}

export interface BuildingSet {
  geojson: GeoJSON.FeatureCollection;
  total: number;
  counts: Record<string, number>; // per height_source
  estimated: number; // the "estimate" count; recorded, levels and gob25d count as measured (D-8)
  fetched: string | null; // meta.fetched
  release: string | null; // meta.release (Overture)
  gobYear: string | null; // year of the Google Open Buildings 2.5D layer, from meta.height_sources.gob25d
  source: string | null; // meta.source
  index: BuildingIndex;
}

interface BuildingsMeta { source?: string; fetched?: string; release?: string; licence?: string; height_sources?: Record<string, string> }

let buildingsP: Promise<BuildingSet> | null = null;

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Footprints with height_m and height_source. Shared promise; a failed load can be retried. */
export function loadBuildings(): Promise<BuildingSet> {
  if (!buildingsP) {
    buildingsP = getJson("buildings.geojson").then((fc) => {
      const meta = ((fc as { meta?: BuildingsMeta }).meta ?? {}) as BuildingsMeta;
      const counts: Record<string, number> = {};
      const ids: string[] = [];
      const rings: LngLatRing[][] = [];
      const boxes: number[] = [];
      for (const f of fc.features) {
        const p = f.properties ?? {};
        const src = String(p.height_source ?? "estimate");
        counts[src] = (counts[src] ?? 0) + 1;
        const g = f.geometry;
        const polys = g?.type === "Polygon" ? [g.coordinates] : g?.type === "MultiPolygon" ? g.coordinates : [];
        const outers = polys.filter((poly) => poly[0]?.length >= 3).map((poly) => openRing(poly[0]));
        if (!outers.length || p.id == null) continue;
        let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
        for (const r of outers) { const b = bboxOf(r); w = Math.min(w, b[0]); s = Math.min(s, b[1]); e = Math.max(e, b[2]); n = Math.max(n, b[3]); }
        ids.push(String(p.id));
        rings.push(outers);
        boxes.push(w, s, e, n);
      }
      const gobText = meta.height_sources?.gob25d ?? meta.source ?? "";
      const gobYear = gobText.match(/((?:19|20)\d\d)-\d\d-\d\d layer/)?.[1] ?? null;
      return {
        geojson: fc,
        total: fc.features.length,
        counts,
        estimated: counts.estimate ?? 0,
        fetched: str(meta.fetched),
        release: str(meta.release),
        gobYear,
        source: str(meta.source),
        index: { ids, bbox: Float64Array.from(boxes), rings },
      };
    });
    buildingsP.catch(() => { buildingsP = null; });
  }
  return buildingsP;
}
