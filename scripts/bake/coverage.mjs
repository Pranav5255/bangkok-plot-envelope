// Height coverage of buildings.geojson per box: count share and footprint-area share by height_source, and the
// pass bar (>= 60% of the footprint area of buildings > 200 m2 has a non-"estimate" height).
// Usage: node scripts/bake/coverage.mjs [before.geojson]   (prints before/after when a second file is given)
//        node scripts/bake/coverage.mjs --validate          (GOB sample vs OSM recorded/levels heights)
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { OUT_DIR, BOXES, geomBbox } from "./common.mjs";

export const PASS_AREA_SHARE = 0.6;
export const BIG_M2 = 200;

// Planar area in m2 with a local equirectangular projection (error well under 1% at this scale).
export function areaM2(g) {
  const polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
  let total = 0;
  for (const poly of polys) {
    const lat0 = poly[0][0][1] * (Math.PI / 180);
    const kx = 111320 * Math.cos(lat0), ky = 110574;
    poly.forEach((ring, i) => {
      let a = 0;
      for (let j = 0, k = ring.length - 1; j < ring.length; k = j++) a += (ring[k][0] * kx) * (ring[j][1] * ky) - (ring[j][0] * kx) * (ring[k][1] * ky);
      total += (i === 0 ? 1 : -1) * Math.abs(a / 2);
    });
  }
  return total;
}

export function boxOfFeature(f) {
  const bb = geomBbox(f.geometry);
  const cx = (bb.west + bb.east) / 2, cy = (bb.south + bb.north) / 2;
  return BOXES.find((b) => cx >= b.west && cx <= b.east && cy >= b.south && cy <= b.north)?.name ?? null;
}

export function coverage(fc) {
  const out = {};
  for (const b of BOXES) out[b.name] = { n: 0, area: 0, bigN: 0, bigArea: 0, bySrc: {} };
  for (const f of fc.features) {
    const box = boxOfFeature(f);
    if (!box) continue;
    const a = areaM2(f.geometry), s = f.properties.height_source, o = out[box];
    const r = (o.bySrc[s] ??= { n: 0, area: 0, bigN: 0, bigArea: 0 });
    o.n++; o.area += a; r.n++; r.area += a;
    if (a > BIG_M2) { o.bigN++; o.bigArea += a; r.bigN++; r.bigArea += a; }
  }
  for (const o of Object.values(out)) {
    const est = o.bySrc.estimate ?? { n: 0, area: 0, bigN: 0, bigArea: 0 };
    o.measuredCountShare = 1 - est.n / o.n;
    o.measuredAreaShare = 1 - est.area / o.area;
    o.bigMeasuredCountShare = 1 - est.bigN / o.bigN;
    o.bigMeasuredAreaShare = 1 - est.bigArea / o.bigArea;
  }
  return out;
}

const pct = (x) => `${(100 * x).toFixed(1)}%`;

export function printCoverage(after, before) {
  const rows = [["box", "file", "buildings", "non-estimate count", "non-estimate area", "> 200 m2: count", "> 200 m2: area", "by source (count / area share)"]];
  for (const b of BOXES) {
    for (const [label, cov] of before ? [["before", before], ["after", after]] : [["now", after]]) {
      const o = cov[b.name];
      const src = Object.entries(o.bySrc).sort((x, y) => y[1].n - x[1].n).map(([k, v]) => `${k} ${v.n} / ${pct(v.area / o.area)}`).join("; ");
      rows.push([b.name, label, String(o.n), pct(o.measuredCountShare), pct(o.measuredAreaShare), `${pct(o.bigMeasuredCountShare)} of ${o.bigN}`, pct(o.bigMeasuredAreaShare), src]);
    }
  }
  console.log(rows.map((r) => `| ${r.join(" | ")} |`).map((l, i) => (i === 1 ? `|${" --- |".repeat(rows[0].length)}\n${l}` : l)).join("\n"));
}

// GOB sample vs OSM truth (recorded height, or levels x 3 m) on the buildings that have both.
export function validate(fc) {
  const groups = {};
  for (const f of fc.features) {
    const p = f.properties, box = boxOfFeature(f);
    if (!box || p.gob_m == null || (p.height_source !== "recorded" && p.height_source !== "levels")) continue;
    (groups[box] ??= []).push({ truth: p.height_m, gob: p.gob_m, capped: !!p.gob_capped });
  }
  console.log("| box | buildings with OSM height and a GOB sample | mean error (GOB - OSM) | mean abs error | median abs error | truth <= 60 m: MAE | truth > 100 m |");
  console.log("| --- | --- | --- | --- | --- | --- | --- |");
  for (const [box, xs] of Object.entries(groups)) {
    const e = xs.map((x) => x.gob - x.truth), ae = e.map(Math.abs).sort((a, b) => a - b);
    const low = xs.filter((x) => x.truth <= 60).map((x) => Math.abs(x.gob - x.truth));
    const tall = xs.filter((x) => x.truth > 100);
    console.log(`| ${box} | ${xs.length} | ${(e.reduce((a, b) => a + b, 0) / e.length).toFixed(1)} m | ${(ae.reduce((a, b) => a + b, 0) / ae.length).toFixed(1)} m | ${ae[Math.floor(ae.length / 2)].toFixed(1)} m | ${(low.reduce((a, b) => a + b, 0) / low.length).toFixed(1)} m (n ${low.length}) | ${tall.length} towers: GOB ${tall.map((x) => x.gob).join(", ")} vs OSM ${tall.map((x) => x.truth).join(", ")} |`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const load = (p) => JSON.parse(readFileSync(p, "utf8"));
  const after = load(resolve(OUT_DIR, "buildings.geojson"));
  if (process.argv[2] === "--validate") validate(after);
  else printCoverage(coverage(after), process.argv[2] ? coverage(load(process.argv[2])) : null);
}
