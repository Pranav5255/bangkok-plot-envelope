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
async function filesForBoxes(release, type = "building") {
  const col = await (await fetch(`https://stac.overturemaps.org/${release}/buildings/${type}/collection.json`, { signal: AbortSignal.timeout(60000) })).json();
  const items = col.links.filter((l) => l.rel === "item").map((l) => l.href);
  const hits = [];
  for (let i = 0; i < items.length; i += 32) {
    const batch = await Promise.all(items.slice(i, i + 32).map(async (u) => (await fetch(u, { signal: AbortSignal.timeout(60000) })).json()));
    for (const it of batch) {
      const [w, s, e, n] = it.bbox;
      if (BOXES.some((b) => w <= b.east && e >= b.west && s <= b.north && n >= b.south)) hits.push(it.assets.aws.alternate?.s3?.href || it.assets.aws.href);
    }
  }
  if (!hits.length) throw new Error(`no Overture ${type} files intersect the boxes`);
  return hits;
}

async function readParts(con, release, rows, where) {
  const files = await filesForBoxes(release, "building_part");
  console.log(`buildings: ${files.length} building_part parquet file(s) intersect the boxes`);
  const fileList = files.map((f) => `'${f}'`).join(",");
  await con.run(`CREATE TABLE b (id VARCHAR, geom GEOMETRY)`);
  const ins = await con.prepare(`INSERT INTO b VALUES ($1, ST_GeomFromGeoJSON($2))`);
  for (const r of rows) { ins.bindVarchar(1, r.id); ins.bindVarchar(2, r.g); await ins.run(); }
  await con.run(`CREATE TABLE p AS SELECT id, height, num_floors, ST_MakeValid(geometry) AS geom
    FROM read_parquet([${fileList}], filename=false, hive_partitioning=0) WHERE ${where}`);
  const res = await con.runAndReadAll(`SELECT b.id AS bid, p.height, p.num_floors FROM b JOIN p ON ST_Intersects(b.geom, p.geom)
    WHERE ST_Contains(b.geom, ST_Centroid(p.geom)) OR ST_Area(ST_Intersection(b.geom, p.geom)) >= 0.5 * ST_Area(p.geom)`);
  const out = new Map();
  for (const x of res.getRowObjectsJS()) {
    const h = Math.max(x.height > 0 ? x.height : 0, x.num_floors > 0 ? x.num_floors * M_PER_LEVEL : 0);
    if (!(h > 0)) continue;
    const cur = out.get(x.bid) || { height_m: 0, n: 0 };
    cur.n++; if (h > cur.height_m) cur.height_m = h;
    out.set(x.bid, cur);
  }
  console.log(`buildings: ${out.size} footprints have a building_part with a height`);
  return out;
}

function reportParts(changes, skipped) {
  console.log(`buildings: ${changes.length} heights taken from building_part; ${skipped.length} skipped (part > 2x GOB p90)`);
  const top = [...changes].sort((a, b) => (b.next - b.old) - (a.next - a.old)).slice(0, 10);
  for (const c of top) console.log(`  change ${c.id}: ${c.old} -> ${c.next} m (was ${c.old_source})`);
  for (const s of skipped) console.log(`  skipped ${s.id}: ${s.old} m, part ${s.part} m, gob ${s.gob} m`);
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

  // D-B15: building parts (type=building_part) of the same release and boxes. A part belongs to a building when
  // its centroid is inside the footprint or at least half of the part lies inside it.
  const partHeights = await readParts(con, release, rows, where);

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
  const partChanges = [], partSkipped = [];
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
    const part = partHeights.get(r.id);
    if (part && (height_source === GOB_META.id || height_source === "estimate")) {
      // Sanity: a part more than 2x the footprint's GOB sample is not applied (D-B15); it is listed instead.
      if (gob && part.height_m > 2 * gob.height_m) partSkipped.push({ id: r.id, old: height_m, part: part.height_m, gob: gob.height_m });
      else {
        partChanges.push({ id: r.id, old: props.height_m, old_source: height_source, next: Math.round(part.height_m * 10) / 10 });
        props.height_m = Math.round(part.height_m * 10) / 10;
        props.height_source = "overture_part";
        props.parts = part.n;
      }
    }
    features.push({ type: "Feature", geometry, properties: props });
  }
  reportParts(partChanges, partSkipped);
  const meta = {
    source: `Overture Maps Foundation, buildings theme, release ${release} (${src}); heights: recorded > num_floors x ${M_PER_LEVEL} m > tallest Overture building_part inside the footprint > ${GOB_META.source} > class default`,
    fetched: today(),
    licence: `Footprints: ODbL 1.0 (OpenStreetMap-derived) / CDLA-Permissive 2.0 (other sources); © OpenStreetMap contributors, Overture Maps Foundation. Heights "${GOB_META.id}": ${GOB_META.licence}`,
    release,
    boxes: BOXES,
    height_sources: {
      recorded: "Overture height (OSM height tag)",
      levels: `Overture num_floors x ${M_PER_LEVEL} m`,
      [GOB_META.id]: `${GOB_META.source}; ${GOB_META.statistic}; values clip at ${GOB_META.cap_m} m (gob_capped: true when >= 95 m)`,
      overture_part: `Overture building_part height, or num_floors x ${M_PER_LEVEL} m, tallest part inside the footprint; only replaces ${GOB_META.id} and estimate heights (D-B15)`,
      estimate: "class default (see DATA.md)",
    },
  };
  await writeGeoJSON("buildings.geojson", features, meta);
  return features;
}

if (import.meta.url === `file://${process.argv[1]}`) await bakeBuildings();
