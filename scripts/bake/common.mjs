// Shared helpers for the bake scripts. Node 20, no secrets, no API keys.
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const OUT_DIR = resolve(ROOT, "public/data");

// Square boxes in degrees around a centre. 1 deg lat = 110.6 km; 1 deg lon = 111.32 km * cos(lat).
function boxAround(name, lat, lon, sideKm) {
  const half = sideKm / 2;
  const dLat = half / 110.6;
  const dLon = half / (111.32 * Math.cos((lat * Math.PI) / 180));
  const r = (v) => Math.round(v * 1e5) / 1e5;
  return { name, centre: [lon, lat], sideKm, west: r(lon - dLon), south: r(lat - dLat), east: r(lon + dLon), north: r(lat + dLat) };
}

// On Nut: BTS On Nut area, พ.3-31 / พ.3-33. Phrom Phong: ย.10 comparison area.
export const BOXES = [
  boxAround("onnut", 13.7056, 100.601, 2.5),
  boxAround("phromphong", 13.7304, 100.5698, 1.5),
];

// Extra boxes for the ZONES bake only (no buildings or roads): the พ.3-16 data-conflict site (R50, D-5), Phaya Thai.
export const PHAYATHAI_BOX = boxAround("phayathai", 13.7583, 100.5329, 0.6);
export const ZONE_BOXES = [...BOXES, PHAYATHAI_BOX];

export const UA = "bkk-envelope-bake/0.1 (static site data bake)";

export const today = () => new Date().toISOString().slice(0, 10);

const THAI_DIGITS = "๐๑๒๓๔๕๖๗๘๙";
export function thaiToArabic(s) {
  if (s == null) return s;
  return String(s).replace(/[๐-๙]/g, (c) => String(THAI_DIGITS.indexOf(c))).trim();
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// fetch with retries and exponential backoff. Returns the Response (ok) or throws.
export async function fetchRetry(url, opts = {}, { tries = 4, timeoutMs = 120000, label = url } = {}) {
  let wait = 3000;
  let lastErr;
  for (let i = 1; i <= tries; i++) {
    try {
      const res = await fetch(url, { ...opts, headers: { "User-Agent": UA, ...(opts.headers || {}) }, signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok) return res;
      lastErr = new Error(`HTTP ${res.status} from ${label}`);
    } catch (e) {
      lastErr = e;
    }
    console.warn(`  [retry ${i}/${tries}] ${label}: ${lastErr.message}`);
    if (i < tries) { await sleep(wait); wait *= 2; }
  }
  throw lastErr;
}

export async function fetchJson(url, opts, retry) {
  const res = await fetchRetry(url, opts, retry);
  const j = await res.json();
  if (j && j.error) throw new Error(`service error from ${url}: ${JSON.stringify(j.error)}`);
  return j;
}

export async function writeGeoJSON(file, features, meta) {
  await mkdir(OUT_DIR, { recursive: true });
  const fc = { type: "FeatureCollection", meta, features };
  const path = resolve(OUT_DIR, file);
  const body = JSON.stringify(fc);
  await writeFile(path, body);
  console.log(`wrote ${file}: ${features.length} features, ${(body.length / 1e6).toFixed(2)} MB`);
  return path;
}

export async function readGeoJSON(file) {
  return JSON.parse(await readFile(resolve(OUT_DIR, file), "utf8"));
}

// Round coordinates to 7 decimals (~1 cm) to keep files small.
export function roundCoords(g, d = 7) {
  const f = 10 ** d;
  const rc = (c) => (typeof c[0] === "number" ? c.map((v) => Math.round(v * f) / f) : c.map(rc));
  return { ...g, coordinates: rc(g.coordinates) };
}

export function bboxIntersects(a, b) {
  return a.west <= b.east && b.west <= a.east && a.south <= b.north && b.south <= a.north;
}

export function geomBbox(g) {
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
  const walk = (c) => {
    if (typeof c[0] === "number") {
      if (c[0] < west) west = c[0]; if (c[0] > east) east = c[0];
      if (c[1] < south) south = c[1]; if (c[1] > north) north = c[1];
    } else c.forEach(walk);
  };
  walk(g.coordinates);
  return { west, south, east, north };
}
