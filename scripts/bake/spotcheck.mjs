// Spot check: known towers near BTS On Nut, floor counts from public listings, compared with the baked heights.
// The tower is found as the baked footprint that contains the given point (OSM way centre).
// Usage: node scripts/bake/spotcheck.mjs
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { OUT_DIR } from "./common.mjs";

// floors: above-ground floors from the cited public source. Expected height = floors x 3.0 m (the bake's levels rule);
// the range uses 2.9-3.4 m per floor (research median 2.9-3.0 m; plus roof/plant).
// Floor counts and points gathered 2026-12-03 from the listed listing pages and OSM (way ids in comments).
export const TOWERS = [
  { name: "The Base Park West Sukhumvit 77", floors: 39, url: "https://www.thailand-property.com/condo/2247/the-base-park-west-sukhumvit-77", lat: 13.71276, lon: 100.60012 }, // OSM way 921816818 (outline, no levels)
  { name: "Rhythm Sukhumvit 50", floors: 37, url: "https://www.thailand-property.com/condo/2012/rhythm-sukhumvit-50", lat: 13.70645, lon: 100.59936 }, // way 332038862
  { name: "Ideo Verve Sukhumvit", floors: 30, url: "https://www.thailand-property.com/condo/1543/ideo-verve-sukhumvit", lat: 13.70624, lon: 100.60164 }, // way 156496247
  { name: "Q House Condo Sukhumvit 79", floors: 27, url: "https://www.ddproperty.com/en/project/5027-q-house-sukhumvit-79", lat: 13.70763, lon: 100.60078 }, // way 387795228
  { name: "Siamese Sukhumvit 48", floors: 39, url: "https://propertyscout.co.th/en/bangkok/condo/siamese-sukhumvit-48/", lat: 13.70893, lon: 100.59852 }, // way 610210255
  { name: "Knightsbridge Prime Onnut", floors: 47, url: "https://www.propertyscout.co.th/en/bangkok/condo/knightsbridge-prime-onnut", lat: 13.70977, lon: 100.60238 }, // way 113135449
  { name: "Aspire Onnut Station (finished 2025)", floors: 37, url: "https://www.fazwaz.com/projects/thailand/bangkok/khlong-toei/phra-khanong/aspire-onnut-station", lat: 13.7076, lon: 100.5994 }, // no tower footprint in OSM
];

function inRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const inPoly = (pt, g) => (g.type === "Polygon" ? [g.coordinates] : g.coordinates).some((p) => inRing(pt, p[0]) && !p.slice(1).some((h) => inRing(pt, h)));

const fc = JSON.parse(readFileSync(resolve(OUT_DIR, "buildings.geojson"), "utf8"));
console.log("| Tower | Floors (source) | Expected (x 3.0 m; 2.9-3.4 m range) | Baked height_m | height_source | GOB sample gob_m | GOB - expected |");
console.log("| --- | --- | --- | --- | --- | --- | --- |");
for (const t of TOWERS) {
  const hits = fc.features.filter((f) => inPoly([t.lon, t.lat], f.geometry));
  const f = hits.sort((a, b) => b.properties.height_m - a.properties.height_m)[0];
  const exp = t.floors * 3.0;
  const range = `${(t.floors * 2.9).toFixed(0)}-${(t.floors * 3.4).toFixed(0)} m`;
  if (!f) { console.log(`| ${t.name} | ${t.floors} ([src](${t.url})) | ${exp} m (${range}) | no footprint at ${t.lat}, ${t.lon} | - | - | - |`); continue; }
  const p = f.properties;
  const d = p.gob_m == null ? "-" : `${(p.gob_m - exp >= 0 ? "+" : "")}${(p.gob_m - exp).toFixed(1)} m`;
  console.log(`| ${t.name} | ${t.floors} ([src](${t.url})) | ${exp} m (${range}) | ${p.height_m} m | ${p.height_source} | ${p.gob_m ?? "-"} m${p.gob_capped ? " (capped)" : ""} | ${d} |`);
}
