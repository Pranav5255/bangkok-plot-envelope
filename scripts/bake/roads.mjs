// Roads from OSM (Overpass), joined to the BMA road registry (ROAD/ROAD_BMA layers 0,1,2) by name
// and proximity for right-of-way. Fallbacks per DECISIONS.md D-3: OSM lanes x 3.5 m, else class default.
// Also writes platforms.geojson (BTS/MRT platforms and station points) from the same Overpass call.
import { BOXES as BASE_BOXES, PHAYATHAI_BOX, fetchJson, writeGeoJSON, readGeoJSON, today, thaiToArabic, roundCoords } from "./common.mjs";
import { overpass } from "./overpass.mjs";

const ROAD_BMA = "https://cpudgiapp.bangkok.go.th/arcgis/rest/services/ROAD/ROAD_BMA/MapServer";
const LAYER_NAMES = { 0: "สำนักการโยธา (Public Works Dept)", 1: "สำนักงานเขต (district offices)", 2: "หน่วยงานอื่น (other agencies)" };
const LANE_M = 3.5;
const MATCH_M = 150; // a BMA segment must come within this distance of the OSM way

// Right-of-way defaults by OSM class, metres. Rough Bangkok values; flagged as class_default in the UI.
export const CLASS_DEFAULT_ROW = {
  motorway: 40, motorway_link: 10, trunk: 40, trunk_link: 10, primary: 30, primary_link: 10,
  secondary: 20, secondary_link: 10, tertiary: 16, tertiary_link: 8, unclassified: 8,
  residential: 8, living_street: 6, service: 6, road: 8,
};
const VEHICLE_RE = "^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|road)(_link)?$";

// ---------- geometry helpers (metres in a local equirectangular frame; fine at this scale) ----------
const R = 6371008.8;
const toXY = (lon, lat, lat0) => [((lon * Math.PI) / 180) * R * Math.cos((lat0 * Math.PI) / 180), ((lat * Math.PI) / 180) * R];
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L = dx * dx + dy * dy;
  let t = L ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
// distance from the OSM way's midpoint vertex and its ends to the nearest BMA path (min over the three)
function wayToPathsDist(wayCoords, paths, lat0) {
  const probes = [wayCoords[0], wayCoords[Math.floor(wayCoords.length / 2)], wayCoords[wayCoords.length - 1]].map((c) => toXY(c[0], c[1], lat0));
  let best = Infinity;
  for (const path of paths) {
    const xy = path.map((c) => toXY(c[0], c[1], lat0));
    for (let i = 0; i + 1 < xy.length; i++) for (const p of probes) best = Math.min(best, segDist(p, xy[i], xy[i + 1]));
  }
  return best;
}

// ---------- name normalisation ----------
// "ถนนสุขุมวิท 77 (ซอยอ่อนนุช)" -> ["สุขุมวิท77", "อ่อนนุช"]; "Sukhumvit Road" -> ["sukhumvit"]
export function nameKeys(raw) {
  if (!raw) return [];
  const s = thaiToArabic(raw);
  const parts = [s.replace(/\(.*?\)/g, "")];
  for (const m of s.matchAll(/\((.*?)\)/g)) parts.push(m[1]);
  return [...new Set(parts.map((p) => p
    .toLowerCase()
    .replace(/^\s*(ถนน|ถ\.|ซอย|ซ\.|แยก)\s*/u, "")
    .replace(/\b(road|rd\.?|soi|alley|street)\b/g, "")
    .replace(/[\s.\-–,]/g, ""))
    .filter((k) => k.length >= 2))];
}

async function fetchRegistry(BOXES) {
  const rows = [];
  for (const layer of [0, 1, 2]) {
    for (const b of BOXES) {
      const params = new URLSearchParams({
        geometry: `${b.west},${b.south},${b.east},${b.north}`, geometryType: "esriGeometryEnvelope", inSR: "4326",
        spatialRel: "esriSpatialRelIntersects", outFields: "OBJECTID,ROAD_NAME,ROAD_WIDTH,SURFACE_WIDTH,ROAD_LANE,DISTRICT_NAME,ROAD_START,ROAD_END",
        outSR: "4326", returnGeometry: "true", f: "json",
      });
      const j = await fetchJson(`${ROAD_BMA}/${layer}/query?${params}`, {}, { label: `ROAD_BMA/${layer} ${b.name}` });
      if (j.exceededTransferLimit) throw new Error(`ROAD_BMA/${layer} transfer limit for ${b.name}`);
      for (const f of j.features || []) {
        const a = f.attributes;
        rows.push({ layer, id: `${layer}:${a.OBJECTID}`, name: a.ROAD_NAME, keys: nameKeys(a.ROAD_NAME), row: a.ROAD_WIDTH, surface: a.SURFACE_WIDTH,
          lanes: a.ROAD_LANE, district: a.DISTRICT_NAME, start: a.ROAD_START, end: a.ROAD_END, paths: f.geometry?.paths || [] });
      }
    }
  }
  const uniq = new Map(rows.map((r) => [r.id, r]));
  console.log(`ROAD_BMA: ${uniq.size} registry segments in the boxes`);
  return [...uniq.values()];
}


