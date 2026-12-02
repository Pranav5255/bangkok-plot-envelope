// Prints the numbers DATA.md reports and asserts the acceptance checks for the baked files.
import { readFileSync, statSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { OUT_DIR, BOXES } from "./common.mjs";
import { coverage, PASS_AREA_SHARE, BIG_M2 } from "./coverage.mjs";

const load = (f) => JSON.parse(readFileSync(resolve(OUT_DIR, f), "utf8"));
let ok = true;
const assert = (c, msg) => { console.log(`${c ? "PASS" : "FAIL"} ${msg}`); if (!c) ok = false; };

function inRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const inPoly = (pt, g) => (g.type === "Polygon" ? [g.coordinates] : g.coordinates).some((p) => inRing(pt, p[0]) && !p.slice(1).some((h) => inRing(pt, h)));

const files = ["zones-2556.geojson", "zones-draft.geojson", "roads.geojson", "platforms.geojson", "buildings.geojson"];
let total = 0;
for (const f of readdirSync(OUT_DIR)) total += statSync(resolve(OUT_DIR, f)).size;
for (const f of files) {
  const fc = load(f);
  assert(fc.meta && fc.meta.source && /^\d{4}-\d{2}-\d{2}$/.test(fc.meta.fetched) && fc.meta.licence, `${f}: meta {source, fetched, licence} (${fc.features.length} features, ${(statSync(resolve(OUT_DIR, f)).size / 1e6).toFixed(2)} MB, fetched ${fc.meta.fetched})`);
}
assert(total < 25e6, `total size ${(total / 1e6).toFixed(2)} MB < 25 MB`);

const z = load("zones-2556.geojson");
const codes = new Set(z.features.map((f) => f.properties.code));
assert(codes.has("พ.3-31") && codes.has("พ.3-33"), "zones-2556 has พ.3-31 and พ.3-33");
assert([...codes].some((c) => /^ย\.10-/.test(c || "")), `zones-2556 has a ย.10 code (${[...codes].filter((c) => /^ย\.10-/.test(c || "")).join(", ")})`);
assert(![...codes].some((c) => /[๐-๙]/.test(c || "")), "no Thai digits left in codes");
const hit = z.features.filter((f) => inPoly([100.6002, 13.705], f.geometry)).map((f) => f.properties.code);
assert(hit.includes("พ.3-33"), `point 100.6002,13.7050 is in ${hit.join(", ") || "nothing"}`);
const zd = load("zones-draft.geojson");
const hitD = zd.features.filter((f) => inPoly([100.595, 13.711], f.geometry)).map((f) => f.properties.code);
console.log(`     draft zone at 100.5950,13.7110: ${hitD.join(", ")} (research: พ.5-42)`);

const r = load("roads.geojson");
const on = BOXES.find((b) => b.name === "onnut");
const inBox = (c, b) => c[0] >= b.west && c[0] <= b.east && c[1] >= b.south && c[1] <= b.north;
const suk = r.features.filter((f) => (f.properties.name_th === "ถนนสุขุมวิท" || f.properties.name === "Sukhumvit Road") && f.geometry.coordinates.some((c) => inBox(c, on)));
const sukVals = {};
for (const f of suk) { const k = `${f.properties.row_m} m (${f.properties.row_source}, ${f.properties.bma_district})`; sukVals[k] = (sukVals[k] || 0) + 1; }
assert(suk.some((f) => f.properties.row_m === 30 && f.properties.row_source === "bma"), `Sukhumvit in On Nut box has row_m 30 (bma); ways by value: ${JSON.stringify(sukVals)}`);
const rs = {};
for (const f of r.features) rs[f.properties.row_source] = (rs[f.properties.row_source] || 0) + 1;
console.log(`     roads row_source counts: ${JSON.stringify(rs)} of ${r.features.length}; bma_ambiguous: ${r.features.filter((f) => f.properties.bma_ambiguous).length}`);

const p = load("platforms.geojson");
console.log(`     platforms: ${p.features.filter((f) => f.properties.kind === "platform").length} platforms, ${p.features.filter((f) => f.properties.kind === "station").length} stations: ${[...new Set(p.features.map((f) => f.properties.name))].join(", ")}`);
assert(p.features.some((f) => f.properties.name === "On Nut" && f.properties.kind === "platform"), "On Nut platform present");

const b = load("buildings.geojson");
const hs = {};
for (const f of b.features) hs[f.properties.height_source] = (hs[f.properties.height_source] || 0) + 1;
const n = b.features.length;
console.log(`     buildings: ${n}; ` + Object.entries(hs).map(([k, v]) => `${k} ${v} (${((100 * v) / n).toFixed(1)}%)`).join(", "));
assert(n > 0, "buildings non-empty");
const HS = new Set(["recorded", "levels", "gob25d", "estimate"]);
assert(b.features.every((f) => HS.has(f.properties.height_source) && f.properties.height_m > 0), `every building has height_m > 0 and height_source in ${[...HS].join("|")}`);
console.log(`     gob25d samples clipped at the 100 m model ceiling (gob_capped): ${b.features.filter((f) => f.properties.gob_capped).length}`);
const cov = coverage(b);
for (const box of BOXES) {
  const o = cov[box.name];
  assert(o.bigMeasuredAreaShare >= PASS_AREA_SHARE, `${box.name}: ${(100 * o.bigMeasuredAreaShare).toFixed(1)}% of footprint area of buildings > ${BIG_M2} m2 has a non-estimate height (bar ${100 * PASS_AREA_SHARE}%)`);
}
process.exit(ok ? 0 : 1);
