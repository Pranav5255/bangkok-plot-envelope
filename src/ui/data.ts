// Baked site data (D-7). Zones only in this step; roads and buildings arrive with B02.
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

export const zonesLoaded = (plan: Plan): ZoneSet | null => loaded[plan] ?? null;
export const bakeBoxes = (): BakeBox[] | null => boxes;