// ---------- splitting registry records that share one geometry ----------
// Layer 0 stores some roads (e.g. ถนนสุขุมวิท) as several records with the SAME polyline, split only by the
// ROAD_START / ROAD_END text (district responsibility). We order them into a chain (END of one = START of next),
// locate the boundary cross-roads (OSM ways, else the registry itself) and project onto the road's main axis.
const geomSig = (r) => { const p = r.paths.flat(); return p.length ? `${p.length}:${p[0].join(",")}:${p[p.length - 1].join(",")}` : null; };
function mainAxis(pts) {
  const n = pts.length; const mx = pts.reduce((a, p) => a + p[0], 0) / n; const my = pts.reduce((a, p) => a + p[1], 0) / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of pts) { const dx = p[0] - mx, dy = p[1] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { mx, my, ux: Math.cos(th), uy: Math.sin(th) };
}
const chain = (ax, xy) => (xy[0] - ax.mx) * ax.ux + (xy[1] - ax.my) * ax.uy;

async function locateByName(name, osmWays, lat0, roadXY, regCache) {
  const keys = nameKeys(name);
  if (!keys.length) return null;
  // nearest vertex of any way with this name to the road polyline
  const near = (coordsList) => {
    let best = null, bd = Infinity;
    for (const coords of coordsList) for (const c of coords) {
      const xy = toXY(c[0], c[1], lat0);
      for (let i = 0; i + 1 < roadXY.length; i++) { const d = segDist(xy, roadXY[i], roadXY[i + 1]); if (d < bd) { bd = d; best = xy; } }
    }
    return bd <= 60 ? best : null;
  };
  const osmHit = osmWays.filter((w) => [w.tags.name, w.tags["name:th"]].some((n) => nameKeys(n).some((k) => keys.includes(k)))).map(wayGeom);
  let p = osmHit.length ? near(osmHit) : null;
  if (p) return p;
  if (!regCache.has(name)) {
    const where = `ROAD_NAME LIKE '%${thaiToArabic(name).replace(/^(ถนน|ซอย)/, "").replace(/'/g, "''").trim()}%'`;
    const out = [];
    for (const layer of [0, 1]) {
      try {
        const j = await fetchJson(`${ROAD_BMA}/${layer}/query?${new URLSearchParams({ where, outFields: "ROAD_NAME", outSR: "4326", returnGeometry: "true", f: "json" })}`, {}, { tries: 2, label: `ROAD_BMA/${layer} name ${name}` });
        for (const f of j.features || []) if (nameKeys(f.attributes.ROAD_NAME).some((k) => keys.includes(k))) out.push(...(f.geometry?.paths || []));
      } catch (e) { console.warn(`  locate ${name}: ${e.message}`); }
    }
    regCache.set(name, out);
  }
  return near(regCache.get(name));
}

