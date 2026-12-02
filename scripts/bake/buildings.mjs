// Overture buildings for the bake boxes, via DuckDB reading the public S3 GeoParquet.
// Heights per DECISIONS.md D-8, extended in D02: recorded height; else num_floors x 3.0 m; else Google Open Buildings
// 2.5D (per-footprint sample, "gob25d"); else a default by class ("estimate").
import { DuckDBInstance } from "@duckdb/node-api";
import { BOXES, writeGeoJSON, today, roundCoords, geomBbox } from "./common.mjs";
import { gobSampler, GOB_META } from "./heights_gob.mjs";

const STAC = "https://stac.overturemaps.org/catalog.json";
const M_PER_LEVEL = 3.0;
// Class defaults (metres) from the medians measured near Asok (brief/research/stack.md 1.1, 1.5).
const CLASS_DEFAULT = {
  house: 12, detached: 12, semidetached_house: 12, terrace: 12, commercial: 12, retail: 12,
  apartments: 24, residential: 24, dormitory: 24, hotel: 24, office: 36,
  carport: 3, roof: 3, garage: 3, garages: 3, shed: 3, hut: 3, service: 6, kiosk: 3,
};
const UNKNOWN_DEFAULT = 9; // unknown "yes": 3 floors

async function latestRelease() {
  try {
    const res = await fetch(STAC, { signal: AbortSignal.timeout(30000) });
    const j = await res.json();
    if (j.latest) return j.latest;
  } catch (e) { console.warn("STAC lookup failed:", e.message); }
  return "2026-11-18.0";
}

// Globbing all ~512 building files over S3 was too slow (killed after 15 min on 2026-12-03), so use the
// STAC item bboxes to pick only the parquet files that intersect the boxes.
async function filesForBoxes(release) {
  const col = await (await fetch(`https://stac.overturemaps.org/${release}/buildings/building/collection.json`, { signal: AbortSignal.timeout(60000) })).json();
  const items = col.links.filter((l) => l.rel === "item").map((l) => l.href);
  const hits = [];
  for (let i = 0; i < items.length; i += 32) {
    const batch = await Promise.all(items.slice(i, i + 32).map(async (u) => (await fetch(u, { signal: AbortSignal.timeout(60000) })).json()));
    for (const it of batch) {
      const [w, s, e, n] = it.bbox;
      if (BOXES.some((b) => w <= b.east && e >= b.west && s <= b.north && n >= b.south)) hits.push(it.assets.aws.alternate?.s3?.href || it.assets.aws.href);
    }
  }
  if (!hits.length) throw new Error("no Overture building files intersect the boxes");
  return hits;
}

export async function bakeBuildings() {
  const release = process.env.OVERTURE_RELEASE || (await latestRelease());
  console.log(`buildings: Overture release ${release}`);
  const db = await DuckDBInstance.create(":memory:");
  const con = await db.connect();
  await con.run("INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial; SET s3_region='us-west-2';");
  const files = await filesForBoxes(release);
  console.log(`buildings: ${files.length} parquet file(s) intersect the boxes`);
  const src = `s3://overturemaps-us-west-2/release/${release}/theme=buildings/type=building/`;
  const fileList = files.map((f) => `'${f}'`).join(",");
  const where = BOXES.map((b) => `(bbox.xmin <= ${b.east} AND bbox.xmax >= ${b.west} AND bbox.ymin <= ${b.north} AND bbox.ymax >= ${b.south})`).join(" OR ");
  const sql = `SELECT id, height, num_floors, class, subtype, ST_AsGeoJSON(geometry) AS g,
      list_transform(sources, lambda s: s.dataset) AS datasets
    FROM read_parquet([${fileList}], filename=false, hive_partitioning=0) WHERE ${where}`;
  const t0 = Date.now();
  const reader = await con.runAndReadAll(sql);
  const rows = reader.getRowObjectsJS();
  console.log(`buildings: ${rows.length} rows in ${((Date.now() - t0) / 1000).toFixed(0)} s`);

  // One GOB 2.5D sampler per box; a building uses the box that contains its bbox centre.
  const samplers = {};
  for (const b of BOXES) samplers[b.name] = await gobSampler(b);
  const boxOf = (g) => {
    const bb = geomBbox(g);
    const cx = (bb.west + bb.east) / 2, cy = (bb.south + bb.north) / 2;
    return BOXES.find((b) => cx >= b.west && cx <= b.east && cy >= b.south && cy <= b.north)
      ?? BOXES.find((b) => bb.west <= b.east && bb.east >= b.west && bb.south <= b.north && bb.north >= b.south);
  };

  const features = [];
  for (const r of rows) {
    const geometry = roundCoords(JSON.parse(r.g), 7);
    if (geometry.type !== "Polygon" && geometry.type !== "MultiPolygon") continue;
    const box = boxOf(geometry);
    const gob = box ? samplers[box.name](geometry) : null;
    let height_m, height_source;
    if (r.height != null && r.height > 0) { height_m = r.height; height_source = "recorded"; }
    else if (r.num_floors != null && r.num_floors > 0) { height_m = r.num_floors * M_PER_LEVEL; height_source = "levels"; }
    else if (gob) { height_m = gob.height_m; height_source = GOB_META.id; }
    else { height_m = CLASS_DEFAULT[r.class] ?? UNKNOWN_DEFAULT; height_source = "estimate"; }
    const props = {
      id: r.id,
      height_m: Math.round(height_m * 10) / 10,
      height_source,
      class: r.class ?? null,
      num_floors: r.num_floors ?? null,
      src: (r.datasets || []).join(","),
      // The GOB sample is kept on every building it covers, so the UI and audits can compare it with OSM values.
      gob_m: gob ? Math.round(gob.height_m * 10) / 10 : null,
    };
    if (gob?.capped) props.gob_capped = true;
    features.push({ type: "Feature", geometry, properties: props });
  }
  const meta = {
    source: `Overture Maps Foundation, buildings theme, release ${release} (${src}); heights: recorded > num_floors x ${M_PER_LEVEL} m > ${GOB_META.source} > class default`,
    fetched: today(),
    licence: `Footprints: ODbL 1.0 (OpenStreetMap-derived) / CDLA-Permissive 2.0 (other sources); © OpenStreetMap contributors, Overture Maps Foundation. Heights "${GOB_META.id}": ${GOB_META.licence}`,
    release,
    boxes: BOXES,
    height_sources: {
      recorded: "Overture height (OSM height tag)",
      levels: `Overture num_floors x ${M_PER_LEVEL} m`,
      [GOB_META.id]: `${GOB_META.source}; ${GOB_META.statistic}; values clip at ${GOB_META.cap_m} m (gob_capped: true when >= 95 m)`,
      estimate: "class default (see DATA.md)",
    },
  };
  await writeGeoJSON("buildings.geojson", features, meta);
  return features;
}

if (import.meta.url === `file://${process.argv[1]}`) await bakeBuildings();
