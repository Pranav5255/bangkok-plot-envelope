// Local tangent plane in metres around an origin (CONTRACT.md "Coordinates"): x = east, y = north.
// Uses the WGS84 ellipsoid's radii of curvature at the origin latitude:
//   M (meridional)     = a(1 − e²) / (1 − e² sin²φ)^1.5   → metres per radian of latitude
//   N (prime vertical) = a / √(1 − e² sin²φ)              → N cos φ metres per radian of longitude
// A sphere (R = 6,371 km) is ~0.5% off north-south at Bangkok's latitude; this stays well under 0.1% within 2 km.

export type LngLat = [number, number];
export type XY = [number, number];

const A = 6378137.0; // WGS84 semi-major axis (m)
const F = 1 / 298.257223563; // WGS84 flattening
const E2 = F * (2 - F); // first eccentricity squared
const RAD = Math.PI / 180;

function radii(latDeg: number): { m: number; nCos: number } {
  const phi = latDeg * RAD;
  const s = Math.sin(phi);
  const w = 1 - E2 * s * s;
  const n = A / Math.sqrt(w);
  const m = (A * (1 - E2)) / (w * Math.sqrt(w));
  return { m, nCos: n * Math.cos(phi) };
}

export function toLocal(origin: LngLat, p: LngLat): XY {
  const { m, nCos } = radii(origin[1]);
  return [(p[0] - origin[0]) * RAD * nCos, (p[1] - origin[1]) * RAD * m];
}

export function toLngLat(origin: LngLat, p: XY): LngLat {
  const { m, nCos } = radii(origin[1]);
  return [origin[0] + p[0] / (nCos * RAD), origin[1] + p[1] / (m * RAD)];
}
