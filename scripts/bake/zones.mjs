// Zoning polygons from the BMA ArcGIS server.
// 2556 plan (in force): GI_Platform/BMAGI_Planing/MapServer/1.
// Draft 4th revision (90-day display 2026-08-18): Plan4BKK/<draft>/MapServer/7.
// Zone code comes from the polygon; FAR/OSR are kept only as gis_far/gis_osr for audit (D-5).
import { ZONE_BOXES as BOXES, fetchJson, writeGeoJSON, today, thaiToArabic, roundCoords } from "./common.mjs";

const BASE = "https://cpudgiapp.bangkok.go.th/arcgis/rest/services";
export const LAYER_2556 = `${BASE}/GI_Platform/BMAGI_Planing/MapServer/1`;
export const LAYER_DRAFT = `${BASE}/Plan4BKK/${encodeURIComponent("ร่างผังเมืองรวมกรุงเทพมหานคร_ปิดประกาศ90วัน_20260818")}/MapServer/7`;

async function queryBoxes(layer, idField) {
  const byId = new Map();
  for (const b of BOXES) {
    const params = new URLSearchParams({
      geometry: `${b.west},${b.south},${b.east},${b.north}`,
      geometryType: "esriGeometryEnvelope",
      inSR: "4326",
      spatialRel: "esriSpatialRelIntersects",
      outFields: "*",
      outSR: "4326",
      returnGeometry: "true",
      f: "geojson",
    });
    const fc = await fetchJson(`${layer}/query?${params}`, {}, { label: `${b.name} ${decodeURIComponent(layer.split("/services/")[1])}` });
    if (fc.exceededTransferLimit || fc.properties?.exceededTransferLimit) throw new Error(`transfer limit exceeded for ${b.name}`);
    for (const f of fc.features) byId.set(f.properties[idField] ?? f.id, f);
    console.log(`  ${b.name}: ${fc.features.length} polygons`);
  }
  return [...byId.values()];
}

const num = (v) => (v == null || v === "" ? null : Number(v));
const blank = (s) => (s == null || String(s).trim() === "" ? null : s);

export async function bakeZones() {
  console.log("zones-2556:");
  const raw56 = await queryBoxes(LAYER_2556, "OBJECTID");
  const f56 = raw56.map((f) => {
    const p = f.properties;
    return {
      type: "Feature",
      geometry: roundCoords(f.geometry, 7),
      properties: {
        code: thaiToArabic(blank(p.LUP_SUBZON)),
        zone: thaiToArabic(blank(p.LUP_ZONE)),
        gis_far: num(p.LUP_FAR),
        gis_osr: num(p.LUP_OSR),
        colour: p.LUP_COLOUR ?? null,
        objectid: p.OBJECTID,
      },
    };
  });
  await writeGeoJSON("zones-2556.geojson", f56, {
    source: `BMA GIS, ผังเมืองรวมกรุงเทพมหานคร พ.ศ.2556, ${LAYER_2556.replace(/%[0-9A-F]{2}/g, decodeURIComponent)} (polygons intersecting the bake boxes)`,
    fetched: today(),
    licence: "Bangkok Metropolitan Administration open GIS service, public government data; no explicit licence stated. Attribution: กรุงเทพมหานคร (BMA)",
    note: "code/zone converted from Thai to Arabic digits. gis_far/gis_osr are raw GIS values for audit only; the rule table comes from the gazette (D-5).",
    boxes: BOXES,
  });

  console.log("zones-draft:");
  const rawD = await queryBoxes(LAYER_DRAFT, "FID");
  const fD = rawD.map((f) => {
    const p = f.properties;
    const code = thaiToArabic(blank(p.BLOCK_CODE));
    return {
      type: "Feature",
      geometry: roundCoords(f.geometry, 7),
      properties: {
        code,
        zone: code ? code.split("-")[0] : null,
        gis_far: num(p.FAR),
        gis_osr: num(p.OSR),
        use: p.LP_DESCRIP ?? null,
        fid: p.FID ?? f.id ?? null,
      },
    };
  });
  await writeGeoJSON("zones-draft.geojson", fD, {
    source: `BMA GIS, ร่างผังเมืองรวมกรุงเทพมหานคร (ปรับปรุงครั้งที่ 4) ปิดประกาศ 90 วัน 2026-08-18, ${decodeURIComponent(LAYER_DRAFT)} (polygons intersecting the bake boxes). DRAFT, not in force.`,
    fetched: today(),
    licence: "Bangkok Metropolitan Administration open GIS service, public government data; no explicit licence stated. Attribution: กรุงเทพมหานคร (BMA)",
    note: "Polygons with code null are roads, water and planned roads in the draft (FAR 0).",
    boxes: BOXES,
  });
  return { f56, fD };
}

if (import.meta.url === `file://${process.argv[1]}`) await bakeZones();