// Returns Map(registry id -> {lo, hi, axis}) chainage intervals for records sharing a geometry; null if unresolved.
async function resolveSharedGeometry(registry, osmWays) {
  const groups = new Map();
  for (const r of registry) { const g = geomSig(r); if (g && r.row != null) (groups.get(g) || groups.set(g, []).get(g)).push(r); }
  const intervals = new Map();
  const regCache = new Map();
  const report = [];
  for (const rs of groups.values()) {
    if (rs.length < 2 || new Set(rs.map((r) => r.row)).size < 2) continue;
    const startKey = (r) => nameKeys(r.start)[0], endKey = (r) => nameKeys(r.end)[0];
    let first = rs.find((r) => !rs.some((o) => o !== r && endKey(o) && endKey(o) === startKey(r)));
    const ordered = [];
    while (first && ordered.length < rs.length) { ordered.push(first); first = rs.find((o) => !ordered.includes(o) && startKey(o) && startKey(o) === endKey(ordered[ordered.length - 1])); }
    const pts = rs[0].paths.flat(); const lat0 = pts[0][1];
    const roadXY = pts.map((c) => toXY(c[0], c[1], lat0));
    const ax = mainAxis(roadXY);
    if (ordered.length !== rs.length) { report.push({ road: rs[0].name, resolved: false, why: "records do not chain by ROAD_START/ROAD_END" }); continue; }
    const bounds = [];
    for (let i = 0; i + 1 < ordered.length; i++) {
      const p = await locateByName(ordered[i].end, osmWays, lat0, roadXY, regCache);
      bounds.push(p ? chain(ax, p) : null);
    }
    const known = bounds.filter((b) => b != null);
    let dir = 0;
    if (known.length >= 2) dir = Math.sign(known[known.length - 1] - known[0]);
    if (!dir) { report.push({ road: rs[0].name, resolved: false, why: `could not orient: located ${known.length} of ${bounds.length} boundaries` }); continue; }
    if (bounds.some((b) => b == null)) { report.push({ road: rs[0].name, resolved: false, why: "some boundaries not located" }); continue; }
    ordered.forEach((r, i) => {
      const a = i === 0 ? -Infinity * dir : bounds[i - 1], b = i === ordered.length - 1 ? Infinity * dir : bounds[i];
      intervals.set(r.id, { lo: Math.min(a, b), hi: Math.max(a, b), ax, lat0 });
    });
    report.push({ road: rs[0].name, resolved: true, order: ordered.map((r) => `${r.district} ${r.start} -> ${r.end}: ${r.row} m`), boundaries_m: bounds.map((b) => Math.round(b)) });
  }
  return { intervals, report };
}

function wayGeom(el) {
  return (el.geometry || []).map((p) => [p.lon, p.lat]);
}

