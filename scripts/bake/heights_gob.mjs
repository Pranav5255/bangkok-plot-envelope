// Per-building heights from Google Open Buildings 2.5D Temporal (v1, 2023 layer), sampled per footprint.
// The data is a 0.5 m GeoTIFF grid in UTM (EPSG:32647 for Bangkok) on public GCS, read here with HTTP range
// requests (geotiff.js), so the bake needs no Earth Engine account and no keys.
// Statistic: the 90th percentile of the building_height pixels whose centres fall inside the footprint. It was
// chosen against the 333 OSM buildings with a recorded height or levels in the boxes (DATA.md, "Building heights").
// The model clips heights at 100 m, so towers above that come out at about 90-100 m: they are flagged.
import { fromUrl } from "geotiff";
import proj4 from "proj4";

const UTM47 = "+proj=utm +zone=47 +datum=WGS84 +units=m +no_defs";
const toUtm = proj4("EPSG:4326", UTM47).forward;
const BASE = "https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/";
// Tiles found from the public manifest gs://open-buildings-temporal-data/v1/manifests/31_EPSG_32647_2023_06_30.json
// (each tile is 12.5 km square; these two each contain one whole box).
export const GOB_TILES = {
  onnut: "30e2c_2023_06_30/tile_2PjBfguk1SU.tif",
  phromphong: "30e2c_2023_06_30/tile_wHHmRWWfT5c.tif",
};
export const GOB_META = {
  id: "gob25d",
  source: "Google Open Buildings 2.5D Temporal v1, 2023-06-30 layer, band building_height (gs://open-buildings-temporal-data/v1/)",
  licence: "CC BY 4.0 or ODbL 1.0 (user's choice); © Google",
  statistic: "p90 of building_height pixels (0.5 m grid) inside the footprint; needs >= 8 pixels, mean building_presence >= 0.2 and p90 >= 2 m",
  cap_m: 100,
};
const MIN_PIXELS = 8;
const MIN_PRESENCE = 0.2;
const MIN_HEIGHT = 2;
const PAD_M = 60;

function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function percentile(sorted, q) {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

// Loads the height and presence windows for one box. Returns a sampler(geometry) -> {height_m, n, presence} | null.
export async function gobSampler(box) {
  const tile = GOB_TILES[box.name];
  if (!tile) throw new Error(`no GOB 2.5D tile configured for box ${box.name}`);
  const tiff = await fromUrl(BASE + tile);
  const img = await tiff.getImage();
  const [ox, oy] = img.getOrigin();
  const [rx, ry] = img.getResolution(); // ry is negative
  const corners = [[box.west, box.south], [box.east, box.south], [box.west, box.north], [box.east, box.north]].map(toUtm);
  const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
  const x0 = Math.min(...xs) - PAD_M, x1 = Math.max(...xs) + PAD_M, y0 = Math.min(...ys) - PAD_M, y1 = Math.max(...ys) + PAD_M;
  const c0 = Math.max(0, Math.floor((x0 - ox) / rx)), c1 = Math.min(img.getWidth(), Math.ceil((x1 - ox) / rx));
  const r0 = Math.max(0, Math.floor((y1 - oy) / ry)), r1 = Math.min(img.getHeight(), Math.ceil((y0 - oy) / ry));
  if (c1 <= c0 || r1 <= r0) throw new Error(`GOB tile ${tile} does not cover box ${box.name}`);
  const t0 = Date.now();
  const [height, presence] = await img.readRasters({ window: [c0, r0, c1, r1], samples: [1, 2] });
  const W = c1 - c0, H = r1 - r0;
  const wx = ox + c0 * rx, wy = oy + r0 * ry; // top-left of the window
  console.log(`buildings: GOB 2.5D ${box.name} window ${W}x${H} px read in ${((Date.now() - t0) / 1000).toFixed(0)} s`);

  return (geometry) => {
    const polys = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
    const vals = [];
    let pres = 0;
    for (const poly of polys) {
      const rings = poly.map((ring) => ring.map(toUtm));
      let bx0 = Infinity, bx1 = -Infinity, by0 = Infinity, by1 = -Infinity;
      for (const [x, y] of rings[0]) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
      const ca = Math.max(0, Math.floor((bx0 - wx) / rx)), cb = Math.min(W - 1, Math.ceil((bx1 - wx) / rx));
      const ra = Math.max(0, Math.floor((by1 - wy) / ry)), rb = Math.min(H - 1, Math.ceil((by0 - wy) / ry));
      for (let r = ra; r <= rb; r++) {
        const y = wy + (r + 0.5) * ry;
        for (let c = ca; c <= cb; c++) {
          const x = wx + (c + 0.5) * rx;
          if (!inRing(x, y, rings[0]) || rings.slice(1).some((h) => inRing(x, y, h))) continue;
          const v = height[r * W + c], p = presence[r * W + c];
          if (v < 0 || p < 0) continue; // nodata -99
          vals.push(v);
          pres += p;
        }
      }
    }
    if (vals.length < MIN_PIXELS) return null;
    vals.sort((a, b) => a - b);
    const h = percentile(vals, 0.9);
    const presence_mean = pres / vals.length;
    if (presence_mean < MIN_PRESENCE || h < MIN_HEIGHT) return null;
    return { height_m: h, n: vals.length, presence: presence_mean, capped: h >= 95 };
  };
}