// Default: the On Nut and Phrom Phong boxes, full rewrite. With `phayathai` as an extra CLI arg
// (`npm run bake -- roads` with BAKE_BOX=phayathai) only the Phaya Thai box is fetched and merged into the
// existing files, so the On Nut / Phrom Phong features stay byte-identical (OSM data drifts between runs).
export async function bakeRoadsAndPlatforms() {
  const addOnly = process.env.BAKE_BOX === "phayathai";
  const BOXES = addOnly ? [PHAYATHAI_BOX] : BASE_BOXES;
  const bb = (b) => `${b.south},${b.west},${b.north},${b.east}`;
  const q = `[out:json][timeout:180];
(
${BOXES.map((b) => `  way["highway"~"${VEHICLE_RE}"](${bb(b)});`).join("\n")}
${BOXES.map((b) => `  nwr["railway"="platform"](${bb(b)});\n  nwr["public_transport"="platform"]["railway"](${bb(b)});\n  nwr["railway"="station"](${bb(b)});`).join("\n")}
)->.all;
.all out geom;
node.all["railway"="station"]->.st;
way.all["railway"="platform"]->.pf;
(rel(bn.st)["route"]; rel(bw.pf)["route"];);
out tags;`;
  const t0 = Date.now();
  const { url, osmBase, elements } = await overpass(q);
  console.log(`overpass: ${elements.length} elements from ${url} in ${((Date.now() - t0) / 1000).toFixed(0)} s (osm base ${osmBase})`);

  const registry = await fetchRegistry(BOXES);
  const osmWays = elements.filter((e) => e.type === "way" && e.tags?.highway);
  const { intervals, report: splitReport } = await resolveSharedGeometry(registry, osmWays);
  for (const r of splitReport) console.log("  shared-geometry split:", JSON.stringify(r));
  const regByKey = new Map();
  for (const r of registry) for (const k of r.keys) (regByKey.get(k) || regByKey.set(k, []).get(k)).push(r);

  // ---------------- roads ----------------
  const roads = [];
  const matchLog = new Map(); // registry id -> count
  for (const el of elements) {
    if (el.type !== "way" || !el.tags?.highway || !new RegExp(VEHICLE_RE).test(el.tags.highway)) continue;
    const t = el.tags;
    if (["parking_aisle", "driveway", "drive-through"].includes(t.service)) continue;
    if (["private", "no"].includes(t.access)) continue;
    const coords = wayGeom(el);
    if (coords.length < 2) continue;
    const nameTh = t["name:th"] || t.name || null;
    const nameEn = t["name:en"] || null;
    let row_m = null, row_source = null, bma = null, bmaAmbiguous = false;
    const keys = [...new Set([...nameKeys(t.name), ...nameKeys(t["name:th"]), ...nameKeys(t.alt_name), ...nameKeys(t.official_name)])];
    const cands = [...new Set(keys.flatMap((k) => regByKey.get(k) || []))].filter((r) => r.row != null && r.row > 0);
    if (cands.length) {
      const lat0 = coords[0][1];
      const scored = cands.map((r) => ({ r, d: wayToPathsDist(coords, r.paths, lat0) })).filter((x) => x.d <= MATCH_M).sort((a, b) => a.d - b.d);
      // records sharing one polyline tie on distance: pick by chainage interval when resolved
      const tied = scored.filter((x) => scored.length && x.d - scored[0].d < 5);
      if (tied.length > 1) {
        const mid = coords[Math.floor(coords.length / 2)];
        const hit = tied.find((x) => { const iv = intervals.get(x.r.id); if (!iv) return false; const c = chain(iv.ax, toXY(mid[0], mid[1], iv.lat0)); return c >= iv.lo && c < iv.hi; });
        if (hit) scored.unshift(hit);
        else if (new Set(tied.map((x) => x.r.row)).size > 1) { scored.unshift(tied.reduce((m, x) => (x.r.row < m.r.row ? x : m))); bmaAmbiguous = true; }
      }
      if (scored.length) {
        bma = scored[0].r;
        row_m = bma.row; row_source = "bma";
        matchLog.set(bma.id, (matchLog.get(bma.id) || 0) + 1);
      }
    }
    const lanes = parseFloat(t.lanes);
    if (row_m == null && Number.isFinite(lanes) && lanes > 0) { row_m = Math.round(lanes * LANE_M * 10) / 10; row_source = "osm_lanes"; }
    if (row_m == null) { row_m = CLASS_DEFAULT_ROW[t.highway] ?? null; row_source = "class_default"; }
    roads.push({
      type: "Feature",
      geometry: roundCoords({ type: "LineString", coordinates: coords }, 7),
      properties: {
        name: nameEn || t.name || null,
        name_th: nameTh,
        class: t.highway,
        row_m,
        row_source,
        osm_id: el.id,
        lanes: Number.isFinite(lanes) ? lanes : null,
        bma_id: bma?.id ?? null,
        bma_name: bma?.name ?? null,
        bma_district: bma?.district ?? null,
        bma_ambiguous: bmaAmbiguous,
      },
    });
  }

  // Registry conflicts: the same name with different ROW values, or ROW narrower than the carriageway.
  const conflicts = [];
  const byName = new Map();
  for (const r of registry) for (const k of r.keys.slice(0, 1)) (byName.get(k) || byName.set(k, []).get(k)).push(r);
  for (const [k, rs] of byName) {
    const vals = [...new Set(rs.filter((r) => r.row != null).map((r) => r.row))];
    if (vals.length > 1) conflicts.push({ kind: "row_differs", key: k, entries: rs.map((r) => ({ id: r.id, layer: r.layer, name: r.name, row: r.row, district: r.district })) });
  }
  for (const r of registry) {
    if (r.row != null && r.surface != null && r.surface > r.row) conflicts.push({ kind: "surface_wider_than_row", key: r.keys[0], entries: [{ id: r.id, layer: r.layer, name: r.name, row: r.row, surface: r.surface, district: r.district }] });
    if (r.name && r.row == null) conflicts.push({ kind: "row_missing", key: r.keys[0], entries: [{ id: r.id, layer: r.layer, name: r.name, surface: r.surface, district: r.district }] });
  }

  let roadsOut = roads, oldRoads = null;
  if (addOnly) {
    oldRoads = await readGeoJSON("roads.geojson");
    const have = new Set(oldRoads.features.map((f) => f.properties.osm_id));
    roadsOut = [...oldRoads.features, ...roads.filter((f) => !have.has(f.properties.osm_id))];
    console.log(`merge: ${oldRoads.features.length} existing + ${roadsOut.length - oldRoads.features.length} new road ways`);
  }
  await writeGeoJSON("roads.geojson", roadsOut, addOnly ? { ...oldRoads.meta, boxes: [...oldRoads.meta.boxes, PHAYATHAI_BOX],
    registry_conflicts: [...oldRoads.meta.registry_conflicts, ...conflicts], shared_geometry_splits: [...oldRoads.meta.shared_geometry_splits, ...splitReport],
    source: oldRoads.meta.source + `; Phaya Thai box added ${today()} from ${url} (osm base ${osmBase})` } : {
    source: `OpenStreetMap via Overpass (${url}, osm base ${osmBase}); right-of-way from BMA road registry ${ROAD_BMA} layers 0-2 (${Object.values(LAYER_NAMES).join("; ")}), joined by name within ${MATCH_M} m; else lanes x ${LANE_M} m; else class default`,
    fetched: today(),
    licence: "Road geometry and tags: ODbL 1.0, © OpenStreetMap contributors. ROW values: BMA open GIS service, public government data (no explicit licence; attribution กรุงเทพมหานคร).",
    class_default_row_m: CLASS_DEFAULT_ROW,
    registry_conflicts: conflicts,
    shared_geometry_splits: splitReport,
    boxes: BOXES,
  });

  // ---------------- platforms + stations ----------------
  const routes = elements.filter((e) => e.type === "relation" && e.tags?.route);
  const stations = elements.filter((e) => e.tags?.railway === "station" && e.type === "node");
  const lineOf = (el) => {
    const names = routes.filter((r) => (r.members || []).some((m) => m.ref === el.id)).map((r) => r.tags.name || r.tags.ref);
    return names.length ? [...new Set(names)].join("; ") : null;
  };
  // relation "out tags" drops members, so match lines by station/platform network or nearest station instead.
  const lineFromTags = (t) => {
    if (!t) return null;
    const net = t.network || "";
    if (/sukhumvit/i.test(net)) return "BTS Sukhumvit Line";
    if (/silom/i.test(net)) return "BTS Silom Line";
    if (/blue|MRT/i.test(net)) return "MRT " + net.replace(/^MRT\s*/i, "");
    return net || null;
  };
  const routeLine = routes.map((r) => r.tags.name).find((n) => /sukhumvit|สุขุมวิท/i.test(n || "")) || null;
  const platforms = [];
  const nearestStation = (lon, lat) => {
    let best = null, bd = Infinity;
    for (const s of stations) { const d = Math.hypot((s.lon - lon) * 108000, (s.lat - lat) * 110600); if (d < bd) { bd = d; best = s; } }
    return bd < 400 ? best : null;
  };
  for (const el of elements) {
    const t = el.tags || {};
    const isPlatform = t.railway === "platform" || (t.public_transport === "platform" && t.railway);
    const isStation = t.railway === "station";
    if (!isPlatform && !isStation) continue;
    let geometry;
    if (el.type === "node") geometry = { type: "Point", coordinates: [el.lon, el.lat] };
    else if (el.type === "way") {
      const c = wayGeom(el);
      const closed = c.length > 3 && c[0][0] === c[c.length - 1][0] && c[0][1] === c[c.length - 1][1];
      geometry = closed ? { type: "Polygon", coordinates: [c] } : { type: "LineString", coordinates: c };
    } else continue; // relations: skip (none expected for BTS platforms)
    const centre = geometry.type === "Point" ? geometry.coordinates : geometry.type === "Polygon" ? geometry.coordinates[0][0] : geometry.coordinates[0];
    const st = isStation ? el : nearestStation(centre[0], centre[1]);
    const line = lineOf(el) || lineFromTags(t) || lineFromTags(st?.tags) || (t.network === "BTS" || st?.tags?.station === "subway" ? routeLine : null);
    platforms.push({
      type: "Feature",
      geometry: roundCoords(geometry, 7),
      properties: {
        name: t["name:en"] || t.name || (st ? st.tags["name:en"] || st.tags.name : null),
        name_th: t["name:th"] || t.name || st?.tags?.name || null,
        line,
        kind: isStation ? "station" : "platform",
        ref: isStation ? t.ref ?? null : st?.tags?.ref ?? null,
        osm_id: `${el.type}/${el.id}`,
      },
    });
  }
  let platOut = platforms, oldPlat = null;
  if (addOnly) {
    oldPlat = await readGeoJSON("platforms.geojson");
    const have = new Set(oldPlat.features.map((f) => f.properties.osm_id));
    platOut = [...oldPlat.features, ...platforms.filter((f) => !have.has(f.properties.osm_id))];
  }
  await writeGeoJSON("platforms.geojson", platOut, addOnly ? { ...oldPlat.meta, boxes: [...oldPlat.meta.boxes, PHAYATHAI_BOX],
    route_relations: [...new Set([...(oldPlat.meta.route_relations || []), ...routes.map((r) => r.tags.name).filter(Boolean)])] } : {
    source: `OpenStreetMap via Overpass (${url}, osm base ${osmBase}): railway=platform / public_transport=platform features and railway=station nodes in the bake boxes. Platform names come from the nearest station node.`,
    fetched: today(),
    licence: "ODbL 1.0, © OpenStreetMap contributors",
    route_relations: routes.map((r) => r.tags.name).filter(Boolean),
    boxes: BOXES,
  });
  return { roads, platforms, conflicts, matchLog };
}

if (import.meta.url === `file://${process.argv[1]}`) await bakeRoadsAndPlatforms();
